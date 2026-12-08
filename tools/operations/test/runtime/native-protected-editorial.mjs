// Connect the owned native fixture to the real protected producer.
// This module contains no signing key, synthetic receipt or fallback producer.
import assert from 'node:assert/strict';
import { ProtectedContentQa, contentQaPolicySchema } from '../../src/content-qa.mjs';
import { GithubApp } from '../../src/github.mjs';
import { digest } from '../../src/contracts.mjs';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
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

// Consume before this MCP supervisor spawns transport or QA subprocesses.
// The reviewed fixture bootstrap uses explicit Docker environment arguments
// and never forwards the App key into its WordPress containers.
// The key is consumed from the protected job environment and immediately
// removed; it is never written to disk or forwarded to isolated QA.
export function takeNativeProtectedCredential(env) {
  const pem=env.MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY;
  delete env.MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY;
  const enabled=env.MRN_DISPOSABLE_PROTECTED_QA??'0';
  assert.ok(['0','1'].includes(enabled),'NATIVE_PROTECTED_MODE');
  if(enabled==='0'){assert.ok(!pem,'NATIVE_UNEXPECTED_CREDENTIAL');return null;}
  assert.equal(env.GITHUB_ACTIONS,'true');assert.equal(env.GITHUB_REPOSITORY,'mrnwebdesigns/MRN');
  assert.equal(env.GITHUB_REF,'refs/heads/codex/enhanced-mcp-workflows');
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
  assert.equal(env.MRN_EDITORIAL_PREVIEW_ONLY,'0');
  assert.ok(env.MRN_DISPOSABLE_EDITORIAL_ACF!=='1'&&env.MRN_DISPOSABLE_CONTENT_SSH!=='1');
  assert.ok(typeof pem==='string'&&Buffer.byteLength(pem)<=8192,'NATIVE_PROTECTED_CREDENTIAL_REQUIRED');
  let key;try{key=createPrivateKey(pem);}catch{assert.fail('NATIVE_PROTECTED_CREDENTIAL_INVALID');}
  assert.ok(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength>=2048,'NATIVE_PROTECTED_KEY_TYPE');
  assert.equal(digest(createPublicKey(key).export({format:'der',type:'spki'})),
    '67807b1c04da54cd94c2353109670676ce9aec2b881ec4414262c579cd2e5327','NATIVE_PROTECTED_KEY_MISMATCH');
  return key;
}
export function nativeProtectedProducer(key,root,runnerCommit,lock) {
  const path=join(root,'profiles/native-editorial-enrollment.json'),stat=lstatSync(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<=262144,'NATIVE_PROTECTED_ENROLLMENT_CUSTODY');
  const enrolled=JSON.parse(readFileSync(path));
  assert.equal(enrolled.schema,1);assert.equal(enrolled.sources?.provider?.commit,'5e5e621759bd4bb596f1c9903ab77936fe087969');
  assert.equal(enrolled.sources?.gateway?.commit,'1a909a5833c61502ba28c751e4f704f39009ec3f');
  assert.equal(enrolled.profiles.length,2);
  const profiles=['post_title','post_content'].map(field=>{
    const matches=enrolled.profiles.filter(p=>p.target.field===field);assert.equal(matches.length,1);return matches[0];
  });
  const policy=contentQaPolicySchema.parse({version:1,repository:'mrnwebdesigns/mrn-code-qa-runner',
    workflowCommit:runnerCommit,...nativeProtectedSigner,engineCommit:lock.engine_commit,approval:nativeProtectedApproval,
    profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector}]}))});
  return new ProtectedContentQa(new GithubApp({appId:6102884,installationId:190145461,privateKey:key,
    repositories:{'mrnwebdesigns/MRN':1202407760,'mrnwebdesigns/mrn-code-qa-runner':1416143362}}),policy);
}
