import { createPublicKey, verify } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { absoluteUrl, digest, requireThat, sha } from './contracts.mjs';
import { delegationCanonical, delegationDigest } from './delegation.mjs';
import { existingManagementHashes, existingManagementProtocol } from './management-existing-contracts.mjs';
import { ProtectedCodeQa } from './code-qa.mjs';
import { branchHead, workflowSource } from './github.mjs';
import { receiptFromZip } from './receipt-zip.mjs';
import { managementTypes, managementSchemas, validateManagementEvidence, validateDraftManagement, validateManagementRead } from './content-management-contract.mjs';
import { draftFields, editorialFixtureUrl, validateDraftPreview } from './content-editorial.mjs';
import { verifyManagementReceipt } from './content-management-qa.mjs';
import { acfPatchSchema, acfScalar, managedTargetSchema } from './content.mjs';
import { contentEnvelopeSchema, contentProfileSchema, contentSnapshotSchema, contentSnapshot, contentTargetSchema, contentSame, contentPaths, contentSchemas, contentPlanDescriptor } from './content-contract.mjs';

const commit = z.string().regex(/^[a-f0-9]{40}$/);
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
const planOutput = contentSchemas['prepare-content-change-v1'].output.shape;
const legacyProviderSource = z.object(Object.fromEntries(['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
  'includes/class-mrn-mainwp-content-management.php', 'includes/class-mrn-mainwp-content-source.php', 'release-source.json'].map(k => [k, sha]))).strict();
const splitProviderSource = legacyProviderSource.extend({ 'child/content-write-records.php': sha }).strict();
const heroSource = 'child/content-stack-hero.php';
const heroPath = ['field_mrn_page_hero_rows', 0, 'field_mrn_hero_field_mrn_page_basic_block_fields_field_mrn_basic_block_title'];
const providerSource = z.union([legacyProviderSource, splitProviderSource, splitProviderSource.extend({ [heroSource]: sha }).strict()]);
const managementProfile = z.object({ siteUrl: absoluteUrl, profile: managementTypes.profile,
  targets: z.array(z.object({ target: managedTargetSchema, selector: z.string().min(1).max(256),
    acfPath: acfPatchSchema.shape.path, providerSource, visibility: z.literal('draft').optional() }).strict()
    .refine(t => !Object.hasOwn(t.providerSource, heroSource) || (t.target.post_type === 'page' && !t.visibility && contentSame(t.acfPath, heroPath)))).min(1) }).strict();
// Private, service-pinned original review. Its source and authority context is
// distinct from an executable v1 QA profile. Never derive a pin from a preview.
const originalSource = legacyProviderSource.extend(Object.fromEntries([
  'child/content-write-records.php', 'child/content-url.php', 'child/content-existing-home.php',
  'includes/class-mrn-mainwp-management-existing-original.php',
  'includes/class-mrn-mainwp-management-original-authorization.php',
  'contracts/content-management-original-authorization-v2.json',
].map(path => [path, sha]))).strict();

export function originalAcfProfile(trusted, site, target, read) {
  const { context, profile, acfPath } = trusted ?? {};
  requireThat(trusted?.siteUrl === site.url && contentSame(trusted.target, target)
    && target.post_type === 'page' && target.post_id > 0 && read.snapshot.core.post_status === 'publish'
    && context?.adapter === 'content-management-v1' && context.qualification_protocol === existingManagementProtocol
    && context.qualification_lifetime_domain === 'original-resource-authorization-v2'
    && contentSame(context.protocol_contracts_sha256, existingManagementHashes)
    && originalSource.safeParse(context.source).success
    && [context.qualification_catalog_sha256, context.qualification_authority_sha256,
      context.requester_coherence_epoch_sha256].every(pin => sha.safeParse(pin).success)
    && contentSame(context.runtime, read.snapshot.runtime) && contentSame(context.acf_definitions, read.snapshot.acf_definitions)
    && managementTypes.profile.safeParse(profile).success && profile.sha256 === delegationDigest(context)
    && profile.runtime_context_sha256 === profile.sha256 && profile.runtime_url === 'https://mrn-qa.internal:9443'
    && acfPatchSchema.shape.path.safeParse(acfPath).success && acfPath.length === 3 && Number.isSafeInteger(acfPath[1]),
  'CONTENT_PROFILE_UNQUALIFIED', 'The exact private page, source, authority and ACF path must be independently pinned.');
  contentPaths(read.affected_paths, site.url);
  const [root, index, leaf] = acfPath, row = read.snapshot.acf_values[root]?.[index];
  const definition = read.snapshot.acf_definitions.find(field => field.key === root);
  const layout = definition?.layouts?.find(candidate => candidate.name === row?.acf_fc_layout);
  requireThat(read.affected_paths.length > 0 && definition?.type === 'flexible_content' && row && !row.acf_fc_layout_disabled
    && layout?.sub_fields?.find(field => field.key === leaf)?.type === 'text',
  'CONTENT_ACF_PATH', 'Private review requires one active Flexible Content text field.');
  acfScalar(read.snapshot, acfPath);
  return { profile, acfPath, target };
}

