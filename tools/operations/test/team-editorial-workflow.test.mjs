import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcp } from '../src/mcp.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import { ProtectedContentQa } from '../src/content-qa.mjs';
import { delegationDigest } from '../src/delegation.mjs';
import { editorialFixtureUrl, editorialPreflightId } from '../src/content-editorial.mjs';
import { inspectEditorialReadback } from '../src/team-editorial-readback.mjs';
import { toolNames } from '../src/mainwp.mjs';
import { responseEvidence } from '../src/probe.mjs';
import { response } from './fixtures/mainwp.mjs';
import { setup } from './helpers.mjs';
import { editorialFixture } from './editorial-qa-fixture.mjs';

const actor = { subject: 'google-oauth2|123', googleSubject: '123', verifiedEmail: 'fixture@mrnwebdesigns.com',
  identityProvider: 'google-oauth2', hostedDomain: 'mrnwebdesigns.com', googleConnection: 'con_MRNGoogle',
  expiresAt: Date.now() + 600000, scopes: ['mrn:operations', 'mrn:operations:write'] };

// Real MCP SDK, session, membership, audit store and profile validation. Only
// the provider is in memory. Never sign, execute or start a backup in this test.
async function fixture(t, action, type, { backup = 'mainwp-native', url = editorialFixtureUrl } = {}) {
  const f = setup({ approvedTeam: true });
  const { policy, request } = editorialFixture(action, type);
  const { preview, read, review, migration } = request;
  const qa = new ProtectedContentQa(null, policy);
  f.policy.members = [{ subject: actor.subject, enabled: true }];
  Object.assign(f.registryData.websites[0].environments[0], { url, backup });
  Object.assign(f.state, { contentManagement: true, url });
  Object.assign(f.service, { editorialSurface: true, teamEditorial: true, readOnlyCodeInspection: false,
    verifyStaff: async current => assert.equal(current, actor) });
  f.service.contentWorkflow = new ContentWorkflow(f.service, { qa });
  const calls = [], endpoint = { read };
  const orig = f.client.callTool.bind(f.client);
  f.client.callTool = async ({ name, arguments: args }) => {
    calls.push(name);
    if (name === toolNames.site) return orig({ name, arguments: args });
    if (name === toolNames.contentRecord) {
      assert.equal(args.post_type, type);
      assert.equal(args.post_id, endpoint.read.snapshot.post_id);
      return response(endpoint.read);
    }
    if (name === toolNames.editPreview) {
      assert.deepEqual(args, { ...preview, idempotency_key: args.idempotency_key });
      preview.idempotency_key = args.idempotency_key;
      request.request_id = editorialPreflightId(preview.idempotency_key, actor.subject,
        action === 'create' ? 'create' : 'status', review.digest);
      return response(review);
    }
    assert.equal(args.operation_id, review.operation_id);
    if (name === toolNames.editMigration) return response(migration);
    if (name === toolNames.editStatus) return response(endpoint.state);
    assert.fail('Unexpected downstream operation: ' + name);
  };
  const server = createMcp(f.service, actor), client = new Client({ name: 'team-editorial-test', version: '1' });
  t.after(async () => { await client.close(); await server.close(); f.close(); });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    return { isError: result.isError === true, ...JSON.parse(result.content[0].text) };
  };
  const create = action === 'create';
  const args = { website: 'example', environment: 'development', requestKey: 'team-' + action, postType: type,
    reason: preview.reason, ...(create ? { title: preview.changes.post_title, slug: preview.changes.post_name,
      body: preview.changes.post_content } : { status: preview.changes.post_status,
      recordId: preview.post_id, expectedSnapshotSha256: read.snapshot_sha256 }) };
  const prepare = () => call(create ? 'prepare_content_draft' : 'prepare_content_status', args);
  return { ...f, call, prepare, qa, request, endpoint, calls };
}

