import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, verify } from 'node:crypto';
import { readFileSync, writeFileSync, lstatSync, realpathSync } from 'node:fs';
import { loadConfig } from '../src/config.mjs';
import { contentQaFixture } from './fixtures/content.mjs';
import { toolNames } from '../src/mainwp.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import { managementCandidate, managementCandidateHash } from '../src/content-management-contract.mjs';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { managementBrowserEvidence } from '../src/content-qa.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:net';
import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT } from 'jose';
import { IdentitySigner, delegationCanonical, delegationDigest, delegationPrefix } from '../src/delegation.mjs';
import { DelegatedMainwpClient, delegationTools, qualificationQueueTool } from '../src/delegated-mainwp.mjs';
import { Store } from '../src/store.mjs';
import { accessRegistry } from './fixtures/access-registry.mjs';
import { ContentAccessLedger } from '../src/content-access-store.mjs';
import { ManagementAccessLedger } from '../src/content-management-access-store.mjs';
import { managementAccessFixture } from './fixtures/management-access.mjs';
import { setup } from './helpers.mjs';
import { Operations } from '../src/service.mjs';
import { createHttpServer } from '../src/http.mjs';
import { createAuthenticator } from '../src/auth.mjs';
import { digest } from '../src/contracts.mjs';
import { responseEvidence } from '../src/probe.mjs';

const response = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
function fixture() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const signer = new IdentitySigner({ keyId: 'fixture-only', privateKey, connectionId: 'con_MRNGoogle' });
  const state = { calls: [], dispatched: [], receipts: new Map(), consumed: new Set(), challenges: new Map(), revoked: new Set(), corrupt: null };
  const actor = id => Object.freeze({ subject: `google-oauth2|${id}`, googleSubject: id, verifiedEmail: `staff${id}@mrnwebdesigns.com`, expiresAt: Date.now() + 300000, identityProvider: 'google-oauth2', googleConnection: 'con_MRNGoogle', hostedDomain: 'mrnwebdesigns.com', scopes: ['mrn:operations', 'mrn:operations:write'] });
  const client = {
    async readResource() { return { contents: [{ text: JSON.stringify({ connected: true, dashboardHost: 'wpcontrol.mrndev.io', abilitiesCount: 110 }) }] }; },
    async listTools() { return { tools: Object.values(delegationTools).map(name => ({ name, annotations: { readOnlyHint: false, destructiveHint: name === delegationTools.run } })) }; },
    async close() {},
    async callTool({ name, arguments: args }) {
      state.calls.push(name);
      if (name === delegationTools.challenge) {
        const challenge = { nonce: randomBytes(32).toString('hex'), expires_at: Math.floor(Date.now() / 1000) + 60, authenticated_connection_sha256: 'a'.repeat(64), policy_sha256: 'b'.repeat(64) };
        state.challenges.set(challenge.nonce, args); return response(challenge);
      }
      assert.ok([delegationTools.access, delegationTools.run, delegationTools.read, delegationTools.sync, qualificationQueueTool].includes(name), 'Never call a raw privileged backend ability');
      if (name === delegationTools.run && !args.user_confirmed) {
        assert.equal(args.confirm, true); state.preview = structuredClone(args);
        return response({ status: 'CONFIRMATION_REQUIRED', confirmation_token: 'fixture-confirmation' });
      }
      if (name === delegationTools.run) {
        assert.deepEqual(args.delegation, state.preview.delegation);
        assert.equal(args.arguments_json, state.preview.arguments_json);
        assert.equal(args.confirmation_token, 'fixture-confirmation');
      }
      const bytes = Buffer.from(args.delegation.payload_base64, 'base64');
      assert.equal(verify(null, Buffer.concat([Buffer.from(delegationPrefix), bytes]), publicKey, Buffer.from(args.delegation.signature_base64, 'base64')), true);
      const claims = JSON.parse(bytes); const challenge = state.challenges.get(claims.nonce);
      assert.equal(challenge.ability, claims.ability); assert.equal(challenge.arguments_sha256, claims.arguments_sha256);
      assert.equal(state.consumed.has(claims.nonce), false); state.consumed.add(claims.nonce);
      if (state.revoked.has(claims.google_sub)) throw new Error('Membership revoked');
      const person = { oauth_subject: claims.oauth_subject, google_sub: claims.google_sub, email: claims.email };
      if (name === delegationTools.access) return response({ ...person, schema: 1, roles: ['reader', 'preparer', 'approver', 'executor'], portfolio_access: true, expires_at: claims.expires_at, policy_sha256: claims.policy_sha256 });
      assert.equal(args.ability, claims.ability); assert.equal(delegationDigest(JSON.parse(args.arguments_json)), claims.arguments_sha256);
      state.dispatched.push({ person, ability: args.ability, args: JSON.parse(args.arguments_json) });
      state.receipts.set(claims.request_id, { person, ability: args.ability });
      const result = { schema: 1, request_id: claims.request_id, ability: args.ability, actor: person, result: { id: 85 }, policy_sha256: claims.policy_sha256 };
      state.corrupt?.(result, JSON.parse(args.arguments_json)); return response(result);
    },
  };
  return { state, actor, client, signer, delegated: id => new DelegatedMainwpClient(client, actor(id), signer) };
}

test('structured content reads use signed per-person read wrappers without granting write abilities', async () => {
  const f = fixture(), person = { ...f.actor('123'), scopes: ['mrn:operations'] };
  const client = new DelegatedMainwpClient(f.client, person, f.signer);
  for (const name of ['mrn_mainwp__list_content_records_v1', 'mrn_mainwp__read_content_record_v1'])
    await client.callTool({ name, arguments: { site_id: 73, site_url: 'https://fixture.example.invalid', post_type: 'page' } });
  assert.ok(f.state.dispatched.every(row => row.person.oauth_subject === person.subject));
  assert.deepEqual(f.state.dispatched.map(row => row.ability), ['mrn-mainwp/list-content-records-v1', 'mrn-mainwp/read-content-record-v1']);
  assert.ok(!f.state.calls.includes(delegationTools.run));
  await assert.rejects(() => client.callTool({ name: 'mrn_mainwp__execute_content_edit_v1', arguments: {} }), { code: 'INSUFFICIENT_SCOPE' });
});