export const contentApprovalPolicySchema = z.object({
  repository: z.literal('mrnwebdesigns/MRN'), repositoryId: z.literal(1202407760),
  workflowPath: z.literal('.github/workflows/content-qa-approval.yml'), workflowSha256: sha,
  environment: z.literal('mrn-content-approval'), reviewerId: z.literal(310626530), maxAgeSeconds: z.literal(900),
}).strict();
export const fixtureOwnerApprovalPolicySchema = contentApprovalPolicySchema.extend({
  mode: z.literal('owner-authorized-fixture'),
  workflowPath: z.literal('.github/workflows/native-fixture-approval.yml'),
  workflowRef: z.literal('codex/enhanced-mcp-workflows'),
  workflowSha256: z.literal('c80fb3dc53bcadc93e9e574f120e7547350e838bd50a2fcb0455bb9638a51b32'),
  environment: z.literal('mrn-native-fixture-approval'), reviewerId: z.literal(273106862),
  parentRunId: z.number().int().positive().safe(), parentCommit: commit,
}).strict();
const approvalPolicy = z.union([contentApprovalPolicySchema, fixtureOwnerApprovalPolicySchema]);
export function assertFixtureOwnerScope(request) {
  if (request?.kind === 'content') {
    const parsed = contentQaRequest.safeParse(request);
    requireThat(parsed.success, 'FIXTURE_OWNER_SCOPE', 'Core owner authorization requires the complete closed request contract.');
    const r = parsed.data, field = r.target.field;
    // Exact disposable SEOPress case accepted by native preview run 50625096985.
    // Canonical snapshot pairs commit the complete captured values, including
    // every unrelated core property; contentCandidate independently rebuilds them.
    const seopress = {
      post_title: { sha256: '9934179dc50677391abdfcb3a2f1365f68d6a6b7239a3e59a37272b376aa11d5',
        snapshots: ['35262a0202f70d3cc35574a196f405c76e91127e3cdfe59c80a5318aa5cae0f2', '236d775aaafb8f45db3cd32283b14411e56716da97ff5176fae21db182c13602'] },
      post_content: { sha256: 'f1462e4640f3d6b2663a39e6f56ba9f5e87c483be5a915db37f0f6660c871477',
        snapshots: ['e5c6d5ed96ce059c1a8a15f62f979ddbd181b8f287445ef465bce77c7811f56d', '76a110f036ed71b3632fa8e33d729cb646b2a4f139612e4814b3c23801903307'] },
    }[field];
    if (seopress && r.profile.sha256 === seopress.sha256) {
      const inverse = r.rollback_operation_id !== '';
      const profile = { id: 'native-editorial-' + field, sha256: seopress.sha256,
        runtime_url: 'https://mrn-qa.internal:9443', runtime_context_sha256: '98f79a0de9c608bd2f29e48b4c9a5a9ac14206cbb7e08525e5815db461785a33',
        ownership: 'wordpress-post', covered_fields: [field], requires_render_assertions: true };
      requireThat(r.site_id === 1 && r.site_url === 'https://child.fixture.example.invalid'
        && contentSame(r.target, { kind: 'post', post_type: 'page', post_id: 5, field })
        && (!inverse || r.rollback_operation_id !== r.operation_id)
        && r.before_sha256 === seopress.snapshots[inverse ? 1 : 0]
        && r.candidate_sha256 === seopress.snapshots[inverse ? 0 : 1]
        && contentSame(r.profile, profile) && r.runtime_url === profile.runtime_url
        && contentSame(r.affected_paths, ['/native-child-fixture/'])
        && contentSame(r.stable_selector, { post_type: 'page', post_path: 'native-child-fixture' }),
      'FIXTURE_OWNER_SCOPE', 'SEOPress owner authorization is limited to the exact four qualified disposable requests.');
      contentCandidate(r); return true;
    }
    const values = { post_title: ['Original lifecycle title', 'Reviewed native MCP title'],
      post_content: ['<p>Original.</p>', '<p>Reviewed native MCP <strong>body</strong>.</p>'] };
    const pair = values[field], inverse = r.rollback_operation_id !== '';
    requireThat(pair && r.site_id === 1 && r.site_url === 'https://child.fixture.example.invalid'
      && contentSame(r.target, { kind: 'post', post_type: 'page', post_id: 5, field })
      && (!inverse || r.rollback_operation_id !== r.operation_id),
    'FIXTURE_OWNER_SCOPE', 'Owner core authorization is limited to the four approved disposable requests.');
    const before = { schema: 1, site_id: 1, site_url: r.site_url, target: r.target, post_status: 'publish',
      post_name: 'native-child-fixture', post_title: values.post_title[0], post_excerpt: '', post_content: values.post_content[0] };
    before[field] = pair[inverse ? 1 : 0];
    const profile = { id: 'native-editorial-' + field,
      sha256: field === 'post_title' ? '1ecb185a11370cb326743046414eb3aa503bda9fe3ce7f29a2e3c984afbe26db' : '5c793c10bbb31882e7f26606ac1b444c4d9c18af1fb2cb6d81567a4aa29cff69',
      runtime_url: 'https://mrn-qa.internal:9443', runtime_context_sha256: 'e8f997bd79e7204e9a52deff6f274d3a4796aa2ce187f636ff701c5ffc964006',
      ownership: 'wordpress-post', covered_fields: [field], requires_render_assertions: true };
    requireThat(contentSame(r.before_snapshot, before) && r.new_value === pair[inverse ? 0 : 1]
      && contentSame(r.profile, profile) && r.runtime_url === profile.runtime_url
      && contentSame(r.affected_paths, ['/native-child-fixture/'])
      && contentSame(r.stable_selector, { post_type: 'page', post_path: 'native-child-fixture' }),
    'FIXTURE_OWNER_SCOPE', 'Owner core authorization cannot substitute values, state, profile or rendering paths.');
    contentCandidate(r); return true;
  }
  const m=request?.migration,input=m?.request,p=request?.review,before=m?.rollback_snapshot,after=m?.candidate_snapshot;
  const path=['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy'];
  const patch=input?.acf_patches?.[0],rows=before?.acf_values?.field_mrn_native_rows;
  const old=rows?.[0]?.field_mrn_native_group?.field_mrn_native_copy;
  requireThat(request?.kind==='content-management'&&m?.adapter==='content-management-v1'
    &&input?.site_id===1&&input.site_url==='https://child.fixture.example.invalid'&&input.post_type==='page'&&input.post_id===5
    &&input.acf_patches?.length===1&&contentSame(patch.path,path)
    &&((old==='Original native ACF copy é雪'&&patch.value==='Reviewed native ACF copy é雪')
      ||(old==='Reviewed native ACF copy é雪'&&patch.value==='Original native ACF copy é雪'))
    &&p?.site_id===1&&p.site_url===input.site_url&&p.target?.kind==='wordpress-content'
    &&p.target.post_type==='page'&&p.target.post_id===5
    &&['21737523bc4f6eb10cc911363fc83d02bb4492d2d139a7b25868b46faf4f141a','e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f','b2aa4f5e7b03337ce68624390ffd925b92f80511ff87e1c09a90fca7b3fa2548'].includes(p.profile?.sha256)
    &&p.profile.runtime_context_sha256===p.profile.sha256&&p.profile.runtime_url==='https://mrn-qa.internal:9443'
    &&rows?.length===2&&rows[0].acf_fc_layout==='mrn_native_row'
    &&rows[0].field_mrn_native_group.field_mrn_native_keep==='Unchanged nested sibling'
    &&rows[1].acf_fc_layout_disabled===true&&rows[1].acf_fc_layout_custom_label==='Hidden native row'
    &&rows[1].field_mrn_native_group?.field_mrn_native_copy==='Hidden untouched'
    &&rows[1].field_mrn_native_group.field_mrn_native_keep==='Hidden sibling'
    &&before.acf_values.field_mrn_native_other==='Unchanged outside field'
    &&before.core?.post_title==='Original lifecycle title'&&before.core.post_content==='<p>Original.</p>'
    &&before.core.post_status==='publish','FIXTURE_OWNER_SCOPE','Owner automation is limited to the exact approved disposable ACF leaf and its inverse.');
  const expected=structuredClone(before);expected.acf_values.field_mrn_native_rows[0].field_mrn_native_group.field_mrn_native_copy=patch.value;
  requireThat(contentSame(expected,after),'FIXTURE_OWNER_SCOPE','Owner fixture authorization cannot modify unrelated values or metadata.');
  return true;
}
// A separate enrollment is necessary even where ACF and editorial proposals
// happen to share a provider profile. This does not authorize dispatch or signing.
export const editorialProfile = z.object({
  siteId: z.literal(1), siteUrl: z.literal(editorialFixtureUrl), workflowCommit: commit,
  action: z.enum(['create', 'publish', 'unpublish']), target: managementTypes.target,
  slug: draftFields.slug, titleSelector: z.literal('h1'), bodySelector: z.literal('.entry-content'),
  profile: managementTypes.profile, providerSource: z.union([legacyProviderSource, splitProviderSource]),
}).strict().refine(x => (x.action === 'create') === (x.target.post_id === 0));
const editorialDenied = ok => requireThat(ok, 'EDITORIAL_QA_UNQUALIFIED',
  'The exact editorial action, record, provider, runtime and protected workflow need independent qualification.');

