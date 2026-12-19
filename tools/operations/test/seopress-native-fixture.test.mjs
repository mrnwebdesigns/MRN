// Offline fixture admission only; never claim signed MainWP or editing acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./runtime/seopress-wordpress.php', import.meta.url));
const run = (mode, extra = {}) => spawnSync('php', [script, mode], {
  encoding: 'utf8', env: { PATH: process.env.PATH, ...extra },
});
test('current SEOPress driver is syntactically valid and refuses unowned execution', () => {
  const lint = spawnSync('php', ['-l', script], { encoding: 'utf8' });
  assert.equal(lint.status, 0);
  for (const [mode, env] of [['observe', {}], ['initialize', {}],
    ['unsupported', { MRN_DISPOSABLE_API_FIXTURE: '1' }]]) {
    const result = run(mode, env);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'SEOPRESS_FIXTURE_ENVIRONMENT_REQUIRED\n');
  }
});
test('current SEOPress driver rejects missing or substituted configuration before WordPress boot', () => {
  for (const hash of ['', 'foreign-private-value', '0'.repeat(64)]) {
    const result = run('observe', { MRN_DISPOSABLE_API_FIXTURE: '1', MRN_SEOPRESS_CONFIG_SHA256: hash });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    const row = JSON.parse(result.stderr);
    assert.deepEqual(Object.keys(row).sort(), ['error_class', 'error_file', 'error_line', 'error_sha256', 'identity_checks', 'result', 'stage']);
    assert.equal(row.result, 'FAIL');
    assert.equal(row.stage, 'configuration');
    assert.equal(row.error_class, 'RuntimeException');
    assert.match(row.error_sha256, /^[a-f0-9]{64}$/);
    assert.ok(!result.stderr.includes('foreign-private-value'));
  }
});
