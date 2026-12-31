import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { setup } from './helpers.mjs';
import { createMcp } from '../src/mcp.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import { response } from './fixtures/mainwp.mjs';
import { digest } from '../src/contracts.mjs';
import { toolNames } from '../src/mainwp.mjs';
import { ProtectedCodeQa, codePolicySchema } from '../src/code-qa.mjs';
import { CodeSource } from '../src/github.mjs';
import { inspectTeamCss, prepareTeamCss, proposeTeamCss, teamCssView, teamCssPath } from '../src/team-css.mjs';

const actor = { subject: 'google-oauth2|123', googleSubject: '123', verifiedEmail: 'tester@mrnwebdesigns.com',
  googleConnection: 'con_fixture', hostedDomain: 'mrnwebdesigns.com', identityProvider: 'google-oauth2',
  scopes: ['mrn:operations', 'mrn:operations:write'], expiresAt: Date.now() + 3600_000 };
const path = 'wp-content/themes/fixture/style.css', target = { website: 'example', environment: 'development', path };
const before = '/* café */\r\n.hero { color: #123456; }\r\n', after = before.replace('123456', '321456');
const input = { ...target, content: after, expectedSha256: digest(before), reason: 'Private reviewed explanation', requestKey: 'one' };
const repo = 'mrnwebdesigns/theme-fixture', base = '1'.repeat(40), head = '2'.repeat(40), tree = '3'.repeat(40),
  nextTree = '4'.repeat(40), firstBlob = '5'.repeat(40), nextBlob = '6'.repeat(40);
const approval = op => ({ operationId: op.id, planDigest: op.planDigest, userConfirmed: true });

// Local GitHub API fixture. Exercise the real proposal adapter and independent
// immutable tree, blob and open-PR verification, refusing every other route.
function github(state) {
  return { scoped: async (repository, purpose, auth) => {
    assert.equal(repository, repo);
    assert(['read', 'source'].includes(purpose));
    return async (route, method = 'GET', body) => {
      await auth();
      state.api.push([purpose, route, method]);
      if (method === 'POST') {
        assert.equal(purpose, 'source');
        assert(!JSON.stringify(body).includes(input.reason));
        switch (route) {
        case '/git/blobs': assert.equal(body.content, Buffer.from(after).toString('base64')); return { sha: nextBlob };
        case '/git/trees':
          assert.deepEqual(body, { base_tree: tree, tree: [{ path: 'style.css', mode: '100644', type: 'blob', sha: nextBlob }] });
          return { sha: nextTree };
        case '/git/commits': assert.deepEqual(body.parents, [base]); return { sha: head };
        case '/git/refs':
          assert.match(body.ref, /^refs\/heads\/codex\/mrn-ops\/[a-f0-9-]{36}$/);
          state.ref = body.ref.slice(11); return {};
        case '/pulls':
          if (state.loseResponse) throw new Error('fixture-private');
          assert.equal(body.base, 'main'); assert.equal(body.head, state.ref);
          return { number: 8, head: { sha: head }, base: { ref: 'main' }, html_url: 'https://github.com/' + repo + '/pull/8' };
        default: assert.fail('Unexpected source mutation');
        }
      }
      assert.equal(method, 'GET');
      if (route === '/git/ref/heads/main') return { ref: 'refs/heads/main', object: { type: 'commit', sha: state.base || base } };
      if (state.ref && route === '/git/ref/heads/' + state.ref)
        return { ref: 'refs/heads/' + state.ref, object: { type: 'commit', sha: head } };
      for (const [commit, root, blob, value] of [[base, tree, firstBlob, before], [head, nextTree, nextBlob, after]]) {
        if (route === '/git/commits/' + commit) return { sha: commit, tree: { sha: root } };
        if (route === '/git/trees/' + root) return { sha: root, truncated: false, tree: [{ path: 'style.css', mode: '100644', type: 'blob', sha: blob }] };
        if (route === '/git/blobs/' + blob) return { sha: blob, size: Buffer.byteLength(value), encoding: 'base64', content: Buffer.from(value).toString('base64') };
      }
      if (route === '/pulls/8') return { number: 8, html_url: 'https://github.com/' + repo + '/pull/8', state: 'open', merged: false,
        changed_files: 1, head: { ref: state.ref, sha: head, repo: { full_name: repo } }, base: { ref: 'main', sha: base, repo: { full_name: repo } } };
      if (route === '/pulls/8/files?per_page=100') return [{ filename: state.otherPath || 'style.css', sha: nextBlob, status: 'modified' }];
      assert.fail('Unexpected source read ' + route);
    };
  } };
}