for (const type of ['page', 'post']) for (const action of ['create', 'publish', 'unpublish']) {
  test('MCP ' + type + ' ' + action + ' is attributed, bound and preflight-only', async t => {
    const f = await fixture(t, action, type), op = await f.prepare();
    assert.equal(op.isError, false, JSON.stringify(op.error));
    assert.equal(op.requestedBy, actor.subject);
    assert.equal(op.status, 'blocked');
    assert.equal(op.error.code, 'EDITORIAL_QA_UNQUALIFIED');
    assert.equal(op.preview.after.post_status, action === 'publish' ? 'publish' : 'draft');
    assert.equal(op.preview.target.post_type, type);
    assert.deepEqual(op.editorialReadiness, { profileVerified: true, requestSha256: delegationDigest(f.request),
      protectedQA: 'not-qualified', executionEnabled: false });
    assert.equal(op.planDigest, undefined);
    assert.equal(f.store.get(op.id).qaProof, undefined);
    assert.equal((await f.prepare()).id, op.id);
    assert.equal((await f.call('approve_operation', { operationId: op.id, planDigest: 'a'.repeat(64) })).isError, true);
    assert.equal((await f.call('execute_operation', { operationId: op.id })).isError, true);
    assert.deepEqual(f.calls, [toolNames.site, toolNames.contentRecord, toolNames.editPreview, toolNames.editMigration]);
    const rows = f.store.db.prepare("SELECT subject,identity,outcome FROM audit WHERE operation=? AND event='content:editorial-preview' ORDER BY seq").all(op.id);
    assert.deepEqual(rows.map(x => x.outcome), ['attempted', 'preview-only']);
    assert(rows.every(x => x.subject === actor.subject && JSON.parse(x.identity).googleSubject === actor.googleSubject));
    assert.equal(f.state.backups, 0);
  });
}

test('unauthorized members, different sites, IDs and unenrolled creation routes cannot qualify', async t => {
  const f = await fixture(t, 'create', 'post');
  f.policy.members[0].enabled = false;
  assert((await f.prepare()).isError);
  assert.deepEqual(f.calls, []);
  const other = await fixture(t, 'create', 'post', { url: 'https://another.example.invalid' });
  assert.equal((await other.prepare()).error.code, 'EDITORIAL_FIXTURE_ONLY');
  assert.deepEqual(other.calls, []);
  const changed = await fixture(t, 'publish', 'page');
  changed.state.id = 2;
  assert.equal((await changed.prepare()).error.code, 'EDITORIAL_FIXTURE_ONLY');
  assert.deepEqual(changed.calls, [toolNames.site]);
  const legacy = await fixture(t, 'create', 'page', { backup: 'updraft' });
  const blocked = await legacy.prepare();
  assert.equal(blocked.error.code, 'BACKUP_UNQUALIFIED');
  assert.equal(blocked.editorialReadiness, undefined);
  const missing = await fixture(t, 'unpublish', 'post');
  delete missing.qa.policy.editorialProfiles;
  const unqualified = await missing.prepare();
  assert.equal(unqualified.error.code, 'EDITORIAL_QA_UNQUALIFIED');
  assert.equal(unqualified.editorialReadiness, undefined);
  assert.equal(unqualified.planDigest, undefined);
});


// Simulate retained provider responses only. These deliberately bypass neither
// the SDK's write denial nor the need for a protected runtime and approval.
async function observer(t, action, type) {
  const f = await fixture(t, action, type), op = await f.prepare();
  const { request, endpoint, qa, service } = f;
  const { review } = request;
  const id = review.target.post_id || 111;
  const snapshot = { ...review.candidate_snapshot, post_id: id, post_record_sha256: 'd'.repeat(64) };
  const status = snapshot.core.post_status;
  const path = status === 'publish' ? '/' + snapshot.core.post_name + '/' : '/?' + (type === 'post' ? 'p' : 'page_id') + '=' + id;
  endpoint.read = { success: true, snapshot, affected_paths: [path], snapshot_sha256: delegationDigest(snapshot) };
  endpoint.state = { state: 'completed', operation_id: review.operation_id, changed: true, site_id: 1,
    site_url: editorialFixtureUrl, post_id: id, installed_sha256: endpoint.read.snapshot_sha256,
    rollback_available: action !== 'create', error_code: '' };
  const target = f.store.get(op.id).target, session = await service.session(actor, target, 'read', op.id);
  t.after(() => session.close());
  const probes = [];
  const publicProbe = async (url, authorize, options) => {
    authorize(); probes.push(url);
    assert.equal(url, editorialFixtureUrl + '/editorial-sample/');
    const html = status === 'publish' ? '<h1>Privacy</h1><div class="entry-content">Native original</div>' : '<h1>Not found</h1>';
    return responseEvidence(url, status === 'publish' ? 200 : 404, Buffer.from(html), {}, options);
  };
  const observation = { session, qa, request, execution: structuredClone(endpoint.state),
    requestSha256: op.editorialReadiness.requestSha256, publicProbe };
  return { ...f, probes, observation, id, inspect: overrides => inspectEditorialReadback({ ...observation, ...overrides }) };
}

