import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Registry, digest, registryTargetSchema } from '../src/contracts.mjs';
import { delegationDigest } from '../src/delegation.mjs';
import { contentQaPolicySchema, ProtectedContentQa } from '../src/content-qa.mjs';
import { MainwpSession, toolNames } from '../src/mainwp.mjs';
import { operationsScopes } from '../src/scopes.mjs';
import { prepareEditorialPortfolio } from '../src/editorial-portfolio.mjs';
import { contentQaFixture, profile } from './fixtures/content.mjs';

const actor = id => ({ subject: 'google-oauth2|' + id, identityProvider: 'google-oauth2', googleSubject: String(id),
  scopes: operationsScopes, expiresAt: Date.now() + 60000, hostedDomain: 'mrnwebdesigns.com', verifiedEmail: id + '@mrnwebdesigns.com', googleConnection: 'con_Test' });
const staff = () => ({ version: 1, members: [11, 22].map(i => ({ subject: actor(i).subject, enabled: true })) });
const makeRegistry = data => new Registry(() => data, staff, { approvedTeam: true });
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'mrn-editorial-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(file, value) {
    const bytes = JSON.stringify(value) + '\n';
    writeFileSync(join(root, file), bytes, { mode: 0o600 });
    return digest(bytes);
  }
  const bindings = [], targets = [], policies = [];
  for (const id of [901, 902]) {
    const url = 'https://site-' + id + '.example.org';
    bindings.push({ site_id: id, url: url + '/', environment: 'production', task_id: id + 200, mechanism_sha256: 'd'.repeat(64) });
    for (const field of ['post_title', 'post_content', 'post_excerpt']) {
      const target = { kind: 'post', post_type: id === 901 ? 'page' : 'post', post_id: 20, field };
      const site = { site_url: url, site_id: id, target };
      const dir = 'profiles/owner-' + id + '-20-' + field + '/';
      mkdirSync(join(root, dir), { recursive: true });
      const full = { ...site, selector: 'main', descriptor: { ...profile, id: 'post-' + id + '-' + field, covered_fields: [field] } };
      const pin = { ...site, profile_sha256: delegationDigest(full) };
      const path = dir + 'enrollment.json';
      const hash = put(path, { ...pin, schema: 1, enabled: true, kind: 'mrn-owner-content-enrollment-v1' });
      const policy = { schema: 1, repository: 'mrnwebdesigns/mrn-code-qa-runner', repository_id: 1416143362,
        enabled: true, profiles: [full], approval: { environment: 'mrn-content-approval' }, owner_content_enrollment: { path, sha256: hash } };
      policies.push({ path: dir + 'policy.json', policy });
      targets.push({ ...pin, registry_sha256: hash, transport_sha256: put(dir + 'transport.json', { fixture: id, field }) });
    }
  }
  function prepare() {
    put('profiles/owner-content-targets.json', { schema: 1, targets });
    for (const { path, policy } of policies) put(path, policy);
    return prepareEditorialPortfolio(root, bindings);
  }
  return { bindings, targets, policies, prepare };
}

test('the same approved team can target two production sites with different post types and matching provider pins', t => {
  const { prepare, targets } = setup(t);
  const { registry, gatewayProfiles, providerProfiles, providerPins, recoverySites } = prepare();
  const access = makeRegistry(registry);
  const policy = contentQaPolicySchema.parse({ ...contentQaFixture().policy, profiles: gatewayProfiles });
  const qa = new ProtectedContentQa(null, policy);
  assert.equal(registry.websites.length, 2);
  assert.equal(providerProfiles.length, 6);
  for (const person of [actor(11), actor(22)]) for (const [index, entry] of targets.entries()) {
    const resolved = access.resolve(person, entry.site_url, 'production', 'content');
    assert.equal(registryTargetSchema.parse(resolved).mainwpSiteId, entry.site_id);
    assert.equal(resolved.backup, 'mainwp-native');
    const pin = providerPins[entry.site_id];
    assert.equal(pin.url, entry.site_url);
    assert.deepEqual(recoverySites[entry.site_id], { url: entry.site_url + '/', task_id: entry.site_id + 200, mechanism_sha256: 'd'.repeat(64) });
    assert.ok(pin.profiles.includes(delegationDigest(providerProfiles[index])));
    assert.equal(qa.profile(entry.site_url, entry.target, providerProfiles[index].descriptor).selector, 'main');
    assert.throws(() => qa.profile(entry.site_url, { ...entry.target, post_id: 21 }, providerProfiles[index].descriptor), { code: 'CONTENT_TARGET_UNQUALIFIED' });
  }
  const resolve = person => access.resolve(person, targets[0].site_url, 'production', 'content');
  assert.throws(() => resolve(actor(33)), { code: 'TARGET_UNAVAILABLE' });
  assert.throws(() => resolve({ ...actor(11), scopes: ['mrn:operations'] }), { code: 'INSUFFICIENT_SCOPE' });
  assert.throws(() => resolve({ ...actor(11), googleSubject: '22' }), { code: 'AUTH_REQUIRED' });
  const saved = resolve(actor(11));
  registry.websites[0].environments[0].mainwpSiteId = 903;
  assert.throws(() => access.current(actor(11), saved, 'content'), { code: 'TARGET_CHANGED' });
  registry.websites[0].environments[0].mainwpSiteId = 902;
  assert.throws(() => access.data(), { code: 'REGISTRY_INVALID' });
});