function fixture(t, git = false) {
  const f = setup({ approvedTeam: true }); t.after(f.close);
  const s = f.service;
  f.policy.members.push({ subject: actor.subject, grants: [], enabled: true });
  const state = { current: before, inspections: 0, qa: 0, api: [] };
  f.registryData.websites[0].environments[0].mainwpSiteId = 1;
  f.registryData.websites[0].environments[0].backup = 'mainwp-native';
  const old = f.client.callTool.bind(f.client);
  f.client.callTool = async request => {
    if (request.name === toolNames.site) return old(request);
    assert.equal(request.name, toolNames.codeInspect);
    assert.deepEqual(request.arguments, { site_id: 1, site_url: f.state.url + '/', path, include_content: true });
    state.inspections++;
    const bytes = Buffer.from(state.current);
    return response({ success: true, exists: true, bytes: bytes.length, sha256: digest(bytes), content_withheld: !!state.withhold,
      content_base64: bytes.toString('base64'), code_storage: { backup_ready: true, atomic_ready: !state.unsafe } });
  };
  const keys = generateKeyPairSync('ed25519');
  const source = git ? { mode: 'git', repository: 'https://github.com/' + repo, branch: 'main', paths: { 'wp-content/themes/fixture/': '' } } : { mode: 'unversioned' };
  const policy = codePolicySchema.parse({ version: 1, keyId: 'fixture', engineCommit: 'b'.repeat(40), actor: 'fixture[bot]',
    repository: 'mrnwebdesigns/mrn-code-qa-runner', workflowCommit: 'c'.repeat(40),
    publicKeyBase64: keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'),
    profiles: [{ siteUrl: f.state.url + '/', paths: [path], runtimeUrl: 'https://runtime.invalid/', source,
      ...(git ? { sourceAutomation: { baseCommit: base, deploymentDisabled: true, evidenceRef: 'test', expiresAt: Date.now() + 3600_000 } } : {}) }] });
  const qa = new ProtectedCodeQa(null, policy);
  qa.dispatch = async (request, auth, checkpoint) => {
    await auth(); qa.qualifyRequest(request); state.qa++;
    await checkpoint({ status: 'qa_dispatching', requestId: request.request_id });
    if (state.loseQa) throw new Error('fixture-private');
    return { runId: 7, url: 'https://github.com/' + policy.repository + '/actions/runs/7' };
  };
  qa.receipt = async (ticket, request, auth) => {
    await auth();
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({ schema: 1, issuer: 'mrn-qa-engine', audience: 'https://wpcontrol.mrndev.io',
      result: 'Pass', mode: 'release', smoke_strict: true, issued_at: now, expires_at: now + 900,
      receipt_id: digest('7:1:' + request.request_id).slice(0, 32), site_id: 1, site_url: f.state.url + '/', kind: git ? 'source_review' : 'file',
      path, expected_sha256: input.expectedSha256, new_sha256: digest(after), rollback_operation_id: '', qa_report_sha256: 'e'.repeat(64),
      engine_commit: policy.engineCommit, runtime_url: 'https://runtime.invalid/', runtime_sha256: digest(after), source: git
        ? { mode: 'git', repository: source.repository, branch: 'main', commit: base, repository_path: 'style.css', clean: true, remote_verified: true }
        : source }));
    const signature = sign(null, Buffer.concat([Buffer.from('mrn-code-qa-v1:'), payload]), keys.privateKey);
    if (state.badSignature) signature[0] ^= 1;
    const proof = qa.verifyReceipt({ key_id: 'fixture', payload_base64: payload.toString('base64'), signature_base64: signature.toString('base64') }, request, ticket.runId);
    if (state.drift) state.current += '/*changed*/';
    if (state.revoked) f.policy.members.at(-1).enabled = false;
    return { status: 'qualified', ...proof };
  };
  Object.assign(s, { teamCssRequests: true, editorialSurface: true, readOnlyCodeInspection: false, verifyStaff: async () => {},
    teamCssSource: new CodeSource(github(state)), teamCssQa: qa });
  return { s, f, state, profile: policy.profiles[0] };
}

async function submit(s, preview) {
  const op = await proposeTeamCss(s, actor, approval(preview));
  await s.jobs.get(op.id);
  return teamCssView(s, s.store.get(op.id));
}

