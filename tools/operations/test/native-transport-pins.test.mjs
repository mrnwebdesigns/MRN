import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { editorialTransportRevision } from './runtime/native-editorial.mjs';

const file = name => readFileSync(new URL('../' + name, import.meta.url));
const read = name => JSON.parse(file('test/runtime/' + name));
const original = read('sources.json');
const accepted = read('protected-editorial-sources.json').transport;
const immutableSourceSha256 = createHash('sha256').update(file('test/runtime/sources.json')).digest('hex');
const workflow = readFileSync(new URL('../../../.github/workflows/operations-ci.yml', import.meta.url), 'utf8');
const step = workflow.split('- name: Read immutable integration inputs')[1]?.split('- name: Request existing read-only access')[0];
const script = step?.match(/node --input-type=module <<'JS'\n([\s\S]*?)\n          JS/)?.[1];
assert.ok(script, 'Exercise the actual native fixture checkout entry point');
const editorialStep = workflow.split('- name: Read immutable editorial inputs without changing existing source pins')[1]?.split('- name: Read existing private fixture sources')[0];
const editorialScript = editorialStep?.match(/node --input-type=module <<'JS'\n([\s\S]*?)\n          JS/)?.[1];
assert.ok(editorialScript, 'Exercise the actual editorial checkout entry point');
function checkout(t, candidate = accepted, { editorial = false, protectedMode = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'mrn-native-transport-pins-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, 'tools/operations/test/runtime');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'sources.json'), file('test/runtime/sources.json'));
  writeFileSync(join(directory, 'editorial-sources.json'), file('test/runtime/editorial-sources.json'));
  const protectedSources = read('protected-editorial-sources.json');
  protectedSources.transport = candidate;
  writeFileSync(join(directory, 'protected-editorial-sources.json'), JSON.stringify(protectedSources));
  const output = join(root, 'outputs'); writeFileSync(output, '', { mode: 0o600 });
  execFileSync(process.execPath, ['--input-type=module', '-e', editorial ? editorialScript : script], {
    cwd: root, env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, EDITORIAL_PROTECTED_QA: String(protectedMode) },
    timeout: 10000, stdio: 'pipe',
  });
  return Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map(row => row.split('=')));
}
test('native default reuses accepted lock-only transport while preserving original source pins', t => {
  const result = checkout(t);
  assert.equal(original.transport.commit, 'bc3ede0e0765141653f4303c5237e5041d01141e');
  assert.equal(accepted.commit, '05e39165e07680c4802c186f2fcf0697a4b0de61');
  assert.equal(result.transport, original.transport.commit);
  assert.equal(result.runtimeTransport, accepted.commit);
  assert.deepEqual(Object.keys(result).sort(), ['managementWorker','provider','runner','runtimeTransport','transport']);
  for (const key of ['provider', 'runner', 'managementWorker']) assert.equal(result[key], original[key].commit);
  assert.equal(createHash('sha256').update(file('test/runtime/sources.json')).digest('hex'), immutableSourceSha256);
});
test('native checkout refuses unbound, cross-repository or unknown transport pin fields', t => {
  for (const mutation of [{ baselineCommit: 'a'.repeat(40) }, { repository: 'other/transport' },
    { commit: 'invalid' }, { packageLockSha256: 'invalid' }, { extra: true }])
    assert.throws(() => checkout(t, { ...accepted, ...mutation }));
});
test('the reused runtime requires the original parent, exact lock and no application changes', () => {
  const observed = { commit: accepted.commit, parent: original.transport.commit,
    packageLockSha256: accepted.packageLockSha256, changedFiles: ['package-lock.json'] };
  assert.deepEqual(editorialTransportRevision(original.transport, accepted, observed), accepted);
  for (const mutation of [{ parent: 'a'.repeat(40) }, { packageLockSha256: 'b'.repeat(64) },
    { changedFiles: ['package-lock.json', 'src/index.ts'] }])
    assert.throws(() => editorialTransportRevision(original.transport, accepted, { ...observed, ...mutation }));
});

test('native compatible checkout retains its original parent for strict lock-only provenance', () => {
  const checkoutStep = workflow.split('- name: Check out the canonical MCP transport')[1]?.split('- name: Check out the qualified acquisition runner')[0];
  assert.ok(checkoutStep);
  assert.match(checkoutStep, /\n\s+fetch-depth:\s*2\s*\n/);
  assert.match(checkoutStep, /\n\s+persist-credentials:\s*false\s*\n/);
  assert.ok(checkoutStep.includes('ref: ${{ steps.sources.outputs.runtimeTransport }}'));
  const editorialWorkflow = workflow.split('\n  native-editorial:\n')[1];
  const editorialCheckout = editorialWorkflow?.match(/repository: mrnwebdesigns\/mainwp-mcp[\s\S]*?persist-credentials: false/)?.[0];
  assert.ok(editorialCheckout?.includes('ref: ${{ steps.sources.outputs.runtimeTransport }}'));
  assert.match(editorialCheckout, /\n\s+fetch-depth:\s*2\s*\n/);
});

test('editorial source pins stay frozen while both modes select the qualified runtime explicitly', t => {
  const keyless = read('editorial-sources.json');
  assert.equal(keyless.transport.commit, '6c6248615453d72b9de97221c3778df58dda9ad8');
  assert.equal(keyless.transport.packageLockSha256, '733a59c763cc9f87c05f354d3e89db9be5d0cbacb760ec1131a70fdf6e63b99a');
  for (const protectedMode of [false, true]) {
    const selected = protectedMode ? read('protected-editorial-sources.json') : keyless;
    const result = checkout(t, accepted, { editorial: true, protectedMode });
    assert.equal(result.transport, selected.transport.commit);
    assert.equal(result.runtimeTransport, accepted.commit);
    assert.deepEqual(Object.keys(result).sort(), ['provider','runner','runtimeTransport','transport',
      ...(selected.providerFixture ? ['providerFixture'] : [])].sort());
    for (const key of ['provider', 'runner']) assert.equal(result[key], selected[key].commit);
    for (const mutation of [{ baselineCommit: 'a'.repeat(40) }, { repository: 'other/transport' }, { extra: true }])
      assert.throws(() => checkout(t, { ...accepted, ...mutation }, { editorial: true, protectedMode }));
  }
});
