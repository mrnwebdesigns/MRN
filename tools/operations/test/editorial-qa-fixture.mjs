import { readFileSync } from 'node:fs';
import { delegationDigest } from '../src/delegation.mjs';
import { managementCandidate, managementCandidateHash } from '../src/content-management-contract.mjs';
import { managementQaInput } from '../src/content-qa.mjs';
import { editorialFixtureUrl } from '../src/content-editorial.mjs';
import { contentQaFixture } from './fixtures/content.mjs';

// Closed test inputs only. Never issues an approval, recovery proof or QA receipt.
export function editorialFixture(action = 'create', type = 'page', split = true) {
  const vectors = JSON.parse(readFileSync(new URL('./fixtures/content-management-v1.json', import.meta.url))).cases;
  const create = action === 'create', publish = action === 'publish', slug = 'editorial-sample';
  const snapshot = vectors.find(x => x.name === (create ? 'creation' : 'existing')).read.snapshot;
  Object.assign(snapshot, { site_url: editorialFixtureUrl, site_id: 1, post_type: type });
  if (!create) Object.assign(snapshot.core, { post_status: publish ? 'draft' : 'publish', post_name: slug });
  const before_sha256 = delegationDigest(snapshot), privatePath = '/?' + (type === 'page' ? 'page_id' : 'p') + '=' + snapshot.post_id;
  const publicPath = '/' + slug + '/';
  const paths = create ? [] : publish ? [privatePath, publicPath] : [publicPath, privatePath];
  const read = { success: true, snapshot, snapshot_sha256: before_sha256, affected_paths: paths.slice(0, 1) };
  const target = { kind: 'wordpress-content', post_type: type, post_id: snapshot.post_id };
  const changes = create
    ? { post_title: 'Editorial sample', post_name: slug, post_content: '<p>Local test.</p>', post_status: 'draft' }
    : { post_status: publish ? 'publish' : 'draft' };
  const fields = { site_id: 1, site_url: editorialFixtureUrl, post_type: type, post_id: target.post_id, changes };
  const reason = 'Check the exact non-production editorial request';
  const preview = { ...fields, expected_snapshot_sha256: before_sha256, idempotency_key: '22222222-2222-4222-8222-222222222222', reason };
  const request = { ...fields, before_sha256 }, candidate = managementCandidate(snapshot, request);
  const operation_id = '88888888-8888-4888-8888-888888888888';
  const migration = { schema: 1, adapter: 'content-management-v1', operation_id, reason, request,
    candidate_snapshot: candidate, candidate_sha256: managementCandidateHash(candidate), rollback_snapshot: snapshot };
  const providerSource = Object.fromEntries(['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
    ...(split ? ['child/content-write-records.php'] : []),
    'includes/class-mrn-mainwp-content-management.php', 'includes/class-mrn-mainwp-content-source.php', 'release-source.json']
    .map(k => [k, 'a'.repeat(64)]));
  const hash = delegationDigest({ adapter: migration.adapter, runtime: snapshot.runtime, acf_definitions: snapshot.acf_definitions, source: providerSource });
  const profile = { sha256: hash, runtime_context_sha256: hash, runtime_url: 'https://mrn-qa.internal:9443' };
  const review = { operation_id, site_id: 1, site_url: editorialFixtureUrl, target,
    before_snapshot: snapshot, before_sha256, candidate_snapshot: candidate, candidate_sha256: migration.candidate_sha256,
    affected_paths: paths, rollback_operation_id: '', profile, expires_at: Math.floor(Date.now() / 1000) + 600,
    migration_artifact: { ref: 'mrn-content://management/' + operation_id, sha256: delegationDigest(migration) } };
  review.digest = delegationDigest(review);
  const { policy } = contentQaFixture();
  policy.approval = { repository: 'mrnwebdesigns/MRN', repositoryId: 1202407760, workflowPath: '.github/workflows/content-qa-approval.yml',
    workflowSha256: 'd'.repeat(64), environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900 };
  policy.editorialProfiles = [{ action, siteId: 1, siteUrl: editorialFixtureUrl, target, slug, profile, providerSource,
    workflowCommit: policy.workflowCommit, titleSelector: 'h1', bodySelector: '.entry-content' }];
  return { policy, request: managementQaInput({ review, read, migration }, preview, '1'.repeat(32)) };
}
