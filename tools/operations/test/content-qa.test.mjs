import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contentQaFixture, makePlan, original, target, profile } from './fixtures/content.mjs';
import { contentSchemas, validateContentPlan, validateContentMigration, contentSnapshot, contentPaths, contentPlanDescriptor } from '../src/content-contract.mjs';
import { contentCandidate, verifyContentReceipt, ProtectedContentQa, contentQaPolicySchema, managementQaInput, managementReportFromZip, assertFixtureOwnerScope, contentQaInput } from '../src/content-qa.mjs';
import { managementCandidate, managementCandidateHash } from '../src/content-management-contract.mjs';
import { digest } from '../src/contracts.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import {ownerRequest, ownerInverseRequest} from './fixtures/native-owner-request.mjs';
import {nativeFixtureOwnerApproval} from './runtime/native-protected-editorial.mjs';
import { delegationCanonical, delegationDigest } from '../src/delegation.mjs';

function managementUnit() {
  const legacy = contentQaFixture(), vector = JSON.parse(readFileSync(new URL('./fixtures/content-management-v1.json', import.meta.url))).cases[0];
  const read = structuredClone(vector.read), source = Object.fromEntries(['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
    'includes/class-mrn-mainwp-content-management.php', 'includes/class-mrn-mainwp-content-source.php', 'release-source.json'].map(k => [k, 'a'.repeat(64)]));
  const hash = delegationDigest({ adapter: 'content-management-v1', runtime: read.snapshot.runtime, acf_definitions: read.snapshot.acf_definitions, source });
  const descriptor = { sha256: hash, runtime_url: 'https://mrn-qa.internal:9443', runtime_context_sha256: hash };
  const path = ['field_rows', 0, 'field_body'], preview = { site_id: read.snapshot.site_id, site_url: read.snapshot.site_url,
    post_type: 'page', post_id: read.snapshot.post_id, expected_snapshot_sha256: read.snapshot_sha256,
    idempotency_key: '77777777-7777-4777-8777-777777777777', reason: 'Unit fixture only', acf_patches: [{ path, value: '<p>Unit replacement</p>' }] };
  const { expected_snapshot_sha256: before_sha256, idempotency_key: _id, reason, ...base } = preview;
  const patchRequest = { ...base, before_sha256 }, candidate = managementCandidate(read.snapshot, patchRequest);
  const operation_id = '88888888-8888-4888-8888-888888888888', migration = { schema: 1, adapter: 'content-management-v1', operation_id, reason,
    request: patchRequest, candidate_snapshot: candidate, candidate_sha256: managementCandidateHash(candidate), rollback_snapshot: read.snapshot };
  const review = { site_id: preview.site_id, site_url: preview.site_url, operation_id,
    target: { kind: 'wordpress-content', post_type: 'page', post_id: preview.post_id }, before_snapshot: read.snapshot,
    candidate_snapshot: candidate, before_sha256, candidate_sha256: migration.candidate_sha256, affected_paths: read.affected_paths,
    rollback_operation_id: '', migration_artifact: { ref: `mrn-content://management/${operation_id}`, sha256: delegationDigest(migration) },
    profile: descriptor, expires_at: Math.floor(Date.now() / 1000) + 900 };
  review.digest = delegationDigest(review);
  const request = managementQaInput({ review, read, migration }, preview, '1'.repeat(32));
  const policy = contentQaPolicySchema.parse({ ...legacy.policy, profiles: [{ siteUrl: preview.site_url, profile: descriptor,
    targets: [{ target: review.target, selector: '.unit-acf-copy', acfPath: path, providerSource: source }] }] });
  const reportSha256 = digest(unitBrowser(request).body);
  const claims = { ...vector.qa_claims, issued_at: Math.floor(Date.now() / 1000), expires_at: review.expires_at,
    receipt_id: digest('7:1:' + request.request_id).slice(0, 32), site_id: review.site_id, site_url: review.site_url, target: review.target,
    before_sha256: review.before_sha256, candidate_sha256: review.candidate_sha256, plan_digest: review.digest,
    rollback_operation_id: '', qa_report_sha256: reportSha256, engine_commit: policy.engineCommit, runtime_url: descriptor.runtime_url,
    runtime_context_sha256: hash, profile_sha256: hash, affected_paths: review.affected_paths, migration_artifact_sha256: review.migration_artifact.sha256 };
  const envelope = legacy.envelope(claims, { prefix: 'mrn-content-management-qa-v1:' });
  return { request, policy, qa: new ProtectedContentQa(null, policy), reportSha256, claims, envelope, legacy };
}

test('typed ACF unit qualification binds complete snapshots, one owner-qualified scalar and separate QA purpose/report', () => {
  const f = managementUnit(); assert.equal(f.qa.qualifyRequest(f.request).kind, 'content-management');
  assert.equal(f.qa.verifyReceipt(f.envelope, f.request, 7, f.reportSha256).claims.qa_report_sha256, f.reportSha256);
  assert.throws(() => f.qa.verifyReceipt(f.envelope, f.request, 7, '0'.repeat(64)), { code: 'QA_PROVENANCE' });
  assert.throws(() => f.qa.verifyReceipt(f.legacy.envelope(f.claims), f.request, 7, f.reportSha256), { code: 'QA_SIGNATURE' });
  for (const change of [r => { r.preview.changes = { post_title: 'Unrequested core' }; }, r => { r.preview.acf_patches.push(r.preview.acf_patches[0]); },
    r => { r.preview.acf_patches[0].path = ['field_rows', 1, 'field_body']; }, r => { r.read.snapshot.runtime.acf = 'different'; },
    r => { r.review.affected_paths = ['/other/']; }, r => { r.preview.extra = true; }]) {
    const request = structuredClone(f.request); change(request); assert.throws(() => f.qa.qualifyRequest(request));
  }
});

function unitBrowser(input) {
  const hash = delegationDigest(input), browser = digest('unit only');
  const body = 'Unit fixture report\nACF browser checks passed for the baseline, edited page and restored page (SHA-256 '
    + browser + ').\nMRN-ACF-browser-v1 ' + hash + ' ' + browser + '\n';
  const bytes = (text, request = input) => ({ 'qa.md': text, 'request.json': delegationCanonical(request),
    'qualification.json': delegationCanonical({ schema: 2, request_sha256: delegationDigest(request), qa_report_sha256: digest(text),
      candidate_sha256: request.review.candidate_sha256, isolation_verified: true, snapshot_verified: true,
      sanitization_verified: true, parity_http_verified: true, render_verified: true }) + '\n' });
  return { body, bytes, hash, browser };
}