for (const git of [false, true]) {
  test((git ? 'Git' : 'legacy') + ' stylesheet preview needs a separate exact approval, runs protected QA and never syncs, merges or deploys', async t => {
    const { s, state, f } = fixture(t, git);
    const file = await inspectTeamCss(s, actor, target);
    assert.equal(file.content, before); assert.equal(file.sha256, input.expectedSha256);
    const preview = await prepareTeamCss(s, actor, input);
    assert.equal(preview.status, 'request_preview'); assert.equal(preview.preview.before, before); assert.equal(preview.preview.after, after);
    assert.equal((await prepareTeamCss(s, actor, input)).id, preview.id);
    assert.equal(state.qa, 0); assert.deepEqual(state.api, []);
    await assert.rejects(proposeTeamCss(s, actor, { ...approval(preview), userConfirmed: false }));
    await assert.rejects(proposeTeamCss(s, actor, { ...approval(preview), planDigest: '1'.repeat(64) }), { code: 'PLAN_CHANGED' });
    await assert.rejects(proposeTeamCss(s, { ...actor, subject: 'google-oauth2|777' }, approval(preview)), { code: 'FORBIDDEN' });
    s.writesEnabled = false;
    await assert.rejects(proposeTeamCss(s, actor, approval(preview)), { code: 'WRITES_DISABLED' });
    assert.equal(state.qa, 0); assert.deepEqual(state.api, []);
    s.writesEnabled = true;
    const [a, b] = await Promise.allSettled([submit(s, preview), submit(s, preview)]);
    const result = [a, b].filter(v => v.status === 'fulfilled');
    assert.equal(result.length, 1);
    const op = result[0].value;
    assert.equal(op.status, git ? 'pull_request_open' : 'requested', JSON.stringify(op.error));
    assert.equal(op.approvedBy, actor.subject);
    assert.equal(op.pullRequest, git ? 'https://github.com/' + repo + '/pull/8' : undefined);
    assert.equal(JSON.stringify(op).includes('signature_base64'), false);
    assert.equal(state.qa, 1);
    assert.equal(state.api.filter(([, , method]) => method === 'POST').length, git ? 5 : 0);
    assert.equal(state.current, before);
    assert.equal(f.state.mutations, 0); assert.equal(f.state.backups, 0);
    assert(!f.state.calls.includes(toolNames.sync));
    const audit = f.store.db.prepare("SELECT subject,outcome FROM audit WHERE operation=? AND event='css:request' ORDER BY seq").all(op.id);
    assert.deepEqual(audit.map(row => [row.subject, row.outcome]), [[actor.subject, 'approved'], [actor.subject, op.status]]);
    await assert.rejects(submit(s, preview), { code: 'PLAN_CHANGED' });
  });
}

test('exact CSS profile, source path, active staff, approved scopes, atomic storage and byte limits apply before dispatch', async t => {
  const { s, state, profile } = fixture(t, true);
  for (const wrong of ['wp-content/plugins/theme/style.css', path + '.php', path + '.php.css', path + '?v=2', path.replace('style', '../secret'), path + '/./x.css'])
    assert(!teamCssPath.safeParse(wrong).success);
  await assert.rejects(inspectTeamCss(s, { ...actor, scopes: ['mrn:operations'] }, target), { code: 'INSUFFICIENT_SCOPE' });
  await assert.rejects(inspectTeamCss(s, actor, { ...target, path: path.replace('style', 'another') }), { code: 'QA_PROFILE_UNQUALIFIED' });
  for (const content of ['<script>fixture</script>', '/* api_key="fixture" */', '<?php /* fixture */']) {
    await assert.rejects(prepareTeamCss(s, actor, { ...input, content }), { code: 'CODE_INPUT' });
  }
  await assert.rejects(prepareTeamCss(s, actor, { ...input, content: 'é'.repeat(16_385) }), { code: 'CODE_INPUT' });
  await assert.rejects(prepareTeamCss(s, actor, { ...input, expectedSha256: '0'.repeat(64) }), { code: 'CODE_PRECONDITION' });
  await assert.rejects(prepareTeamCss(s, actor, { ...input, content: before }), { code: 'NO_CHANGE' });
  state.withhold = true; await assert.rejects(inspectTeamCss(s, actor, target), { code: 'CODE_PRECONDITION' });
  state.withhold = false; state.unsafe = true; await assert.rejects(inspectTeamCss(s, actor, target), { code: 'CODE_PRECONDITION' });
  profile.source.paths['wp-content/themes/fixture/'] = '../';
  await assert.rejects(inspectTeamCss(s, actor, target), { code: 'SOURCE_PATH' });
  profile.sourceAutomation.expiresAt = 0;
  await assert.rejects(inspectTeamCss(s, actor, target), { code: 'SOURCE_AUTOMATION_UNQUALIFIED' });
  s.teamCssRequests = false; await assert.rejects(inspectTeamCss(s, actor, target), { code: 'CAPABILITY_DENIED' });
  assert.equal(state.qa, 0); assert.deepEqual(state.api, []);
});