for (const type of ['page', 'post']) for (const action of ['create', 'publish', 'unpublish']) {
  test('independent ' + type + ' ' + action + ' observer checks assigned ID, retained state and exact visibility', async t => {
    const f = await observer(t, action, type);
    const observed = await f.inspect();
    assert.equal(observed.status, action === 'publish' ? 'publish' : 'draft');
    assert.equal(observed.postType, type);
    assert.equal(observed.recordId, f.id);
    assert.equal(observed.visibility, action === 'create' ? 'draft-readback-only' : action === 'publish' ? 'published' : 'withdrawn');
    assert.equal(f.probes.length, action === 'create' ? 0 : 1);
    assert.deepEqual(f.calls.slice(-3), [toolNames.site, toolNames.editStatus, toolNames.contentRecord]);
    assert(!f.calls.includes(toolNames.sync));
    assert.equal(f.state.backups, 0);
    assert.equal(f.store.get(f.observation.session.operation).status, 'blocked');
    if (action !== 'create') {
      const badProbe = async (url, authorize, options) => responseEvidence(url, 200, Buffer.from('<h1>Wrong page</h1>'), {}, options);
      await assert.rejects(f.inspect({ publicProbe: badProbe }), { code: 'EDITORIAL_READBACK' });
    }
  });
}

test('reject substituted requests, operators, retained outcomes, IDs, drafts with changed bytes or an activated field', async t => {
  const f = await observer(t, 'create', 'post');
  const { execution, session } = f.observation;
  const bad = { code: 'EDITORIAL_READBACK' };
  await assert.rejects(f.inspect({ requestSha256: 'b'.repeat(64) }), bad);
  const second = await f.service.session(actor, session.target, 'read', 'another-operation');
  t.after(() => second.close());
  await assert.rejects(f.inspect({ session: second }), bad);
  const other = { ...actor, subject: 'google-oauth2|321', googleSubject: '321', verifiedEmail: 'other@mrnwebdesigns.com' };
  f.policy.members.push({ subject: other.subject, enabled: true });
  const alternate = await f.service.session(other, session.target, 'read', session.operation);
  t.after(() => alternate.close());
  await assert.rejects(f.inspect({ session: alternate }), bad);
  session.contentOperation = { id: '99999999-9999-4999-8999-999999999999', digest: 'd'.repeat(64) };
  await assert.rejects(f.inspect(), bad);
  delete session.contentOperation;
  for (const mismatch of [{ site_id: 2 }, { operation_id: '99999999-9999-4999-8999-999999999999' },
    { rollback_available: true }, { post_id: 1111 }, { installed_sha256: 'f'.repeat(64) }]) {
    await assert.rejects(f.inspect({ execution: { ...execution, ...mismatch } }), bad);
  }
  const original = structuredClone(f.endpoint.read);
  for (const mutate of [
    x => { x.core.post_status = 'publish'; }, x => { x.core.post_title += ' altered'; },
    x => { x.acf_values = { field_unapproved: 'extra' }; }, x => { x.runtime.stylesheet = 'another-theme'; },
  ]) {
    const altered = structuredClone(original);
    mutate(altered.snapshot);
    altered.snapshot_sha256 = delegationDigest(altered.snapshot);
    f.endpoint.read = altered;
    f.endpoint.state = { ...execution, installed_sha256: altered.snapshot_sha256 };
    await assert.rejects(f.inspect({ execution: f.endpoint.state }));
  }
});