test('consolidated MCP uses the exact individual for reads and receipts without syncing or dispatching changes', async t => {
  const f = fixture(), local = setup({ approvedTeam: true });
  t.after(local.close);
  const people = { a: f.actor('111'), b: f.actor('222') };
  local.policy.members = Object.values(people).map(p => ({ subject: p.subject, enabled: true, grants: [] }));
  const snapshots = JSON.parse(readFileSync(new URL('./fixtures/content-management-v1.json', import.meta.url))).cases[0].read;
  const site = { id: 1, url: local.state.url };
  Object.assign(snapshots.snapshot, { site_id: site.id, site_url: site.url });
  snapshots.snapshot_sha256 = delegationDigest(snapshots.snapshot);
  const update = { site_id: site.id, site_url: site.url, updates: [{ type: 'plugin', name: 'Fixture plugin', slug: 'fixture/fixture.php', current_version: '1.0', new_version: '1.1' }],
    summary: { core: 0, plugins: 1, themes: 0, translations: 0, total: 1 } };
  let dropContent = false, wrongPerson = false, oversize = false, wrongRecord = false, wrongPaletteSite = false, unsupportedPalette = false, denyDuringChecksum = false;
  const listed = f.client.listTools.bind(f.client);
  f.client.listTools = async () => ({ tools: [...(await listed()).tools,
    ...['get_site_v1', 'get_site_plugins_v1', 'get_site_themes_v1', 'get_site_updates_v1', 'get_site_security_v1',
      'mrn_mainwp__get_stack_runtime_report_v1', 'mrn_mainwp__read_stack_brand_palette_v1', 'mrn_mainwp__inspect_code_file_v1', ...(!dropContent ? ['mrn_mainwp__list_content_records_v1', 'mrn_mainwp__read_content_record_v1'] : [])].map(name => ({ name }))] });
  f.state.corrupt = (out, args) => {
    if (out.ability === 'mainwp/get-site-v1') out.result = { ...site, status: 'connected', last_sync: '2026-11-01T12:00:00Z' };
    else if (out.ability === 'mainwp/get-site-updates-v1') out.result = update;
    else if (out.ability === 'mrn-mainwp/get-stack-runtime-report-v1') out.result = { site_id: site.id, site_url: site.url, report: {
      schema_version: 1, components: [{ slug: 'mrn-site-colors', version: '0.1.39', loaded: true, runtime_type: 'mu-component' }],
      private_file: 'must-not-return' } };
    else if (out.ability === 'mrn-mainwp/read-stack-brand-palette-v1') out.result = { site_id: site.id, site_url: wrongPaletteSite ? 'https://wrong.example.invalid' : site.url,
      schema_version: 1, component_version: unsupportedPalette ? '0.1.13' : '0.1.39', source: 'site_styles_normalized_saved_palette',
      colors: [{ slug: 'brand', hex: '#AABBCC', css_property: '--site-color-brand' }] };
    else if (out.ability === 'mrn-mainwp/list-content-records-v1') out.result = { site_id: site.id, site_url: site.url, success: true,
      page: args.page, per_page: args.per_page, total: 1, total_pages: 1, items: [{ post_id: 7, post_type: args.post_type,
        post_title: 'Home', post_name: 'home', post_status: 'publish', modified_gmt: '2026-11-01 12:00:00' }] };
    else if (out.ability === 'mrn-mainwp/read-content-record-v1') {
      out.result = structuredClone(snapshots);
      out.result.snapshot.post_type = args.post_type;
      if (wrongRecord) out.result.snapshot.post_id++;
      out.result.snapshot_sha256 = delegationDigest(out.result.snapshot);
    } else if (out.ability === 'mrn-mainwp/inspect-code-file-v1') {
      assert.equal(args.include_content, false);
      const bytes = Buffer.from('source-bytes-must-not-leak');
      out.result = { success: true, exists: true, bytes: oversize ? 32769 : bytes.length, sha256: digest(bytes), content_base64: bytes.toString('base64') };
      if (wrongPerson) out.actor = { oauth_subject: people.b.subject, google_sub: people.b.googleSubject, email: people.b.verifiedEmail };
      if (denyDuringChecksum) f.state.revoked.add(out.actor.google_sub);
    } else out.result = { site_id: site.id, site_url: site.url, items: [] };
  };
  const connect = async person => new DelegatedMainwpClient(f.client, person, f.signer, { readOnly: true });
  const verifyStaff = async person => { local.registry.member(person); return (await connect(person)).verifyStaff(); };
  const service = new Operations({ ...local.service, connect, verifyStaff, writesEnabled: false, readOnlySurface: true,
    publicProbe: async (url, authorize, options) => {
      authorize(); assert.ok(url.startsWith(site.url));
      return responseEvidence(url, 200, Buffer.from('<style id="mrn-site-colors-vars">:root{--site-color-brand:#DDEEFF;}</style>'), {}, options);
    }, content: { read() { assert.fail('No raw REST fallback'); } } });
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const issuer = 'https://oauth.example.invalid/', keySet = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
  const reservation = createServer(); await new Promise(done => reservation.listen(0, '127.0.0.1', done));
  const port = reservation.address().port; await new Promise(done => reservation.close(done));
  const url = `http://127.0.0.1:${port}/mcp`, audience = url;
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const authenticate = createAuthenticator({ issuer, audience, verifiedEmailClaims: true, googleWorkspace: { connectionId: 'con_MRNGoogle' } }, keySet, verifyStaff);
  assert.throws(() => createHttpServer({ service, authenticate, publicUrl: url, issuer, managementWorker: {} }), { code: 'AUTH_CONFIG' });
  const server = createHttpServer({ service, authenticate, publicUrl: url, issuer });
  await new Promise(done => server.listen(port, '127.0.0.1', done)); t.after(() => new Promise(done => server.close(done)));
  const token = (person, changes = {}, exp = '5m') => new SignJWT({ scope: 'mrn:operations',
    [`${audience}/email`]: person.verifiedEmail, [`${audience}/email_verified`]: true,
    [`${audience}/google_sub`]: person.googleSubject, [`${audience}/identity_provider`]: 'google-oauth2', [`${audience}/google_connection`]: person.googleConnection,
    ...changes }).setProtectedHeader({ alg: 'ES256' }).setIssuer(issuer).setAudience(audience).setSubject(person.subject).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  const a = await token(people.a), b = await token(people.b);
  const wire = async (method, params, bearer) => {
    const request = await fetch(url, { method: 'POST', headers: { ...headers, ...(bearer ? { authorization: 'Bearer ' + bearer } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return { code: request.status, body: await request.json() };
  };
  const call = async (name, args, bearer = a) => (await wire('tools/call', { name, arguments: args }, bearer)).body.result;
  const metadata = await fetch(new URL('/.well-known/oauth-protected-resource/mcp', url));
  assert.deepEqual((await metadata.json()).scopes_supported, ['mrn:operations']);
  const args = { website: 'example' }, checksum = { ...args, path: 'wp-content/themes/example/style.css' };
  const view = value => { assert.ok(!value.isError, value.content[0].text); return JSON.parse(value.content[0].text); };
  const surface = (await wire('tools/list', {}, a)).body.result.tools;
  assert.deepEqual(surface.map(x => x.name).sort(), ['get_operation', 'inspect_website', 'inspect_website_code', 'list_websites',
    'read_website_content', 'read_website_details', 'search_website_content', 'website_history'].sort());
  service.readOnlyCodeInspection = false;
  try {
    const reduced = (await wire('tools/list', {}, a)).body.result.tools;
    assert.deepEqual(reduced, surface.filter(tool => tool.name !== 'inspect_website_code'));
    assert.ok((await call('inspect_website_code', checksum)).isError);
    await assert.rejects(service.inspectCode(people.a, checksum), { code: 'CAPABILITY_DENIED' });
    const workflowGuide = (await wire('resources/read', { uri: 'mrn-operations://guide' }, a)).body.result;
    assert.doesNotMatch(workflowGuide.contents[0].text, /checksum/i);
  } finally {
    service.readOnlyCodeInspection = true;
  }
  assert.ok(surface.every(x => x.securitySchemes[0].scopes.join() === 'mrn:operations' && x.inputSchema.additionalProperties === false));
  assert.ok((await call('prepare_code_edit', checksum, await token(people.a, { scope: 'mrn:operations mrn:operations:write' }))).isError);
  assert.ok((await call('inspect_website_code', { ...checksum, includeContent: true })).isError);
  assert.ok((await call('inspect_website_code', { ...checksum, path: 'wp-content/themes/example/../private.css' })).isError);
  assert.ok((await call('inspect_website_code', { ...checksum, path: 'wp-content/themes/example/package.json' })).isError);
  const inventory = view(await call('read_website_details', { ...args, section: 'updates' }));
  const inspection = view(await call('inspect_website', args));
  assert.equal(inventory.site.syncedAt, '2026-11-01T12:00:00.000Z');
  assert.equal(inventory.inventorySource, 'dashboard_cache');
  assert.equal(inventory.data.updates[0].name, 'Fixture plugin');
  const runtime = view(await call('read_website_details', { ...args, section: 'stack_runtime' }));
  assert.equal(runtime.data.components[0].version, '0.1.39');
  assert.doesNotMatch(JSON.stringify(runtime), /must-not-return/);
  const palette = view(await call('read_website_details', { ...args, section: 'brand_palette' }));
  assert.equal(palette.data.colors[0].storedHex, '#AABBCC');
  assert.equal(palette.data.frontend.declaredHex, '#DDEEFF');
  assert.equal(palette.data.frontend.status, 'mismatch');
  assert.equal(palette.data.frontend.computedHex, null);
  wrongPaletteSite = true; assert.ok((await call('read_website_details', { ...args, section: 'brand_palette' })).isError); wrongPaletteSite = false;
  unsupportedPalette = true;
  const unsupported = await call('read_website_details', { ...args, section: 'brand_palette' });
  assert.equal(unsupported.isError, true);
  assert.match(unsupported.content[0].text, /PALETTE_SCHEMA/);
  // A version mismatch remains a strict palette refusal. It grants no partial
  // palette and must not poison independent authenticated content/inventory.
  assert.deepEqual(view(await call('read_website_details', { ...args, section: 'updates' })).data.updates, inventory.data.updates);
  assert.equal(view(await call('search_website_content', { ...args, kind: 'pages' })).items[0].type, 'page');
  assert.deepEqual(view(await call('read_website_content', { ...args, kind: 'pages', recordId: 7 })).acf.values, snapshots.snapshot.acf_values);
  assert.equal((await wire('tools/call', { name: 'search_website_content', arguments: { ...args, kind: 'pages' } })).code, 401);
  unsupportedPalette = false;
  assert.deepEqual(inventory.data.updates, inspection.evidence.find(x => x.source === 'mainwp:updates').updates);
  assert.equal(view(await call('get_operation', { operationId: inspection.id })).id, inspection.id);
  const hidden = local.store.create('operation', people.a, local.registry.resolve(people.a, 'example'), { workflow: 'code', plan: { content: 'retained-private-source' } });
  assert.equal((await call('get_operation', { operationId: hidden.id })).isError, true);
  assert.deepEqual(view(await call('website_history', args)).map(x => x.id), [inspection.id]);
  assert.ok(view(await call('list_websites', {})).some(w => w.websiteId === 'example' && w.url === site.url));
  for (const kind of ['pages', 'posts']) {
    assert.equal(view(await call('search_website_content', { ...args, kind })).items[0].type, kind.slice(0, -1));
    const result = view(await call('read_website_content', { ...args, kind, recordId: 7 }));
    assert.deepEqual(result.acf.definitions, snapshots.snapshot.acf_definitions);
    assert.deepEqual(result.acf.values.field_rows, snapshots.snapshot.acf_values.field_rows);
    assert.equal(result.acf.values.field_rows[0].acf_fc_layout, 'body_text');
  }
  const [first, second] = (await Promise.all([call('inspect_website_code', checksum, a), call('inspect_website_code', checksum, b)])).map(view);
  assert.ok(first.sha256 && first.content === null && second.content === null);
  assert.notEqual(first.auditReceipt, second.auditReceipt);
  const audit = new DatabaseSync(join(local.root, 'state/operations.sqlite'), { readOnly: true }); t.after(() => audit.close());
  for (const [result, who] of [[first, people.a], [second, people.b]]) {
    const row = audit.prepare('SELECT * FROM audit WHERE seq=?').get(Number(result.auditReceipt.split(':')[1]));
    assert.equal(row.subject, who.subject); assert.equal(JSON.parse(row.identity).googleSubject, who.googleSubject);
    assert.equal(row.target, site.url); assert.equal(row.event, 'readonly:inspect_website_code'); assert.equal(row.outcome, 'returned');
    assert.ok(!JSON.stringify(row).includes('source-bytes-must-not-leak'));
    const ids = JSON.parse(row.identity).providerReadIds;
    assert.ok(ids.length >= 2);
    assert.ok(ids.every(id => f.state.receipts.get(id)?.person.google_sub === who.googleSubject));
    assert.ok(ids.some(id => f.state.receipts.get(id)?.ability === 'mrn-mainwp/inspect-code-file-v1'));
  }
  assert.equal((await wire('tools/list', {}, null)).code, 401);
  assert.equal((await wire('tools/list', {}, await token(people.a, {}, '-2m'))).code, 401);
  assert.equal((await wire('tools/list', {}, await token(people.a, { [`${audience}/google_connection`]: 'con_other' }))).code, 401);
  assert.equal((await wire('tools/list', {}, await token(people.a, { gty: 'client-credentials' }))).code, 401);
  wrongRecord = true; assert.equal((await call('read_website_content', { ...args, kind: 'pages', recordId: 7 })).isError, true); wrongRecord = false;
  wrongPerson = true; assert.equal((await call('inspect_website_code', checksum)).isError, true); wrongPerson = false;
  oversize = true; assert.equal((await call('inspect_website_code', checksum)).isError, true); oversize = false;
  dropContent = true; assert.match((await call('read_website_content', { ...args, kind: 'pages', recordId: 7 })).content[0].text, /CONTENT_UNAVAILABLE/);
  denyDuringChecksum = true; const revoked = await call('inspect_website_code', checksum); assert.equal(revoked.isError, true); assert.ok(!revoked._meta?.['mrn/auditReceipt']);
  assert.ok(f.state.calls.every(n => ![delegationTools.sync, delegationTools.run].includes(n)));
  assert.equal(audit.prepare("SELECT count(*) AS n FROM audit WHERE event='readonly:inspect_website_code'").get().n, 2);
});

test('typed ACF writes retain per-person signed confirmation and closed management arguments', async () => {
  const f = fixture(), client = f.delegated('123');
  const input = { site_id: 73, site_url: 'https://fixture.example.invalid', post_type: 'page', post_id: 7,
    expected_snapshot_sha256: 'a'.repeat(64), idempotency_key: randomUUID(), reason: 'Unit fixture scalar',
    acf_patches: [{ path: ['field_copy'], value: 'Exact replacement' }] };
  await client.callTool({ name: 'mrn_mainwp__preview_content_edit_v1', arguments: input });
  assert.equal(f.state.dispatched[0].ability, 'mrn-mainwp/preview-content-edit-v1');
  assert.deepEqual(f.state.dispatched[0].args, input); assert.equal(f.state.dispatched[0].person.google_sub, '123');
  assert.equal(f.state.calls.filter(n => n === delegationTools.run).length, 2);
  await assert.rejects(() => client.callTool({ name: 'mrn_mainwp__preview_content_edit_v1', arguments: { ...input, post_id: 0 } }), { code: 'EDITORIAL_FIXTURE_ONLY' });
  await assert.rejects(() => client.callTool({ name: 'mrn_mainwp__preview_content_edit_v1', arguments: { ...input, actor: 'someone-else' } }));
  await assert.rejects(() => client.callTool({ name: 'mrn_mainwp__execute_content_edit_v2', arguments: {} }), { code: 'CAPABILITY_DENIED' });
  assert.equal(f.state.dispatched.length, 1);
});

test('only a new draft on the exact disposable child can use the delegated zero-ID preview', async () => {
  const f = fixture(), client = f.delegated('123');
  const args = { site_id: 73, site_url: 'https://child.fixture.example.invalid', post_type: 'page', post_id: 0,
    expected_snapshot_sha256: 'a'.repeat(64), idempotency_key: randomUUID(), reason: 'Unit fixture draft',
    changes: { post_title: 'Fixture draft', post_name: 'fixture-draft', post_status: 'draft' } };
  const call = arguments_ => client.callTool({ name: 'mrn_mainwp__preview_content_edit_v1', arguments: arguments_ });
  await assert.rejects(() => call({ ...args, changes: { ...args.changes, post_status: 'publish' } }), { code: 'CAPABILITY_UNAVAILABLE' });
  await assert.rejects(() => call({ ...args, acf_patches: [{ path: ['field_copy'], value: 'Blocked' }] }), { code: 'CAPABILITY_UNAVAILABLE' });
  await assert.rejects(() => call({ ...args, site_url: 'https://deployment-test.mrndev.io' }), { code: 'EDITORIAL_FIXTURE_ONLY' });
  assert.equal(f.state.calls.length, 0);
  await call(args);
  assert.deepEqual(f.state.dispatched, [{ person: { oauth_subject: f.actor('123').subject, google_sub: '123',
    email: f.actor('123').verifiedEmail }, ability: 'mrn-mainwp/preview-content-edit-v1', args }]);
  assert.equal(f.state.calls.filter(n => n === delegationTools.run).length, 2);
});

function queueFixture(t) {
  const f = fixture(), store = new Store(':memory:'); t.after(() => store.close());
  const vectors = JSON.parse(readFileSync(new URL('./fixtures/content-qualification-contract.json', import.meta.url)));
  const request = vectors.cases.find(c => c.definition === 'request_input').value;
  const { registry, registryData, policy } = accessRegistry(request.site_url);
  const ledger = new ContentAccessLedger(store, { connectionId: 'con_MRNGoogle', registry });
  const job = { ...vectors.cases.find(c => c.definition === 'job_output').value, expires_at: Math.floor(Date.now() / 1000) + 300,
    recipe_catalog_sha256: 'c'.repeat(64), recipe_sha256: null };
  const expected = { authorization_policy_sha256: job.authorization_policy_sha256, recipe_catalog_sha256: job.recipe_catalog_sha256, recipe_sha256: 'd'.repeat(64) };
  f.state.corrupt = result => { result.result = job; };
  const list = f.client.listTools;
  f.client.listTools = async () => ({ tools: [...(await list()).tools, { name: qualificationQueueTool, annotations: { readOnlyHint: false, destructiveHint: false } }] });
  return { ...f, store, ledger, registry, registryData, policy, request, job, expected, queue: f.delegated('123') };
}

function managementQueueFixture(t) {
  const f = fixture(), store = new Store(':memory:'); t.after(() => store.close());
  const actor = f.actor('123'), values = managementAccessFixture(actor, Date.now());
  values.context.binding.authorization_policy_sha256 = 'c'.repeat(64);
  values.context.binding_sha256 = delegationDigest(values.context.binding);
  values.expected.pins.authorization_policy_sha256 = 'c'.repeat(64);
  values.expected.delegationPolicySha256 = 'b'.repeat(64);
  const { registry, registryData, policy } = accessRegistry(values.request.site_url);
  const ledger = new ManagementAccessLedger(store, { connectionId: 'con_MRNGoogle', registry });
  f.state.corrupt = result => { result.result = values.context; };
  return { ...f, ...values, store, registry, registryData, policy, ledger, queue: new DelegatedMainwpClient(f.client, actor, f.signer) };
}

test('private management preview and migration retain human delegation and malformed writes never dispatch', async t => {
  const f = managementQueueFixture(t);
  f.state.corrupt = result => { result.result = result.ability === 'mrn-mainwp/preview-content-edit-v1'
    ? f.expected.evidence.review : f.expected.evidence.migration; };
  assert.deepEqual(await f.queue.previewManagementEdit(f.expected.request), f.expected.evidence.review);
  const migrationInput = { site_id: f.request.site_id, site_url: f.request.site_url, operation_id: f.request.operation_id };
  assert.deepEqual(await f.queue.readManagementMigration(migrationInput), f.expected.evidence.migration);
  assert.deepEqual(f.state.dispatched.map(row => row.ability), ['mrn-mainwp/preview-content-edit-v1', 'mrn-mainwp/get-content-edit-migration-v1']);
  assert.ok(f.state.dispatched.every(row => row.person.google_sub === '123'));
  for (const name of ['preview_content_edit', 'approve_content_edit', 'execute_content_edit'])
    await assert.rejects(() => f.queue.callTool({ name: `mrn_mainwp__${name}_v1`, arguments: {} }), { name: 'ZodError' });
  assert.equal(f.state.dispatched.length, 2);
  const readOnly = new DelegatedMainwpClient(f.client, { ...f.queue.actor, scopes: ['mrn:operations'] }, f.signer);
  await assert.rejects(() => readOnly.previewManagementEdit(f.expected.request), { code: 'INSUFFICIENT_SCOPE' });
  await assert.rejects(() => f.queue.previewManagementEdit({ ...f.expected.request, post_id: 0 }), { code: 'CAPABILITY_UNAVAILABLE' });
});

test('private management preview refuses changed target or migration identity without retry', async t => {
  const f = managementQueueFixture(t);
  f.state.corrupt = result => { result.result = { ...f.expected.evidence.review, site_id: f.request.site_id + 1 }; };
  await assert.rejects(() => f.queue.previewManagementEdit(f.expected.request), { code: 'CONTENT_MANAGEMENT_MISMATCH' });
  f.state.corrupt = result => { result.result = { ...f.expected.evidence.migration, operation_id: randomUUID() }; };
  await assert.rejects(() => f.queue.readManagementMigration({ site_id: f.request.site_id, site_url: f.request.site_url, operation_id: f.request.operation_id }), { code: 'CONTENT_MANAGEMENT_MISMATCH' });
  assert.equal(f.state.dispatched.length, 2);
});

test('management queue uses the existing confirmed run with original identity and immutable admitted context', async t => {
  const f = managementQueueFixture(t);
  const result = await f.queue.queueManagementQualification(f.request, { ledger: f.ledger, admit: async () => f.expected });
  assert.deepEqual(result, f.context);
  assert.deepEqual(f.state.calls, [delegationTools.challenge, delegationTools.run, delegationTools.run]);
  assert.equal(f.state.dispatched.length, 1);
  assert.equal(f.state.dispatched[0].ability, 'mrn-mainwp/request-content-edit-qualification-v1');
  assert.equal(f.state.dispatched[0].person.google_sub, '123');
  const mapping = JSON.parse(f.store.db.prepare('SELECT body FROM management_access_jobs').get().body);
  assert.equal(mapping.context.binding_sha256, f.context.binding_sha256);
  assert.equal(mapping.pins.authorization_policy_sha256, 'c'.repeat(64));
  assert.notEqual(mapping.pins.authorization_policy_sha256, f.expected.delegationPolicySha256);
  assert.equal(mapping.actor.subject, f.queue.actor.subject);
  await assert.rejects(() => f.queue.callTool({ name: 'mrn_mainwp__request_content_edit_qualification_v1', arguments: f.request }), { code: 'CAPABILITY_DENIED' });
});

test('management qualification refuses unavailable worker, caller identity and changed policy before queue dispatch', async t => {
  const f = managementQueueFixture(t);
  await assert.rejects(() => f.queue.queueManagementQualification(f.request), { code: 'QUALIFICATION_WORKER_UNAVAILABLE' });
  await assert.rejects(() => f.queue.queueManagementQualification({ ...f.request, email: 'staff@mrnwebdesigns.com' }, { ledger: f.ledger, admit: async () => f.expected }));
  await assert.rejects(() => f.queue.queueManagementQualification(f.request, { ledger: f.ledger, admit: async () => ({}) }), { code: 'ACCESS_MAPPING' });
  assert.equal(f.state.calls.length, 0);
  for (const delegationPolicySha256 of [undefined, null, '', 'invalid']) {
    await assert.rejects(() => f.queue.queueManagementQualification(f.request,
      { ledger: f.ledger, admit: async () => ({ ...f.expected, delegationPolicySha256 }) }), { code: 'ACCESS_MAPPING' });
  }
  assert.equal(f.state.calls.length, 0);
  for (const delegationPolicySha256 of ['e'.repeat(64), f.expected.pins.authorization_policy_sha256]) {
    await assert.rejects(() => f.queue.queueManagementQualification(f.request,
      { ledger: f.ledger, admit: async () => ({ ...f.expected, delegationPolicySha256 }) }), { code: 'DELEGATION_MISMATCH' });
  }
  assert.deepEqual(f.state.calls, [delegationTools.challenge, delegationTools.challenge]);
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM management_access_jobs').get().n, 0);
});

test('valid team delegation cannot substitute for independent content authorization admission', async t => {
  const f = managementQueueFixture(t), expected = structuredClone(f.expected);
  expected.pins.authorization_policy_sha256 = expected.delegationPolicySha256;
  await assert.rejects(() => f.queue.queueManagementQualification(f.request,
    { ledger: f.ledger, admit: async () => expected }), { code: 'ACCESS_MAPPING' });
  assert.equal(f.state.dispatched.length, 1);
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM management_access_jobs').get().n, 0);
});

test('management queue cannot retain an altered actor, source, preview or environment from an uncertain result', async t => {
  for (const failure of ['actor', 'source', 'preview', 'permission', 'environment', 'uncertain', 'storage']) {
    const f = managementQueueFixture(t);
    f.state.corrupt = result => {
      result.result = structuredClone(f.context);
      if (failure === 'actor') result.actor.google_sub = '999';
      if (failure === 'source') result.result.binding.provider_source_sha = 'e'.repeat(40);
      if (failure === 'preview') result.result.binding.candidate_sha256 = 'e'.repeat(64);
      result.result.binding_sha256 = delegationDigest(result.result.binding);
      if (failure === 'permission') f.policy.emailDomains[0].portfolio.actions = ['read'];
      if (failure === 'environment') f.registryData.websites[0].environments[0].name = 'staging';
      if (failure === 'uncertain') throw new Error('response lost');
      if (failure === 'storage') f.store.db.exec("CREATE TRIGGER reject_management_map BEFORE INSERT ON management_access_jobs BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END");
    };
    await assert.rejects(() => f.queue.queueManagementQualification(f.request, { ledger: f.ledger, admit: async () => f.expected }));
    assert.equal(f.state.dispatched.length, 1); // No automatic retry or fallback.
    assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM management_access_jobs').get().n, 0);
  }
});

test('private qualification queue binds the verified requester only after service worker admission and exact response', async t => {
  const f = queueFixture(t); let admission = 0;
  const output = await f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async (actor, request) => {
    admission++; assert.equal(actor.googleSubject, '123'); assert.deepEqual(request, f.request); return f.expected;
  } });
  assert.deepEqual(output, f.job); assert.equal(admission, 1);
  assert.deepEqual(f.state.calls, [delegationTools.challenge, qualificationQueueTool]);
  const mapping = JSON.parse(f.store.db.prepare('SELECT body FROM content_access_jobs').get().body);
  assert.equal(mapping.actor.subject, 'google-oauth2|123'); assert.equal(mapping.actor.verifiedEmail, 'staff123@mrnwebdesigns.com');
  assert.equal(f.store.db.prepare('SELECT event FROM content_access_audit').get().event, 'queue-mapped');
  await assert.rejects(() => f.queue.callTool({ name: qualificationQueueTool, arguments: f.request }), { code: 'CAPABILITY_DENIED' });
});

test('missing worker, changed actor, revoked requester or bad pins leave no usable qualification map', async t => {
  const f = queueFixture(t);
  await assert.rejects(() => f.queue.queueQualification(f.request), { code: 'QUALIFICATION_WORKER_UNAVAILABLE' });
  await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => { throw new Error('worker unavailable'); } }));
  assert.equal(f.state.calls.length, 0);
  f.state.corrupt = result => { result.result = f.job; result.actor.email = 'other@mrnwebdesigns.com'; };
  await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => f.expected }), { code: 'DELEGATION_MISMATCH' });
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM content_access_jobs').get().n, 0);
  f.state.corrupt = result => { result.result = f.job; };
  await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => ({ ...f.expected, recipe_catalog_sha256: 'e'.repeat(64) }) }), { code: 'ACCESS_MAPPING' });
  f.state.revoked.add('123');
  await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => f.expected }));
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM content_access_jobs').get().n, 0);
});

