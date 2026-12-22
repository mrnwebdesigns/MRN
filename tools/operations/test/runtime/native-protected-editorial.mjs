// Connect the owned native fixture to the real protected producer.
// This module contains no signing key, synthetic receipt or fallback producer.
import assert from 'node:assert/strict';
import { ProtectedContentQa, contentQaPolicySchema } from '../../src/content-qa.mjs';
import { GithubApp } from '../../src/github.mjs';
import { digest } from '../../src/contracts.mjs';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, lstatSync, writeFileSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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
export const nativeFixtureOwnerApproval = Object.freeze({
  ...nativeProtectedApproval, mode:'owner-authorized-fixture',
  workflowPath:'.github/workflows/native-fixture-approval.yml', workflowRef:'codex/enhanced-mcp-workflows',
  workflowSha256:'c80fb3dc53bcadc93e9e574f120e7547350e838bd50a2fcb0455bb9638a51b32',
  environment:'mrn-native-fixture-approval',reviewerId:273106862,
});
export const nativeSeopressProtectedRunnerCommit = 'dbe30806debd98468dade6884242d7cb63db737f';
export function nativeProtectedSeopressRuntimeRunner() {
  assert.match(nativeSeopressProtectedRunnerCommit ?? '', /^[a-f0-9]{40}$/, 'NATIVE_SEOPRESS_RUNNER_UNPINNED');
  return {repository:'mrnwebdesigns/mrn-code-qa-runner',commit:nativeSeopressProtectedRunnerCommit};
}
// The original fixture pins stay frozen. Protected ACF uses the reviewed
// current provider enrollment and the same main-only runner as core.
export const nativeProtectedAcfRuntimeRunner = nativeProtectedSeopressRuntimeRunner;
const acfEnrollmentPath='profiles/native-acf-db210-enrollment.json';
export const nativeAcfProviderCommit='db210b66b13bdd708e75258431f2f0dcf22d6441';
export const nativeAcfReleaseStamp='2764dd75eb9b29cdc1f6767fbbec16a6ae463c387458708570386ffc2ddfdb5f';
export function nativeProtectedQa(qa, { profiles, runnerCommit, engineCommit, stats, ownerContext, seopress = false }) {
  assert.equal(typeof seopress,'boolean');
  // Do not accept another implementation or an instance with receipt/dispatch
  // replaced by the old in-process fixture producer.
  assert.equal(qa?.constructor, ProtectedContentQa, 'NATIVE_PROTECTED_PRODUCER_REQUIRED');
  assert.equal(qa.github?.constructor, GithubApp, 'NATIVE_PROTECTED_APP_REQUIRED');
  for (const method of ['dispatch', 'receipt', 'qualifyRequest', 'verifyReceipt', 'profile', 'managementProfile'])
    assert.equal(qa[method], ProtectedContentQa.prototype[method], 'NATIVE_PROTECTED_PRODUCER_CHANGED');
  assert.equal(String(qa.github.appId), '6102884');
  assert.equal(qa.github.installationId, 190145461);
  assert.deepEqual(qa.github.repositories, {
    'mrnwebdesigns/MRN': 1202407760, 'mrnwebdesigns/mrn-code-qa-runner': 1416143362,
  });
  const management=profiles.length===1&&profiles[0].target.kind==='wordpress-content';
  assert.ok(!seopress || !management, 'NATIVE_PROTECTED_SEPARATE_CASE');
  if(seopress) assert.equal(runnerCommit,nativeProtectedSeopressRuntimeRunner().commit,'NATIVE_SEOPRESS_RUNNER_SOURCE');
  if(management) {
    assert.equal(runnerCommit,nativeProtectedAcfRuntimeRunner().commit,'NATIVE_ACF_RUNNER_SOURCE');
    const p=profiles[0];
    assert.equal(p.site_id,1);assert.deepEqual(p.target,{kind:'wordpress-content',post_type:'page',post_id:5});
    assert.deepEqual(p.acf_path,['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy']);
    assert.equal(p.selector,'.mrn-native-acf-copy');
    assert.ok(['21737523bc4f6eb10cc911363fc83d02bb4492d2d139a7b25868b46faf4f141a','e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f','b2aa4f5e7b03337ce68624390ffd925b92f80511ff87e1c09a90fca7b3fa2548'].includes(p.descriptor.sha256));
  } else {
    assert.equal(profiles.length, 2);
    assert.deepEqual(profiles.map(p=>p.target.field), ['post_title', 'post_content']);
    for (const p of profiles) {
      assert.equal(p.site_id, 1); assert.equal(p.target.post_id, 5);
      assert.equal(p.descriptor.id, 'native-editorial-' + p.target.field);
      assert.equal(p.descriptor.sha256, seopress
        ? (p.target.field === 'post_title' ? '9934179dc50677391abdfcb3a2f1365f68d6a6b7239a3e59a37272b376aa11d5' : 'f1462e4640f3d6b2663a39e6f56ba9f5e87c483be5a915db37f0f6660c871477')
        : (p.target.field === 'post_title' ? '1ecb185a11370cb326743046414eb3aa503bda9fe3ce7f29a2e3c984afbe26db' : '5c793c10bbb31882e7f26606ac1b444c4d9c18af1fb2cb6d81567a4aa29cff69'));
      assert.equal(p.descriptor.runtime_context_sha256, seopress ? '98f79a0de9c608bd2f29e48b4c9a5a9ac14206cbb7e08525e5815db461785a33' : 'e8f997bd79e7204e9a52deff6f274d3a4796aa2ce187f636ff701c5ffc964006');
      if(seopress) {
        assert.equal(p.runtime_profile,'profiles/native-editorial-seopress-child.json');
        assert.equal(p.runtime_profile_sha256,'12546f7577ddc340d9eb7dfbcf59659c8c0ff57d966bfb45b7da15d5b1701de1');
        assert.equal(p.qa_path,'wp-content/themes/mrn-qa-fixture/index.php');
        assert.equal(p.wordpress_version,'7.1.4');assert.equal(p.php_minor,'8.2');
        assert.equal(p.parity_sha256,'11b5c9ec5fb4feca6e1418bd79288471250bcc3080947eaaf1b3482262814b38');
        assert.deepEqual(p.render_options,['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','seopress_toggle','show_on_front']);
      }
      assert.equal(p.selector, p.target.field === 'post_title' ? '.qa-title' : '.qa-content');
    }
  }
  assert.ok(profiles.every(p=>p.site_url==='https://child.fixture.example.invalid'
    && p.target.kind===(management?'wordpress-content':'post') && p.target.post_type==='page'
    && p.stable_selector.post_path==='native-child-fixture'));
  assert.ok(Number.isSafeInteger(ownerContext?.parentRunId)&&ownerContext.parentRunId>0,'NATIVE_OWNER_CONTEXT');
  assert.match(ownerContext?.parentCommit??'',/^[a-f0-9]{40}$/,'NATIVE_OWNER_CONTEXT');
  const expected=contentQaPolicySchema.parse({
    version:1, repository:'mrnwebdesigns/mrn-code-qa-runner', workflowCommit:runnerCommit,
    ...nativeProtectedSigner, engineCommit, approval:{...nativeFixtureOwnerApproval,...ownerContext},
    profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,
      targets:[{target:p.target,selector:p.selector,...(management?{acfPath:p.acf_path,providerSource:p.provider_source}:{})}]})),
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
        const view=request.kind==='content-management'?request.review:request;
        const p=profiles.find(x=>digest(x.target)===digest(view.target));
        assert.ok(p);
        stats.evidence.push({field:management?'acf-text':p.target.field,inverse:Boolean(view.rollback_operation_id),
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
  assert.ok(env.MRN_DISPOSABLE_CONTENT_SSH!=='1');
  assert.ok(['0','1'].includes(env.MRN_DISPOSABLE_EDITORIAL_ACF??'0'),'NATIVE_PROTECTED_ACF_MODE');
  assert.ok(['0','1'].includes(env.MRN_DISPOSABLE_EDITORIAL_SEOPRESS??'0'),'NATIVE_PROTECTED_SEOPRESS_MODE');
  if(env.MRN_DISPOSABLE_EDITORIAL_SEOPRESS==='1')assert.notEqual(env.MRN_DISPOSABLE_EDITORIAL_ACF,'1','NATIVE_PROTECTED_SEPARATE_CASE');
  if(env.MRN_DISPOSABLE_EDITORIAL_ACF==='1') {
    assert.equal(env.MRN_DISPOSABLE_ACF_REQUIRE_PRO,'1','NATIVE_PROTECTED_ACF_CUSTODY');
    assert.equal(env.MRN_DISPOSABLE_ACF_PRO_VERSION,'6.8.7','NATIVE_PROTECTED_ACF_CUSTODY');
    assert.equal(env.MRN_DISPOSABLE_ACF_PRO_SHA256,'5eeb3d73df64c12e2929782906e5c33aaf584899619ee93227319be070d9e315','NATIVE_PROTECTED_ACF_CUSTODY');
    assert.ok(typeof env.MRN_DISPOSABLE_ACF_PRO_ARCHIVE==='string'&&env.MRN_DISPOSABLE_ACF_PRO_ARCHIVE.length>0,'NATIVE_PROTECTED_ACF_CUSTODY');
  }
  assert.ok(typeof pem==='string'&&Buffer.byteLength(pem)<=8192,'NATIVE_PROTECTED_CREDENTIAL_REQUIRED');
  let key;try{key=createPrivateKey(pem);}catch{assert.fail('NATIVE_PROTECTED_CREDENTIAL_INVALID');}
  assert.ok(key.asymmetricKeyType==='rsa'&&key.asymmetricKeyDetails.modulusLength>=2048,'NATIVE_PROTECTED_KEY_TYPE');
  assert.equal(digest(createPublicKey(key).export({format:'der',type:'spki'})),
    '67807b1c04da54cd94c2353109670676ce9aec2b881ec4414262c579cd2e5327','NATIVE_PROTECTED_KEY_MISMATCH');
  return key;
}
export async function nativeProtectedProducer(key,root,runnerCommit,lock,{acf=false,seopress=false}={}) {
  assert.equal(typeof acf,'boolean');assert.equal(typeof seopress,'boolean');assert.ok(!(acf&&seopress),'NATIVE_PROTECTED_SEPARATE_CASE');
  if(seopress) assert.equal(runnerCommit,nativeProtectedSeopressRuntimeRunner().commit,'NATIVE_SEOPRESS_RUNNER_SOURCE');
  if(acf) assert.equal(runnerCommit,nativeProtectedAcfRuntimeRunner().commit,'NATIVE_ACF_RUNNER_SOURCE');
  const path=join(root,seopress?'profiles/native-seopress-enrollment.json':acf?acfEnrollmentPath:'profiles/native-editorial-enrollment.json'),stat=lstatSync(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<=262144,'NATIVE_PROTECTED_ENROLLMENT_CUSTODY');
  const enrolled=seopress?await nativeProtectedSeopressEnrollment(root):acf?await nativeProtectedAcfEnrollment(root):JSON.parse(readFileSync(path));
  assert.equal(enrolled.schema,1);
  if(acf) {
    assert.deepEqual(enrolled.sources,{
      provider:{repository:'mrnwebdesigns/mrn-mainwp-operations-api',commit:nativeAcfProviderCommit},
      gateway:{repository:'mrnwebdesigns/MRN',commit:'411aaa8c10508a1d0d2f40865d3feb4f5f138dd0'},
      fixture:{repository:'mrnwebdesigns/mrn-mainwp-operations-api',commit:'5e5e621759bd4bb596f1c9903ab77936fe087969'},
    });
  } else if(!seopress) {
    assert.equal(enrolled.sources?.provider?.commit,'5e5e621759bd4bb596f1c9903ab77936fe087969');
    assert.equal(enrolled.sources?.gateway?.commit,'1a909a5833c61502ba28c751e4f704f39009ec3f');
  }
  assert.equal(enrolled.profiles.length,acf?1:2);
  const profiles=acf?enrolled.profiles:['post_title','post_content'].map(field=>{
    const matches=enrolled.profiles.filter(p=>p.target.field===field);assert.equal(matches.length,1);return matches[0];
  });
  const policy=contentQaPolicySchema.parse({version:1,repository:'mrnwebdesigns/mrn-code-qa-runner',
    workflowCommit:runnerCommit,...nativeProtectedSigner,engineCommit:lock.engine_commit,
    approval:{...nativeFixtureOwnerApproval,parentRunId:Number(process.env.GITHUB_RUN_ID),parentCommit:process.env.GITHUB_SHA},
    profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector,...(acf?{acfPath:p.acf_path,providerSource:p.provider_source}:{})}]}))});
  return new ProtectedContentQa(new GithubApp({appId:6102884,installationId:190145461,privateKey:key,
    repositories:{'mrnwebdesigns/MRN':1202407760,'mrnwebdesigns/mrn-code-qa-runner':1416143362}}),policy);
}

