// Local integration only. Ephemeral identity, synthetic Directory/WordPress
// and external MCP confirmation. Real Gateway ledger, provider callbacks,
// Ed25519 delegation, original controls, and private MariaDB transactions.
// node test/runtime/check-original-acf-binding-sql.mjs /.../tests/disposable-original-authorization-sql.py /.../downloads /.../mrn-mainwp-operations-api
import assert from 'node:assert/strict';
import console from 'node:console';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createAuthenticator } from '../../src/auth.mjs';
import { validateManagementRead } from '../../src/content-management-contract.mjs';
import { originalAcfProfile } from '../../src/content-qa.mjs';
import { ContentWorkflow } from '../../src/content-workflow.mjs';
import { DelegatedMainwpClient, delegationTools } from '../../src/delegated-mainwp.mjs';
import { IdentitySigner, delegationDigest } from '../../src/delegation.mjs';
import { digest, Registry } from '../../src/contracts.mjs';
import { existingManagementHashes, existingManagementProtocol } from '../../src/management-existing-contracts.mjs';
import { createMcp } from '../../src/mcp.mjs';
import { Operations } from '../../src/service.mjs';
import { createOriginalAuthorizationTransport } from '../../src/original-authorization-transport.mjs';
import { OriginalManagementAuthorizationLedger } from '../../src/original-management-authorization.mjs';
import { Store } from '../../src/store.mjs';
import { accessRegistry } from '../fixtures/access-registry.mjs';

const owner = { sub: '123456', email: 'fixture@mrnwebdesigns.com', oauth_subject: 'google-oauth2|123456' };
const connectionId = 'con_synthetic', keyId = 'identity-fixture';
const site = { id: 1, url: 'https://owner.example.test' };
const target = { kind: 'wordpress-content', post_type: 'page', post_id: 101 };
const acfPath = ['field_rows', 0, 'field_copy'];
const readiness = 'mrn_mainwp__get_content_edit_binding_readiness_v2';
const bind = 'mrn_mainwp__bind_content_edit_authorization_v2', readback = 'mrn_mainwp__read_content_edit_authorization_v2';
const getSite = 'mainwp/get-site-v1';
const baseline = 'mrn-mainwp/read-content-record-v1', migration = 'mrn-mainwp/get-content-edit-migration-v1';
const previewAbility = 'mrn-mainwp/preview-content-edit-v1';
const response = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
let stage = 'inputs';

async function authenticate(verifyStaff) {
  const issuer = 'https://identity.example.test/', audience = 'https://operations.mrnwebdesigns.com/mcp';
  const oauth = await generateKeyPair('ES256');
  const auth = createAuthenticator({ issuer, audience, verifiedEmailClaims: true, googleWorkspace: { connectionId } },
    createLocalJWKSet({ keys: [{ ...await exportJWK(oauth.publicKey), alg: 'ES256', kid: 'fixture' }] }), verifyStaff);
  const token = await new SignJWT({ scope: 'mrn:operations mrn:operations:write',
    [audience + '/email']: owner.email, [audience + '/email_verified']: true,
    [audience + '/google_sub']: owner.sub, [audience + '/identity_provider']: 'google-oauth2',
    [audience + '/google_connection']: connectionId })
    .setProtectedHeader({ kid: 'fixture', alg: 'ES256' }).setIssuer(issuer).setAudience(audience)
    .setSubject(owner.oauth_subject).setIssuedAt().setExpirationTime('10m').setJti(randomUUID()).sign(oauth.privateKey);
  return auth('Bearer ' + token);
}