test('local content permission and the same environment are rechecked across asynchronous queue admission', async t => {
  for (const phase of ['before', 'admission', 'response']) {
    const f = queueFixture(t);
    const deny = () => { f.policy.emailDomains[0].portfolio.actions = ['read']; };
    if (phase === 'before') deny();
    if (phase === 'response') f.state.corrupt = result => { result.result = f.job; deny(); };
    await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => {
      if (phase === 'admission') deny(); return f.expected;
    } }));
    if (phase !== 'response') assert.equal(f.state.calls.length, 0);
    assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM content_access_jobs').get().n, 0);
  }
  const f = queueFixture(t);
  await assert.rejects(() => f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => {
    f.registryData.websites[0].environments[0].name = 'staging'; return f.expected;
  } }));
  assert.equal(f.state.calls.length, 0);
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM content_access_jobs').get().n, 0);
});

test('a fresh queue may bind a newly configured authorized environment', async t => {
  const f = queueFixture(t); f.registryData.websites[0].environments[0].name = 'staging';
  assert.deepEqual(await f.queue.queueQualification(f.request, { ledger: f.ledger, admit: async () => f.expected }), f.job);
  const mapping = JSON.parse(f.store.db.prepare('SELECT body FROM content_access_jobs').get().body);
  assert.equal(mapping.site.environment, 'staging'); assert.equal(mapping.site.url, f.request.site_url);
});