function archive(members) {
  const locals = [], central = []; let offset = 0;
  for (const [name, input] of Object.entries(members)) {
    const bytes = Buffer.from(input), key = Buffer.from(name); let crc = 0xffffffff;
    for (const byte of bytes) { crc ^= byte; for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt32LE(crc, 14); local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(key.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(bytes.length, 24); entry.writeUInt16LE(key.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, key, bytes); central.push(entry, key); offset += local.length + key.length + bytes.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(members).length; end.writeUInt32LE(0x06054b50); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
test('management report identity comes from exact bounded qualification archive bytes', () => {
  const f = managementUnit(), { body, bytes, hash, browser } = unitBrowser(f.request);
  const members = bytes(body);
  for (const text of ['old unsigned summary',body + body,body.replace(browser, '0'.repeat(64)),body.replace(hash,'a'.repeat(64))])
    assert.throws(() => managementReportFromZip(archive(bytes(text)), f.request), { code: 'QA_BROWSER_BINDING' });
  const foreign = { ...f.request, request_id: 'b'.repeat(32) };
  assert.throws(() => managementReportFromZip(archive(bytes(body, foreign)), foreign), { code: 'QA_BROWSER_BINDING' });
  assert.equal(managementReportFromZip(archive(members), f.request), digest(members['qa.md']));
  for (const changed of [{ ...members, 'request.json': '{}' }, { ...members, 'qa.md': 'x'.repeat(1024 * 1024 + 1) },
    { ...members, '../qa.md': members['qa.md'] }, { ...members, 'qualification.json': '' }])
    assert.throws(() => managementReportFromZip(archive(changed), f.request), { code: 'QA_ARCHIVE' });
  const corrupt = archive(members); corrupt[35] ^= 1; assert.throws(() => managementReportFromZip(corrupt, f.request));
});

test('protected management receipt verifies exact run and independently downloaded report artifact', async () => {
  const f = managementUnit(), repository = f.policy.repository, ticket = { runId: 7, requestId: f.request.request_id,
    workflowId: 42, workflowCommit: f.policy.workflowCommit, url: `https://github.com/${repository}/actions/runs/7` };
  const state = { badRun: false, badArtifact: false, badReport: false };
  const api = async route => {
    if (route === '/actions/runs/7') return { id: 7, run_attempt: 1, repository: { id: 99, full_name: repository }, head_repository: { id: 99 },
      event: 'workflow_dispatch', head_branch: 'main', head_sha: state.badRun ? '0'.repeat(40) : ticket.workflowCommit,
      workflow_id: 42, path: '.github/workflows/content-qa.yml', display_title: `MRN Content QA ${ticket.requestId}`,
      actor: { login: f.policy.actor }, triggering_actor: { login: f.policy.actor }, status: 'completed', conclusion: 'success' };
    assert.equal(route, '/actions/runs/7/artifacts?per_page=100');
    return { total_count: 2, artifacts: ['receipt', 'qualification'].map((name, i) => ({ id: i + 11, name: `${name}-7-1`, expired: false,
      size_in_bytes: 30000, workflow_run: { id: 7, head_sha: state.badArtifact && name === 'qualification' ? '0'.repeat(40) : ticket.workflowCommit } })) };
  };
  const { body, bytes } = unitBrowser(f.request);
  api.artifact = async id => id === 11 ? archive({ 'receipt.json': JSON.stringify(f.envelope) })
    : archive(bytes(state.badReport ? 'Substituted report' + body : body));
  f.qa.github = { repositories: { [repository]: 99 }, scoped: async () => api };
  const proof = await f.qa.receipt(ticket, f.request, async () => {});
  assert.equal(proof.reportSha256, f.reportSha256);
  assert.equal(proof.acfBrowser.requestSha256, delegationDigest(f.request));
  assert.equal(proof.acfBrowser.reportSha256, proof.claims.qa_report_sha256);
  for (const [flag, code] of [['badRun', 'QA_PROVENANCE'], ['badArtifact', 'QA_ARTIFACT'], ['badReport', 'QA_PROVENANCE']]) {
    state[flag] = true; await assert.rejects(() => f.qa.receipt(ticket, f.request, async () => {}), { code }); state[flag] = false;
  }
});

test('PHP provider public content vector has identical semantic hashes, descriptor and Ed25519 signature in Node', () => {
  const vector = JSON.parse(readFileSync(new URL('./fixtures/content-v1.json', import.meta.url)));
  assert.equal(delegationDigest(vector.before_snapshot), vector.before_sha256);
  assert.equal(delegationDigest(vector.candidate_snapshot), vector.candidate_sha256);
  assert.equal(delegationDigest(vector.migration_bundle), vector.migration_artifact_sha256);
  assert.equal(delegationDigest(vector.plan_descriptor), vector.plan_digest);
  const descriptor = contentPlanDescriptor({ ...vector.plan_descriptor, migration_artifact: { sha256: vector.migration_artifact_sha256 }, profile: { sha256: vector.plan_descriptor.profile_sha256 } });
  assert.deepEqual(descriptor, vector.plan_descriptor);
  const bytes = Buffer.from(vector.receipt_envelope.payload_base64, 'base64');
  assert.equal(bytes.toString('utf8'), delegationCanonical(vector.receipt_claims));
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(vector.public_key_base64, 'base64')]), format: 'der', type: 'spki' });
  assert.equal(verify(null, Buffer.concat([Buffer.from('mrn-content-qa-v1:'), bytes]), key, Buffer.from(vector.receipt_envelope.signature_base64, 'base64')), true);
  assert.equal(vector.rollback_case.rollback_snapshot_sha256, vector.candidate_sha256);
});

test('frozen content schemas reject unknown fields, invalid Unicode and UTF-8 byte overflow', () => {
  assert.throws(() => contentSchemas['inspect-content-v1'].input.parse({ site_id: 1, site_url: original.site_url, target, email: 'caller@example.test' }));
  assert.throws(() => contentSnapshot({ ...original, post_content: '\ud800' }));
  assert.throws(() => contentSnapshot({ ...original, post_content: '😀'.repeat(3000) }), { code: 'CONTENT_SIZE' });
  for (const path of ['//outsider.test/', '/\\outsider.test/', '/sample/../private/', '/%2foutsider/', '/sample/?token=private'])
    assert.throws(() => contentPaths([path], original.site_url), { code: 'CONTENT_PUBLIC_PATH' });
});

