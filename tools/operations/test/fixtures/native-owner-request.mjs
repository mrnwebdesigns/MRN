import {readFileSync} from 'node:fs';
import {delegationDigest} from '../../src/delegation.mjs';
export function ownerRequest() {
 const r=JSON.parse(readFileSync(new URL('./native-acf-owner-request.json',import.meta.url)));
 const {digest:_digest,...review}=r.review;review.expires_at=Math.floor(Date.now()/1000)+900;
 r.review={...review,digest:delegationDigest(review)};return r;
}

export function ownerInverseRequest() {
 const r=ownerRequest(),prior=r.review.operation_id;
 const before=structuredClone(r.review.candidate_snapshot),after=structuredClone(r.review.before_snapshot);
 r.request_id='f'.repeat(32);r.preview.idempotency_key='22222222-3333-4444-8555-666666666666';
 r.preview.expected_snapshot_sha256=delegationDigest(before);
 r.preview.acf_patches[0].value=after.acf_values.field_mrn_native_rows[0].field_mrn_native_group.field_mrn_native_copy;
 r.read.snapshot=before;r.read.snapshot_sha256=delegationDigest(before);
 const copy=structuredClone(after);delete copy.post_id;delete copy.unrelated_meta_sha256;delete copy.post_record_sha256;
 r.migration.operation_id='11111111-2222-4333-8444-555555555555';
 r.migration.request.before_sha256=delegationDigest(before);r.migration.request.acf_patches=structuredClone(r.preview.acf_patches);
 r.migration.rollback_snapshot=before;r.migration.candidate_snapshot=after;r.migration.candidate_sha256=delegationDigest(copy);
 Object.assign(r.review,{operation_id:r.migration.operation_id,rollback_operation_id:prior,before_snapshot:before,
  before_sha256:delegationDigest(before),candidate_snapshot:after,candidate_sha256:r.migration.candidate_sha256,
  migration_artifact:{ref:'mrn-content://management/'+r.migration.operation_id,sha256:delegationDigest(r.migration)}});
 const {digest:_digest,...review}=r.review;r.review.digest=delegationDigest(review);return r;
}
