import { requireThat } from './contracts.mjs';
import { delegationDigest } from './delegation.mjs';
import { contentSame, contentPaths } from './content-contract.mjs';
import { editorialFixtureUrl, editorialPreflightId } from './content-editorial.mjs';
import { managementCall, managementCandidateHash, managementTypes, validateManagementRead } from './content-management-contract.mjs';
import { MainwpSession } from './mainwp.mjs';
import { htmlContentText } from './probe.mjs';

const check = ok => requireThat(ok, 'EDITORIAL_READBACK', 'Editorial operation, installed record or visibility did not match the reviewed change.');

// Shared with the disconnected Child observer. This comparison alone proves
// neither Dashboard transport, QA provenance nor authentication.
export function verifyInstalledEditorialRecord({ site, target, candidateSha256, action, postId, installedSha256, read }) {
  check(site.id === 1 && site.url === editorialFixtureUrl && ['create', 'publish', 'unpublish'].includes(action)
    && target.kind === 'wordpress-content' && ['page', 'post'].includes(target.post_type)
    && Number.isSafeInteger(postId) && postId > 0 && (action === 'create' ? target.post_id === 0 : target.post_id === postId));
  const installed = validateManagementRead(read, { site, target: { ...target, post_id: postId } });
  // Unlike generic creation, this fixture has a fixed schema. The resulting
  // ID and raw metadata digests are bound by the retained installed hash.
  check(installed.snapshot_sha256 === installedSha256 && managementCandidateHash(installed.snapshot) === candidateSha256);
  const core = installed.snapshot.core, published = action === 'publish';
  const privatePath = '/?' + (target.post_type === 'page' ? 'page_id' : 'p') + '=' + postId;
  check(core.post_status === (published ? 'publish' : 'draft') && installed.affected_paths.length === 1
    && installed.affected_paths[0] === (published ? '/' + core.post_name + '/' : privatePath));
  return installed;
}

// Disposable lifecycle observer only. No approval, writes, lock release, or QA
// receipt issuance. Compare the execution reply to two separate provider reads.
export async function inspectEditorialReadback({ session, qa, request, requestSha256, execution, publicProbe }) {
  check(session instanceof MainwpSession && session.action === 'read' && session.allowSync === false
    && session.target.url === editorialFixtureUrl && session.target.environment === 'development'
    && session.actor.identityProvider === 'google-oauth2' && session.registry.approvedTeam === true);
  session.authorize();
  const verified = qa.preflightEditorial(request);
  const { preview, review, read } = request, { site_id, site_url, operation_id, target } = review;
  const create = verified.action === 'create';
  check(verified.executable === false && verified.requestSha256 === requestSha256
    && requestSha256 === delegationDigest(request) && request.request_id === editorialPreflightId(
      session.operation, session.actor.subject, create ? 'create' : 'status', review.digest)
    && session.operation === preview.idempotency_key && site_url === editorialFixtureUrl && site_id === 1
    && (create ? target.post_id === 0 : target.post_id > 0));
  const completed = managementTypes.state.parse(execution);
  check(completed.state === 'completed' && completed.site_id === site_id && completed.site_url === site_url
    && completed.operation_id === operation_id && completed.rollback_available === !create
    && (create || completed.post_id === target.post_id));
  const site = await session.resolveSite();
  check(site.id === site_id && site.url === site_url);
  const previous = session.contentOperation;
  check(!previous || (previous.id === operation_id && previous.digest === review.digest));
  session.contentOperation = { id: operation_id, digest: review.digest };
  try {
    const retained = await managementCall(session, 'get-content-edit-v1', { site_id, site_url, operation_id });
    check(contentSame(completed, retained));
  } finally { session.contentOperation = previous; }
  const installed = verifyInstalledEditorialRecord({ site, target, candidateSha256: review.candidate_sha256,
    action: verified.action, postId: completed.post_id, installedSha256: completed.installed_sha256,
    read: await managementCall(session, 'read-content-record-v1', {
      site_id, site_url, post_type: target.post_type, post_id: completed.post_id,
    }) });
  const core = installed.snapshot.core, published = verified.action === 'publish';
  if (!create) {
    // Never follow a draft's private ID query. Publication checks the new
    // permalink, withdrawal checks the previously published permalink.
    const path = (published ? installed : read).affected_paths[0];
    check(path === '/' + core.post_name + '/' && review.affected_paths.includes(path));
    contentPaths([path], site_url);
    const profile = qa.editorialProfile(site_url, target, read, preview);
    const assertions = [{ selector: profile.titleSelector, expectedText: htmlContentText(core.post_title) },
      { selector: profile.bodySelector, expectedText: htmlContentText(core.post_content) }];
    const url = new URL(path, site_url).href;
    const result = await publicProbe(url, () => session.authorize(), { contentAssertions: assertions });
    check(result.sourceUrl === url && result.contentAssertions?.length === 2
      && result.contentAssertions.every((row, i) => row.selector === assertions[i].selector && row.passed === published)
      && (published ? result.status === 200 : [404, 410].includes(result.status)));
  }
  session.authorize();
  return { providerOperationId: operation_id, recordId: completed.post_id, postType: target.post_type,
    snapshotSha256: installed.snapshot_sha256, status: core.post_status, visibility: create ? 'draft-readback-only'
      : published ? 'published' : 'withdrawn' };
}
