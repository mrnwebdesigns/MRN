import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setup, actor as original } from './helpers.mjs';
import { digest } from '../src/contracts.mjs';
import { createHttpServer } from '../src/http.mjs';
import { response } from './fixtures/mainwp.mjs';
import { toolNames } from '../src/mainwp.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';

const actor = { ...original, subject: 'google-oauth2|123', googleSubject: '123', identityProvider: 'google-oauth2',
  googleConnection: 'con_fixture', hostedDomain: 'mrnwebdesigns.com', verifiedEmail: 'fixture@mrnwebdesigns.com' };
const reader = { ...actor, scopes: ['mrn:operations'] };
const colleague = { ...actor, subject: 'google-oauth2|456', googleSubject: '456', verifiedEmail: 'other@mrnwebdesigns.com' };
const target = { website: 'example', environment: 'development', path: 'wp-content/themes/demo/style.css' };
const before = '.hero { color: navy; }';
const css = { ...target, expectedSha256: digest(before), content: '.hero { color: teal; }', requestKey: 'sample', reason: 'Contrast' };
const reads = ['list_websites','inspect_website','read_website_details','search_website_content','read_website_content','website_history','get_operation'];
const edits = ['inspect_content_record','prepare_content_edit','approve_operation','execute_operation','prepare_rollback'];
const previews = ['prepare_content_draft','prepare_content_status'];
const requests = ['inspect_theme_css','prepare_css_request','propose_css_change'];

async function team(t, { lifecycle = true, styles = true } = {}) {
  const f = setup({ approvedTeam: true }); t.after(f.close);
  const { service, policy, client } = f;
  policy.members = [actor, colleague].map(({ subject }) => ({ subject, enabled: true, grants: [] }));
  const call = client.callTool.bind(client);
  client.callTool = async req => {
    if (req.name !== toolNames.codeInspect) return call(req);
    assert.equal(req.arguments.path, target.path);
    assert.equal(req.arguments.include_content, true);
    assert.equal(req.arguments.site_id, f.state.id);
    return response({ success: true, exists: true, bytes: Buffer.byteLength(before), sha256: digest(before),
      content_base64: Buffer.from(before).toString('base64'), code_storage: { backup_ready: true, atomic_ready: true } });
  };
  Object.assign(service, { editorialSurface: true, readOnlyCodeInspection: false, writesEnabled: false,
    teamEditorial: lifecycle, teamCssRequests: styles, verifyStaff: async who => service.registry.member(who),
    contentWorkflow: new ContentWorkflow(service, { qa: null }),
    ...(styles ? { teamCssSource: {}, teamCssQa: { policy: { profiles: [{
      siteUrl: 'https://example.test/', paths: [target.path], source: { mode: 'unversioned' },
    }] } } } : {}) });
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(done => reservation.close(done));
  const server = createHttpServer({ service, authenticate: async () => principal, publicUrl: 'http://127.0.0.1:' + port + '/mcp',
    issuer: 'https://id.invalid' });
  let principal = actor;
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(done => server.close(done)));
  const url = 'http://127.0.0.1:' + server.address().port + '/mcp';
  async function rpc(method, params = {}) {
    const res = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer local-fixture',
      'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    assert.equal(res.status, 200);
    return res.json();
  }
  return { ...f, as: who => { principal = who; }, rpc, tool: async (name, args = {}, rejected = false) => {
    const x = await rpc('tools/call', { name, arguments: args });
    if (rejected) { assert.ok(x.error || x.result?.isError, name); return x; }
    assert.equal(x.error, undefined);
    assert.ok(!x.result.isError, x.result.content[0].text);
    return JSON.parse(x.result.content[0].text);
  } };
}
test('HTTP team additions are independently admitted and never expose a general code or release tool', async t => {
  for (const [lifecycle, styles] of [[true,false],[false,true],[true,true]]) {
    const f = await team(t, { lifecycle, styles });
    const { result } = await f.rpc('tools/list');
    assert.deepEqual(result.tools.map(x => x.name).sort(),
      [...reads, ...edits, ...(lifecycle ? previews : []), ...(styles ? requests : [])].sort());
    for (const tool of result.tools.filter(x => previews.includes(x.name) || requests.includes(x.name))) {
      assert.deepEqual(tool.securitySchemes, [{ type: 'oauth2', scopes: actor.scopes }]);
      assert.deepEqual(tool.securitySchemes, tool._meta.securitySchemes);
      assert.equal(tool.inputSchema.additionalProperties, false);
    }
    for (const hidden of ['approve_code_source','inspect_website_code','prepare_code_edit','prepare_repair','prepare_content_core_edit'])
      await f.tool(hidden, {}, true);
  }
});
test('team chat reads, previews exact CSS, isolates requesters, and cannot execute via editorial approval', async t => {
  const f = await team(t);
  const { result: sites } = await f.rpc('tools/call', { name: 'list_websites', arguments: {} });
  assert.match(sites._meta['mrn/auditReceipt'], /^mrn-read:/);
  assert.match(sites.content[0].text, /example.test/);
  const file = await f.tool('inspect_theme_css', target);
  assert.equal(file.content, before); assert.match(file.auditReceipt, /^mrn-read:/);
  await f.tool('prepare_css_request', { ...css, branch: 'main' }, true);
  const proposal = await f.tool('prepare_css_request', css);
  assert.equal(proposal.preview.before, before); assert.equal(proposal.preview.after, css.content);
  const op = { operationId: proposal.id }, review = { ...op, planDigest: proposal.planDigest };
  await f.tool('approve_operation', review, true);
  await f.tool('execute_operation', op, true);
  await f.tool('prepare_rollback', { ...op, requestKey: 'rb' }, true);
  await f.tool('propose_css_change', review, true);
  await f.tool('propose_css_change', { ...review, userConfirmed: true }, true);
  assert.equal((await f.tool('get_operation', op)).status, 'request_preview');
  for (const other of [colleague, reader]) {
    f.as(other);
    await f.tool('get_operation', op, true);
    const history = await f.tool('website_history', { website: target.website });
    assert.ok(!JSON.stringify(history).includes(proposal.id));
  }
  await f.tool('inspect_theme_css', target, true);
  await f.tool('prepare_css_request', css, true);
  assert.equal(f.state.mutations, 0); assert.equal(f.state.backups, 0);
  assert.ok(!f.state.calls.includes(toolNames.sync));
});

test('request history rechecks exact CSS enrollment and hides pending content from other identities and read-only sessions', async t => {
  const f = await team(t);
  const proposal = await f.tool('prepare_css_request', css);
  const website = f.registry.resolve(actor, 'example', 'development');
  const pending = f.store.create('operation', actor, website, { workflow: 'content', status: 'blocked', editorial: 'create' });
  assert.equal((await f.tool('get_operation', { operationId: pending.id })).id, pending.id);
  f.service.teamCssQa.policy.profiles[0].paths = ['wp-content/themes/demo/other.css'];
  await f.tool('get_operation', { operationId: proposal.id }, true);
  const retained = await f.tool('website_history', { website: 'example' });
  assert.ok(retained.some(row => row.id === pending.id));
  assert.ok(!retained.some(row => row.id === proposal.id));
  for (const other of [reader, colleague]) {
    f.as(other);
    await f.tool('get_operation', { operationId: pending.id }, true);
    assert.deepEqual(await f.tool('website_history', { website: 'example' }), []);
  }
});