test('content plans bind one changed field, baseline, profile, migration and rollback identity', () => {
  const { plan, migration } = makePlan();
  const context = { site: { id: 1, url: original.site_url }, target, profile,
    inspected: { snapshot: original, affected_paths: plan.affected_paths, stable_selector: plan.stable_selector } };
  assert.equal(validateContentPlan(plan, context).operation_id, plan.operation_id);
  assert.equal(validateContentMigration(plan, migration).bundle.candidate_sha256, plan.candidate_sha256);
  for (const change of [{ candidate_snapshot: { ...plan.candidate_snapshot, post_title: 'Unrequested' } }, { before_sha256: '0'.repeat(64) },
    { site_id: 2 }, { profile: { ...profile, runtime_context_sha256: '0'.repeat(64) } }, { rollback_operation_id: plan.operation_id }])
    assert.throws(() => validateContentPlan({ ...plan, ...change }, context));
  assert.throws(() => validateContentMigration(plan, { ...migration, bundle: { ...migration.bundle, adapter_version: '2' } }));
});

test('protected content receipts reject code signatures, mismatched fields, stale receipts and noncanonical claims', () => {
  const f = contentQaFixture(), claims = f.claims(f.request, 7);
  assert.equal(verifyContentReceipt(f.envelope(claims), f.request, f.policy, 7).claims.kind, 'content');
  for (const change of [{ kind: 'file' }, { target: { ...target, field: 'post_title' } }, { affected_paths: ['/other/'] },
    { profile_sha256: '0'.repeat(64) }, { runtime_context_sha256: '0'.repeat(64) }, { migration_artifact_sha256: '0'.repeat(64) },
    { plan_digest: '0'.repeat(64) }, { site_id: 2 }, { expires_at: 1 }, { receipt_id: '0'.repeat(32) }, { engine_commit: '0'.repeat(40) }])
    assert.throws(() => verifyContentReceipt(f.envelope({ ...claims, ...change }), f.request, f.policy, 7));
  assert.throws(() => verifyContentReceipt(f.envelope(claims, { prefix: 'mrn-code-qa-v1:' }), f.request, f.policy, 7), { code: 'QA_SIGNATURE' });
  assert.throws(() => verifyContentReceipt(f.envelope(claims, { canonical: false }), f.request, f.policy, 7), { code: 'QA_CANONICAL' });
  assert.throws(() => contentCandidate({ ...f.request, new_value: 'Different' }), { code: 'CONTENT_QA_SNAPSHOT' });
});

test('content QA cannot expand company qualification or omit the exact render assertion', () => {
  const f = contentQaFixture();
  assert.equal(f.qa.qualifyRequest(f.request).operation_id, f.request.operation_id);
  assert.throws(() => f.qa.profile('https://client.test', target, profile), { code: 'CONTENT_PROFILE_UNQUALIFIED' });
  assert.throws(() => f.qa.profile(original.site_url, { ...target, post_id: 43 }, profile), { code: 'CONTENT_TARGET_UNQUALIFIED' });
  assert.throws(() => f.qa.profile(original.site_url, target, { ...profile, ownership: 'builder' }), { code: 'CONTENT_PROFILE_UNQUALIFIED' });
  assert.equal(f.qa.workflowFile(), 'content-qa.yml');
});