// The external MCP client is not present in this socket-only test. Its
// confirmation consumes a single token for the exact same signed envelope.
// Every provider operation, including team checks, goes to the PHP process.
function fixtureClient(tools, exchange, calls, counts) {
  let pending, closed = false;
  const allowed = new Set([delegationTools.challenge, delegationTools.access, delegationTools.read,
    delegationTools.run, readiness, bind, readback]);
  return {
    async readResource({ uri }) {
      assert.equal(uri, 'mainwp://status');
      return { contents: [{ text: JSON.stringify({ connected: true, dashboardHost: 'wpcontrol.mrndev.io', abilitiesCount: tools.length }) }] };
    },
    async listTools() { return { tools }; },
    async callTool({ name, arguments: args }) {
      assert(!closed && allowed.has(name));
      if (name === delegationTools.run) {
        assert.equal(args.ability, previewAbility);
        assert.equal(args.confirm, true);
        if (!Object.hasOwn(args, 'user_confirmed')) {
          assert(!pending && !Object.hasOwn(args, 'confirmation_token'));
          pending = { digest: delegationDigest(args), token: randomUUID() };
          return response({ status: 'CONFIRMATION_REQUIRED', confirmation_token: pending.token });
        }
        const { user_confirmed, confirmation_token, ...confirmed } = args;
        assert(user_confirmed === true && pending && pending.token === confirmation_token);
        assert.equal(delegationDigest(confirmed), pending.digest);
        pending = undefined;
        args = confirmed;
      }
      if (name === delegationTools.read) assert([getSite, baseline, migration].includes(args.ability));
      if (name === delegationTools.challenge) {
        assert([getSite, baseline, migration, previewAbility, 'mrn-mainwp/get-team-access-v1'].includes(args.ability));
      } else if (name !== delegationTools.access) calls.push(args.ability ?? name);
      counts[name] = (counts[name] ?? 0) + 1;
      stage = name;
      const reply = await exchange({ name, arguments: args });
      if (reply.error) throw Object.assign(new Error('Provider call rejected'), { code: reply.error });
      assert(Object.hasOwn(reply, 'result'));
      return response(reply.result);
    },
    async close() { assert(!pending); closed = true; },
  };
}

// Reconstruct the descriptor from the independent pre-preview Child read,
// disposable authority measurements and the exact installed package bytes.
function profileFor(f, plugin) {
  const context = f.profile_context;
  const source = ['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
    'child/content-write-records.php', 'includes/class-mrn-mainwp-content-management.php',
    'includes/class-mrn-mainwp-content-source.php', 'release-source.json', 'child/content-url.php',
    'child/content-existing-home.php', 'includes/class-mrn-mainwp-management-existing-original.php',
    'includes/class-mrn-mainwp-management-original-authorization.php', 'contracts/content-management-original-authorization-v2.json'];
  assert.deepEqual(context.source, Object.fromEntries(source.map(file => [file, digest(readFileSync(join(plugin, file)))])));
  assert.equal(context.adapter, 'content-management-v1');
  assert.equal(context.qualification_protocol, existingManagementProtocol);
  assert.deepEqual(context.protocol_contracts_sha256, existingManagementHashes);
  assert.deepEqual(context.acf_definitions, f.read.snapshot.acf_definitions);
  assert.deepEqual(context.runtime, f.read.snapshot.runtime);
  const hash = delegationDigest(context);
  const profile = { sha256: hash, runtime_context_sha256: hash, runtime_url: 'https://mrn-qa.internal:9443' };
  assert.deepEqual(profile, f.profile);
  return profile;
}