function matchEditorialProfile(policy, siteUrl, target, read, preview) {
  editorialDenied(siteUrl === editorialFixtureUrl);
  const site = { id: 1, url: siteUrl };
  read = validateManagementRead(read, { site, target });
  preview = managementSchemas['preview-content-edit-v1'].input.parse(preview);
  const { snapshot } = read, create = target.post_id === 0;
  editorialDenied(preview.site_id === site.id && preview.site_url === siteUrl && preview.post_id === target.post_id
    && preview.post_type === target.post_type && !Object.hasOwn(preview, 'acf_patches')
    && preview.expected_snapshot_sha256 === read.snapshot_sha256 && preview.changes
    && preview.reason.trim() && preview.reason.isWellFormed() && !preview.reason.includes('\0')
    && Buffer.byteLength(preview.reason) <= 500);
  if (create) {
    validateDraftPreview(preview);
    editorialDenied([snapshot.core, snapshot.acf_definitions, snapshot.acf_values, read.affected_paths].every(v => contentSame(v, []))
      && snapshot.unrelated_meta_sha256 === delegationDigest([]) && snapshot.post_record_sha256 === delegationDigest([]));
  } else {
    editorialDenied(contentSame(Object.keys(preview.changes), ['post_status'])
      && ['draft', 'publish'].includes(snapshot.core.post_status)
      && preview.changes.post_status === (snapshot.core.post_status === 'draft' ? 'publish' : 'draft'));
  }
  const action = create ? 'create' : preview.changes.post_status === 'publish' ? 'publish' : 'unpublish';
  const slug = create ? preview.changes.post_name : snapshot.core.post_name;
  const matches = (policy.editorialProfiles ?? []).filter(entry => entry.action === action && entry.slug === slug
    && contentSame(entry.target, target));
  editorialDenied(matches.length === 1 && editorialProfile.safeParse(matches[0]).success);
  const match = matches[0];
  const hash = delegationDigest({ adapter: 'content-management-v1', runtime: snapshot.runtime,
    acf_definitions: snapshot.acf_definitions, source: match.providerSource });
  editorialDenied(match.workflowCommit === policy.workflowCommit && match.profile.sha256 === hash
    && match.profile.runtime_context_sha256 === hash);
  const privatePath = '/?' + (target.post_type === 'page' ? 'page_id' : 'p') + '=' + target.post_id;
  const publicPath = '/' + slug + '/';
  const paths = create ? [] : action === 'publish' ? [privatePath, publicPath] : [publicPath, privatePath];
  editorialDenied(contentSame(read.affected_paths, paths.slice(0, 1)));
  return { match, paths };
}