const approvalWorkflowBytes = readFileSync(new URL('../../../.github/workflows/content-qa-approval.yml', import.meta.url));
const ownerWorkflowBytes=readFileSync(new URL('../../../.github/workflows/native-fixture-approval.yml',import.meta.url));
function approvalDispatchFixture(requestFactory = contentQaFixture, owner=false) {
  const f = requestFactory(), publicRepository = 'mrnwebdesigns/MRN', head = 'd'.repeat(40), calls = [], checkpoints = [];
  const approval = { repository: publicRepository, repositoryId: 1202407760, workflowPath: '.github/workflows/content-qa-approval.yml',
    workflowSha256: digest(approvalWorkflowBytes), environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900 };
  const selected=owner?{...nativeFixtureOwnerApproval,parentRunId:789,parentCommit:head}:approval;
  const policy = contentQaPolicySchema.parse({ ...f.policy, approval:selected });
  const sourceBytes=owner?ownerWorkflowBytes:approvalWorkflowBytes,ref=owner?'codex/enhanced-mcp-workflows':'main',fileName=selected.workflowPath.split('/').at(-1);
  const state = { badSource: false, publicDenied: false, unknownDispatch: false, privateUnknown: false };
  const publicApi = async (path, method = 'GET', body) => {
    calls.push({ repository: publicRepository, path, method, body });
    if (state.publicDenied) throw Object.assign(Error('Denied'), { code: 'GITHUB_DENIED' });
    if (path === '/git/ref/heads/'+ref) return { ref:'refs/heads/'+ref,object:{type:'commit',sha:head} };
    if (path === `/git/commits/${head}`) return { sha: head, tree: { sha: '1'.repeat(40) } };
    const tree = ['/git/trees/' + '1'.repeat(40), '/git/trees/' + '2'.repeat(40), '/git/trees/' + '3'.repeat(40)].indexOf(path);
    if (tree >= 0) return { sha: String(tree + 1).repeat(40), truncated: false, tree: [{ path: ['.github', 'workflows', fileName][tree],
      mode: tree === 2 ? '100644' : '040000', type: tree === 2 ? 'blob' : 'tree', sha: String(tree + 2).repeat(40) }] };
    if (path === '/git/blobs/' + '4'.repeat(40)) {
      const bytes = state.badSource ? Buffer.from('changed workflow') : sourceBytes;
      return { sha: '4'.repeat(40), encoding: 'base64', content: bytes.toString('base64'), size: bytes.length };
    }
    if (path === '/actions/workflows/'+fileName) return { id:42,path:selected.workflowPath,state:'active' };
    assert.equal(path,'/actions/workflows/'+fileName+'/dispatches'); assert.equal(method, 'POST');
    return state.unknownDispatch ? {} : { workflow_run_id: 456, html_url: `https://github.com/${publicRepository}/actions/runs/456` };
  };
  const privateApi = async (path, method = 'GET', body) => {
    calls.push({ repository: policy.repository, path, method, body });
    if (path === '/git/ref/heads/main') return { ref: 'refs/heads/main', object: { type: 'commit', sha: policy.workflowCommit } };
    if (path === '/actions/workflows/content-qa.yml') return { id: 43, path: '.github/workflows/content-qa.yml', state: 'active' };
    assert.equal(path, '/actions/workflows/content-qa.yml/dispatches'); assert.equal(method, 'POST');
    return state.privateUnknown ? {} : { workflow_run_id: 123, html_url: `https://github.com/${policy.repository}/actions/runs/123` };
  };
  const github = { repositories: { [publicRepository]: 1202407760, [policy.repository]: 99 }, scoped: async (repository, mode, authorize) => {
    assert.equal(mode, 'qa'); await authorize(); return repository === publicRepository ? publicApi : privateApi;
  } };
  return { ...f, policy, github, state, calls, checkpoints, qa: new ProtectedContentQa(github, policy),
    dispatch: () => new ProtectedContentQa(github, policy).dispatch(f.request, async () => {}, async state => checkpoints.push(state)) };
}
for (const [name, factory] of [['core', contentQaFixture], ['ACF', managementUnit]]) {
  test(`protected ${name} dispatch publishes only the three opaque fields after private QA acknowledgement`, async () => {
    const f = approvalDispatchFixture(factory), ticket = await f.dispatch();
    const posts = f.calls.filter(c => c.method === 'POST'); assert.equal(posts.length, 2);
    assert.equal(posts[0].repository, f.policy.repository); assert.equal(posts[1].repository, 'mrnwebdesigns/MRN');
    assert.deepEqual(posts[1].body, { ref: 'main', inputs: { qa_run_id: '123', request_id: f.request.request_id, request_sha256: delegationDigest(f.request) } });
    assert.deepEqual(Object.keys(posts[1].body.inputs).sort(), ['qa_run_id', 'request_id', 'request_sha256']);
    assert.doesNotMatch(JSON.stringify(posts[1]), /site_url|post_content|new_value|acf_values|runtime_url/);
    assert.equal(ticket.runId, 123); assert.equal(ticket.approval.runId, 456);
    assert.equal(ticket.approval.requestSha256, delegationDigest(f.request));
    assert.deepEqual(f.checkpoints.map(c => c.status), ['qa_dispatching', 'qa_approval_dispatching', 'qa_awaiting_independent_approval']);
    assert.equal(f.checkpoints[1].runId, 123);
  });
}
for (const [failure, code] of [['badSource', 'CONTENT_APPROVAL_SOURCE'], ['publicDenied', 'GITHUB_DENIED'],
  ['unknownDispatch', 'CONTENT_APPROVAL_DISPATCH_UNKNOWN'], ['privateUnknown', 'QA_DISPATCH_UNKNOWN']]) {
  test(`approval dispatch fails closed for ${failure} without redispatch`, async () => {
    const f = approvalDispatchFixture(); f.state[failure] = true;
    await assert.rejects(f.dispatch(), { code });
    const posts = f.calls.filter(c => c.method === 'POST');
    assert.equal(posts.length, failure === 'unknownDispatch' ? 2 : failure === 'privateUnknown' ? 1 : 0);
    if (failure === 'unknownDispatch') assert.equal(f.checkpoints.at(-1).runId, 123);
  });
}
test('missing approval route and changed public repository identity reject before dispatch', async () => {
  const f = approvalDispatchFixture(); delete f.policy.approval;
  await assert.rejects(new ProtectedContentQa(f.github, f.policy).dispatch(f.request, async () => {}, async () => {}), { code: 'CONTENT_APPROVAL_REQUIRED' });
  const g = approvalDispatchFixture(); g.github.repositories['mrnwebdesigns/MRN'] = 1;
  await assert.rejects(g.dispatch(), { code: 'GITHUB_SCOPE' }); assert.equal(g.calls.length, 0);
});
test('public workflow validates opaque data locally without revealing rejected values', t => {
  const workflow = approvalWorkflowBytes.toString(), root = mkdtempSync(join(tmpdir(), 'mrn-opaque-approval-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = workflow.split("node --input-type=module <<'JS'\n")[1]?.split('\n          JS')[0].replace(/^          /gm, '');
  assert.ok(script); assert.doesNotMatch(workflow, /secrets\.|actions\/(?:checkout|upload-artifact|download-artifact)|request\.json/);
  assert.deepEqual([...workflow.matchAll(/^      ([a-z_0-9]+):/gm)].map(m => m[1]), ['qa_run_id', 'request_id', 'request_sha256']);
  const event = join(root, 'event.json'), input = { qa_run_id: '123', request_id: 'b'.repeat(32), request_sha256: 'c'.repeat(64) };
  const run = (inputs, changes = {}) => {
    writeFileSync(event, JSON.stringify({ inputs }), { mode: 0o600 });
    return spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8',
      env: { GITHUB_REPOSITORY: 'mrnwebdesigns/MRN', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
        GITHUB_RUN_ATTEMPT: '1', GITHUB_EVENT_PATH: event, ...changes } });
  };
  const valid = run(input); assert.equal(valid.status, 0, valid.stderr); assert.equal(valid.stdout, 'APPROVED_CONTENT_QA_BINDING\n');
  const sentinel = 'PRIVATE-CONTENT-SENTINEL';
  for (const [fields, env] of [[{ ...input, site_url: sentinel }, {}], [{ ...input, request_id: sentinel }, {}],
    [{ ...input, qa_run_id: '9007199254740993' }, {}], [input, { GITHUB_RUN_ATTEMPT: '2' }],
    [input, { GITHUB_REF: 'refs/heads/other' }], [{ ...input, request_sha256: sentinel }, {}]]) {
    const result = run(fields, env); assert.equal(result.status, 1); assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'CONTENT_APPROVAL_BINDING_REJECTED\n'); assert.doesNotMatch(result.stderr, /PRIVATE-CONTENT-SENTINEL/);
  }
});


function queuedContentStatusFixture() {
  const f = contentQaFixture(), repository = f.policy.repository;
  const ticket = { runId: 7, requestId: '1'.repeat(32), workflowId: 42,
    workflowCommit: f.policy.workflowCommit, url: 'https://github.com/example/7' };
  const run = { id: 7, run_attempt: 1, repository: { id: 99, full_name: repository }, head_repository: { id: 99 },
    event: 'workflow_dispatch', head_branch: 'main', head_sha: ticket.workflowCommit,
    workflow_id: 42, path: '.github/workflows/content-qa.yml',
    display_title: 'MRN content qualification', name: 'MRN content qualification',
    actor: { login: f.policy.actor }, triggering_actor: { login: f.policy.actor },
    status: 'queued', conclusion: null, created_at: new Date(Date.now() - 1000).toISOString() };
  const calls = [];
  const api = async route => {
    calls.push(route);
    if (route === '/actions/runs/7') return structuredClone(run);
    assert.equal(route, '/actions/runs/7/artifacts?per_page=100');
    return { total_count: 1, artifacts: [{ id: 8, name: 'receipt-7-1', expired: false, size_in_bytes: 1234,
      workflow_run: { id: 7, head_sha: ticket.workflowCommit } }] };
  };
  const qa = new ProtectedContentQa({ repositories: { [repository]: 99 }, scoped: async () => api }, f.policy);
  return { qa, ticket, run, calls, request: f.request };
}

