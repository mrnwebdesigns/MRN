import assert from 'node:assert/strict';
import { chmodSync, statSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { claimProfileRequest, profileRoute } from './runtime/access-profile-trigger.mjs';

const enabled = 'github-disposable-profile-only', target = 'https://wpcontrol.mrndev.io' + profileRoute;
const fixture = run => {
  const dir = mkdtempSync(join(tmpdir(), 'mrn-profile-selection-'));
  try { run(pathToFileURL(dir + '/')); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const arm = directory => writeFileSync(new URL('access-profile-armed', directory), 'PROFILE_ONLY\n', { mode: 0o600, flag: 'wx' });

test('diagnostic opt-in and exact route precede one-shot selection', () => fixture(directory => {
  arm(directory);
  const options = { method: 'POST', body: '{"signed":"unchanged"}', headers: { authorization: 'synthetic-only' }, signal: AbortSignal.timeout(2000) };
  assert.throws(() => claimProfileRequest(directory, target, options, undefined));
  for (const url of [target.replace('wpcontrol.mrndev.io', 'other.invalid'), target + '/extra', target.replace('read-management-access', 'read-content-access')])
    assert.equal(claimProfileRequest(directory, url, options, enabled), options);
  assert.throws(() => claimProfileRequest(directory, target + '?probe=1', options, enabled));
  assert.throws(() => claimProfileRequest(directory, target, { ...options, method: 'GET' }, enabled));
  const selected = claimProfileRequest(directory, target, options, enabled);
  assert.equal(selected.body, options.body); assert.equal(selected.signal, options.signal);
  assert.equal(selected.headers.get('authorization'), options.headers.authorization);
  assert.equal(selected.headers.get('cookie'), 'XDEBUG_TRIGGER=mrn-access-profile-only');
  assert.deepEqual([...selected.headers.keys()].sort(), ['authorization', 'cookie']);
  assert.deepEqual(options.headers, { authorization: 'synthetic-only' });
  assert.equal(claimProfileRequest(directory, target, options, enabled), options);
  assert.equal(readFileSync(new URL('access-profile-claimed', directory), 'utf8'), 'PROFILE_ONLY\n');
}));

test('diagnostic marker rejects symlinks, directories, broad permissions and other contents', () => {
  for (const kind of ['symlink', 'directory', 'mode', 'contents']) fixture(directory => {
    const marker = new URL('access-profile-armed', directory);
    if (kind === 'symlink') { writeFileSync(new URL('elsewhere', directory), 'PROFILE_ONLY\n'); symlinkSync(new URL('elsewhere', directory), marker); }
    if (kind === 'directory') mkdirSync(marker);
    if (kind === 'mode') {
      arm(directory);
      // Set the intentionally invalid fixture mode even with a private umask.
      chmodSync(marker, 0o644);
      assert.equal(statSync(marker).mode & 0o777, 0o644);
    }
    if (kind === 'contents') writeFileSync(marker, 'NOT_A_PROFILE', { mode: 0o600 });
    assert.throws(() => claimProfileRequest(directory, target, { method: 'POST' }, enabled));
  });
});

test('existing cookies are refused, never replaced', () => fixture(directory => {
  arm(directory);
  assert.throws(() => claimProfileRequest(directory, target, { method: 'POST', headers: { cookie: 'session=synthetic' } }, enabled));
}));

test('bounded profile parser, redaction and cleanup failure tests', () => {
  const script = fileURLToPath(new URL('./runtime/test-access-profile.py', import.meta.url));
  execFileSync('python3', [script], { timeout: 30000, maxBuffer: 65536 });
});

test('ordinary integration workflow matches its reviewed checksum and profile stop precedes capture', () => {
  const current = readFileSync(new URL('../../../.github/workflows/operations-ci.yml', import.meta.url));
  assert.equal(createHash('sha256').update(current).digest('hex'), 'ebabae4dfa6116818a27eefa52c6b1f968e3443b313176f62d0d8aa2faa5cff8');
  // Reverse only the independent acquisition checkout and installed-runtime
  // assertions. Every earlier source and workflow checksum still applies.
  const patch = fileURLToPath(new URL('./fixtures/native-acquisition-workflow.patch', import.meta.url));
  assert.equal(createHash('sha256').update(readFileSync(patch)).digest('hex'), 'e84f9a30962e4c4d005853b5c6d2549c4917468554a8ca793c28b7c99a29ae05');
  const root = mkdtempSync(join(tmpdir(), 'mrn-acquisition-baseline-'));
  let reviewedWorkflow;
  try {
    const path = join(root, '.github/workflows/operations-ci.yml');
    mkdirSync(join(root, '.github/workflows'), { recursive:true });
    writeFileSync(path, current);
    execFileSync('git', ['apply', '--reverse', '--check', patch], { cwd: root, stdio: 'pipe' });
    execFileSync('git', ['apply', '--reverse', patch], { cwd: root, stdio: 'pipe' });
    reviewedWorkflow = readFileSync(path);
  } finally { rmSync(root, { recursive:true, force:true }); }
  assert.equal(createHash('sha256').update(reviewedWorkflow).digest('hex'), '5b8d82ccd638070d1ec515040618460a03326642a1627f2e47ec976e5934fab5');
  // Reverse only the reviewed ACF signing runner pin before checking the previous workflow.
  const candidate = Buffer.from(reviewedWorkflow.toString('utf8').replace(
    "const currentRuntime = 'f38ee8360a9719c537b294d5c6feefd1ce614558';",
    "const currentRuntime = 'dbe30806debd98468dade6884242d7cb63db737f';"
  ));
  assert.equal(createHash('sha256').update(candidate).digest('hex'), '385641782988857294daf7e34aa5932afe837c20686174a98fec53a622244ac8');
  // Reverse only the exact protected-editorial/ACF fixture delta in a disposable directory.
  // Both original provenance checks below remain byte-for-byte enforced.
  const directory=mkdtempSync(join(tmpdir(),'mrn-workflow-baseline-'));
  let normal;
  try {
    mkdirSync(join(directory,'.github/workflows'),{recursive:true});
    writeFileSync(join(directory,'.github/workflows/operations-ci.yml'),candidate);
    // Undo only the current-provider ACF integration and verify the prior approved workflow.
    const currentProviderPatch=fileURLToPath(new URL('./fixtures/native-acf-db210-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(currentProviderPatch)).digest('hex'), '65e1be9926bf38cd9199f88a8e710a867c5c8181dca3e08f82fe6c368df4c82c');
    execFileSync('git',['apply','--reverse','--check',currentProviderPatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',currentProviderPatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), '5da2bc990bed4d2e874a169486c849d60fd6b9ceec23c8a2ad45df5a56c90c86');
    // Remove only the exact ACF runtime and hosted prerequisite delta; every earlier
    // source-provenance checksum remains independently enforced below.
    const acfRuntimePatch=fileURLToPath(new URL('./fixtures/native-acf-runtime-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(acfRuntimePatch)).digest('hex'), '799b5760aed29f087474090dbf21126e3e417ff87121bcf1bc3697a68497ad24');
    execFileSync('git',['apply','--reverse','--check',acfRuntimePatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',acfRuntimePatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), 'a08e0e77b759459740433a0f487daf435acca56e1492b8a035e2838893962b52');
    // Reverse only the exact additive protected-SEOPress runner selection first.
    const protectedSeopressPatch=fileURLToPath(new URL('./fixtures/native-seopress-protected-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(protectedSeopressPatch)).digest('hex'), '7d6a815be186684b69c07971e358b2de1cdc3d48b0f2398e2d0c1b3716b5b80d');
    execFileSync('git',['apply','--reverse','--check',protectedSeopressPatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',protectedSeopressPatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), 'c96faeb3cc9dd6476e2031fc4670877c237dae6c2a1b4e1d83fd1af6456b91ad');
    // Remove only the reviewed optional current-SEOPress fixture delta first.
    const seopressPatch=fileURLToPath(new URL('./fixtures/native-seopress-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(seopressPatch)).digest('hex'), 'fe4962415e424ef8c242bb97c0fdb2a21d9c90e9569721bc8e2e2d671fe18909');
    execFileSync('git',['apply','--reverse','--check',seopressPatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',seopressPatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), '88029810c1846878aad87070f0e4d1b9fae6de9c33b20a16521f0ec3379f3ae8');
    // Remove only the reviewed compatible-runtime delta before proving every
    // original workflow byte through the unchanged composition chain below.
    const transportPatch=fileURLToPath(new URL('./fixtures/native-compatible-transport-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(transportPatch)).digest('hex'), '4d56cf2ebaa4881ba7bd4490132ca7fb0c60ba5689f5d809fcc49c87eb6ebddf');
    execFileSync('git',['apply','--reverse','--check',transportPatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',transportPatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), '96b74fc9ef6f7c2f5f4863b2d8aef7487d81bc4a67d0d32c9271b5b1a64a968a');
    // Reverse only the additional current-provider composition, preserving
    // the original protected/ordinary workflow checksums below.
    const currentPatch=fileURLToPath(new URL('./fixtures/native-current-provider-workflow.patch',import.meta.url));
    assert.equal(createHash('sha256').update(readFileSync(currentPatch)).digest('hex'), '1e986dfa32171defcb1cc65c4382316c7a45db9dc20a38c21cf2c5ddf021de3c');
    execFileSync('git',['apply','--reverse','--check',currentPatch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',currentPatch],{cwd:directory,stdio:'pipe'});
    assert.equal(createHash('sha256').update(readFileSync(join(directory,'.github/workflows/operations-ci.yml'))).digest('hex'), '40530f07e7c5d7f7376785d92daab2dd2bdf812f29873985f353160e6aa847c7');
    const patch=fileURLToPath(new URL('./fixtures/native-protected-workflow.patch',import.meta.url));
    execFileSync('git',['apply','--reverse','--check',patch],{cwd:directory,stdio:'pipe'});
    execFileSync('git',['apply','--reverse',patch],{cwd:directory,stdio:'pipe'});
    normal=readFileSync(join(directory,'.github/workflows/operations-ci.yml'));
  } finally {rmSync(directory,{recursive:true,force:true});}

  // The reviewed workflow includes the manual private fixture retrieval job.
  // Preserve the diagnostic profile isolation and request deadlines below.
  const additions = `      native_editorial_acceptance:
        description: Qualify native MainWP editorial previews with actual isolated browser QA
        type: boolean
        default: false
      editorial_execute:
        description: Execute disposable editorial changes only after the existing independent environment review
        type: boolean
        default: false
      editorial_acf:
        description: Use the approved licensed Flexible Content fixture instead of core title/body
        type: boolean
        default: false
      editorial_ssh:
        description: Use the private owned SSH content transport; existing execution review still applies
        type: boolean
        default: false
      acf_pro_asset_id:
        description: Numeric asset ID in the existing private provider repository; never a URL or key
        type: string
        default: ''
`;
  // Preserve the original provenance. Removing only the three reviewed
  // editorial additions must reproduce every byte of the ordinary workflow.
  const ordinary = normal.toString().split('\n  native-editorial:\n')[0].replace(additions, '')
    .replace("    if: github.event_name != 'workflow_dispatch' || !inputs.native_editorial_acceptance\n", '');
  assert.equal(createHash('sha256').update(ordinary).digest('hex'), 'b021d2c56b55639d7b6317f43a38d3a6d10d34ca404d39d493ac689c03fea24d');
  assert.equal(createHash('sha256').update(normal).digest('hex'), '28ae210fcbaa27e6f71830061bafe811e89bdb9eadbb9e6bfd365001bfba4671');
  const source = readFileSync(new URL('./runtime/check-existing-binding.mjs', import.meta.url), 'utf8');
  assert.ok(source.indexOf('throw profileStop;') < source.indexOf("phase = 'private-capture-interruption'"));
  assert.ok(source.includes('(context.limits.hook_seconds - 10) * 1000'));
  const workflow = readFileSync(new URL('../../../.github/workflows/operations-access-profile.yml', import.meta.url), 'utf8');
  assert.ok(workflow.indexOf('build-access-profiler.sh') < workflow.indexOf('run-dashboard-api.sh'));
  assert.ok(workflow.includes("assert r['result'] == 'PROFILE_ONLY'"));
  assert.ok(workflow.includes('MRN_DISPOSABLE_ACCESS_HOOK: ${{ github.workspace }}/tools/operations/test/runtime/access-hook.sh'));
});
