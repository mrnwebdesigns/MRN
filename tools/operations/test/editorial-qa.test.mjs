import test from 'node:test';
import assert from 'node:assert/strict';
import { delegationDigest } from '../src/delegation.mjs';
import { ProtectedContentQa, contentQaPolicySchema, managementBrowserEvidence } from '../src/content-qa.mjs';
import { editorialFixture } from './editorial-qa-fixture.mjs';

const refused = { code: 'EDITORIAL_QA_UNQUALIFIED' };

for (const type of ['page', 'post']) for (const action of ['create', 'publish', 'unpublish']) {
  test(type + ' ' + action + ' preflight binds the exact lifecycle request and cannot issue execution evidence', async () => {
    for (const split of [true, false]) {
      const { policy, request } = editorialFixture(action, type, split);
      const qa = new ProtectedContentQa(null, contentQaPolicySchema.parse(policy));
      const { review, preview, read } = request;
      assert.deepEqual(qa.editorialProfile(review.site_url, review.target, read, preview),
        { profile: review.profile, titleSelector: 'h1', bodySelector: '.entry-content' });
      assert.deepEqual(qa.preflightEditorial(request), { action, executable: false, requestSha256: delegationDigest(request),
        candidateSha256: review.candidate_sha256, profileSha256: review.profile.sha256 });
      assert.throws(() => qa.qualifyRequest(request), refused);
      await assert.rejects(qa.dispatch(request), refused);
      await assert.rejects(qa.receipt({}, request), refused);
      assert.throws(() => qa.verifyReceipt({}, request, 1, 'a'.repeat(64)), refused);
      assert.throws(() => managementBrowserEvidence(Buffer.from('irrelevant'), request, {}), { code: 'QA_BROWSER_BINDING' });
    }
  });
}

test('even a matching provider review cannot replace a unique independently pinned lifecycle enrollment', () => {
  for (const mutate of [
    p => { delete p.editorialProfiles; }, p => { delete p.approval; }, p => { p.approval.mode = 'owner-authorized-fixture'; },
    p => { p.workflowCommit = 'c'.repeat(40); }, p => p.editorialProfiles.push(p.editorialProfiles[0]),
    p => { p.editorialProfiles[0].providerSource['child/content-records.php'] = '0'.repeat(64); },
    p => { delete p.editorialProfiles[0].providerSource['release-source.json']; },
    p => { p.editorialProfiles[0].action = 'publish'; }, p => { p.editorialProfiles[0].slug = 'another-draft'; },
    p => { p.editorialProfiles[0].siteUrl = 'https://another.example.invalid'; },
    p => { p.editorialProfiles[0].siteId = 9; }, p => { p.editorialProfiles[0].bodySelector = 'body'; },
    p => { p.editorialProfiles[0].target.post_type = 'post'; },
  ]) {
    const { policy, request } = editorialFixture();
    const other = structuredClone(policy); mutate(other);
    assert.throws(() => new ProtectedContentQa(null, other).preflightEditorial(request), refused);
  }
});

test('preflight refuses changed identities, unrelated data, mixed edits, stale previews and path substitution', () => {
  for (const action of ['create', 'publish', 'unpublish']) {
    const { policy, request } = editorialFixture(action);
    const qa = new ProtectedContentQa(null, policy);
    for (const mutate of [
      r => { r.preview.site_id++; }, r => { r.preview.site_url = 'https://another.example.invalid'; },
      r => { r.preview.post_id++; }, r => { r.preview.acf_patches = []; },
      r => { r.preview.changes.post_title = 'Unrelated change'; },
      r => { r.preview.changes.post_status = 'private'; },
      r => { r.review.candidate_snapshot.core.post_excerpt += 'Drift'; },
      r => { r.review.affected_paths = [...r.review.affected_paths, '/unapproved/']; },
      r => { r.review.affected_paths = r.review.affected_paths.length ? r.review.affected_paths.reverse() : ['/']; },
      r => { r.read.affected_paths = ['/?p=7']; },
      r => { r.review.rollback_operation_id = r.review.operation_id; },
      r => { r.migration.reason = 'Another reason'; }, r => { r.review.expires_at = 1; },
    ]) {
      const other = structuredClone(request);
      mutate(other);
      delete other.review.digest;
      other.review.digest = delegationDigest(other.review);
      assert.throws(() => qa.preflightEditorial(other));
    }
  }
});

test('a self-consistent creation read with nonempty metadata is not a verified absent record', () => {
  for (const name of ['unrelated_meta_sha256', 'post_record_sha256']) {
    const { policy, request } = editorialFixture();
    const { preview, read, review } = request;
    read.snapshot[name] = 'e'.repeat(64);
    preview.expected_snapshot_sha256 = read.snapshot_sha256 = delegationDigest(read.snapshot);
    assert.throws(() => new ProtectedContentQa(null, policy).editorialProfile(review.site_url, review.target, read, preview), refused);
  }
});