for (const [change, status] of [
  [{ badSignature: true }, 'blocked'], [{ drift: true }, 'blocked'], [{ revoked: true }, 'blocked'],
  [{ loseQa: true }, 'qa_uncertain'], [{ loseResponse: true }, 'source_uncertain'], [{ otherPath: 'other.css' }, 'source_uncertain'],
]) {
  test('CSS rejects ' + Object.keys(change)[0] + ' without retry, fallback or live changes', async t => {
    const { s, state, f } = fixture(t, true);
    const preview = await prepareTeamCss(s, actor, input);
    Object.assign(state, change);
    const op = await submit(s, preview);
    assert.equal(op.status, status);
    assert.equal(JSON.stringify(op).includes('fixture-private'), false);
    if (status !== 'source_uncertain') assert.deepEqual(state.api, []);
    if (!state.revoked) await assert.rejects(submit(s, preview), { code: 'PLAN_CHANGED' });
    assert.equal(state.qa, 1); assert.equal(f.state.mutations, 0); assert.equal(f.state.backups, 0);
  });
}

for (const git of [true, false]) {
  test('MCP SDK ' + (git ? 'Git' : 'legacy') + ' request stops at review and cannot be executed through the editorial catalog', async t => {
    const { s, f, state } = fixture(t, git);
    s.contentWorkflow = new ContentWorkflow(s, { qa: null });
    const server = createMcp(s, actor);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'team-css-fixture', version: '1' });
    await server.connect(b); await client.connect(a);
    t.after(async () => { await client.close(); await server.close(); });
    const names = (await client.listTools()).tools.map(x => x.name);
    for (const tool of ['inspect_theme_css', 'prepare_css_request', 'propose_css_change']) assert(names.includes(tool));
    for (const tool of ['inspect_website_code', 'prepare_code_edit', 'approve_code_source']) assert(!names.includes(tool));
    const call = async (name, args, denied = false) => {
      const response = await client.callTool({ name, arguments: args });
      if (denied) { assert.equal(response.isError, true); return; }
      assert(!response.isError, response.content[0].text.slice(0, 90));
      return JSON.parse(response.content[0].text);
    };
    await call('inspect_theme_css', { ...target, path: 'wp-content/themes/fixture/functions.php' }, true);
    const inspected = await call('inspect_theme_css', target);
    assert.equal(inspected.content, before);
    assert.match(inspected.auditReceipt, /^mrn-read:[1-9][0-9]*$/);
    await call('prepare_css_request', { ...input, branch: 'override' }, true);
    const preview = await call('prepare_css_request', input);
    const exact = { operationId: preview.id, planDigest: preview.planDigest };
    await call('propose_css_change', exact, true);
    assert.equal(state.qa, 0); assert.deepEqual(state.api, []);
    await call('propose_css_change', approval(preview));
    await s.jobs.get(preview.id);
    const read = await call('get_operation', { operationId: preview.id });
    assert.equal(read.status, git ? 'pull_request_open' : 'requested');
    assert.equal((await call('website_history', { website: 'example' }))[0].id, preview.id);
    await call('approve_operation', exact, true);
    await call('execute_operation', { operationId: preview.id }, true);
    await call('prepare_rollback', { operationId: preview.id, requestKey: 'rollback' }, true);
    await call('get_operation', { operationId: preview.id, refreshProvider: true }, true);
    const alt = { ...actor, subject: 'google-oauth2|456', googleSubject: '456', verifiedEmail: 'second@mrnwebdesigns.com' };
    f.policy.members.push({ subject: alt.subject, grants: [], enabled: true });
    assert.throws(() => s.get(alt, preview.id), { code: 'NOT_FOUND' });
    assert.deepEqual(await s.history(alt, 'example'), []);
    assert.equal(state.qa, 1); assert.equal(state.current, before); assert.equal(f.state.mutations, 0);
  });
}