test('shared backend connection keeps parallel people isolated with no caller-supplied identity', async () => {
  const f = fixture(); const alice = f.delegated('123'), bob = f.delegated('456');
  await Promise.all([alice.verifyStaff(), bob.verifyStaff()]);
  await Promise.all([alice.callTool({ name: 'get_site_v1', arguments: { site_id_or_domain: 'https://example.test' } }), bob.callTool({ name: 'get_site_v1', arguments: { site_id_or_domain: 'https://another.test' } })]);
  assert.deepEqual(f.state.dispatched.map(d => d.person.google_sub).sort(), ['123', '456']);
  assert.equal(f.state.consumed.size, 4);
  assert.ok(f.state.calls.every(n => Object.values(delegationTools).includes(n)));
  f.state.revoked.add('123');
  await assert.rejects(() => f.delegated('123').verifyStaff(), /Membership revoked/);
  assert.equal((await f.delegated('456').verifyStaff()).google_sub, '456');
  assert.equal(f.state.consumed.size, 6, 'New adapters on one connection perform new signed membership reads');
  await assert.rejects(() => alice.callTool({ name: 'get_site_v1', arguments: { site_id_or_domain: 'https://example.test' } }));
  assert.equal(f.state.dispatched.length, 2);
  await bob.callTool({ name: 'get_site_v1', arguments: { site_id_or_domain: 'https://another.test' } });
  assert.equal(f.state.dispatched.length, 3);
});