test('queued GitHub content workflow-name placeholder waits without trusting artifacts, then requires the exact request name', async () => {
  const f = queuedContentStatusFixture();
  assert.equal((await f.qa.status(f.ticket, async () => {})).status, 'running');
  assert.deepEqual(f.calls, ['/actions/runs/7']);
  f.run.display_title = 'MRN Content QA ' + f.ticket.requestId;
  f.run.name = f.run.display_title; f.run.status = 'in_progress';
  assert.equal((await f.qa.status(f.ticket, async () => {})).status, 'running');
  assert.ok(!f.calls.some(x => x.includes('artifacts')));
  f.run.status = 'completed'; f.run.conclusion = 'success';
  assert.equal((await f.qa.status(f.ticket, async () => {})).status, 'receipt_available');
  assert.equal(f.calls.filter(x => x.includes('artifacts')).length, 1);
});

test('content metadata initialization never tolerates foreign provenance, request substitution or a nonqueued result', async () => {
  const changes = [
    { actor: { login: 'other[bot]' } }, { triggering_actor: { login: 'other[bot]' } },
    { id: 8 }, { run_attempt: 2 }, { repository: { id: 100, full_name: 'other/repository' } },
    { head_repository: { id: 100 } }, { event: 'push' }, { head_branch: 'other' },
    { head_sha: '0'.repeat(40) }, { workflow_id: 43 }, { path: '.github/workflows/code-qa.yml' },
    { display_title: 'MRN Content QA ' + '2'.repeat(32) }, { name: 'Untrusted workflow' },
    { status: 'in_progress' }, { status: 'completed', conclusion: 'success' }, { conclusion: 'success' },
    { created_at: 'invalid' }, { created_at: new Date(Date.now() - 900001).toISOString() },
    { created_at: new Date(Date.now() + 60000).toISOString() },
  ];
  for (const change of changes) {
    const f = queuedContentStatusFixture(); Object.assign(f.run, change);
    await assert.rejects(() => f.qa.status(f.ticket, async () => {}), { code: 'QA_PROVENANCE' });
    assert.ok(!f.calls.some(x => x.includes('artifacts')));
  }
});

test('content metadata placeholder has the existing fixed fifteen-minute qualification boundary', async t => {
  let now = 1700000000000; t.mock.method(Date, 'now', () => now);
  const f = queuedContentStatusFixture(); f.run.created_at = new Date(now - 15 * 60000).toISOString();
  assert.equal((await f.qa.status(f.ticket, async () => {})).status, 'running');
  now++;
  await assert.rejects(() => f.qa.status(f.ticket, async () => {}), { code: 'QA_PROVENANCE' });
});


test('a queued content title beyond thirty seconds stays unqualified and only the exact canonical title permits artifact lookup', async t => {
  const now=1700000000000;t.mock.method(Date,'now',()=>now);
  const f=queuedContentStatusFixture();f.run.created_at=new Date(now-90000).toISOString();
  assert.deepEqual(await f.qa.receipt(f.ticket,f.request,async()=>{}),{status:'running',url:f.ticket.url});
  assert.deepEqual(f.calls,['/actions/runs/7']);
  f.run.status='completed';f.run.conclusion='success';
  await assert.rejects(()=>f.qa.status(f.ticket,async()=>{}),{code:'QA_PROVENANCE'});
  assert.ok(!f.calls.some(route=>route.includes('artifacts')));
  f.run.display_title='MRN Content QA '+f.ticket.requestId;
  assert.equal((await f.qa.status(f.ticket,async()=>{})).status,'receipt_available');
  assert.equal(f.calls.filter(route=>route.includes('artifacts')).length,1);
});

test('pending title metadata never renews its age or admits future or substituted workflow/request facts', async t => {
  let now=1700000000000;t.mock.method(Date,'now',()=>now);
  const f=queuedContentStatusFixture();f.run.created_at=new Date(now-15*60000).toISOString();
  assert.equal((await f.qa.status(f.ticket,async()=>{})).status,'running');now++;
  await assert.rejects(()=>f.qa.status(f.ticket,async()=>{}),{code:'QA_PROVENANCE'});
  assert.ok(!f.calls.some(route=>route.includes('artifacts')));
  for(const change of [
    {created_at:new Date(now+5001).toISOString()},
    {display_title:'MRN Content QA '+'2'.repeat(32)},
    {display_title:'MRN content qualification '},
    {name:'MRN Content QA '+f.ticket.requestId},
    {status:'waiting'},{status:'pending'},{status:'in_progress'},
    {status:'completed',conclusion:'cancelled'},
  ]){
    const g=queuedContentStatusFixture();g.run.created_at=new Date(now-60000).toISOString();Object.assign(g.run,change);
    await assert.rejects(()=>g.qa.receipt(g.ticket,g.request,async()=>{}),{code:'QA_PROVENANCE'});
    assert.ok(!g.calls.some(route=>route.includes('artifacts')));
  }
});

test('the existing qualification loop stops queued metadata at earlier plan expiry and its fifteen-minute cap without any approval or write', async t => {
  let now=1700000000000;t.mock.method(Date,'now',()=>now);
  for(const [remaining,elapsed,polls] of [[20000,20000,2],[30*60000,15*60000,90]]){
    const start=now,f=queuedContentStatusFixture();f.run.created_at=new Date(now).toISOString();
    let dispatched=0,verified=0,saved=0;
    const service={registry:{current(){verified++;}},verifyStaff:async()=>{},store:{save(){saved++;}},
      session:async()=>assert.fail('Unqualified metadata cannot open a content execution session')};
    const qa={dispatch:async()=>{dispatched++;return f.ticket;},receipt:(...args)=>f.qa.receipt(...args)};
    const workflow=new ContentWorkflow(service,{qa,delay:async ms=>{assert.equal(ms,10000);now+=ms;}});
    const op={id:'pending-fixture-only',target:{website:'unit'},plan:{provider:{expires_at:(start+remaining)/1000}},qaRequest:f.request};
    await workflow.qualify({identityProvider:'google-oauth2'},op);
    assert.equal(op.status,'blocked');assert.equal(op.error.code,'QA_PENDING');assert.equal(now-start,elapsed);
    assert.equal(dispatched,1);assert.equal(verified,1);assert.ok(saved>=2);assert.equal(op.qaProof,undefined);
    assert.equal(f.calls.length,polls);assert.ok(f.calls.every(route=>route==='/actions/runs/7'));
  }
});

