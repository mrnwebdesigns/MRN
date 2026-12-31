import test from 'node:test';
import assert from 'node:assert/strict';
import { digest } from '../src/contracts.mjs';
import { delegationDigest } from '../src/delegation.mjs';
import { editorialPreflightId } from '../src/content-editorial.mjs';
import { createFixtureDraftVerifier } from '../src/editorial-qa-draft.mjs';
import { ProtectedContentQa } from '../src/content-qa.mjs';
import { editorialFixture } from './editorial-qa-fixture.mjs';
import { contentQaFixture } from './fixtures/content.mjs';

// Ephemeral unit keys and deliberately synthetic report inputs only. These
// never leave the process and cannot stand in for a native reproduction.
function unit(type = 'page') {
  const { policy, request } = editorialFixture('create', type), { review } = request;
  const { envelope } = contentQaFixtureFor(policy);
  const runId = 287, actorSubject = 'google-oauth2|123', profile = policy.editorialProfiles[0];
  request.request_id = editorialPreflightId(request.preview.idempotency_key, actorSubject, 'create', review.digest);
  const requestSha256 = delegationDigest(request);
  const pins = { profile, runId, actorSubject, requestSha256, keyId: policy.keyId, publicKeyBase64: policy.publicKeyBase64,
    engineCommit: policy.engineCommit, workflowCommit: policy.workflowCommit };
  const report = {
    schema: 1, kind: 'fixture-draft-creation-v1', action: 'create', request_id: request.request_id,
    request_sha256: requestSha256, requester_sha256: delegationDigest(actorSubject), operation_id: review.operation_id,
    plan_digest: review.digest, site_id: 1, site_url: review.site_url, target: review.target, before_sha256: review.before_sha256,
    candidate_sha256: review.candidate_sha256, profile_sha256: review.profile.sha256,
    provider_source_sha256: delegationDigest(profile.providerSource), runtime_sha256: delegationDigest(request.read.snapshot.runtime),
    workflow_commit: policy.workflowCommit, engine_commit: policy.engineCommit,
    packet_sha256: digest('test packet'), smoke_report_sha256: digest('test strict release report'),
    preimage_sha256: digest('test SQL'), preimage_tables: 15, preimage_max_post_id: 8,
    record_absent: true, restored_and_verified: true, replay_denied: true, anonymous_status: 401,
    installed_post_id: 9, installed_sha256: digest('test installed snapshot'),
    permalink: review.site_url + (type === 'page' ? '/?page_id=9' : '/?p=9'),
  };
  function proof(payload = report, overrides = {}, prefix = 'mrn-content-management-qa-v1:') {
    const claims = { schema: 1, issuer: 'mrn-qa-engine', audience: 'https://wpcontrol.mrndev.io', kind: 'content',
      result: 'Pass', mode: 'release', smoke_strict: true, issued_at: Math.floor(Date.now() / 1000), expires_at: review.expires_at,
      receipt_id: digest(runId + ':1:' + request.request_id).slice(0, 32), site_id: 1, site_url: review.site_url, target: review.target,
      before_sha256: review.before_sha256, candidate_sha256: review.candidate_sha256, plan_digest: review.digest,
      rollback_operation_id: '', qa_report_sha256: delegationDigest(payload), engine_commit: policy.engineCommit,
      runtime_url: review.profile.runtime_url, runtime_context_sha256: review.profile.runtime_context_sha256,
      profile_sha256: review.profile.sha256, affected_paths: [], migration_artifact_sha256: review.migration_artifact.sha256,
      ...overrides };
    return { request, envelope: envelope(claims, { prefix }), report: payload };
  }
  return { request, policy, report, pins, proof };
}

function contentQaFixtureFor(policy) {
  const unit = contentQaFixture();
  unit.policy.keyId = 'fixture-draft-unit';
  policy.keyId = unit.policy.keyId;
  policy.publicKeyBase64 = unit.policy.publicKeyBase64;
  return unit;
}