test('verified audit correlation is private, single-use and bound to this actor, call and reply', async () => {
  const f = fixture(), alice = f.delegated('123'), bob = f.delegated('456');
  const request = { name: toolNames.site, arguments: { site_id_or_domain: 'https://example.test' } };
  const [first, second] = await Promise.all([alice.callTool(request), alice.callTool(request)]);
  const read = result => alice.takeProviderRequestId(alice.actor, request.name, result);
  assert.throws(() => read(structuredClone(first)), { code: 'DELEGATION_MISMATCH' });
  assert.throws(() => bob.takeProviderRequestId(bob.actor, request.name, first), { code: 'DELEGATION_MISMATCH' });
  const secondId = read(second), firstId = read(first);
  assert.deepEqual(new Set([firstId, secondId]), new Set(f.state.receipts.keys()));
  assert.ok(!JSON.stringify(first).includes(firstId));
  assert.throws(() => read(first), { code: 'DELEGATION_MISMATCH' });
  for (const [actor, tool] of [[bob.actor, request.name], [alice.actor, toolNames.editPreview]]) {
    const result = await alice.callTool(request);
    assert.throws(() => alice.takeProviderRequestId(actor, tool, result), { code: 'DELEGATION_MISMATCH' });
    assert.throws(() => read(result), { code: 'DELEGATION_MISMATCH' });
  }
});

test('mismatched delegation responses fail and never retry or fall back', async () => {
  for (const corrupt of [r => { r.actor.google_sub = 'another'; }, r => { r.ability = 'mainwp/other-v1'; }, r => { r.policy_sha256 = 'c'.repeat(64); }, r => { r.request_id = '00000000-0000-4000-8000-000000000000'; }]) {
    const f = fixture(); f.state.corrupt = corrupt;
    await assert.rejects(() => f.delegated('123').callTool({ name: 'get_site_v1', arguments: {} }), { code: 'DELEGATION_MISMATCH' });
    assert.equal(f.state.calls.length, 2); assert.equal(f.state.dispatched.length, 1);
  }
  const f = fixture(); f.client.listTools = async () => ({ tools: [] });
  await assert.rejects(() => f.delegated('123').verifyStaff(), { code: 'DELEGATION_UNAVAILABLE' });
  assert.equal(f.state.calls.length, 0);
});

test('write confirmation reuses its exact envelope; reads and single-site sync do not request write approval', async () => {
  const f = fixture(); const client = f.delegated('123');
  await client.callTool({ name: 'mrn_mainwp__start_database_backup_v1', arguments: { site_id: 85 } });
  assert.deepEqual(f.state.calls, [delegationTools.challenge, delegationTools.run, delegationTools.run]);
  assert.equal(f.state.consumed.size, 1); assert.equal(f.state.dispatched.length, 1);
  await client.callTool({ name: 'sync_sites_v1', arguments: { site_ids: [85] } });
  assert.equal(f.state.calls.at(-1), delegationTools.sync);
  await assert.rejects(() => client.callTool({ name: 'sync_sites_v1', arguments: { site_ids: [] } }), { code: 'TARGET_MISMATCH' });
  await assert.rejects(() => client.callTool({ name: 'mrn_mainwp__configure_code_policy_v1', arguments: {} }), { code: 'CAPABILITY_DENIED' });
});

test('read-only bearer cannot obtain a delegated write challenge or start a backup', async () => {
  const f = fixture();
  const client = new DelegatedMainwpClient(f.client, { ...f.actor('123'), scopes: ['mrn:operations'] }, f.signer);
  for (const name of ['start_database_backup', 'prepare_code_change', 'approve_code_change', 'execute_code_change',
    'prepare_content_change', 'approve_content_change', 'execute_content_change', 'prepare_content_rollback', 'update_stack_plugin']) {
    await assert.rejects(() => client.callTool({ name: `mrn_mainwp__${name}_v1`, arguments: {} }), { code: 'INSUFFICIENT_SCOPE' });
  }
  assert.equal(f.state.calls.length, 0);
  await client.callTool({ name: 'get_site_v1', arguments: { site_id_or_domain: 'https://example.test' } });
  await client.callTool({ name: 'sync_sites_v1', arguments: { site_ids: [85] } });
  assert.deepEqual(f.state.dispatched.map(d => d.ability), ['mainwp/get-site-v1', 'mainwp/sync-sites-v1']);
});

test('only the exact qualified v2 policy read uses the signed read wrapper with its target bound', async () => {
  const f = fixture(); const client = new DelegatedMainwpClient(f.client, { ...f.actor('123'), scopes: ['mrn:operations'] }, f.signer);
  const args = { site_id: 85, site_url: 'https://example.test', target: { kind: 'post', post_type: 'page', post_id: 42, field: 'post_content' } };
  await client.callTool({ name: 'mrn_mainwp__get_content_policy_v2', arguments: args });
  assert.deepEqual(f.state.calls, [delegationTools.challenge, delegationTools.read]);
  assert.equal(f.state.dispatched[0].ability, 'mrn-mainwp/get-content-policy-v2'); assert.deepEqual(f.state.dispatched[0].args, args);
  for (const name of ['mrn_mainwp__get_content_policy_v3', 'mrn_mainwp__configure_content_policy_v2', 'mrn_mainwp__register_content_profile_v1']) {
    await assert.rejects(() => client.callTool({ name, arguments: args }), { code: 'CAPABILITY_DENIED' });
  }
  assert.equal(f.state.calls.length, 2);
});

test('unsafe GET metadata or missing confirmation boundary blocks before sending an identity assertion', async () => {
  for (const name of Object.values(delegationTools)) {
    const f = fixture();
    f.client.listTools = async () => ({ tools: Object.values(delegationTools).map(n => ({ name: n, annotations: { readOnlyHint: n === name, destructiveHint: n === delegationTools.run } })) });
    await assert.rejects(() => f.delegated('123').callTool({ name: 'get_site_v1', arguments: {} }), { code: 'DELEGATION_TRANSPORT' });
    assert.equal(f.state.calls.length, 0);
  }
});

