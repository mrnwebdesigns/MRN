// Only the disposable integration uses these auxiliary checkouts. Keep the
// original source evidence and write runner independent of the actual runtime.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { editorialTransportRevision } from './native-editorial.mjs';

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
export function existingTransport(root, baseline) {
  const { transport } = JSON.parse(readFileSync(new URL('./protected-editorial-sources.json', import.meta.url)));
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=no'), '');
  return editorialTransportRevision(baseline, transport, {
    commit: git(root, 'rev-parse', 'HEAD'), parent: git(root, 'rev-parse', 'HEAD^'),
    packageLockSha256: createHash('sha256').update(readFileSync(join(root, 'package-lock.json'))).digest('hex'),
    changedFiles: git(root, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\n'),
  });
}

// The provider's independent checkouts verify this same revision in both
// prepare-node-acquisition.py and node-acquisition-control.py.
export function acquisitionRunner(root, lock) {
  const commit = 'd9f2eba47efd27bcc3e5ee04c3c7eeaf0b3d11a1';
  assert.equal(lock.provider.commit, '97cabd8cca9ee4b24fa1022c1424c3cde5ed4d47');
  assert.equal(lock.runner.repository, 'mrnwebdesigns/mrn-code-qa-runner');
  assert.equal(lock.runner.commit, '29334524aabd8040b0bb68c0ded3176ee85ca7da');
  assert.equal(git(root, 'rev-parse', 'HEAD'), commit);
  assert.equal(git(root, 'status', '--porcelain'), '');
  return { repository: lock.runner.repository, commit };
}
