// Connect the owned native fixture to the real protected producer.
// This module contains no signing key, synthetic receipt or fallback producer.
import assert from 'node:assert/strict';
import { ProtectedContentQa, contentQaPolicySchema } from '../../src/content-qa.mjs';
import { GithubApp } from '../../src/github.mjs';
import { digest } from '../../src/contracts.mjs';
export const nativeProtectedSigner = Object.freeze({
  actor: 'mrn-enhanced-mcp-qa[bot]', keyId: 'mrn-content-qa-20261205',
  publicKeyBase64: '4IgCejFT/Ca1aA95kd+jJyXZ+hk0uxKe9k9wtB3/qx0=',
});
export const nativeProtectedApproval = Object.freeze({
  repository: 'mrnwebdesigns/MRN', repositoryId: 1202407760,
  workflowPath: '.github/workflows/content-qa-approval.yml',
  workflowSha256: '5ebfcc3b2ff8198620536e07cb197f78772dda76771c77f9b965828e2839c389',
  environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900,
});
export function nativeProtectedQa(qa, { profiles, runnerCommit, engineCommit, stats }) {
  // Do not accept another implementation or an instance with receipt/dispatch
  // replaced by the old in-process fixture producer.
  assert.equal(qa?.constructor, ProtectedContentQa, 'NATIVE_PROTECTED_PRODUCER_REQUIRED');
  assert.equal(qa.github?.constructor, GithubApp, 'NATIVE_PROTECTED_APP_REQUIRED');
  for (const method of ['dispatch', 'receipt', 'qualifyRequest', 'verifyReceipt', 'profile'])
    assert.equal(qa[method], ProtectedContentQa.prototype[method], 'NATIVE_PROTECTED_PRODUCER_CHANGED');
  assert.equal(String(qa.github.appId), '6102884');
  assert.equal(qa.github.installationId, 190145461);
  assert.deepEqual(qa.github.repositories, {
    'mrnwebdesigns/MRN': 1202407760, 'mrnwebdesigns/mrn-code-qa-runner': 1416143362,
  });
  assert.equal(profiles.length, 2);
  assert.deepEqual(profiles.map(p=>p.target.field), ['post_title', 'post_content']);
  assert.ok(profiles.every(p=>p.site_url==='https://child.fixture.example.invalid'
    && p.target.kind==='post' && p.target.post_type==='page'
    && p.stable_selector.post_path==='native-child-fixture'));
  const expected=contentQaPolicySchema.parse({
    version:1, repository:'mrnwebdesigns/mrn-code-qa-runner', workflowCommit:runnerCommit,
    ...nativeProtectedSigner, engineCommit, approval:nativeProtectedApproval,
    profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,
      targets:[{target:p.target,selector:p.selector}]})),
  });
  assert.deepEqual(qa.policy, expected, 'NATIVE_PROTECTED_ENROLLMENT_MISMATCH');
  const tickets=new Map(), completed=new Set();
  return {
    policy:qa.policy,
    profile:(...args)=>qa.profile(...args),
    qualifyRequest:(...args)=>qa.qualifyRequest(...args),
    verifyReceipt:(...args)=>qa.verifyReceipt(...args),
    managementProfile:(...args)=>qa.managementProfile(...args),
    async dispatch(request,authorize,checkpoint) {
      // The real producer owns dispatch, source checks and independent approval.
      const ticket=await qa.dispatch(request,authorize,checkpoint);
      assert.ok(ticket.approval?.runId>0);
      assert.ok(!tickets.has(request.request_id),'NATIVE_PROTECTED_DUPLICATE_DISPATCH');
      tickets.set(request.request_id,ticket);
      return ticket;
    },
    async receipt(ticket,request,authorize) {
      assert.deepEqual(ticket,tickets.get(request.request_id),'NATIVE_PROTECTED_TICKET_MISMATCH');
      const result=await qa.receipt(ticket,request,authorize);
      if(result.status==='qualified'&&!completed.has(request.request_id)) {
        assert.equal(result.envelope.key_id,nativeProtectedSigner.keyId);
        assert.match(result.claims.qa_report_sha256,/^[a-f0-9]{64}$/);
        const p=profiles.find(x=>digest(x.target)===digest(request.target));
        assert.ok(p);
        stats.evidence.push({field:p.target.field,inverse:Boolean(request.rollback_operation_id),
          reportSha256:result.claims.qa_report_sha256,receiptSha256:digest(result.envelope),
          runId:ticket.runId,approvalRunId:ticket.approval.runId});
        stats.qa++;completed.add(request.request_id);
      }
      return result;
    },
  };
}