test('portfolio updates and existing batch status use signed read delegation only', async () => {
  const f = fixture(), client = f.delegated('123');
  await client.callTool({ name: 'list_updates_v1', arguments: { page: 1, per_page: 100, types: ['plugins'] } });
  await client.callTool({ name: 'get_batch_job_status_v1', arguments: { job_id: 'sync_fixture-123' } });
  assert.deepEqual(f.state.calls, [delegationTools.challenge, delegationTools.read, delegationTools.challenge, delegationTools.read]);
  assert.deepEqual(f.state.dispatched.map(d => d.ability), ['mainwp/list-updates-v1', 'mainwp/get-batch-job-status-v1']);
  assert.ok(f.state.dispatched.every(d => d.person.google_sub === '123'));
});

async function workspaceFixture(t, resource) {
  const f = fixture(), local = setup({ approvedTeam: true }); t.after(local.close);
  const file = join(local.root, 'service.json'), policyPath = join(local.root, 'staff.json');
  const service = JSON.parse(readFileSync(new URL('../config/service.example.json', import.meta.url)));
  if (resource) service.publicUrl = resource;
  const issuer = 'https://oauth.example.invalid/', audience = service.publicUrl;
  Object.assign(service, { readOnlySurface: true, readOnlyCodeInspection: false, policyPath,
    delegation: { keyId: 'fixture', privateKeyPath: '/unread' }, auth: { issuer, audience, jwksUrl: issuer + 'jwks',
      verifiedEmailClaims: true, googleWorkspace: { connectionId: 'con_MRNGoogle', admitActiveStaff: 'mrnwebdesigns.com' } } });
  const policy = (members = [], emailDomains = []) => writeFileSync(policyPath, JSON.stringify({ version: 1, members, emailDomains }));
  policy(); writeFileSync(file, JSON.stringify(service));
  const { registry, config } = loadConfig(file);
  const connect = async actor => new DelegatedMainwpClient(f.client, actor, f.signer, { readOnly: true });
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
  const auth = createAuthenticator(config.auth, keys, actor => registry.verifyStaff(actor, connect));
  const token = async (id = '123', claims = {}, expiry = '5m') => 'Bearer ' + await new SignJWT({
    scope: 'mrn:operations', [audience + '/email']: 'staff' + id + '@mrnwebdesigns.com',
    [audience + '/email_verified']: true, [audience + '/google_sub']: id,
    [audience + '/identity_provider']: 'google-oauth2', [audience + '/google_connection']: 'con_MRNGoogle',
    ...claims }).setIssuer(issuer).setAudience(audience).setSubject('google-oauth2|' + id)
    .setIssuedAt().setExpirationTime(expiry).setProtectedHeader({ alg: 'ES256' }).sign(privateKey);
  function editorConfig(content) {
    content.approval = { repository: 'mrnwebdesigns/MRN', repositoryId: 1202407760,
      workflowPath: '.github/workflows/content-qa-approval.yml', workflowSha256: 'a'.repeat(64),
      environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900 };
    service.contentEdits = { policyPath: join(local.root, 'qa.json') };
    service.github = { appId: '1', installationId: 1, privateKeyPath: '/unread-qa',
      repositories: { [content.repository]: 1, [content.approval.repository]: content.approval.repositoryId } };
    delete service.qa;
    service.registryPath = join(local.root, 'sites.json');
    writeFileSync(service.registryPath, JSON.stringify(local.registryData));
    Object.assign(service, { readOnlySurface: false, editorialSurface: true });
    writeFileSync(service.contentEdits.policyPath, JSON.stringify(content));
    writeFileSync(file, JSON.stringify(service));
    return loadConfig(file);
  }
  return { f, local, token, editorConfig, file, config, audience, keys, registry, auth, policy, connect };
}

test('active Workspace admission composes OAuth, signed delegated checks and local revocation per request', async t => {
  const { f, token, editorConfig, file, config, audience, keys, registry, auth, policy, connect } = await workspaceFixture(t);
  const first = await token(), second = await token('456');
  const [a, b] = await Promise.all([auth(first), auth(second)]);
  for (const actor of [a, b]) {
    assert.equal(registry.member(actor).subject, actor.subject);
    assert.deepEqual(registry.member(actor).portfolio.actions, ['read']);
    for (const action of ['content', 'repair', 'code', 'deploy_development'])
      assert.throws(() => registry.authorize(actor, { websiteId: 'fixture', sources: ['mainwp'] }, action), { code: 'FORBIDDEN' });
    assert.throws(() => registry.member({ ...actor }), { code: 'AUTH_REQUIRED' });
  }
  assert.equal(f.state.consumed.size, 2);
  assert.notEqual(await auth(first), a);
  assert.equal(f.state.consumed.size, 3);
  assert.throws(() => loadConfig(file).registry.member(a), { code: 'AUTH_REQUIRED' });
  const noLookup = await createAuthenticator(config.auth, keys, async () => true)(first);
  assert.throws(() => registry.member(noLookup), { code: 'AUTH_REQUIRED' });
  const fake = await (await connect(a)).verifyStaff();
  for (const receipt of [{ ...fake }, fake])
    await assert.rejects(registry.verifyStaff(noLookup, async () => ({ async verifyStaff() { return receipt; }, async close() {} })), { code: 'AUTH_REQUIRED' });
  const calls = f.state.calls.length;
  for (const changed of [
    { [audience + '/google_connection']: 'con_Other' }, { [audience + '/identity_provider']: 'auth0' },
    { [audience + '/google_sub']: b.googleSubject }, { [audience + '/email_verified']: false },
    { [audience + '/email_verified']: 'true' }, { [audience + '/email']: 'user@other.mrnwebdesigns.com' },
    { [audience + '/email']: 'user@mrnwebdesigns.com.attacker.invalid' }, { gty: 'client-credentials' },
    { scope: 'mrn:operations:write' },
  ]) await assert.rejects(auth(await token('123', changed)), { code: 'AUTH_REQUIRED' });
  await assert.rejects(auth(await token('123', {}, -1)), { code: 'AUTH_REQUIRED' });
  policy([{ subject: a.subject, enabled: false }]);
  await assert.rejects(auth(first), { code: 'AUTH_REQUIRED' });
  assert.throws(() => registry.member(a), { code: 'FORBIDDEN' });
  assert.equal(f.state.calls.length, calls);
  assert.equal(registry.member(b).subject, b.subject);
  policy();
  const baseCall = f.client.callTool.bind(f.client);
  let tamper;
  f.client.callTool = async req => {
    const result = await baseCall(req);
    if (req.name !== delegationTools.access) return result;
    const access = JSON.parse(result.content[0].text);
    tamper(access); return response(access);
  };
  for (const change of [
    { email: 'alias@mrnwebdesigns.com' }, { google_sub: b.googleSubject }, { oauth_subject: b.subject },
    { policy_sha256: 'c'.repeat(64) }, { portfolio_access: false }, { roles: [] },
    { expires_at: 1 }, { expires_at: Math.floor(Date.now() / 1000) + 3600 },
  ]) { tamper = access => Object.assign(access, change); await assert.rejects(auth(first), { code: 'AUTH_REQUIRED' }); }
  tamper = () => policy([{ subject: a.subject, enabled: false }]);
  await assert.rejects(auth(first), { code: 'AUTH_REQUIRED' });
  policy(); f.client.callTool = baseCall;
  f.state.revoked.add(a.googleSubject);
  await assert.rejects(auth(first), { code: 'AUTH_REQUIRED' });
  await assert.rejects(registry.verifyStaff(a, connect), /Membership revoked/);
  assert.throws(() => registry.member(a), { code: 'AUTH_REQUIRED' });
  assert.equal(registry.member(await auth(second)).subject, b.subject);
  // The same delegated account needs explicit OAuth write consent for the
  // editor. No domain membership or prior read-only grant upgrades the token.
  const editor = editorConfig(contentQaFixture().policy);
  const authEditor = createAuthenticator(editor.config.auth, keys, actor => editor.registry.verifyStaff(actor, connect));
  const site = { websiteId: 'fixture', environment: 'development', sources: ['mainwp'] };
  const reader = await authEditor(second);
  assert.throws(() => editor.registry.authorize(reader, site, 'content'), { code: 'INSUFFICIENT_SCOPE' });
  const writer = await authEditor(await token('456', { scope: 'mrn:operations mrn:operations:write' }));
  editor.registry.authorize(writer, site, 'content');
  assert.throws(() => editor.registry.authorize(writer, site, 'code'), { code: 'FORBIDDEN' });
  assert.throws(() => editor.registry.member(b), { code: 'AUTH_REQUIRED' });
  policy([{ subject: writer.subject, enabled: false }]);
  assert.throws(() => editor.registry.authorize(writer, site, 'content'), { code: 'FORBIDDEN' });
  assert.equal(f.state.dispatched.length, 0);
});