// Only a source-pinned runner can supply these immutable, independently captured
// fixture contexts. A request or artifact never establishes policy authority.
export async function nativeProtectedAcfEnrollment(root) {
  const {nativeAcfEnrollment}=await import(pathToFileURL(join(root,'test/content-native-acf-enrollment.mjs')));
  const enrolled=nativeAcfEnrollment(readFileSync(join(root,acfEnrollmentPath)),
    readFileSync(join(root,'profiles/native-acf-template.json')));
  const [profile]=enrolled.profiles;
  assert.equal(enrolled.sources.provider.commit,nativeAcfProviderCommit,'NATIVE_ACF_PROVIDER_SOURCE');
  assert.equal(profile.provider_source['release-source.json'],nativeAcfReleaseStamp,'NATIVE_ACF_RELEASE_STAMP');
  assert.equal(profile.descriptor.sha256,'b2aa4f5e7b03337ce68624390ffd925b92f80511ff87e1c09a90fca7b3fa2548','NATIVE_ACF_PROFILE');
  assert.equal(profile.descriptor.runtime_context_sha256,profile.descriptor.sha256,'NATIVE_ACF_PROFILE');
  return enrolled;
}
export async function stageNativeProtectedAcfProfile(root,archive,observedBytes) {
  const {reconstructStagedNativeAcf}=await import(pathToFileURL(join(root,'test/native-acf-staging.mjs')));
  const bytes=reconstructStagedNativeAcf(root,archive,'forward');
  assert.ok(bytes.equals(observedBytes),'NATIVE_PROTECTED_RENDERER_DRIFT');
  const path='profiles/native-acf-child.json',file=join(root,path);
  writeFileSync(file,bytes,{flag:'wx',mode:0o600});
  return {path,file,sha256:digest(bytes)};
}

