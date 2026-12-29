import { readFileSync } from 'node:fs';
import { delegationDigest } from '../src/delegation.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { setup, actor as legacyActor } from './helpers.mjs';
import { createHttpServer } from '../src/http.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import { retainProviderRead } from '../src/read-audit.mjs';
import { OpsError } from '../src/contracts.mjs';

const actor = { ...legacyActor, subject: 'google-oauth2|123', googleSubject: '123',
  identityProvider: 'google-oauth2', hostedDomain: 'mrnwebdesigns.com',
  googleConnection: 'con_Fixture', verifiedEmail: 'fixture@mrnwebdesigns.com' };
async function fixture(t) {
  const f = setup({ approvedTeam: true }); t.after(f.close);
  f.policy.members[0].subject = actor.subject;
  Object.assign(f.service, { editorialSurface: true, readOnlyCodeInspection: false,
    writesEnabled: false, verifyStaff: async () => {} });
  f.service.contentWorkflow = new ContentWorkflow(f.service, { qa: null });
  const reservation = createServer();
  await new Promise(done => reservation.listen(0, '127.0.0.1', done));
  const port = reservation.address().port;
  await new Promise(done => reservation.close(done));
  const url = 'http://127.0.0.1:' + port + '/mcp';
  const server = createHttpServer({ service: f.service, authenticate: async () => actor,
    publicUrl: url, issuer: 'https://identity.invalid' });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  t.after(() => new Promise(done => server.close(done)));
  const call = async (name, args = {}) => {
    const response = await fetch(url, { method: 'POST', headers: {
      authorization: 'Bearer unit-fixture', 'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }) });
    assert.equal(response.status, 200);
    return (await response.json()).result;
  };
  return { ...f, call };
}

test('editorial publication preserves all seven read receipts and matching provider attribution', async t => {
  const f = await fixture(t);
  const calls = [
    ['list_websites', 'list', {}],
    ['read_website_details', 'details', { website: 'example', section: 'updates' }],
    ['search_website_content', 'readContent', { website: 'example', kind: 'pages' }],
    ['read_website_content', 'readContent', { website: 'example', kind: 'pages', recordId: 7, view: 'core' }],
    ['inspect_website', 'inspect', { website: 'example' }],
    ['get_operation', 'get', { operationId: '00000000-0000-4000-8000-000000000001' }],
    ['website_history', 'history', { website: 'example' }],
  ];
  for (const [index, [name, method, args]] of calls.entries()) {
    const providerId = '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0');
    f.service[method] = async current => {
      assert.equal(current.subject, actor.subject);
      retainProviderRead(current, providerId);
      return name === 'website_history' ? [] : { marker: name };
    };
    const result = await f.call(name, args);
    assert.equal(result.isError, undefined, name);
    const receipt = result._meta?.['mrn/auditReceipt'];
    assert.match(receipt || '', /^mrn-read:[1-9][0-9]*$/, name);
    const value = JSON.parse(result.content[0].text);
    if (name !== 'website_history') assert.equal(value.auditReceipt, receipt);
    const row = f.store.db.prepare('SELECT * FROM audit WHERE seq=?').get(Number(receipt.split(':')[1]));
    assert.equal(row.subject, actor.subject);
    assert.equal(row.event, 'readonly:' + name);
    assert.equal(row.outcome, 'returned');
    const identity = JSON.parse(row.identity);
    assert.equal(identity.googleSubject, actor.googleSubject);
    assert.equal(identity.email, actor.verifiedEmail);
    assert.deepEqual(identity.providerReadIds, [providerId]);
  }
  assert.equal(f.state.mutations, 0); assert.equal(f.state.backups, 0);
});

test('editorial read receipts reject foreign identity traces, revoked membership and unavailable audit storage', async t => {
  const f = await fixture(t);
  for (const failure of ['identity', 'revoked', 'audit']) {
    f.service.verifyStaff = async () => {
      if (failure === 'revoked') throw new OpsError('AUTH_REQUIRED', 'Fixture membership revoked.');
    };
    const originalAudit = f.store.audit;
    if (failure === 'audit') f.store.audit = () => 0;
    f.service.readContent = async current => {
      retainProviderRead(failure === 'identity' ? { ...current, googleSubject: '456' } : current,
        '00000000-0000-4000-8000-000000000007');
      return { fixture: true };
    };
    const result = await f.call('read_website_content', { website: 'example', kind: 'pages', recordId: 7, view: 'core' });
    f.store.audit = originalAudit;
    assert.equal(result.isError, true, failure);
    assert.equal(result._meta?.['mrn/auditReceipt'], undefined);
    assert.equal(JSON.parse(result.content[0].text).error.code,
      { identity: 'DELEGATION_MISMATCH', revoked: 'AUTH_REQUIRED', audit: 'AUDIT_UNAVAILABLE' }[failure]);
  }
  assert.equal(f.store.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE event LIKE 'readonly:%'").get().n, 0);
});

test('editorial protected handlers are not relabeled as read-only receipts', async t => {
  const f = await fixture(t);
  f.service.inspectContent = async current => {
    retainProviderRead(current, '00000000-0000-4000-8000-000000000008');
    return { fixture: 'protected-content-dispatch' };
  };
  const result = await f.call('inspect_content_record', { website: 'example',
    target: { kind: 'post', post_type: 'page', post_id: 15, field: 'post_title' } });
  assert.equal(result.isError, undefined);
  assert.equal(result._meta?.['mrn/auditReceipt'], undefined);
  assert.equal(JSON.parse(result.content[0].text).fixture, 'protected-content-dispatch');
  assert.equal(f.store.db.prepare("SELECT COUNT(*) AS n FROM audit WHERE event LIKE 'readonly:%'").get().n, 0);
});

test('editorial ACF inspection links the exact delegated pair internally without issuing a public read receipt', async t => {
  const f = await fixture(t);
  const ids = ['00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022'];
  const args = { website: 'example', target: { kind: 'wordpress-content', post_type: 'page', post_id: 15 } };
  const vector = JSON.parse(readFileSync(new URL('./fixtures/content-management-v1.json', import.meta.url))).cases[0];
  const snapshot = structuredClone(vector.read.snapshot);
  Object.assign(snapshot, { site_id: 1, site_url: 'https://example.test', post_id: 15 });
  snapshot.core.post_title = 'fixture-private-heading';
  const audit = f.store.audit.bind(f.store);
  // Discovery can itself perform delegated reads. Those belong to its audit, not this record.
  f.service.discovery = { refresh: async current => retainProviderRead(current, '00000000-0000-4000-8000-000000000024') };
  for (const mode of ['missing', 'duplicate', 'foreign', 'extra', 'revoked', 'storage', 'ok']) {
    f.service.session = async current => ({
      allowSync: false,
      close: async () => {},
      resolveSite: async () => {
        retainProviderRead(current, ids[0]);
        return { id: 1, url: snapshot.site_url };
      },
      call: async name => {
        assert.equal(name, 'mrn_mainwp__read_content_record_v1');
        if (mode !== 'missing') retainProviderRead(mode === 'foreign' ? { ...current, googleSubject: '888' } : current,
          mode === 'duplicate' ? ids[0] : ids[1]);
        if (mode === 'extra') retainProviderRead(current, '00000000-0000-4000-8000-000000000023');
        return { ...vector.read, snapshot, snapshot_sha256: delegationDigest(snapshot) };
      },
    });
    f.service.verifyStaff = async () => { if (mode === 'revoked') throw new OpsError('AUTH_REQUIRED', 'Revoked.'); };
    f.store.audit = mode === 'storage' ? () => 0 : audit;
    const response = await f.call('inspect_content_record', args);
    assert.equal(response._meta?.['mrn/auditReceipt'], undefined);
    if (mode !== 'ok') {
      assert.equal(response.isError, true, mode);
      assert.equal(JSON.parse(response.content[0].text).error.code,
        mode === 'foreign' ? 'DELEGATION_MISMATCH' : mode === 'revoked' ? 'AUTH_REQUIRED' : 'AUDIT_UNAVAILABLE');
      assert(!JSON.stringify(response).includes('fixture-private-heading'));
    } else {
      assert.equal(response.isError, undefined);
      assert.deepEqual(JSON.parse(response.content[0].text).snapshot, snapshot);
    }
  }
  const rows = f.store.db.prepare("SELECT * FROM audit WHERE event='content:inspect-record'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, actor.subject);
  assert.deepEqual(JSON.parse(rows[0].identity).providerReadIds, ids);
  assert(!JSON.stringify(rows).includes('fixture-private-heading'));
});