// Exercise the stateless HTTP handler, signed requester and receipt path. The
// disposable provider is a test double. Stop deliberately at protected QA.
async function workspaceAcfHttp(t, child) {
  const reservation = createServer();
  await new Promise(done => reservation.listen(0, '127.0.0.1', done));
  const port = reservation.address().port; await new Promise(done => reservation.close(done));
  const url = 'http://127.0.0.1:' + port + '/mcp';
  const { f, local, token, editorConfig, keys } = await workspaceFixture(t, url.replace('http:', 'https:'));
  const { read, review: { target }, migration: { request: { acf_patches: [patch] } } } =
    child?.sample ?? JSON.parse(readFileSync(new URL('./fixtures/content-management-v1.json', import.meta.url))).cases[0];
  if (child) local.registryData.websites[0].environments[0].url = child.profile.site_url;
  const snapshot = read.snapshot, site = { id: 1, url: child?.profile.site_url ?? local.state.url, status: 'connected' };
  Object.assign(snapshot, { site_id: site.id, site_url: site.url });
  read.snapshot_sha256 = delegationDigest(snapshot);
  const providerSource = child?.profile.provider_source ?? Object.fromEntries(['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
    'includes/class-mrn-mainwp-content-management.php', 'includes/class-mrn-mainwp-content-source.php', 'release-source.json']
    .map(k => [k, 'a'.repeat(64)]));
  const context = delegationDigest({ adapter: 'content-management-v1', runtime: snapshot.runtime,
    acf_definitions: snapshot.acf_definitions, source: providerSource });
  const profile = { sha256: context, runtime_url: 'https://mrn-qa.internal:9443', runtime_context_sha256: context };
  const { policy, qa } = contentQaFixture();
  if (child) {
    assert.deepEqual(profile, child.profile.descriptor);
    assert.deepEqual(patch.path, child.profile.acf_path);
    assert.deepEqual(target, child.profile.target);
  }
  policy.profiles = [{ siteUrl: site.url, profile, targets: [{ target, selector: child?.profile.selector ?? '.fixture', acfPath: patch.path, providerSource }] }];
  local.registryData.websites[0].environments[0].backup = 'mainwp-native';
  const { registry, config } = editorConfig(policy);
  assert.deepEqual(registry.loadPolicy(), { version: 1, members: [], emailDomains: [] });
  const listed = f.client.listTools;
  f.client.listTools = async () => ({ tools: [...(await listed()).tools, ...[toolNames.site, toolNames.contentRecord,
    toolNames.editPreview, toolNames.editMigration].map(name => ({ name }))] });
  const migrations = new Map();
  f.state.corrupt = (out, args) => {
    if (out.ability === 'mainwp/get-site-v1') out.result = site;
    else if (out.ability === 'mrn-mainwp/read-content-record-v1') out.result = read;
    else if (out.ability === 'mrn-mainwp/preview-content-edit-v1') {
      const { expected_snapshot_sha256: before_sha256, idempotency_key, reason, ...identity } = args;
      const request = { ...identity, before_sha256 }, operation_id = randomUUID();
      const candidate_snapshot = managementCandidate(snapshot, request), candidate_sha256 = managementCandidateHash(candidate_snapshot);
      const migration = { schema: 1, adapter: 'content-management-v1', operation_id, reason, request,
        candidate_snapshot, candidate_sha256, rollback_snapshot: snapshot };
      const plan = { site_id: site.id, site_url: site.url, operation_id, target, before_snapshot: snapshot, candidate_snapshot,
        before_sha256, candidate_sha256, affected_paths: read.affected_paths, rollback_operation_id: '',
        migration_artifact: { ref: 'mrn-content://management/' + operation_id, sha256: delegationDigest(migration) },
        profile, expires_at: Math.floor(Date.now() / 1000) + 900 };
      migrations.set(operation_id, { migration, subject: out.actor.oauth_subject, idempotency_key });
      out.result = { ...plan, digest: delegationDigest(plan) };
    } else if (out.ability === 'mrn-mainwp/get-content-edit-migration-v1') {
      const record = migrations.get(args.operation_id);
      assert.equal(record.subject, out.actor.oauth_subject);
      out.result = record.migration;
    } else assert.fail('Unexpected provider operation ' + out.ability);
  };
  const connect = async actor => new DelegatedMainwpClient(f.client, actor, f.signer);
  const verifyStaff = actor => registry.verifyStaff(actor, connect);
  const service = new Operations({ ...local.service, registry, connect, verifyStaff,
    writesEnabled: false, editorialSurface: true, readOnlyCodeInspection: false });
  service.contentWorkflow = new ContentWorkflow(service, { qa });
  const pending = new Map();
  qa.dispatch = async request => {
    const wait = Promise.withResolvers();
    pending.set(request.preview.idempotency_key, { ...wait, request: structuredClone(request) });
    return wait.promise;
  };
  const server = createHttpServer({ service, authenticate: createAuthenticator(config.auth, keys, verifyStaff),
    publicUrl: config.publicUrl, issuer: config.auth.issuer });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  t.after(() => new Promise(done => server.close(done)));
  const call = async (authorization, name, args, status = 200) => {
    const res = await fetch(url, { method: 'POST', headers: { authorization, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }) });
    const data = await res.json(); assert.equal(res.status, status);
    if (status === 401) { assert.equal(data.result, undefined); return; }
    assert.ok(data.result?.content, JSON.stringify(data.error)); return JSON.parse(data.result.content[0].text);
  };
  const audit = new DatabaseSync(join(local.root, 'state/operations.sqlite'), { readOnly: true });
  t.after(() => audit.close());
  const page = { website: 'example', kind: 'pages', recordId: target.post_id };
  const edit = { website: 'example', target, acfPatch: patch, expectedSnapshotSha256: read.snapshot_sha256,
    reason: child?.sample.preview.reason ?? 'Fixture-only ACF preview', requestKey: 'same-logical-key' };
  return { f, local, token, registry, service, call, page, edit, audit, snapshot, migrations, pending, patch };
}

test('a missing provider audit receipt blocks the editorial preview before QA dispatch', async t => {
  const { local, token, call, edit, audit, pending, migrations } = await workspaceAcfHttp(t);
  const writer = await token('123', { scope: 'mrn:operations mrn:operations:write' });
  const save = local.store.audit.bind(local.store);
  const event = 'mainwp:' + toolNames.editPreview;
  local.store.audit = (...args) => args[3] === event && args[4] === 'returned' ? 0 : save(...args);
  const result = await call(writer, 'prepare_content_edit', edit);
  assert.equal(result.error?.code, 'AUDIT_UNAVAILABLE');
  assert.equal(migrations.size, 1);
  assert.equal(pending.size, 0);
  const rows = audit.prepare('SELECT outcome FROM audit WHERE event=? ORDER BY seq').all(event);
  assert.deepEqual(rows.map(row => row.outcome), ['attempted', 'failed']);
});