function nativeOwnerUnit() {
 const legacy=contentQaFixture(),request=ownerRequest(),providerSource={"child/content-acf.php": "b0afcaff005b18ca52d74812d8851b15709ea6b0b0e314314bdc75ce45218b37", "child/content-fields.php": "482023e8d92a951572adf9ca6baf25bb663d7cb16a041053a6b0f5a79c457bc3", "child/content-records.php": "e284ff5de247ea200a0904934382c02669ba2ebbe90aa28ccd58e668e8087e91", "includes/class-mrn-mainwp-content-management.php": "561adb293c2d46ed366a828cd6369581a938a0d54777d27d80ffca66c725fd6b", "includes/class-mrn-mainwp-content-source.php": "d902500113e182c27e2749166b7bb316de65b4f7b2ef7e014175228e5cc57e20", "release-source.json": "f8a440e6f069165e85f43e339be07be304d63f9b408cca08c33220c07931331d"};
 const p=request.review,policy=contentQaPolicySchema.parse({...legacy.policy,
  profiles:[{siteUrl:p.site_url,profile:p.profile,targets:[{target:p.target,selector:'.mrn-native-acf-copy',
   acfPath:['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy'],providerSource}]}]});
 return {request,policy};
}
test('fixture owner dispatch keeps real QA, exact request hash and owner parent binding',async()=>{
 const f=approvalDispatchFixture(nativeOwnerUnit,true),ticket=await f.dispatch();const posts=f.calls.filter(c=>c.method==='POST');
 assert.equal(posts.length,2);assert.deepEqual(posts[1].body,{ref:'codex/enhanced-mcp-workflows',inputs:{
  qa_run_id:'123',request_id:f.request.request_id,request_sha256:delegationDigest(f.request),parent_run_id:'789',parent_sha:'d'.repeat(40)}});
 assert.equal(ticket.approval.authorizationMode,'owner-authorized-fixture');assert.equal(ticket.approval.ownerId,273106862);
 assert.equal(ticket.approval.parentRunId,789);assert.equal(f.checkpoints.at(-1).status,'qa_awaiting_owner_authorization');
 assert.doesNotMatch(JSON.stringify(posts[1]),/acf_values|post_content|site_url/);
});
test('fixture owner route rejects a real site, unapproved value, row or core change before dispatch',async()=>{
 for(const mutate of [r=>{r.migration.request.site_url='https://client.example';},r=>{r.migration.request.site_id=125;},
  r=>{r.migration.request.acf_patches[0].value='Unapproved';},r=>{r.migration.request.acf_patches[0].path[1]=1;},
  r=>{r.migration.candidate_snapshot.core.post_title='Unapproved';}]) {
  const f=approvalDispatchFixture(nativeOwnerUnit,true);mutate(f.request);await assert.rejects(f.dispatch());assert.equal(f.calls.length,0);
 }
});
test('fixture owner cannot replace source, branch, reviewer, protection environment or freshness policy',async()=>{
 for(const mutate of [p=>{p.approval.parentCommit='e'.repeat(40);},p=>{p.approval.workflowRef='main';},
  p=>{p.approval.reviewerId=310626530;},p=>{p.approval.environment='mrn-content-approval';},p=>{p.approval.maxAgeSeconds=901;}]) {
  const f=approvalDispatchFixture(nativeOwnerUnit,true);mutate(f.policy);await assert.rejects(new ProtectedContentQa(f.github,f.policy).dispatch(f.request,async()=>{},async()=>{}));
  assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
 }
});
test('fixture owner approval workflow validates five opaque fields and never receives content or keys',t=>{
 const workflow=ownerWorkflowBytes.toString(),root=mkdtempSync(join(tmpdir(),'mrn-fixture-owner-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 assert.equal(digest(ownerWorkflowBytes),nativeFixtureOwnerApproval.workflowSha256);assert.doesNotMatch(workflow,/secrets\.|actions\/(?:checkout|upload-artifact|download-artifact)|request\.json/);
 const script=workflow.split("node --input-type=module <<'JS'\n")[1]?.split('\n          JS')[0].replace(/^          /gm,'');assert.ok(script);
 const event=join(root,'event.json'),input={qa_run_id:'123',request_id:'b'.repeat(32),request_sha256:'c'.repeat(64),parent_run_id:'789',parent_sha:'d'.repeat(40)};
 const run=(inputs,changes={})=>{writeFileSync(event,JSON.stringify({inputs}),{mode:0o600});return spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',env:{GITHUB_REPOSITORY:'mrnwebdesigns/MRN',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/codex/enhanced-mcp-workflows',GITHUB_RUN_ATTEMPT:'1',GITHUB_ACTOR_ID:'366138391',GITHUB_EVENT_PATH:event,...changes}});};
 assert.equal(run(input).status,0);
 for(const [fields,env] of [[{...input,secret:'PRIVATE_SENTINEL'},{}],[{...input,parent_sha:'PRIVATE_SENTINEL'},{}],
  [{...input,parent_run_id:'9007199254740993'},{}],[input,{GITHUB_REF:'refs/heads/main'}],[input,{GITHUB_ACTOR_ID:'273106862'}],[input,{GITHUB_RUN_ATTEMPT:'2'}]]) {
  const r=run(fields,env);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.equal(r.stderr,'FIXTURE_OWNER_BINDING_REJECTED\n');assert.doesNotMatch(r.stderr,/PRIVATE_SENTINEL/);
 }
 assert.equal(digest(approvalWorkflowBytes),'5ebfcc3b2ff8198620536e07cb197f78772dda76771c77f9b965828e2839c389');
});

test('fixture owner dispatch accepts and binds the exact inverse after real QA qualification',async()=>{
 const unit=()=>{const f=nativeOwnerUnit();f.request=ownerInverseRequest();return f;};
 const f=approvalDispatchFixture(unit,true),ticket=await f.dispatch();
 const posts=f.calls.filter(c=>c.method==='POST');
 assert.equal(posts[1].body.inputs.request_sha256,delegationDigest(f.request));
 assert.equal(ticket.approval.authorizationMode,'owner-authorized-fixture');
 assert.notEqual(f.request.review.rollback_operation_id,'');
});

test('current-provider fixture enrollment accepts only the same exact ACF leaf with its reviewed source context',()=>{
 const r=ownerRequest();
 r.review.profile.sha256='e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f';
 r.review.profile.runtime_context_sha256=r.review.profile.sha256;
 assert.equal(assertFixtureOwnerScope(r),true);
 for(const mutate of [
   x=>{x.review.profile.sha256='f'.repeat(64);x.review.profile.runtime_context_sha256=x.review.profile.sha256;},
   x=>{x.migration.request.site_id=125;},x=>{x.migration.request.site_url='https://client.example';},
   x=>{x.migration.candidate_snapshot.core.post_title='Unapproved';},
   x=>{x.migration.request.acf_patches[0].path[1]=1;},
 ]) { const other=structuredClone(r);mutate(other);assert.throws(()=>assertFixtureOwnerScope(other),{code:'FIXTURE_OWNER_SCOPE'}); }
 assert.throws(()=>assertFixtureOwnerScope({kind:'content',site_id:1,site_url:'https://child.fixture.example.invalid'}),{code:'FIXTURE_OWNER_SCOPE'});
});


