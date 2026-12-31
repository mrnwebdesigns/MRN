// Disconnected SDK fixture only. No MCP tools, host configuration, signing,
// dispatch or provider writes. The caller supplies independently retained pins
// and owns the authorization transaction and durable provider replay checks.
import { z } from 'zod';
import { requireThat, sha } from './contracts.mjs';
import { delegationDigest } from './delegation.mjs';
import { editorialFixtureUrl, editorialPreflightId } from './content-editorial.mjs';
import { managementTypes } from './content-management-contract.mjs';
import { verifyManagementReceipt } from './content-management-qa.mjs';
import { editorialProfile, managementQaRequest, validateEditorialPreflight } from './content-qa.mjs';

const hash = sha.refine(value => value !== '0'.repeat(64));
const revision = z.string().regex(/^[a-f0-9]{40}$/).refine(value => value !== '0'.repeat(40));
const positive = z.number().int().positive().safe();
const pins = z.object({
  keyId: z.string().regex(/^fixture-draft-[A-Za-z0-9_-]{1,50}$/),
  publicKeyBase64: z.string().length(44),
  engineCommit: revision, workflowCommit: revision,
  profile: editorialProfile.refine(profile => profile.action === 'create'),
  runId: positive, actorSubject: z.string().regex(/^google-oauth2\|[0-9]{1,64}$/), requestSha256: hash,
}).strict();
const draftReport = z.object({
  schema: z.literal(1), kind: z.literal('fixture-draft-creation-v1'), action: z.literal('create'),
  request_id: z.string().regex(/^[a-f0-9]{32}$/), request_sha256: hash, requester_sha256: hash,
  operation_id: z.string().uuid(), plan_digest: hash, site_id: z.literal(1), site_url: z.literal(editorialFixtureUrl),
  target: managementTypes.target, before_sha256: hash, candidate_sha256: hash, profile_sha256: hash,
  provider_source_sha256: hash, runtime_sha256: hash, workflow_commit: revision, engine_commit: revision,
  // The signed Child transport adds three MainWP tables to the twelve core ones.
  packet_sha256: hash, smoke_report_sha256: hash, preimage_sha256: hash, preimage_tables: z.literal(15), preimage_max_post_id: positive,
  record_absent: z.literal(true), restored_and_verified: z.literal(true), replay_denied: z.literal(true),
  anonymous_status: z.literal(401), installed_post_id: positive, installed_sha256: hash,
  permalink: z.string().max(128),
}).strict();
const insist = ok => requireThat(ok, 'EDITORIAL_FIXTURE_PROOF',
  'The isolated draft requires its exact signed request, installation, visibility and database recovery evidence.');

export function createFixtureDraftVerifier(input) {
  const parsed = pins.safeParse(input);
  insist(parsed.success);
  const { profile, workflowCommit, keyId, publicKeyBase64, engineCommit, runId, actorSubject, requestSha256 } = parsed.data;
  insist(profile.workflowCommit === workflowCommit);
  let consumed;
  function verify({ request: submitted, report: supplied, envelope }) {
    const request = managementQaRequest.parse(submitted);
    const scope = validateEditorialPreflight(request, { workflowCommit, editorialProfiles: [profile] });
    const { review, preview, request_id } = request;
    insist(scope.action === 'create' && scope.requestSha256 === requestSha256
      && request_id === editorialPreflightId(preview.idempotency_key, actorSubject, 'create', review.digest));
    const checked = draftReport.safeParse(supplied);
    insist(checked.success);
    const report = checked.data, reportSha256 = delegationDigest(report);
    const query = review.target.post_type === 'page' ? 'page_id' : 'p';
    insist(report.request_id === request_id && report.request_sha256 === requestSha256
      && report.requester_sha256 === delegationDigest(actorSubject)
      && report.operation_id === review.operation_id && report.plan_digest === review.digest
      && delegationDigest(report.target) === delegationDigest(review.target)
      && report.before_sha256 === review.before_sha256 && report.candidate_sha256 === review.candidate_sha256
      && report.profile_sha256 === profile.profile.sha256 && report.provider_source_sha256 === delegationDigest(profile.providerSource)
      && report.runtime_sha256 === delegationDigest(request.read.snapshot.runtime)
      && report.workflow_commit === workflowCommit && report.engine_commit === engineCommit
      && report.preimage_max_post_id < report.installed_post_id
      && report.permalink === editorialFixtureUrl + '/?' + query + '=' + report.installed_post_id);
    const receipt = verifyManagementReceipt({ envelope, evidence: request,
      expected: { site: { id: 1, url: editorialFixtureUrl }, target: profile.target, request: preview, profile: profile.profile,
        rollbackOf: '', editorialPreview: true },
      signer: { keyId, publicKeyBase64, engineCommit }, run: { id: runId, requestId: request_id, reportSha256 } });
    // Execution may reverify only the original approval bytes, including expiry.
    insist(!consumed || consumed === delegationDigest(receipt.envelope));
    return { ...receipt, requestSha256, reportSha256 };
  }
  function consume(proof) {
    requireThat(!consumed, 'EDITORIAL_FIXTURE_REPLAY', 'This isolated draft approval was already consumed.');
    const receipt = verify(proof);
    consumed = delegationDigest(receipt.envelope);
    return receipt;
  }
  return Object.freeze({ verify, consume });
}
