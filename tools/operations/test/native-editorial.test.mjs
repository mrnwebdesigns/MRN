// Offline composition boundaries only; this is never native acceptance evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkNativeEditorial, editorialFailure } from './runtime/native-editorial.mjs';
import { nativeProfileCapturePhp } from './runtime/native-content.mjs';
function fixture({ mutate = false } = {}) {
  const calls = []; let prepared = 0, fingerprints = 0;
  const snapshot = { post_title: 'Owned title', post_content: '<p>Owned body.</p>' };
  return { calls, input: {
    fixture: { runtimeProvider: {}, profiles: ['post_title', 'post_content'].map(field => ({ target: { field } })),
      stats: { qa: 2, backups: 0, claims: 0, evidence: [] },
      fingerprint() { fingerprints++; return mutate && fingerprints % 2 === 0 ? 'changed' : 'original'; }, auditRequests(rows) { return rows.length; } },
    token: async sub => sub,
    async call(person, method, params) {
      calls.push({ person, method, name: params.name });
      if (params.name === 'approve_operation' && person === '222222') return { body: { result: { isError: true } } };
      assert.ok(!['execute_operation', 'approve_operation'].includes(params.name), 'Preview crossed approval/execution boundary');
      const values = { inspect_content_record: { snapshot, snapshot_sha256: 'a'.repeat(64) },
        prepare_content_edit: { id: String(++prepared) }, get_operation: { id: params.arguments.operationId, status: 'prepared', planDigest: 'b'.repeat(64) } };
      return values[params.name];
    }, toolResult: value => value, pass() {}, service: { jobs: { async get() {} } }, store: {}, report: {}, network: () => [] } };
}
async function preview(body) {
  const previous = process.env.MRN_EDITORIAL_PREVIEW_ONLY; process.env.MRN_EDITORIAL_PREVIEW_ONLY = '1';
  try { return await body(); } finally { if (previous === undefined) delete process.env.MRN_EDITORIAL_PREVIEW_ONLY; else process.env.MRN_EDITORIAL_PREVIEW_ONLY = previous; }
}
test('keyless preview composition never approves, executes or starts a backup', async () => preview(async () => {
  const f = fixture(); await checkNativeEditorial(f.input);
  assert.equal(f.input.report.contentWriteVerified, false);
  assert.equal(f.input.report.childPostAndMetadataUnchanged, true);
  assert.ok(f.calls.every(x => x.name !== 'execute_operation' && (x.name !== 'approve_operation' || x.person === '222222')));
}));
test('preview refuses changed target metadata instead of declaring a read-only pass', async () => preview(async () => {
  await assert.rejects(checkNativeEditorial(fixture({ mutate: true }).input), /EDITORIAL_PREVIEW_MUTATED_POST_OR_META/);
}));
test('captured renderer options cannot include credential or authentication surfaces', () => {
  const source = Object.fromEntries(['content-acf.php', 'content-fields.php', 'content-records.php'].map(x => [`child/${x}`, 'a'.repeat(64)]));
  for (const name of ['api_key', 'client_secret', 'cookie', 'cron', 'license_key', 'session', 'password'])
    assert.throws(() => nativeProfileCapturePhp(1, source, [name]));
  assert.ok(nativeProfileCapturePhp(1, source, ['blogname']).includes('Owned Child only'));
});

test('private fixture diagnostics expose only a closed classification', () => {
  const error = { status: 255, stderr: 'RuntimeException: Unrepresentable fixture metadata; password=must-never-appear', stdout: 'private-profile', cmd: 'private-command-arguments' };
  const result = editorialFailure(error, 'capture-profile');
  assert.equal(result.reason, 'Unrepresentable fixture metadata');
  assert.ok(!/must-never-appear|private-profile|private-command-arguments/.test(JSON.stringify(result)));
});