function coreOwnerUnit(field = 'post_title', inverse = false, mutate = () => {}) {
  const base = contentQaFixture(), target = {kind:'post',post_type:'page',post_id:5,field};
  const pair = field === 'post_title' ? ['Original lifecycle title','Reviewed native MCP title']
    : ['<p>Original.</p>','<p>Reviewed native MCP <strong>body</strong>.</p>'];
  const before = {schema:1,site_id:1,site_url:'https://child.fixture.example.invalid',target,
    post_title:'Original lifecycle title',post_content:'<p>Original.</p>',post_excerpt:'',post_status:'publish',post_name:'native-child-fixture'};
  before[field] = pair[inverse ? 1 : 0];
  const {plan,migration} = makePlan(before,pair[inverse ? 0 : 1],inverse ? '11111111-1111-4111-8111-111111111111' : '');
  plan.profile = {id:'native-editorial-'+field,sha256:field === 'post_title'
    ? '1ecb185a11370cb326743046414eb3aa503bda9fe3ce7f29a2e3c984afbe26db'
    : '5c793c10bbb31882e7f26606ac1b444c4d9c18af1fb2cb6d81567a4aa29cff69',
    runtime_context_sha256:'e8f997bd79e7204e9a52deff6f274d3a4796aa2ce187f636ff701c5ffc964006',
    runtime_url:'https://mrn-qa.internal:9443',ownership:'wordpress-post',covered_fields:[field],requires_render_assertions:true};
  plan.affected_paths=['/native-child-fixture/'];plan.stable_selector={post_type:'page',post_path:'native-child-fixture'};
  Object.assign(migration.bundle,{affected_paths:plan.affected_paths,stable_selector:plan.stable_selector});
  plan.migration_artifact.sha256=delegationDigest(migration.bundle);plan.digest=delegationDigest(contentPlanDescriptor(plan));
  const request=contentQaInput(plan,'2'.repeat(32));
  mutate(request);
  request.before_sha256=delegationDigest(request.before_snapshot);
  const after={...request.before_snapshot,[request.target.field]:request.new_value};
  request.candidate_sha256=delegationDigest(after);
  request.migration_artifact={ref:'mrn-content://migrations/'+request.operation_id,sha256:delegationDigest({
    schema:1,migration_id:request.operation_id,site_url:request.site_url,target:request.target,stable_selector:request.stable_selector,
    expected_snapshot_sha256:request.before_sha256,candidate_snapshot:after,candidate_sha256:request.candidate_sha256,
    affected_paths:request.affected_paths,rollback_snapshot_sha256:request.before_sha256,adapter_version:'1'})};
  request.plan_digest=delegationDigest(contentPlanDescriptor(request));
  const policy=contentQaPolicySchema.parse({...base.policy,profiles:[{siteUrl:request.site_url,profile:request.profile,
    targets:[{target:request.target,selector:field==='post_title'?'.qa-title':'.qa-content'}]}]});
  return {...base,request,policy};
}
for (const field of ['post_title','post_content']) for (const inverse of [false,true]) {
  test('closed core fixture authorizes '+field+' '+(inverse?'inverse':'forward')+' through real QA dispatch',async()=>{
    const f=approvalDispatchFixture(()=>coreOwnerUnit(field,inverse),true);
    assert.equal(assertFixtureOwnerScope(f.request),true);
    const ticket=await f.dispatch(),posts=f.calls.filter(c=>c.method==='POST');
    assert.equal(posts.length,2);assert.equal(ticket.approval.authorizationMode,'owner-authorized-fixture');
    assert.equal(posts[1].body.inputs.request_sha256,delegationDigest(f.request));
    assert.equal(posts[1].body.inputs.parent_run_id,'789');
    assert.equal(posts[1].body.inputs.parent_sha,'d'.repeat(40));
    assert.equal(Boolean(f.request.rollback_operation_id),inverse);
  });
}
test('core fixture denies semantically valid scope substitutions before any dispatch',async()=>{
  for (const change of [
    r=>{r.site_id=r.before_snapshot.site_id=125;},
    r=>{r.site_url=r.before_snapshot.site_url='https://client.example';},
    r=>{r.target.post_id=r.before_snapshot.target.post_id=20;},
    r=>{r.target.post_type=r.before_snapshot.target.post_type='post';},
    r=>{r.new_value='Unapproved';},r=>{r.before_snapshot.post_status='draft';},
    r=>{r.before_snapshot.post_excerpt='Unrelated change';},r=>{r.before_snapshot.post_content='<p>Other body.</p>';},
    r=>{r.before_snapshot.post_name='other';},r=>{r.affected_paths=['/other/'];},
    r=>{r.stable_selector.post_path='other';},r=>{r.profile.sha256='0'.repeat(64);},
    r=>{r.profile.runtime_context_sha256='0'.repeat(64);},r=>{r.profile.id='other';},
    r=>{r.rollback_operation_id='11111111-1111-4111-8111-111111111111';},
  ]) {
    const f=approvalDispatchFixture(()=>coreOwnerUnit('post_title',false,change),true);
    await assert.rejects(f.dispatch());assert.equal(f.calls.length,0);
  }
  for (const change of [r=>{r.rollback_operation_id='';},r=>{r.rollback_operation_id=r.operation_id;}]) {
    const f=approvalDispatchFixture(()=>coreOwnerUnit('post_content',true,change),true);
    await assert.rejects(f.dispatch());assert.equal(f.calls.length,0);
  }
});
test('core fixture retains request hash verification and the original production approval route',async()=>{
  const bad=approvalDispatchFixture(()=>coreOwnerUnit(),true);bad.request.candidate_sha256='0'.repeat(64);
  await assert.rejects(bad.dispatch());assert.equal(bad.calls.length,0);
  const f=approvalDispatchFixture(()=>coreOwnerUnit()),ticket=await f.dispatch();
  assert.equal(f.calls.filter(c=>c.method==='POST')[1].body.ref,'main');
  assert.equal(f.policy.approval.environment,'mrn-content-approval');
  assert.equal(f.policy.approval.reviewerId,310626530);
  assert.equal(f.policy.approval.maxAgeSeconds,900);
  assert.equal(ticket.approval.authorizationMode,undefined);
});

// Source-free synthetic values from accepted native preview50625096985; no execution claim.
const seopressOriginalBody = "<p>Independent current editorial fixture verifies careful publishing, meaningful documentation, stable navigation, thoughtful typography, accessible presentation, reliable architecture, predictable maintenance, transparent delivery, practical collaboration, healthy operations, consistent branding, useful resources, readable guidance, accurate instructions, comprehensive examples, trusted ownership, measured quality, disciplined improvement, and deliberate content preservation. Separate keyword records must remain unchanged throughout each approved operation and reversal.</p>";