test('two active Workspace staff read and prepare ACF over HTTP MCP, then revocation is immediate', async t => {
  const { f, local, token, registry, service, call, page, edit, audit, snapshot, migrations, pending, patch } = await workspaceAcfHttp(t);
  const tokens = [];
  for (const id of ['123', '456']) {
    const person = f.actor(id), reader = await token(id);
    const writer = await token(id, { scope: 'mrn:operations mrn:operations:write' }); tokens.push(writer);
    const record = await call(reader, 'read_website_content', page);
    assert.deepEqual(record.acf.values, snapshot.acf_values);
    const row = audit.prepare('SELECT * FROM audit WHERE seq=?').get(Number(record.auditReceipt.split(':')[1]));
    assert.equal(row.event, 'readonly:read_website_content'); assert.equal(row.subject, person.subject);
    const identity = JSON.parse(row.identity);
    assert.equal(identity.googleSubject, id); assert.equal(identity.email, person.verifiedEmail);
    assert.ok(identity.providerReadIds.length >= 2);
    assert.ok(identity.providerReadIds.some(ref => f.state.receipts.get(ref)?.ability === 'mrn-mainwp/read-content-record-v1'));
    for (const ref of identity.providerReadIds) assert.equal(f.state.receipts.get(ref)?.person.oauth_subject, person.subject);
    const before = f.state.dispatched.length;
    assert.equal((await call(reader, 'prepare_content_edit', edit)).error.code, 'INSUFFICIENT_SCOPE');
    assert.equal(f.state.dispatched.length, before);
    const preview = await call(writer, 'prepare_content_edit', edit);
    assert.equal(preview.status, 'qualifying', JSON.stringify(preview.error));
    assert.equal(preview.requestedBy, person.subject);
    assert.deepEqual(preview.preview.acfPath, patch.path); assert.equal(preview.preview.after, patch.value);
    assert.ok([...migrations.values()].some(m => m.idempotency_key === preview.id && m.subject === person.subject));
    const rows = audit.prepare('SELECT * FROM audit WHERE operation=?').all(preview.id);
    const ids = new Set();
    for (const [name, ability] of [[toolNames.editPreview, 'preview-content-edit-v1'], [toolNames.editMigration, 'get-content-edit-migration-v1']]) {
      const matching = rows.filter(r => r.event === 'mainwp:' + name && r.outcome === 'returned');
      assert.equal(matching.length, 1);
      const data = JSON.parse(matching[0].identity);
      assert.equal(typeof data.providerRequestId, 'string', 'the exact signed provider call must be recoverable from the operation audit');
      assert.equal(data.providerReadIds, undefined);
      assert.equal(f.state.receipts.get(data.providerRequestId)?.ability, 'mrn-mainwp/' + ability);
      assert.equal(f.state.receipts.get(data.providerRequestId)?.person.oauth_subject, person.subject);
      ids.add(data.providerRequestId);
    }
    assert.equal(ids.size, 2);
    assert.ok(rows.filter(r => r.outcome !== 'returned').every(r => !Object.hasOwn(JSON.parse(r.identity), 'providerRequestId')));
    assert.ok([...ids].every(ref => !JSON.stringify(preview).includes(ref)));
    assert.ok(!JSON.stringify(rows).includes(patch.value));
    assert.ok(rows.some(r => r.event === 'mainwp:' + toolNames.editPreview && r.outcome === 'returned'));
    assert.ok(rows.every(r => r.subject === person.subject && JSON.parse(r.identity).googleSubject === id));
    assert.equal((await call(writer, 'execute_operation', { operationId: preview.id })).error.code, 'WRITES_DISABLED');
    pending.get(preview.id).reject(new Error('Private QA intentionally unavailable in this test'));
    await service.jobs.get(preview.id);
    assert.equal(local.store.get(preview.id).status, 'blocked');
  }
  assert.equal(migrations.size, 2);
  f.state.revoked.add('123');
  const before = f.state.dispatched.length;
  await call(tokens[0], 'read_website_content', page, 401);
  await call(tokens[0], 'prepare_content_edit', edit, 401);
  assert.equal(f.state.dispatched.length, before);
  assert.deepEqual((await call(tokens[1], 'read_website_content', page)).acf.values, snapshot.acf_values);
  assert.ok(f.state.dispatched.every(x => ['mainwp/get-site-v1', 'mrn-mainwp/read-content-record-v1',
    'mrn-mainwp/preview-content-edit-v1', 'mrn-mainwp/get-content-edit-migration-v1'].includes(x.ability)));
  assert.deepEqual(registry.loadPolicy().members, []);
});

// Only the private runner supplies this fixture. The two input files pin the
// synthetic Child data. The old plan, requester and request ID are never reused.
const samplePath = process.env.MRN_DISPOSABLE_ACF_BROWSER_INPUT;
const enrollmentPath = process.env.MRN_DISPOSABLE_ACF_BROWSER_ENROLLMENT;
test('pinned Child MCP browser handoff', { skip: !samplePath && !enrollmentPath }, async t => {
  let stage = 'custody';
  try {
    const dir = dirname(samplePath);
    assert.equal(dirname(enrollmentPath), dir);
    const owned = (path, mode) => {
      assert.equal(realpathSync(path), path);
      const stat = lstatSync(path);
      assert.equal(stat.uid, process.getuid());
      assert.equal(stat.mode & 0o7777, mode);
      return stat;
    };
    assert.ok(owned(dir, 0o700).isDirectory());
    const load = (path, pin) => {
      const stat = owned(path, 0o600);
      assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= 262144);
      const bytes = readFileSync(path);
      assert.equal(digest(bytes), pin);
      return JSON.parse(bytes);
    };
    const sample = load(samplePath, '1ae6929ebfd6b34ad4fd61d051e8d0912c9b7cc4d5717bedb9fa6a067c5c55b2');
    const [profile] = load(enrollmentPath, '25003c313c6e23e42c2494f93db48c9fdbebe1aeb14564c8f7bc49d9d8cf6fb5').profiles;
    stage = 'workspace';
    const { f, local, token, service, call, page, edit, audit, migrations, pending } = await workspaceAcfHttp(t, { sample, profile });
    const actor = f.actor('123'), reader = await token('123');
    const writer = await token('123', { scope: 'mrn:operations mrn:operations:write' });
    stage = 'permissions';
    const record = await call(reader, 'read_website_content', page);
    assert.deepEqual(record.acf.values, sample.read.snapshot.acf_values);
    assert.equal((await call(reader, 'prepare_content_edit', edit)).error.code, 'INSUFFICIENT_SCOPE');
    assert.equal(pending.size, 0);
    stage = 'preview';
    const preview = await call(writer, 'prepare_content_edit', edit);
    assert.equal(preview.status, 'qualifying');
    assert.equal(preview.requestedBy, actor.subject);
    assert.equal(pending.size, 1);
    const task = pending.get(preview.id);
    const op = local.store.get(preview.id);
    assert.equal(op.status, 'qualifying');
    assert.ok(!op.qaProof && !op.qaTicket && !service.writesEnabled);
    stage = 'binding';
    const { request } = task;
    assert.deepEqual(request, op.qaRequest);
    assert.equal(request.preview.idempotency_key, op.id);
    assert.equal(op.requestedBy, actor.subject);
    assert.equal(request.request_id, delegationDigest({ purpose: 'mrn-acf-browser-request-v1',
      operation_id: op.id, requester: op.requestedBy }).slice(0, 32));
    assert.notEqual(request.review.operation_id, sample.review.operation_id);
    assert.notEqual(request.request_id, sample.request_id);
    assert.deepEqual(request.read, sample.read);
    assert.deepEqual(request.review.candidate_snapshot, sample.review.candidate_snapshot);
    assert.deepEqual(request.review.profile, profile.descriptor);
    assert.deepEqual(migrations.get(request.review.operation_id), { subject: actor.subject, migration: request.migration, idempotency_key: op.id });
    stage = 'attribution';
    const rows = audit.prepare('SELECT * FROM audit WHERE operation=?').all(op.id);
    assert.ok(rows.some(r => r.event === 'mainwp:' + toolNames.editPreview && r.outcome === 'returned'));
    assert.ok(rows.every(r => r.subject === actor.subject && JSON.parse(r.identity).googleSubject === actor.googleSubject));
    assert.ok(f.state.dispatched.every(x => x.person.oauth_subject === actor.subject && [
      'mainwp/get-site-v1', 'mrn-mainwp/read-content-record-v1', 'mrn-mainwp/preview-content-edit-v1',
      'mrn-mainwp/get-content-edit-migration-v1'].includes(x.ability)));
    stage = 'output';
    const bytes = Buffer.from(delegationCanonical(request));
    assert.ok(bytes.length <= 48000 && owned(dir, 0o700).isDirectory());
    const write = (name, data) => writeFileSync(join(dir, name), data, { mode: 0o600, flag: 'wx' });
    write('request.json', bytes);
    write('request.ready', digest(bytes));
    if (process.env.MRN_DISPOSABLE_ACF_BROWSER_WAIT === '1') {
      stage = 'browser-response';
      const deadline = Math.min(Date.now() + 850000, request.review.expires_at * 1000);
      while (!existsSync(join(dir, 'browser.ready')) && Date.now() < deadline) await delay(500);
      assert.ok(Date.now() < deadline);
      const read = (name, limit) => {
        const path = join(dir, name), stat = owned(path, 0o600);
        assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= limit);
        return readFileSync(path);
      };
      const report = read('result/qa.md', 1048576), evidence = JSON.parse(read('result/qualification.json', 16384));
      assert.ok(read('result/request.json', 48000).equals(bytes));
      const bound = managementBrowserEvidence(report, local.store.get(op.id).qaRequest, evidence);
      assert.equal(bound.acfBrowser.browserSha256, read('browser.ready', 64).toString());
      assert.equal(bound.acfBrowser.requestSha256, digest(bytes));
      assert.throws(() => managementBrowserEvidence(report, { ...request, request_id: 'f'.repeat(32) }, evidence),
        { code: 'QA_BROWSER_BINDING' });
      write('browser.match', delegationCanonical(bound.acfBrowser));
    }
    // A preview plus browser measurements is never sufficient authority to write.
    stage = 'unsigned-denial';
    task.reject(new Error('No protected QA receipt in the disposable handoff'));
    await service.jobs.get(preview.id);
    const denied = local.store.get(preview.id);
    assert.equal(denied.status, 'blocked');
    assert.ok(!denied.qaProof && !denied.qaTicket && !service.writesEnabled);
    const active = await token('123', { scope: 'mrn:operations mrn:operations:write' });
    assert.equal((await call(active, 'execute_operation', { operationId: preview.id })).error.code, 'WRITES_DISABLED');
    write('unsigned.denied', digest(bytes));
  } catch {
    throw new Error('Disposable MCP handoff refused at ' + stage);
  }
});