export const contentQaPolicySchema = z.object({ version: z.literal(1), repository: z.literal('mrnwebdesigns/mrn-code-qa-runner'), workflowCommit: commit,
  actor: z.string().regex(/^[A-Za-z0-9-]+\[bot\]$/), keyId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), publicKeyBase64: z.string().length(44), engineCommit: commit,
  approval: approvalPolicy.optional(),
  editorialProfiles: z.array(editorialProfile).min(1).max(32).optional(),
  profiles: z.array(z.union([z.object({ siteUrl: absoluteUrl, profile: contentProfileSchema,
    targets: z.array(z.object({ target: contentTargetSchema, selector: z.string().min(1).max(256) }).strict()).min(1) }).strict(), managementProfile])).min(1),
}).strict();
export const managementQaRequest = z.object({ schema: z.literal(1), request_id: z.string().regex(/^[a-f0-9]{32}$/), kind: z.literal('content-management'),
  preview: managementSchemas['preview-content-edit-v1'].input, review: managementTypes.review,
  migration: managementTypes.migration, read: managementSchemas['read-content-record-v1'].output }).strict();
export function managementQaInput(evidence, preview, requestId) {
  return managementQaRequest.parse({ schema: 1, request_id: requestId, kind: 'content-management', preview, ...evidence });
}
// Both the independent fixture observer and the non-signing team preview check
// the same complete provider review. This cannot issue a receipt.
export function validateEditorialPreflight(input, enrollment) {
  const request = managementQaRequest.parse(input), p = request.review;
  const wire = delegationCanonical(request);
  requireThat(Buffer.byteLength(wire) <= 48000, 'QA_SIZE', 'The complete editorial request exceeds the protected dispatch bound.');
  const { match, paths } = matchEditorialProfile(enrollment, p.site_url, p.target, request.read, request.preview);
  validateManagementEvidence(request, { site: { id: 1, url: editorialFixtureUrl }, target: match.target,
    request: request.preview, profile: match.profile, editorialPreview: true });
  editorialDenied(contentSame(p.affected_paths, paths));
  // No operation, token, signer or raw client content leaves this preflight.
  return { action: match.action, requestSha256: digest(wire), candidateSha256: p.candidate_sha256,
    profileSha256: match.profile.sha256, executable: false };
}