function seopressOwnerUnit(field='post_title',inverse=false,mutate=()=>{}) {
  return coreOwnerUnit(field,inverse,r=>{
    r.before_snapshot.post_content=field==='post_content'&&inverse?'<p>Reviewed native MCP <strong>body</strong>.</p>':seopressOriginalBody;
    r.new_value=field==='post_title'?(inverse?'Original lifecycle title':'Reviewed native MCP title')
      :(inverse?seopressOriginalBody:'<p>Reviewed native MCP <strong>body</strong>.</p>');
    r.profile.sha256=field==='post_title'?'9934179dc50677391abdfcb3a2f1365f68d6a6b7239a3e59a37272b376aa11d5':'f1462e4640f3d6b2663a39e6f56ba9f5e87c483be5a915db37f0f6660c871477';
    r.profile.runtime_context_sha256='98f79a0de9c608bd2f29e48b4c9a5a9ac14206cbb7e08525e5815db461785a33';
    mutate(r);
  });
}
for(const field of ['post_title','post_content'])for(const inverse of [false,true]){
  test('qualified SEOPress fixture scope binds '+field+' '+(inverse?'inverse':'forward')+' through unchanged protected dispatch',async()=>{
    const f=approvalDispatchFixture(()=>seopressOwnerUnit(field,inverse),true);
    assert.equal(assertFixtureOwnerScope(f.request),true);
    const pairs=field==='post_title'?['35262a0202f70d3cc35574a196f405c76e91127e3cdfe59c80a5318aa5cae0f2','236d775aaafb8f45db3cd32283b14411e56716da97ff5176fae21db182c13602']
      :['e5c6d5ed96ce059c1a8a15f62f979ddbd181b8f287445ef465bce77c7811f56d','76a110f036ed71b3632fa8e33d729cb646b2a4f139612e4814b3c23801903307'];
    assert.equal(f.request.before_sha256,pairs[inverse?1:0]);assert.equal(f.request.candidate_sha256,pairs[inverse?0:1]);
    const ticket=await f.dispatch(),posts=f.calls.filter(c=>c.method==='POST');
    assert.equal(posts.length,2);assert.equal(ticket.approval.authorizationMode,'owner-authorized-fixture');
    assert.equal(posts[1].body.inputs.request_sha256,delegationDigest(f.request));
    assert.equal(posts[1].body.inputs.parent_run_id,'789');assert.equal(posts[1].body.inputs.parent_sha,'d'.repeat(40));
    assert.equal(Boolean(f.request.rollback_operation_id),inverse);
  });
}
test('SEOPress fixture scope rejects semantic substitutions before dispatch and keeps old enrollments distinct',async()=>{
  for(const field of ['post_title','post_content'])for(const inverse of [false,true])for(const mutate of [
    r=>{r.site_id=r.before_snapshot.site_id=126;},r=>{r.site_url=r.before_snapshot.site_url='https://platform.mrndev.io';},
    r=>{r.target.post_id=r.before_snapshot.target.post_id=20;},r=>{r.target.post_type=r.before_snapshot.target.post_type='post';},
    r=>{r.before_snapshot.post_status='draft';},r=>{r.before_snapshot.post_name='other';},r=>{r.before_snapshot.post_excerpt='Other';},
    r=>{r.before_snapshot.post_content+='Unrelated';},r=>{r.before_snapshot.post_title+='Unrelated';},r=>{r.new_value+='Unapproved';},
    r=>{r.profile.sha256='0'.repeat(64);},r=>{r.profile.runtime_context_sha256='0'.repeat(64);},r=>{r.profile.id='other';},
    r=>{r.profile.covered_fields=['post_title','post_content'];},r=>{r.runtime_url=r.profile.runtime_url='https://other.invalid';},
    r=>{r.affected_paths=['/native-child-fixture/','/extra/'];},r=>{r.stable_selector.post_path='other';},
    r=>{r.rollback_operation_id=inverse?'':'11111111-1111-4111-8111-111111111111';},r=>{r.rollback_operation_id=r.operation_id;},
  ]){
    const f=approvalDispatchFixture(()=>seopressOwnerUnit(field,inverse,mutate),true);
    await assert.rejects(f.dispatch());assert.equal(f.calls.length,0);
  }
  for(const field of ['post_title','post_content']){
    const request=coreOwnerUnit(field).request;
    request.profile.sha256=field==='post_title'?'9934179dc50677391abdfcb3a2f1365f68d6a6b7239a3e59a37272b376aa11d5':'f1462e4640f3d6b2663a39e6f56ba9f5e87c483be5a915db37f0f6660c871477';
    assert.throws(()=>assertFixtureOwnerScope(request),{code:'FIXTURE_OWNER_SCOPE'});
  }
});

test('db210 owner authorization covers only the reviewed ACF edit and inverse',()=>{
 for(const make of [ownerRequest,ownerInverseRequest]) {
  const request=make();
  request.review.profile.sha256='b2aa4f5e7b03337ce68624390ffd925b92f80511ff87e1c09a90fca7b3fa2548';
  request.review.profile.runtime_context_sha256=request.review.profile.sha256;
  assert.equal(assertFixtureOwnerScope(request),true);
  for(const mutate of [
    r=>{r.review.profile.runtime_context_sha256='e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f';},
    r=>{r.migration.request.acf_patches[0].path[1]=1;},
    r=>{r.migration.request.site_id=125;},
    r=>{r.migration.candidate_snapshot.acf_values.field_mrn_native_other='unreviewed';},
  ]) {
    const changed=structuredClone(request);mutate(changed);
    assert.throws(()=>assertFixtureOwnerScope(changed),{code:'FIXTURE_OWNER_SCOPE'});
  }
 }
});

test('Stack heading approval binds the projection to one exact published page path and writer', () => {
  const { policy } = managementUnit();
  const target = policy.profiles[0].targets[0];
  target.acfPath = ['field_mrn_page_hero_rows', 0, 'field_mrn_hero_field_mrn_page_basic_block_fields_field_mrn_basic_block_title'];
  target.providerSource['child/content-write-records.php'] = 'b'.repeat(64);
  target.providerSource['child/content-stack-hero.php'] = 'c'.repeat(64);
  assert.deepEqual(contentQaPolicySchema.parse(policy), policy);
  for (const mutate of [
    t => { t.target.post_type = 'post'; }, t => { t.visibility = 'draft'; },
    t => { t.acfPath[1] = 1; }, t => { t.acfPath[2] = 'field_other'; },
    t => { delete t.providerSource['child/content-write-records.php']; },
    t => { t.providerSource['child/unreviewed.php'] = 'd'.repeat(64); },
  ]) {
    const copy = structuredClone(policy);
    mutate(copy.profiles[0].targets[0]);
    assert.equal(contentQaPolicySchema.safeParse(copy).success, false);
  }
});