test('a new MainWP pairing at the same URL cannot reach preview, sync, backup or execution', async t => {
  const { prepare, targets } = setup(t);
  const registry = makeRegistry(prepare().registry);
  const person = actor(11);
  const selected = registry.resolve(person, targets[0].site_url, 'production', 'content');
  const calls = [], audits = [];
  let id = 900;
  const session = new MainwpSession({
    readResource: async () => ({ contents: [{ text: JSON.stringify({ connected: true, dashboardHost: 'wpcontrol.mrndev.io', abilitiesCount: 1 }) }] }),
    listTools: async () => ({ tools: [{ name: toolNames.site }] }),
    callTool: async req => {
      calls.push(req.name);
      return { content: [{ type: 'text', text: JSON.stringify({ url: selected.url, id, status: 'connected' }) }] };
    },
  }, registry, { audit: a => audits.push(a.subject) }, person, selected, { action: 'content' });
  await assert.rejects(session.resolveSite(), { code: 'TARGET_CHANGED' });
  assert.equal(session.siteId, null);
  id = 901;
  assert.equal((await session.resolveSite()).id, 901);
  id = 999;
  await assert.rejects(session.resolveSite(), { code: 'TARGET_CHANGED' });
  assert.equal(session.siteId, null);
  assert.deepEqual(calls, [toolNames.site, toolNames.site, toolNames.site]);
  assert.deepEqual([...new Set(audits)], [person.subject]);
});

test('an operator-pinned empty MEMORY schema follows only its native recovery task', t => {
  const f = setup(t);
  const pin = digest('fixture empty MEMORY table schema');
  f.bindings[0].empty_memory_ddl_sha256 = pin;
  const { recoverySites, ...rest } = f.prepare();
  assert.deepEqual(recoverySites[901], { url: f.bindings[0].url, task_id: 1101,
    mechanism_sha256: f.bindings[0].mechanism_sha256, empty_memory_ddl_sha256: pin });
  assert.deepEqual(recoverySites[902], { url: f.bindings[1].url, task_id: 1102,
    mechanism_sha256: f.bindings[1].mechanism_sha256 });
  assert.equal(JSON.stringify(rest).includes(pin), false);
});

for (const [label, alter] of [
  ['missing schema digest value', f => { f.bindings[0].empty_memory_ddl_sha256 = null; }],
  ['short schema digest', f => { f.bindings[0].empty_memory_ddl_sha256 = 'a'.repeat(63); }],
  ['malformed schema digest', f => { f.bindings[0].empty_memory_ddl_sha256 = 'G'.repeat(64); }],
  ['schema digest from request target', f => { f.targets[0].empty_memory_ddl_sha256 = 'a'.repeat(64); }],
  ['missing native task', f => { delete f.bindings[0].task_id; }],
  ['shared task', f => { f.bindings[1].task_id = f.bindings[0].task_id; }],
  ['nonproduction', f => { f.bindings[0].environment = 'staging'; }],
  ['different URL', f => { f.bindings[0].url = 'https://wrong.example.org'; }],
  ['different MainWP site', f => { f.targets[1].site_id = 902; }],
  ['duplicate target', f => { f.targets.push(f.targets[0]); }],
  ['target without pins', f => { f.targets.splice(0, 3); }],
  ['changed asset registry', f => { f.targets[0].registry_sha256 = 'c'.repeat(64); }],
  ['changed transport', f => { f.targets[0].transport_sha256 = 'd'.repeat(64); }],
  ['wrong signing repository', f => { f.policies[1].policy.repository_id++; }],
  ['approval automation', f => { f.policies[0].policy.approval.mode = 'fixture'; }],
  ['changed selector', f => { f.policies[1].policy.profiles[0].selector = '.other'; }],
  ['field swap', f => { f.targets[0].target.field = 'post_content'; }],
]) test('refuse portfolio preparation with ' + label, t => {
  const f = setup(t); alter(f); assert.throws(f.prepare);
});