export const contentQaRequest = z.object({ schema: z.literal(1), request_id: z.string().regex(/^[a-f0-9]{32}$/), kind: z.literal('content'),
  operation_id: uuid, site_id: z.number().int().positive().safe(), site_url: absoluteUrl, target: contentTargetSchema,
  before_snapshot: contentSnapshotSchema, new_value: z.string().max(8192), before_sha256: sha, candidate_sha256: sha, plan_digest: sha,
  rollback_operation_id: z.union([uuid, z.literal('')]), profile: contentProfileSchema, runtime_url: absoluteUrl,
  affected_paths: planOutput.affected_paths, stable_selector: planOutput.stable_selector, migration_artifact: planOutput.migration_artifact,
}).strict();
export function contentQaInput(plan, requestId) {
  return contentQaRequest.parse({ schema: 1, request_id: requestId, kind: 'content', operation_id: plan.operation_id,
    site_id: plan.site_id, site_url: plan.site_url, target: plan.target, before_snapshot: plan.before_snapshot,
    new_value: plan.candidate_snapshot[plan.target.field], before_sha256: plan.before_sha256, candidate_sha256: plan.candidate_sha256,
    plan_digest: plan.digest, rollback_operation_id: plan.rollback_operation_id, profile: plan.profile,
    runtime_url: plan.profile.runtime_url, affected_paths: plan.affected_paths, stable_selector: plan.stable_selector, migration_artifact: plan.migration_artifact });
}
export function contentCandidate(request) {
  const before = contentSnapshot(request.before_snapshot), after = contentSnapshot({ ...before, [request.target.field]: request.new_value });
  requireThat(before.site_id === request.site_id && before.site_url === request.site_url && contentSame(before.target, request.target)
    && delegationDigest(before) === request.before_sha256 && delegationDigest(after) === request.candidate_sha256
    && request.before_sha256 !== request.candidate_sha256, 'CONTENT_QA_SNAPSHOT', 'Content QA must receive the exact before and candidate values.');
  const bundle = { schema: 1, migration_id: request.operation_id, site_url: request.site_url, target: request.target, stable_selector: request.stable_selector,
    expected_snapshot_sha256: request.before_sha256, candidate_snapshot: after, candidate_sha256: request.candidate_sha256,
    affected_paths: request.affected_paths, rollback_snapshot_sha256: request.before_sha256, adapter_version: '1' };
  requireThat(request.migration_artifact.ref === `mrn-content://migrations/${request.operation_id}` && delegationDigest(bundle) === request.migration_artifact.sha256,
    'CONTENT_QA_MIGRATION', 'Content QA must reconstruct the exact immutable migration.');
  requireThat(delegationDigest(contentPlanDescriptor(request)) === request.plan_digest, 'CONTENT_QA_PLAN', 'Content QA must bind the exact canonical descriptor.');
  return after;
}
const claimsSchema = z.object({ schema: z.literal(1), issuer: z.literal('mrn-qa-engine'), audience: z.literal('https://wpcontrol.mrndev.io'),
  kind: z.literal('content'), result: z.literal('Pass'), mode: z.literal('release'), smoke_strict: z.literal(true),
  issued_at: z.number().int().safe(), expires_at: z.number().int().safe(), receipt_id: z.string().regex(/^[a-f0-9]{32}$/),
  site_id: z.number().int().positive().safe(), site_url: z.string(), target: contentTargetSchema,
  before_sha256: sha, candidate_sha256: sha, plan_digest: sha, rollback_operation_id: z.union([uuid, z.literal('')]), qa_report_sha256: sha,
  engine_commit: commit, runtime_url: z.string(), runtime_context_sha256: sha, profile_sha256: sha,
  affected_paths: planOutput.affected_paths, migration_artifact_sha256: sha,
}).strict();
export function verifyContentReceipt(envelope, request, policy, runId, now = Date.now()) {
  envelope = contentEnvelopeSchema.parse(envelope); request = contentQaRequest.parse(request); contentCandidate(request);
  requireThat(Buffer.byteLength(JSON.stringify(envelope)) <= 16384, 'QA_SIZE', 'Content receipt exceeds its wire limit.');
  const bytes = Buffer.from(envelope.payload_base64, 'base64'), signature = Buffer.from(envelope.signature_base64, 'base64'), key = Buffer.from(policy.publicKeyBase64, 'base64');
  requireThat(key.length === 32 && key.toString('base64') === policy.publicKeyBase64 && envelope.key_id === policy.keyId, 'QA_KEY', 'The content receipt uses a different protected signer.');
  requireThat(bytes.toString('base64') === envelope.payload_base64 && signature.length === 64 && signature.toString('base64') === envelope.signature_base64
    && verify(null, Buffer.concat([Buffer.from('mrn-content-qa-v1:'), bytes]), createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key]), type: 'spki', format: 'der' }), signature),
  'QA_SIGNATURE', 'Content requires an independently signed content receipt; code and source-review receipts cannot substitute.');
  const claims = claimsSchema.parse(JSON.parse(bytes.toString('utf8')));
  requireThat(bytes.equals(Buffer.from(delegationCanonical(claims))), 'QA_CANONICAL', 'Content QA claims must use strict canonical JSON.');
  const at = Math.floor(now / 1000);
  requireThat(claims.issued_at <= at + 30 && claims.issued_at >= at - 900 && claims.expires_at > at && claims.expires_at <= claims.issued_at + 900, 'QA_EXPIRED', 'Content qualification expired.');
  requireThat(claims.receipt_id === digest(`${runId}:1:${request.request_id}`).slice(0, 32) && claims.engine_commit === policy.engineCommit, 'QA_PROVENANCE', 'Content QA belongs to a different protected execution.');
  for (const field of ['site_id', 'site_url', 'before_sha256', 'candidate_sha256', 'plan_digest', 'rollback_operation_id', 'runtime_url'])
    requireThat(claims[field] === request[field], 'QA_CONTEXT', 'Content QA belongs to a different operation or snapshot.');
  requireThat(contentSame(claims.target, request.target) && contentSame(claims.affected_paths, request.affected_paths)
    && claims.profile_sha256 === request.profile.sha256 && claims.runtime_context_sha256 === request.profile.runtime_context_sha256
    && claims.migration_artifact_sha256 === request.migration_artifact.sha256, 'QA_CONTEXT', 'Content QA does not prove the exact profile, render paths and migration.');
  return { envelope, claims };
}
export class ProtectedContentQa extends ProtectedCodeQa {
  workflowFile() { return 'content-qa.yml'; }
  runName(id) { return `MRN Content QA ${id}`; }
  async dispatch(input, authorize, checkpoint) {
    const request = this.qualifyRequest(input);
    requireThat(this.policy.approval, 'CONTENT_APPROVAL_REQUIRED', 'Protected content QA needs the configured independent approval route.');
    const approval = approvalPolicy.parse(this.policy.approval), fixture = approval.mode === 'owner-authorized-fixture';
    if (fixture) assertFixtureOwnerScope(request);
    const ref = fixture ? approval.workflowRef : 'main', workflowFile = approval.workflowPath.split('/').at(-1);
    requireThat(this.github.repositories[approval.repository] === approval.repositoryId,
      'GITHUB_SCOPE', 'The content approval repository identity must be explicitly pinned.');
    // Verify access and exact public workflow source before dispatching private QA.
    // The existing App is reused; a rejected grant never changes credentials.
    const api = await this.github.scoped(approval.repository, 'qa', authorize);
    const head = await branchHead(api, ref);
    requireThat(!fixture || head === approval.parentCommit, 'FIXTURE_OWNER_SOURCE', 'Fixture approval must use the exact owner-authorized parent source.');
    const file = await workflowSource(api, head, approval.workflowPath);
    requireThat(file.sha256 === approval.workflowSha256, 'CONTENT_APPROVAL_SOURCE', 'The approval workflow changed and needs qualification.');
    const workflow = await api('/actions/workflows/' + workflowFile);
    requireThat(workflow.path === approval.workflowPath && workflow.state === 'active' && Number.isSafeInteger(workflow.id),
      'CONTENT_APPROVAL_WORKFLOW', 'The exact independent approval workflow is unavailable.');
    const ticket = await super.dispatch(request, authorize, checkpoint);
    const requestSha256 = delegationDigest(request);
    await checkpoint({ status: 'qa_approval_dispatching', ...ticket, requestSha256 });
    const run = await api('/actions/workflows/' + workflowFile + '/dispatches', 'POST', {
      ref, inputs: { qa_run_id: String(ticket.runId), request_id: ticket.requestId, request_sha256: requestSha256,
        ...(fixture ? { parent_run_id: String(approval.parentRunId), parent_sha: approval.parentCommit } : {}) },
    });
    requireThat(Number.isSafeInteger(run.workflow_run_id) && run.workflow_run_id > 0
      && run.html_url === `https://github.com/${approval.repository}/actions/runs/${run.workflow_run_id}`,
    'CONTENT_APPROVAL_DISPATCH_UNKNOWN', 'Approval dispatch did not return an exact run identity. Do not redispatch.');
    const approvedTicket = { ...ticket, approval: { runId: run.workflow_run_id, url: run.html_url,
      workflowId: workflow.id, workflowCommit: head, requestSha256,
      ...(fixture ? { authorizationMode: 'owner-authorized-fixture', parentRunId: approval.parentRunId, ownerId: 273106862 } : {}) } };
    await checkpoint({ status: fixture ? 'qa_awaiting_owner_authorization' : 'qa_awaiting_independent_approval', ...approvedTicket });
    return approvedTicket;
  }
  verifyReceipt(envelope, request, runId, reportSha256) {
    if (request.kind !== 'content-management') return verifyContentReceipt(envelope, request, this.policy, runId);
    request = this.qualifyRequest(request);
    const p = request.review;
    return verifyManagementReceipt({ envelope, evidence: request,
      expected: { site: { id: p.site_id, url: p.site_url }, target: p.target, request: request.preview, profile: p.profile, rollbackOf: p.rollback_operation_id,
        draft: request.read.snapshot.core.post_status === 'draft' },
      signer: { keyId: this.policy.keyId, publicKeyBase64: this.policy.publicKeyBase64, engineCommit: this.policy.engineCommit },
      run: { id: runId, requestId: request.request_id, reportSha256 } });
  }
  editorialProfile(siteUrl, target, read, preview) {
    editorialDenied(contentApprovalPolicySchema.safeParse(this.policy?.approval).success);
    const { match } = matchEditorialProfile(this.policy, siteUrl, target, read, preview);
    return { profile: match.profile, titleSelector: match.titleSelector, bodySelector: match.bodySelector };
  }
  preflightEditorial(input) {
    editorialDenied(contentApprovalPolicySchema.safeParse(this.policy?.approval).success);
    return validateEditorialPreflight(input, this.policy);
  }
  managementProfile(siteUrl, target, read) {
    const matches = this.policy.profiles.flatMap(p => p.siteUrl === siteUrl && !p.profile.ownership
      ? p.targets.filter(t => contentSame(t.target, target)).map(t => ({ ...t, profile: p.profile })) : []);
    requireThat(matches.length === 1, 'CONTENT_TARGET_UNQUALIFIED', 'This existing ACF record has no unique qualified scalar rendering profile.');
    const match = matches[0], snapshot = read.snapshot;
    const draft = match.visibility === 'draft';
    const context = delegationDigest({ adapter: 'content-management-v1', runtime: snapshot.runtime,
      acf_definitions: snapshot.acf_definitions, source: match.providerSource });
    requireThat(match.profile.sha256 === context && match.profile.runtime_context_sha256 === context
      && snapshot.core.post_status === (draft ? 'draft' : 'publish') && read.affected_paths.length > 0,
    'CONTENT_PROFILE_UNQUALIFIED', 'The ACF definitions, runtime, provider sources or public record differ from the trusted profile.');
    if (draft) validateDraftManagement(siteUrl, target, read);
    else contentPaths(read.affected_paths, siteUrl);
    acfScalar(snapshot, match.acfPath); return match;
  }
  profile(siteUrl, target, descriptor) {
    const matches = this.policy.profiles.filter(p => p.siteUrl === siteUrl && contentSame(p.profile, descriptor));
    requireThat(matches.length === 1 && descriptor.ownership === 'wordpress-post' && descriptor.covered_fields.includes(target.field)
      && descriptor.requires_render_assertions === true, 'CONTENT_PROFILE_UNQUALIFIED', 'MRN services must qualify this exact content ownership and runtime profile.');
    const targets = matches[0].targets.filter(t => contentSame(t.target, target));
    requireThat(targets.length === 1, 'CONTENT_TARGET_UNQUALIFIED', 'This record/field has no qualified rendering assertion.');
    return targets[0];
  }
  qualifyRequest(input) {
    if (input.kind === 'content-management') {
      const request = managementQaRequest.parse(input), p = request.review;
      // Never send a draft or status change to the protected ACF signer.
      editorialDenied(p.target.post_id > 0 && !Object.hasOwn(request.preview.changes ?? {}, 'post_status'));
      const qualified = this.managementProfile(p.site_url, p.target, request.read);
      requireThat(!request.preview.changes || Object.keys(request.preview.changes).length === 0, 'CONTENT_ACF_SCALAR', 'The ACF workflow changes one scalar leaf and preserves all core fields.');
      requireThat(request.preview.acf_patches?.length === 1, 'CONTENT_ACF_SCALAR', 'Qualify one existing ACF scalar leaf at a time.');
      const patch = acfPatchSchema.parse(request.preview.acf_patches[0]);
      requireThat(contentSame(patch.path, qualified.acfPath) && patch.value.isWellFormed() && !patch.value.includes('\0')
        && Buffer.byteLength(patch.value) <= 8192, 'CONTENT_ACF_PATH', 'The ACF scalar path and bounded UTF-8 value must match the trusted rendering profile.');
      validateManagementEvidence(request, { site: { id: p.site_id, url: p.site_url }, target: p.target,
        request: request.preview, profile: qualified.profile, rollbackOf: p.rollback_operation_id, draft: qualified.visibility === 'draft' });
      requireThat(contentSame(request.read.affected_paths, p.affected_paths), 'CONTENT_MANAGEMENT_MISMATCH', 'The ACF rendering paths changed in the proposal.');
      requireThat(Buffer.byteLength(JSON.stringify(request)) <= 48000, 'QA_SIZE', 'The complete ACF request exceeds the protected dispatch bound. No fields were truncated.');
      return request;
    }
    const request = contentQaRequest.parse(input); contentCandidate(request);
    requireThat(request.runtime_url === request.profile.runtime_url && /^https:\/\//.test(request.runtime_url), 'QA_CONTEXT', 'The runtime must match the trusted content profile.');
    this.profile(request.site_url, request.target, request.profile); contentPaths(request.affected_paths, request.site_url);
    requireThat(Buffer.byteLength(JSON.stringify(request)) <= 48000, 'QA_SIZE', 'The exact content request exceeds the protected dispatch size. No content was truncated.');
    return request;
  }
  async receipt(ticket, request, authorize) {
    if (request.kind !== 'content-management') return super.receipt(ticket, request, authorize);
    this.qualifyRequest(request);
    const status = await this.status(ticket, authorize); if (status.status !== 'receipt_available') return status;
    const api = await this.github.scoped(this.policy.repository, 'qaRead', authorize);
    const listing = await api(`/actions/runs/${ticket.runId}/artifacts?per_page=100`);
    requireThat(Number.isSafeInteger(listing.total_count) && listing.total_count <= 100 && Array.isArray(listing.artifacts), 'QA_ARTIFACT', 'Qualification artifacts could not be enumerated completely.');
    const matches = listing.artifacts.filter(a => a.name === `qualification-${ticket.runId}-1`);
    requireThat(matches.length === 1 && !matches[0].expired && Number.isSafeInteger(matches[0].id) && matches[0].size_in_bytes <= 65536
      && matches[0].workflow_run?.id === ticket.runId && matches[0].workflow_run?.head_sha === ticket.workflowCommit,
    'QA_ARTIFACT', 'The protected qualification artifact is missing, expired or mismatched.');
    const verified = managementArtifactFromZip(await api.artifact(matches[0].id), request);
    const envelope = receiptFromZip(await api.artifact(status.artifactId));
    return { status: 'qualified', ...this.verifyReceipt(envelope, request, ticket.runId, verified.reportSha256), ...verified, url: ticket.url };
  }
}

// Read exactly the protected workflow's three data members in memory. No file
// extraction, path traversal, ZIP64, encryption, duplicate names or unbounded
// inflation is admitted. The report hash comes from this independently scoped
// run artifact, never from unverified receipt claims.
export function managementReportFromZip(zip, request) {
  return managementArtifactFromZip(zip, request).reportSha256;
}

// Both the protected download and disposable native pipeline use the same
// binding. This parses evidence only. verifyReceipt authenticates the report.
export function managementBrowserEvidence(report, request, evidence) {
  const check = ok => requireThat(ok, 'QA_BROWSER_BINDING', 'The isolated browser result does not match this ACF edit.');
  check(Buffer.isBuffer(report) && report.length > 0 && report.length <= 1048576 && request.kind === 'content-management'
    && request.review?.target?.post_id > 0 && request.preview?.acf_patches?.length === 1
    && !Object.keys(request.preview.changes ?? {}).length);
  const reportSha256 = digest(report), requestSha256 = delegationDigest(request);
  check(evidence?.schema === 2 && evidence.request_sha256 === requestSha256 && evidence.qa_report_sha256 === reportSha256
    && evidence.candidate_sha256 === request.review.candidate_sha256 && evidence.isolation_verified === true
    && evidence.snapshot_verified === true && evidence.sanitization_verified === true && evidence.parity_http_verified === true);
  const text = report.toString('utf8');
  const markers = text.match(/^MRN-ACF-browser-v1 /gm) ?? [], lines = text.match(/^ACF browser checks passed /gm) ?? [];
  if (request.read.snapshot.core.post_status === 'draft') {
    check(!markers.length && !lines.length && evidence.draft_readback_verified === true && evidence.render_verified === false);
    return { reportSha256 };
  }
  const browserSha256 = text.match(/\nMRN-ACF-browser-v1 [0-9a-f]{64} ([0-9a-f]{64})\n$/)?.[1];
  check(request.read.snapshot.core.post_status === 'publish' && evidence.render_verified === true
    && markers.length === 1 && lines.length === 1 && browserSha256
    && text.endsWith('\nACF browser checks passed for the baseline, edited page and restored page (SHA-256 ' + browserSha256
      + ').\nMRN-ACF-browser-v1 ' + requestSha256 + ' ' + browserSha256 + '\n'));
  return { reportSha256, acfBrowser: { requestSha256, browserSha256, reportSha256 } };
}

function managementArtifactFromZip(zip, request) {
  const limits = { 'qa.md': 1024 * 1024, 'qualification.json': 16384, 'request.json': 48000 };
  const check = condition => requireThat(condition, 'QA_ARCHIVE', 'Invalid bounded management qualification archive.');
  check(Buffer.isBuffer(zip) && zip.length >= 100 && zip.length <= 65536);
  const end = zip.length - 22;
  check(zip.readUInt32LE(end) === 0x06054b50 && zip.readUInt16LE(end + 20) === 0 && zip.readUInt16LE(end + 4) === 0
    && zip.readUInt16LE(end + 6) === 0 && zip.readUInt16LE(end + 8) === 3 && zip.readUInt16LE(end + 10) === 3);
  const directory = zip.readUInt32LE(end + 16), size = zip.readUInt32LE(end + 12);
  check(directory > 0 && directory + size === end); let cursor = directory; const files = {}, ranges = [];
  for (let index = 0; index < 3; index++) {
    check(cursor + 46 <= end && zip.readUInt32LE(cursor) === 0x02014b50);
    const flags = zip.readUInt16LE(cursor + 8), method = zip.readUInt16LE(cursor + 10), crc = zip.readUInt32LE(cursor + 16);
    const compressed = zip.readUInt32LE(cursor + 20), length = zip.readUInt32LE(cursor + 24), names = zip.readUInt16LE(cursor + 28);
    const extras = zip.readUInt16LE(cursor + 30), comments = zip.readUInt16LE(cursor + 32), offset = zip.readUInt32LE(cursor + 42);
    check(cursor + 46 + names + extras + comments <= end);
    const name = zip.subarray(cursor + 46, cursor + 46 + names).toString('utf8');
    check(Object.hasOwn(limits, name) && !Object.hasOwn(files, name) && (flags & ~0x808) === 0 && [0, 8].includes(method)
      && length > 0 && length <= limits[name] && compressed <= 65536 && offset + 30 <= directory);
    check(zip.readUInt32LE(offset) === 0x04034b50 && zip.readUInt16LE(offset + 6) === flags && zip.readUInt16LE(offset + 8) === method
      && zip.readUInt16LE(offset + 26) === names && zip.subarray(offset + 30, offset + 30 + names).toString('utf8') === name);
    const start = offset + 30 + names + zip.readUInt16LE(offset + 28);
    check(start + compressed <= directory);
    let bytes;
    try { bytes = method === 0 ? zip.subarray(start, start + compressed) : inflateRawSync(zip.subarray(start, start + compressed), { maxOutputLength: limits[name] }); }
    catch { check(false); }
    check(bytes.length === length); let checksum = 0xffffffff;
    for (const byte of bytes) { checksum ^= byte; for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ ((checksum & 1) ? 0xedb88320 : 0); }
    check(((checksum ^ 0xffffffff) >>> 0) === crc);
    files[name] = bytes; ranges.push({ offset, end: start + compressed }); cursor += 46 + names + extras + comments;
  }
  check(cursor === end); ranges.sort((a, b) => a.offset - b.offset); check(ranges[0].offset === 0);
  for (let index = 0; index < ranges.length; index++) check(ranges[index].end <= (ranges[index + 1]?.offset ?? directory));
  check(files['request.json'].equals(Buffer.from(delegationCanonical(request))));
  let evidence;
  try { evidence = JSON.parse(files['qualification.json']); } catch { check(false); }
  check(files['qualification.json'].equals(Buffer.from(delegationCanonical(evidence) + '\n')));
  return managementBrowserEvidence(files['qa.md'], request, evidence);
}