async function qualify(exchange, release, plugin) {
  const keys = generateKeyPairSync('ed25519');
  const signer = new IdentitySigner({ keyId, privateKey: keys.privateKey, connectionId });
  stage = 'fixture';
  const publicKey = Buffer.from(keys.publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  const f = await exchange({ identity: { id: keyId, public_key_base64: publicKey } });
  assert.equal(f.ready, true);
  assert.deepEqual(f.owner, owner);
  assert.equal(f.connectionId, connectionId);
  assert.deepEqual(f.site, site);
  assert.deepEqual(f.target, target);
  const { delegation_policy_sha256, ...policy } = f.policy;
  assert.equal(policy.provider_source_sha, release.source_commit);
  const calls = [], counts = {}, client = () => fixtureClient(f.tools, exchange, calls, counts);
  const verifyStaff = async person => {
    const proof = await new DelegatedMainwpClient(client(), person, signer).verifyStaff();
    assert.equal(proof.policy_sha256, delegation_policy_sha256);
  };
  const actor = await authenticate(verifyStaff);
  const { registryData } = accessRegistry(site.url);
  registryData.websites[0].environments[0].name = 'development';
  const registry = new Registry(() => registryData, () => ({
    version: 1, members: [{ subject: owner.oauth_subject, enabled: true }],
  }), { approvedTeam: true });
  const store = new Store(':memory:');
  let transport, server, mcp;
  try {
    const ledger = new OriginalManagementAuthorizationLedger(store, { signer, registry, policy: () => f.policy, verifyStaff });
    transport = await createOriginalAuthorizationTransport({ enabled: true, connect: client, policy: () => policy });
    const service = new Operations({ registry, store, verifyStaff, editorialSurface: true, readOnlySurface: false,
      writesEnabled: false, readOnlyCodeInspection: false, connect: async person => new DelegatedMainwpClient(client(), person, signer) });
    const trusted = { siteUrl: site.url, target, profile: profileFor(f, plugin), acfPath, context: f.profile_context };
    // No provider dispatch or authorization is spent on an invalid trusted profile.
    for (const mutate of [
      input => { input.siteUrl = 'https://other.example.test'; },
      input => { input.target.post_id++; },
      input => { input.context.requester_coherence_epoch_sha256 = '0'.repeat(64); },
      input => { delete input.context.source['child/content-fields.php']; },
      input => { input.context.runtime.wordpress = 'unknown'; },
      input => { input.context.qualification_lifetime_domain = 'content-management-fixture-v1'; },
    ]) {
      const altered = structuredClone(trusted); mutate(altered);
      assert.throws(() => originalAcfProfile(altered, site, target, f.read), { code: 'CONTENT_PROFILE_UNQUALIFIED' });
    }
    const disabled = structuredClone(trusted); disabled.acfPath[1] = 1;
    assert.throws(() => originalAcfProfile(disabled, site, target, f.read), { code: 'CONTENT_ACF_PATH' });
    service.contentWorkflow = new ContentWorkflow(service, { qa: null, originalAcf: { ledger, transport, trusted } });
    server = createMcp(service, actor);
    mcp = new Client({ name: 'private-acf-sql-fixture', version: '1.0.0' });
    const [serverWire, clientWire] = InMemoryTransport.createLinkedPair();
    await server.connect(serverWire);
    await mcp.connect(clientWire);
    const names = (await mcp.listTools()).tools.map(t => t.name);
    assert(names.includes('prepare_content_edit'));
    assert(!names.some(name => [readiness, bind, readback].includes(name)));
    const read = validateManagementRead(f.read, { site, target });
    const rows = read.snapshot.acf_values.field_rows;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].acf_fc_layout, 'body');
    assert(!rows[0].acf_fc_layout_disabled);
    assert.equal(rows[1].acf_fc_layout_disabled, true);
    assert.deepEqual(rows.map(row => row.acf_fc_layout_custom_label), ['Active label', 'Hidden label']);
    const updated = 'Independently scoped change';
    assert.notEqual(rows[0].field_copy, updated);
    const input = { website: site.url, environment: 'development', target,
      expectedSnapshotSha256: read.snapshot_sha256, acfPatch: { path: [...acfPath], value: updated },
      requestKey: randomUUID(), reason: 'Disposable review' };
    stage = 'prepare_content_edit';
    const result = await mcp.callTool({ name: 'prepare_content_edit', arguments: input });
    const view = JSON.parse(result.content[0].text);
    stage = 'mcp_response';
    if (result.isError || view.error?.code !== 'ORIGINAL_QA_REQUIRED')
      throw Object.assign(new Error('Unexpected MCP response'), { code: view.error?.code });
    stage = 'checks';
    assert.equal(view.status, 'blocked');
    assert.equal(view.requestedBy, owner.oauth_subject);
    assert.deepEqual(view.preview.target, target);
    assert.deepEqual(view.preview.acfPath, acfPath);
    assert.equal(view.preview.before, rows[0].field_copy);
    assert.equal(view.preview.after, updated);
    assert.equal(service.jobs.size, 0);
    assert.equal(service.writesEnabled, false);
    const operation = store.get(view.id);
    assert.throws(() => service.contentWorkflow.proof(operation), { code: 'ORIGINAL_QA_REQUIRED' });
    assert.equal(Object.hasOwn(operation, 'qaTicket'), false);
    assert.equal(Object.hasOwn(operation, 'qaProof'), false);
    assert.equal(Object.hasOwn(operation, 'planDigest'), false);
    const { originalRequestId, provider: review, migration: artifact, preview } = operation.plan;
    assert.deepEqual(operation.plan.read, f.read);
    assert.equal(preview.idempotency_key, view.id);
    assert.equal(preview.expected_snapshot_sha256, read.snapshot_sha256);
    assert.deepEqual(preview.acf_patches, [input.acfPatch]);
    assert.equal(Object.hasOwn(view, 'originalRequestId'), false);
    assert.equal(Object.hasOwn(view, 'plan'), false);
    const { projection } = await ledger.readProviderBinding(originalRequestId, actor);
    assert.deepEqual(calls, [getSite, baseline, readiness, previewAbility, migration, readiness, bind, readiness, readback]);
    assert.deepEqual(counts, {
      [delegationTools.access]: 16, [delegationTools.challenge]: 20, [delegationTools.read]: 3,
      [delegationTools.run]: 1, [readiness]: 3, [bind]: 1, [readback]: 1,
    });
    const candidate = structuredClone(f.read.snapshot);
    candidate.acf_values.field_rows[0].field_copy = updated;
    assert.deepEqual(review.before_snapshot, f.read.snapshot);
    assert.deepEqual(review.candidate_snapshot, candidate);
    assert.deepEqual(artifact.rollback_snapshot, f.read.snapshot);
    assert.deepEqual(artifact.candidate_snapshot, candidate);
    assert.equal(projection.state, 'bound-blocked');
    assert.equal(projection.production_qualified, false);
    assert.equal(projection.consumer_binding_issued, false);
    assert.equal(projection.operation_id, review.operation_id);
    assert.equal(projection.original_delegation_request_id, originalRequestId);
    assert.equal(projection.reviewed_digest, review.digest);
    assert.deepEqual(store.db.prepare('SELECT kind,state FROM original_management_controls ORDER BY rowid').all()
      .map(r => [r.kind, r.state]), [['bind', 'observed'], ['read', 'observed']]);
    const audit = store.db.prepare('SELECT * FROM audit WHERE operation=? ORDER BY seq').all(originalRequestId);
    assert.deepEqual(audit.map(r => [r.event, r.outcome]), [
      ['original-authorization-retained', 'prepared'], ['original-preview-dispatch', 'claimed'], ['original-preview-retained', 'reviewed'],
      ['original-authorization-bind', 'prepared'], ['original-authorization-bind', 'dispatched'], ['original-provider-binding', 'observed'],
      ['original-authorization-read', 'prepared'], ['original-authorization-read', 'dispatched'], ['original-provider-binding', 'observed'],
    ]);
    const workflowAudit = store.db.prepare("SELECT * FROM audit WHERE operation=? AND event='content:original-acf-review' ORDER BY seq").all(view.id);
    assert.deepEqual(workflowAudit.map(row => row.outcome), ['attempted', 'returned']);
    const handoff = store.db.prepare("SELECT * FROM audit WHERE operation=? AND event='content:original-acf-binding'").all(view.id);
    assert.equal(handoff.length, 1);
    assert.equal(handoff[0].outcome, 'preview-only');
    assert.equal(handoff[0].subject, owner.oauth_subject);
    assert.deepEqual(JSON.parse(handoff[0].identity), {
      googleSubject: owner.sub, email: owner.email, provider: 'google-oauth2', providerReadIds: [originalRequestId],
    });
    for (const entry of [...audit, ...workflowAudit]) {
      assert.equal(entry.subject, owner.oauth_subject);
      assert.deepEqual(JSON.parse(entry.identity), { googleSubject: owner.sub, email: owner.email, provider: 'google-oauth2' });
    }
    stage = 'sql';
    const proof = await exchange({ finish: true });
    assert.equal(proof.done, true);
    for (const count of ['site_reads', 'baseline_reads', 'previews', 'migrations', 'binds', 'reads']) assert.equal(proof[count], 1);
    assert.equal(proof.staff_checks, counts[delegationTools.access]);
    assert.equal(proof.challenges, counts[delegationTools.challenge]);
    assert.equal(proof.readiness_checks, counts[readiness]);
    assert.equal(proof.original_delegation_request_id, originalRequestId);
    assert.equal(proof.operation_id, review.operation_id);
    assert.equal(proof.authorization_binding_sha256, projection.authorization_binding_sha256);
    assert.equal(proof.child_unchanged, true);
    assert.equal(proof.audit_verified, true);
    assert.equal(proof.execution_granted, false);
    return { status: 'PASS', provider: release.source_commit, signedPreview: true, privateControls: 3, sqlMatched: true,
      tool: 'prepare_content_edit', state: view.status, gate: view.error.code,
      bindingAudits: audit.length + workflowAudit.length + handoff.length, staffChecks: counts[delegationTools.access],
      challenges: counts[delegationTools.challenge], readinessChecks: counts[readiness],
      disabledRowPreserved: true, childUnchanged: true, executionGranted: false };
  } finally {
    await mcp?.close();
    await server?.close();
    await transport?.close();
    store.close();
  }
}