for (const type of ['page', 'post']) {
  test('isolated ' + type + ' creation verifies a single signed approval without promoting the QA preflight', () => {
    const { policy, pins, proof, request } = unit(type);
    const v = createFixtureDraftVerifier(pins), p = proof();
    assert.equal(v.verify(p).requestSha256, pins.requestSha256);
    assert.equal(v.consume(p).reportSha256, delegationDigest(p.report));
    assert.throws(() => v.consume(p), { code: 'EDITORIAL_FIXTURE_REPLAY' });
    assert.deepEqual(v.verify(p).envelope, p.envelope);
    assert.throws(() => v.verify(proof(undefined, { expires_at: request.review.expires_at - 1 })));
    const qa = new ProtectedContentQa(null, policy);
    assert.equal(qa.preflightEditorial(request).executable, false);
    assert.throws(() => qa.verifyReceipt(p.envelope, request, pins.runId, delegationDigest(p.report)),
      { code: 'EDITORIAL_QA_UNQUALIFIED' });
  });
}

test('draft verifier rejects unsigned, wrong-key, expired, replayed and cross-purpose evidence', () => {
  const { pins, proof, report } = unit();
  for (const change of [
    { runId: 9 }, { requestSha256: digest('another operation') }, { actorSubject: 'google-oauth2|245' },
    { publicKeyBase64: unit().pins.publicKeyBase64 }, { workflowCommit: '1'.repeat(40) },
    { engineCommit: '7'.repeat(40) }, { keyId: 'ordinary-qa' }, { profile: editorialFixture('publish').policy.editorialProfiles[0] },
  ]) assert.throws(() => createFixtureDraftVerifier({ ...pins, ...change }).verify(proof()));
  const v = createFixtureDraftVerifier(pins);
  for (const p of [
    { ...proof(), envelope: {} }, proof(report, {}, 'mrn-content-qa-v1:'),
    proof(report, { expires_at: 1 }), proof(report, { plan_digest: digest('wrong plan') }),
    { ...proof(), report: { ...report, packet_sha256: digest('changed after signing') } },
    { ...proof(), report: { ...report, preimage_sha256: digest('different DB') } },
    { ...proof(), request: editorialFixture('publish').request },
  ]) assert.throws(() => v.consume(p));
  assert.equal(v.consume(proof()).requestSha256, pins.requestSha256);
});

test('even a signed report must prove exact recovery, draft absence, scope, readback and restricted visibility', () => {
  const { report, pins, proof } = unit();
  const v = createFixtureDraftVerifier(pins);
  for (const change of [
    { record_absent: false }, { restored_and_verified: false }, { replay_denied: false }, { preimage_tables: 12 },
    { installed_post_id: 8 }, { preimage_max_post_id: 9 }, { preimage_sha256: '0'.repeat(64) },
    { anonymous_status: 200 }, { permalink: report.site_url + '/?p=9' }, { installed_sha256: 'missing' },
    { packet_sha256: '' }, { site_id: 2 }, { requester_sha256: digest('someone else') }, { request_id: 'a'.repeat(32) },
    { runtime_sha256: digest('other environment') }, { provider_source_sha256: digest('another source') },
    { target: { ...report.target, post_type: 'post' } }, { action: 'publish' }, { synthetic: true },
  ]) assert.throws(() => v.consume(proof({ ...report, ...change })));
});

test('a signed draft needs the strict release report digest bound to the original QA report', () => {
  const { report, pins, proof } = unit();
  const v = createFixtureDraftVerifier(pins);
  const missing = { ...report };
  delete missing.smoke_report_sha256;
  for (const candidate of [missing, { ...report, smoke_report_sha256: '0'.repeat(64) }, { ...report, smoke_report_sha256: 'Pass' }]) {
    assert.throws(() => v.consume(proof(candidate)), { code: 'EDITORIAL_FIXTURE_PROOF' });
  }
  const changed = { ...report, smoke_report_sha256: digest('another report') };
  assert.throws(() => v.consume({ ...proof(), report: changed }), { code: 'QA_PROVENANCE' });
  assert.throws(() => v.consume(proof(report, { smoke_strict: false })));
  assert.equal(v.consume(proof()).reportSha256, delegationDigest(report));
});