// New source-only enrollment is bound to the accepted preview, never an old FAIL capture.
export async function nativeProtectedSeopressEnrollment(root) {
  const path=join(root,'profiles/native-seopress-enrollment.json'),stat=lstatSync(path);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<=262144,'NATIVE_PROTECTED_ENROLLMENT_CUSTODY');
  const {nativeSeopressEnrollment}=await import(pathToFileURL(join(root,'test/content-native-seopress-enrollment.mjs')));
  const enrolled=nativeSeopressEnrollment(readFileSync(path));
  assert.equal(enrolled.schema,1);assert.equal(enrolled.caseId,'native-seopress-10.3-core-v1');
  assert.equal(enrolled.profiles.length,2);
  return enrolled;
}
export function nativeProtectedSeopressFixtureDirectory(freeArchive,proArchive,tempRoot) {
  assert.ok([freeArchive,proArchive,tempRoot].every(x=>typeof x==='string'&&x.length>0),'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  const root=resolve(tempRoot),directory=resolve(dirname(freeArchive));
  assert.equal(dirname(directory),root,'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  assert.match(basename(directory),/^mrn-private-fixtures\.[A-Za-z0-9_]{8}$/,'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  assert.equal(freeArchive,join(directory,'wp-seopress.10.3.zip'),'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  assert.equal(proArchive,join(directory,'wp-seopress-pro-10-3.zip'),'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  for(let path=directory;;path=dirname(path)) {
    const stat=lstatSync(path);assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
    if(path===dirname(path))break;
  }
  const stat=lstatSync(directory);assert.ok(stat.uid===process.getuid()&&(stat.mode&0o7777)===0o700,'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  for(const [path,size]of [[freeArchive,2896155],[proArchive,4706682]]) {
    const file=lstatSync(path);assert.ok(file.isFile()&&!file.isSymbolicLink()&&file.nlink===1&&file.uid===process.getuid()
      &&(file.mode&0o7777)===0o600&&file.size===size,'NATIVE_SEOPRESS_PRIVATE_CUSTODY');
  }
  return directory;
}
export async function stageNativeProtectedSeopressProfile(root,freeArchive,proArchive,observedBytes) {
  const directory=nativeProtectedSeopressFixtureDirectory(freeArchive,proArchive,process.env.RUNNER_TEMP);
  const {reconstructSeopressPrivateProfile,readSeopressProfileBytes}=await import(pathToFileURL(join(root,'test/native-seopress-staging.mjs')));
  const staged=reconstructSeopressPrivateProfile(root,directory);
  assert.equal(staged.profile,'profiles/native-editorial-seopress-child.json');
  assert.equal(staged.profileSha256,'12546f7577ddc340d9eb7dfbcf59659c8c0ff57d966bfb45b7da15d5b1701de1');
  assert.equal(staged.qualified,false);assert.equal(staged.executionAuthority,false);assert.equal(staged.signing,false);
  const file=join(root,staged.profile),read=readSeopressProfileBytes(file);
  assert.equal(digest(read.bytes),'12546f7577ddc340d9eb7dfbcf59659c8c0ff57d966bfb45b7da15d5b1701de1','NATIVE_PROTECTED_RENDERER_DRIFT');
  assert.ok(read.bytes.equals(observedBytes),'NATIVE_PROTECTED_RENDERER_DRIFT');
  return {path:staged.profile,file,sha256:digest(read.bytes)};
}