async function main() {
  const inputs = process.argv.slice(2);
  assert(inputs.length === 3 && inputs.every(path => realpathSync(path) === path));
  const [script, packages, plugin] = inputs;
  assert.equal(basename(script), 'disposable-original-authorization-sql.py');
  assert.equal(basename(plugin), 'mrn-mainwp-operations-api');
  const release = JSON.parse(readFileSync(join(plugin, 'release-source.json')));
  assert.match(release.source_commit, /^[a-f0-9]{40}$/);
  const child = spawn('python3', [script, packages, '--bridge', plugin], {
    cwd: dirname(dirname(script)), env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
    stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000,
  });
  child.stderr.resume(); // No raw subprocess diagnostics, secrets or claims.
  const closed = once(child, 'close');
  child.stdin.on('error', () => child.stdin.destroy());
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
  try {
    const result = await qualify(async value => {
      child.stdin.write(JSON.stringify(value) + '\n');
      const line = await lines.next();
      assert(!line.done && line.value.length < 1024 * 1024);
      return JSON.parse(line.value);
    }, release, plugin);
    child.stdin.end();
    stage = 'teardown';
    assert((await lines.next()).done);
    assert.equal((await closed)[0], 0);
    console.log(JSON.stringify(result));
  } finally {
    child.stdin.end();
    await closed;
  }
}

main().catch(error => {
  const code = typeof error.code === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(error.code) ? error.code : 'integration_failure';
  const location = error.stack?.match(/\/([\w-]+\.mjs:\d+:\d+)\)?(?:\n|$)/)?.[1];
  console.error(JSON.stringify({ status: 'FAIL', stage, code, location }));
  process.exitCode = 1;
});
