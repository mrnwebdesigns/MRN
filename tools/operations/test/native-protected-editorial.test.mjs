import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, chmodSync, truncateSync, symlinkSync, unlinkSync, linkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProtectedContentQa, contentQaPolicySchema } from '../src/content-qa.mjs';
import { GithubApp } from '../src/github.mjs';
import { delegationDigest } from '../src/delegation.mjs';
import { nativeProtectedQa, nativeProtectedSigner, nativeProtectedApproval, nativeFixtureOwnerApproval, takeNativeProtectedCredential, nativeSeopressProtectedRunnerCommit, nativeProtectedSeopressRuntimeRunner, nativeProtectedAcfRuntimeRunner, nativeAcfProviderCommit, nativeAcfReleaseStamp, nativeProtectedProducer, stageNativeProtectedSeopressProfile, nativeProtectedSeopressFixtureDirectory } from './runtime/native-protected-editorial.mjs';
import { profile } from './fixtures/content.mjs';
// Unit data only. This proves composition guards, not hosted approval or QA.
const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
function fixture() {
 const profiles=['post_title','post_content'].map(field=>({
  site_url:'https://child.fixture.example.invalid',
  target:{kind:'post',post_type:'page',post_id:5,field},
  site_id:1,
  stable_selector:{post_type:'page',post_path:'native-child-fixture'},
  descriptor:{...profile,id:'native-editorial-'+field,covered_fields:[field],
   sha256:field==='post_title'?'1ecb185a11370cb326743046414eb3aa503bda9fe3ce7f29a2e3c984afbe26db':'5c793c10bbb31882e7f26606ac1b444c4d9c18af1fb2cb6d81567a4aa29cff69',
   runtime_context_sha256:'e8f997bd79e7204e9a52deff6f274d3a4796aa2ce187f636ff701c5ffc964006'},
  selector:field==='post_title'?'.qa-title':'.qa-content',
 }));
 const options={profiles,ownerContext:{parentRunId:789,parentCommit:'d'.repeat(40)},runnerCommit:'a'.repeat(40),engineCommit:'b'.repeat(40),stats:{qa:0,evidence:[]}};
 const policy=contentQaPolicySchema.parse({version:1,repository:'mrnwebdesigns/mrn-code-qa-runner',
  workflowCommit:options.runnerCommit,...nativeProtectedSigner,engineCommit:options.engineCommit,
  approval:{...nativeFixtureOwnerApproval,...options.ownerContext},profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector}]}))});
 const github=new GithubApp({appId:6102884,installationId:190145461,privateKey:key,
  repositories:{'mrnwebdesigns/MRN':1202407760,'mrnwebdesigns/mrn-code-qa-runner':1416143362},
  fetchImpl:()=>{throw new Error('NO_UNIT_NETWORK');}});
 return {options,qa:new ProtectedContentQa(github,policy)};
}
test('native protected mode admits only the existing real producer and exact approved App',()=>{
 const f=fixture(),observed=nativeProtectedQa(f.qa,f.options);
 assert.deepEqual(observed.policy,f.qa.policy);assert.equal(f.options.stats.qa,0);
 assert.equal(typeof observed.dispatch,'function');assert.equal(typeof observed.receipt,'function');
 assert.equal(typeof observed.verifyReceipt,'function');assert.throws(()=>observed.verifyReceipt({}, {}, 1));
 for(const mutate of [f=>{f.qa.github=null;},f=>{f.qa.github.appId=4677078;},
   f=>{f.qa.github.installationId=155567409;},f=>{f.qa.github.repositories.extra=1;},
   f=>{f.qa={...f.qa};}]) {const f=fixture();mutate(f);assert.throws(()=>nativeProtectedQa(f.qa,f.options));}
});
test('ephemeral dispatch or signing overrides cannot enter native protected mode',()=>{
 for(const method of ['dispatch','receipt','qualifyRequest','verifyReceipt','profile','managementProfile']) {
  const f=fixture();f.qa[method]=async()=>({status:'qualified'});assert.throws(()=>nativeProtectedQa(f.qa,f.options),/PRODUCER_CHANGED/);
 }
});
test('wrong signer, source, actor, approval controls or renderer fail closed',()=>{
 for(const mutate of [f=>{f.qa.policy.keyId='disposable-editorial-only';},
   f=>{f.qa.policy.publicKeyBase64='A'.repeat(43)+'=';},f=>{f.qa.policy.actor='fixture[bot]';},
   f=>{f.qa.policy.workflowCommit='c'.repeat(40);},f=>{f.qa.policy.engineCommit='c'.repeat(40);},
   f=>{f.qa.policy.approval.reviewerId=1;},f=>{delete f.qa.policy.approval;},
   f=>{f.qa.policy.profiles[0].profile.sha256='c'.repeat(64);},
   f=>{f.options.profiles[0].site_url='https://deployment-test.mrndev.io';},
   f=>{f.options.profiles[0].stable_selector.post_path='sample-page';},
   f=>{f.options.profiles.reverse();}]) {const f=fixture();mutate(f);assert.throws(()=>nativeProtectedQa(f.qa,f.options));}
});
test('unrecognized ticket is rejected before any protected artifact request',async()=>{
 const f=fixture(),observed=nativeProtectedQa(f.qa,f.options);
 await assert.rejects(()=>observed.receipt({runId:1},{request_id:'1'.repeat(32)},async()=>{}),/TICKET_MISMATCH/);
 assert.equal(f.options.stats.qa,0);assert.deepEqual(f.options.stats.evidence,[]);
});
test('old keyless composition remains separate and cannot claim protected QA',()=>{
 const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
 assert.match(source,/protectedQa = null/);
 assert.match(source,/if \(!protectedQa\) \{\s+qa.dispatch/);
 assert.match(source,/protectedQaVerified: fixture.protectedQa/);
 assert.match(source,/NATIVE_PROTECTED_RENDERER_DRIFT/);
 assert.match(source,/nativeProtectedAcfEnrollment/);
 assert.match(source,/stageNativeProtectedAcfProfile/);
});

test('protected App custody fails closed and removes key material before any child can inherit it',()=>{
 const normal={};assert.equal(takeNativeProtectedCredential(normal),null);
 const base={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'mrnwebdesigns/MRN',
  GITHUB_REF:'refs/heads/codex/enhanced-mcp-workflows',GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_RUN_ATTEMPT:'1',MRN_EDITORIAL_PREVIEW_ONLY:'0',MRN_DISPOSABLE_PROTECTED_QA:'1'};
 for(const patch of [{},{MRN_DISPOSABLE_PROTECTED_QA:'0'},{GITHUB_REPOSITORY:'other/repo'},
  {GITHUB_REF:'refs/heads/main'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_RUN_ATTEMPT:'2'},
  {MRN_EDITORIAL_PREVIEW_ONLY:'1'},{MRN_DISPOSABLE_EDITORIAL_ACF:'1'},
  {MRN_DISPOSABLE_CONTENT_SSH:'1'}]) {
   const env={...base,MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY:'synthetic invalid key only',...patch};
   assert.throws(()=>takeNativeProtectedCredential(env));
   assert.equal(Object.hasOwn(env,'MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY'),false);
 }
 const env={...base,MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY:key.export({format:'pem',type:'pkcs8'})};
 assert.throws(()=>takeNativeProtectedCredential(env),/KEY_MISMATCH/);
 assert.equal(Object.hasOwn(env,'MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY'),false);
});
test('hosted protected mode is explicit, independently gated and cannot use the SSH fixture path',()=>{
 const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
 assert.match(workflow,/editorial_protected_qa:/);
 assert.match(workflow,/EDITORIAL_PROTECTED_QA.*true/);
 assert.match(workflow,/EDITORIAL_EXECUTE.*true.*EDITORIAL_SSH.*false/);
 assert.match(workflow,/MRN_DISPOSABLE_PROTECTED_QA:.*inputs.editorial_protected_qa/);
 assert.match(workflow,/native-acf-child\.json/);
 assert.match(workflow,/pinNativeRuntime/);
 const source=readFileSync(new URL('./runtime/check-provider.mjs',import.meta.url),'utf8');
 assert.ok(source.indexOf('takeNativeProtectedCredential(process.env)')<source.indexOf('await nativeEditorialFixture'));
});

test('protected runtime enrollment never replaces the accepted keyless source baseline',()=>{
 const original=JSON.parse(readFileSync(new URL('./runtime/editorial-sources.json',import.meta.url)));
 const protectedSource=JSON.parse(readFileSync(new URL('./runtime/protected-editorial-sources.json',import.meta.url)));
 assert.equal(original.runner.commit,'82782c9df6f982af9daadb1248b3a1c6877b71ed');
 // Current-provider compatibility PR 23 has the exact reviewed fc458711 tree.
 // Earlier core and ACF acceptance receipts retain their original source pins.
 assert.equal(protectedSource.runner.commit,'584b55b5e628f5b334a46dc88ddaa25e76a293d9');
 assert.deepEqual(protectedSource.provider,{repository:'mrnwebdesigns/mrn-mainwp-operations-api',commit:'41b71ccf2aaed993af8f2d1e83453a9008b4d642'});
 assert.deepEqual(protectedSource.providerFixture,original.provider);
 assert.equal(original.provider.commit,'5e5e621759bd4bb596f1c9903ab77936fe087969');
 assert.equal(original.transport.commit,'6c6248615453d72b9de97221c3778df58dda9ad8');
 assert.equal(original.transport.packageLockSha256,'733a59c763cc9f87c05f354d3e89db9be5d0cbacb760ec1131a70fdf6e63b99a');
 assert.equal(protectedSource.transport.repository,original.transport.repository);
 assert.equal(protectedSource.transport.baselineCommit,original.transport.baselineCommit);
 assert.equal(protectedSource.transport.commit,'05e39165e07680c4802c186f2fcf0697a4b0de61');
 assert.equal(protectedSource.transport.packageLockSha256,'4e8cce6af519dc09972f4da6746b9384872bc33954dd79b734ed9207bd0dfb18');
 const driver=readFileSync(new URL('./runtime/check-provider.mjs',import.meta.url),'utf8');
 assert.match(driver,/protectedKey \? '.\/protected-editorial-sources.json' : '.\/editorial-sources.json'/);
 const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
 assert.match(source,/protectedQa\|\|protectedKey \? '.\/protected-editorial-sources.json' : '.\/editorial-sources.json'/);
});

function acfFixture() {
 const f=fixture(),source=Object.fromEntries(['child/content-acf.php','child/content-fields.php','child/content-records.php',
  'includes/class-mrn-mainwp-content-management.php','includes/class-mrn-mainwp-content-source.php','release-source.json'].map(k=>[k,'c'.repeat(64)]));
 const p={site_id:1,site_url:'https://child.fixture.example.invalid',target:{kind:'wordpress-content',post_type:'page',post_id:5},
  stable_selector:{post_type:'page',post_path:'native-child-fixture'},acf_path:['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy'],
  descriptor:{sha256:'21737523bc4f6eb10cc911363fc83d02bb4492d2d139a7b25868b46faf4f141a',runtime_context_sha256:'21737523bc4f6eb10cc911363fc83d02bb4492d2d139a7b25868b46faf4f141a',runtime_url:'https://mrn-qa.internal:9443'},
  selector:'.mrn-native-acf-copy',provider_source:source};
 f.options.ownerContext={parentRunId:789,parentCommit:'d'.repeat(40)};
 f.qa.policy.approval={...nativeFixtureOwnerApproval,...f.options.ownerContext};
 f.options.profiles=[p];f.qa.policy.profiles=[{siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector,acfPath:p.acf_path,providerSource:source}]}];
 f.options.runnerCommit=nativeProtectedAcfRuntimeRunner().commit;f.qa.policy.workflowCommit=f.options.runnerCommit;
 return f;
}
test('licensed ACF protected mode keeps the same real producer, purpose and independent approval guards',()=>{
 const f=acfFixture(),p=f.options.profiles[0],source=p.provider_source;
 assert.deepEqual(nativeProtectedQa(f.qa,f.options).policy,f.qa.policy);
 const current=structuredClone(p);current.descriptor.sha256='e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f';current.descriptor.runtime_context_sha256=current.descriptor.sha256;
 f.options.profiles=[current];f.qa.policy.profiles=[{siteUrl:current.site_url,profile:current.descriptor,targets:[{target:current.target,selector:current.selector,acfPath:current.acf_path,providerSource:source}]}];
 assert.deepEqual(nativeProtectedQa(f.qa,f.options).policy,f.qa.policy);

 const original=structuredClone({profiles:f.options.profiles,policy:f.qa.policy});
 for(const change of [q=>{q.target.post_id=125;},q=>{q.site_id=125;},q=>{q.acf_path[1]=1;},q=>{q.selector='.qa-content';},q=>{q.descriptor.sha256='e'.repeat(64);}]) {
  f.options.profiles=structuredClone(original.profiles);f.qa.policy=structuredClone(original.policy);
  change(f.options.profiles[0]);assert.throws(()=>nativeProtectedQa(f.qa,f.options));
 }
 f.qa.managementProfile=()=>({});assert.throws(()=>nativeProtectedQa(f.qa,f.options),/PRODUCER_CHANGED/);
});
test('protected db210 ACF profile checks both the stamp and the captured field definitions',()=>{
 const {qa,options}=acfFixture(),p=options.profiles[0];
 const data=JSON.parse(readFileSync(new URL('./fixtures/native-acf-owner-request.json',import.meta.url)));
 const source={
  'child/content-acf.php':'b0afcaff005b18ca52d74812d8851b15709ea6b0b0e314314bdc75ce45218b37',
  'child/content-fields.php':'482023e8d92a951572adf9ca6baf25bb663d7cb16a041053a6b0f5a79c457bc3',
  'child/content-records.php':'b11f463d45d34abdf24ba222ff7967f41399b8520fd8c6f95f3345aaf5b4d2b4',
  'includes/class-mrn-mainwp-content-management.php':'c59c1523798e22ac11a5385f6fd81d273e8c79ea5282ee708225582b68e1b21b',
  'includes/class-mrn-mainwp-content-source.php':'4b6f621ea10ef018bb03f99d066aff769d18d0683056ae3fcbd42f2f67085e67',
  'release-source.json':'2764dd75eb9b29cdc1f6767fbbec16a6ae463c387458708570386ffc2ddfdb5f',
  'child/content-write-records.php':'e284ff5de247ea200a0904934382c02669ba2ebbe90aa28ccd58e668e8087e91',
 };
 assert.equal(nativeAcfProviderCommit,'db210b66b13bdd708e75258431f2f0dcf22d6441');
 assert.equal(source['release-source.json'],nativeAcfReleaseStamp);
 p.descriptor.sha256='b2aa4f5e7b03337ce68624390ffd925b92f80511ff87e1c09a90fca7b3fa2548';
 p.descriptor.runtime_context_sha256=p.descriptor.sha256;
 p.provider_source=source;
 qa.policy.profiles[0].targets[0].providerSource=source;
 const {runtime,acf_definitions}=data.read.snapshot;
 const context=()=>delegationDigest({adapter:'content-management-v1',runtime,acf_definitions,source});
 assert.equal(context(),p.descriptor.sha256);
 const qualified=nativeProtectedQa(qa,options);
 const actual=qualified.managementProfile(p.site_url,p.target,data.read);
 assert.equal(actual.profile.sha256,p.descriptor.sha256);
 const changed=structuredClone(data.read);changed.snapshot.acf_definitions=[];
 assert.throws(()=>qualified.managementProfile(p.site_url,p.target,changed),{code:'CONTENT_PROFILE_UNQUALIFIED'});
 source['release-source.json']='f10a6762c70727381cdabc93ba028c979a3db340dc688f1319fca4593a6a0cb8';
 assert.equal(context(),'e041a8fc83e01ebc7ff2cccf752d00ccdcb6dab6c9d76d912f5e2661c140275f');
 assert.throws(()=>qualified.managementProfile(p.site_url,p.target,data.read),{code:'CONTENT_PROFILE_UNQUALIFIED'});
});
test('ACF uses the same qualified main runtime without replacing the accepted source provenance',()=>{
 assert.equal(nativeProtectedAcfRuntimeRunner,nativeProtectedSeopressRuntimeRunner);
 const selected=nativeProtectedAcfRuntimeRunner();
 assert.deepEqual(selected,{repository:'mrnwebdesigns/mrn-code-qa-runner',commit:nativeSeopressProtectedRunnerCommit});
 const source=JSON.parse(readFileSync(new URL('./runtime/protected-editorial-sources.json',import.meta.url)));
 assert.equal(source.runner.commit,'584b55b5e628f5b334a46dc88ddaa25e76a293d9');
 assert.notEqual(selected.commit,source.runner.commit);
 assert.equal(source.provider.commit,'41b71ccf2aaed993af8f2d1e83453a9008b4d642');
 assert.equal(source.providerFixture.commit,'5e5e621759bd4bb596f1c9903ab77936fe087969');
 const f=acfFixture(),observed=nativeProtectedQa(f.qa,f.options);
 assert.equal(observed.policy.workflowCommit,selected.commit);
 assert.equal(observed.policy.actor,nativeProtectedSigner.actor);
 assert.equal(observed.policy.keyId,nativeProtectedSigner.keyId);
 assert.equal(observed.policy.approval.environment,'mrn-native-fixture-approval');
 for(const commit of [source.runner.commit,'a'.repeat(40)]) {
  const other=acfFixture();other.options.runnerCommit=commit;other.qa.policy.workflowCommit=commit;
  assert.throws(()=>nativeProtectedQa(other.qa,other.options),/NATIVE_ACF_RUNNER_SOURCE/);
 }
 const runtime=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
 assert.match(runtime,/: structuredClone\(sourceCompatibility\)/);
 assert.match(runtime,/if\(currentAcf\) \{[^}]+compatible\.provider\.commit=nativeAcfProviderCommit;\s+compatible\.runner=nativeProtectedAcfRuntimeRunner\(\)/);
});
test('workflow checks out the current ACF runtime while keeping original provider and fixture provenance',()=>{
 const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
 const script=workflow.split('  native-editorial:')[1].split("node --input-type=module <<'JS'\n")[1].split('\n          JS\n')[0];
 const root=mkdtempSync(join(tmpdir(),'mrn-acf-runtime-selector-'));
 try {
  const output=join(root,'outputs'),run=({protectedQa,acf='true',seo='false',execute='true'})=>{
   writeFileSync(output,'',{mode:0o600});
   const result=spawnSync(process.execPath,['--input-type=module','--eval',script],{
    cwd:fileURLToPath(new URL('../../../',import.meta.url)),encoding:'utf8',
    env:{GITHUB_OUTPUT:output,EDITORIAL_PROTECTED_QA:String(protectedQa),EDITORIAL_ACF:acf,EDITORIAL_SEOPRESS:seo,EDITORIAL_EXECUTE:execute}});
   const entries=readFileSync(output,'utf8').trim().split('\n').filter(Boolean).map(line=>line.split('='));
   assert.equal(entries.length,new Set(entries.map(([key])=>key)).size);
   return {status:result.status,outputs:Object.fromEntries(entries)};
  };
  for(const protectedQa of [false,true]) {
   const source=JSON.parse(readFileSync(new URL(protectedQa?'./runtime/protected-editorial-sources.json':'./runtime/editorial-sources.json',import.meta.url)));
   const result=run({protectedQa,execute:protectedQa?'true':'false'});
   assert.equal(result.status,0);
   assert.equal(result.outputs.provider,source.provider.commit);
   assert.equal(result.outputs.runner,source.runner.commit);
   assert.equal(result.outputs.providerFixture,source.providerFixture?.commit);
   assert.equal(result.outputs.runtimeProvider,protectedQa?nativeAcfProviderCommit:undefined);
   assert.equal(result.outputs.runtimeRunner,protectedQa?nativeProtectedAcfRuntimeRunner().commit:undefined);
  }
  assert.notEqual(run({protectedQa:true,acf:'enabled'}).status,0);
  assert.notEqual(run({protectedQa:true,seo:'true'}).status,0);
 } finally {rmSync(root,{recursive:true,force:true});}
});
test('ACF producer rejects a historical or substituted runtime before reading any enrollment',async()=>{
 for(const commit of ['584b55b5e628f5b334a46dc88ddaa25e76a293d9','a'.repeat(40)])
  await assert.rejects(nativeProtectedProducer(key,'/unregistered-runner',commit,{}, {acf:true}),/NATIVE_ACF_RUNNER_SOURCE/);
});
test('ACF flags cannot skip original archive pins or authorize another App key',()=>{
 const base={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'mrnwebdesigns/MRN',GITHUB_REF:'refs/heads/codex/enhanced-mcp-workflows',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',MRN_EDITORIAL_PREVIEW_ONLY:'0',MRN_DISPOSABLE_PROTECTED_QA:'1',
  MRN_DISPOSABLE_EDITORIAL_ACF:'1',MRN_DISPOSABLE_ACF_REQUIRE_PRO:'1',MRN_DISPOSABLE_ACF_PRO_VERSION:'6.8.7',
  MRN_DISPOSABLE_ACF_PRO_SHA256:'5eeb3d73df64c12e2929782906e5c33aaf584899619ee93227319be070d9e315',MRN_DISPOSABLE_ACF_PRO_ARCHIVE:'/owned/job-private/acf.zip'};
 for(const patch of [{},{MRN_DISPOSABLE_ACF_REQUIRE_PRO:'0'},{MRN_DISPOSABLE_ACF_PRO_VERSION:'6.8.11'},
  {MRN_DISPOSABLE_ACF_PRO_SHA256:'a'.repeat(64)},{MRN_DISPOSABLE_ACF_PRO_ARCHIVE:''},{MRN_DISPOSABLE_CONTENT_SSH:'1'}]) {
  const env={...base,...patch,MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY:key.export({format:'pem',type:'pkcs8'})};
  assert.throws(()=>takeNativeProtectedCredential(env),Object.keys(patch).length?undefined:/KEY_MISMATCH/);
  assert.equal(Object.hasOwn(env,'MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY'),false);
 }
});

test('core fixture requires the approved parent and cannot substitute a target or production policy',()=>{
  for(const change of [
    f=>{delete f.options.ownerContext;},f=>{f.options.ownerContext.parentRunId=0;},
    f=>{f.options.ownerContext.parentCommit='not-a-commit';},
    f=>{f.options.ownerContext.parentRunId=790;},
    f=>{f.options.profiles[0].target.post_id=125;},f=>{f.options.profiles[0].site_id=125;},
    f=>{f.options.profiles[0].selector='.other';},f=>{f.options.profiles[0].descriptor.runtime_context_sha256='f'.repeat(64);},
    f=>{f.qa.policy.approval=nativeProtectedApproval;},
  ]) {const f=fixture();change(f);assert.throws(()=>nativeProtectedQa(f.qa,f.options));}
  assert.equal(nativeProtectedApproval.environment,'mrn-content-approval');
  assert.equal(nativeProtectedApproval.reviewerId,310626530);
  assert.equal(nativeProtectedApproval.maxAgeSeconds,900);
});


function seopressFixture() {
  const f=fixture();f.options.seopress=true;f.options.runnerCommit=nativeSeopressProtectedRunnerCommit;
  for(const p of f.options.profiles){
    p.descriptor.sha256=p.target.field==='post_title'?'9934179dc50677391abdfcb3a2f1365f68d6a6b7239a3e59a37272b376aa11d5':'f1462e4640f3d6b2663a39e6f56ba9f5e87c483be5a915db37f0f6660c871477';
    p.descriptor.runtime_context_sha256='98f79a0de9c608bd2f29e48b4c9a5a9ac14206cbb7e08525e5815db461785a33';
    Object.assign(p,{runtime_profile:'profiles/native-editorial-seopress-child.json',runtime_profile_sha256:'12546f7577ddc340d9eb7dfbcf59659c8c0ff57d966bfb45b7da15d5b1701de1',
      qa_path:'wp-content/themes/mrn-qa-fixture/index.php',wordpress_version:'7.1.4',php_minor:'8.2',parity_sha256:'11b5c9ec5fb4feca6e1418bd79288471250bcc3080947eaaf1b3482262814b38',
      render_options:['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','seopress_toggle','show_on_front']});
  }
  f.qa.policy.workflowCommit=f.options.runnerCommit;
  f.qa.policy.profiles=f.options.profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector}]}));
  return f;
}
test('accepted SEOPress native case retains the real producer, exact renderer and original approval purpose',()=>{
  const f=seopressFixture();assert.match(nativeSeopressProtectedRunnerCommit,/^[a-f0-9]{40}$/);
  assert.deepEqual(nativeProtectedSeopressRuntimeRunner(),{repository:'mrnwebdesigns/mrn-code-qa-runner',commit:nativeSeopressProtectedRunnerCommit});
  const observed=nativeProtectedQa(f.qa,f.options);assert.equal(observed.policy.actor,nativeProtectedSigner.actor);
  assert.equal(observed.policy.keyId,nativeProtectedSigner.keyId);assert.equal(observed.policy.approval.environment,'mrn-native-fixture-approval');
  assert.equal(observed.policy.profiles.length,2);assert.equal(f.options.stats.qa,0);assert.deepEqual(f.options.stats.evidence,[]);
});
test('SEOPress native mode cannot replace old enrollment, code provenance, target, renderer or protected methods',()=>{
  for(const mutate of [
    f=>{f.options.seopress=false;},f=>{f.options.runnerCommit='a'.repeat(40);},f=>{f.qa.policy.workflowCommit='a'.repeat(40);},
    f=>{f.options.profiles[0].site_id=126;},f=>{f.options.profiles[0].target.post_id=20;},f=>{f.options.profiles[0].site_url='https://platform.mrndev.io';},
    f=>{f.options.profiles[0].runtime_profile='profiles/native-editorial-child.json';},f=>{f.options.profiles[0].runtime_profile_sha256='0'.repeat(64);},
    f=>{f.options.profiles[0].wordpress_version='7.2';},f=>{f.options.profiles[0].php_minor='8.3';},f=>{f.options.profiles[0].parity_sha256='0'.repeat(64);},
    f=>{f.options.profiles[0].render_options=f.options.profiles[0].render_options.filter(x=>x!=='seopress_toggle');},
    f=>{f.options.profiles[0].descriptor.runtime_context_sha256='e8f997bd79e7204e9a52deff6f274d3a4796aa2ce187f636ff701c5ffc964006';},
    f=>{f.options.profiles[0].descriptor.sha256='1ecb185a11370cb326743046414eb3aa503bda9fe3ce7f29a2e3c984afbe26db';},
    f=>{f.qa.dispatch=async()=>({status:'qualified'});},f=>{f.qa.github.appId=1;},f=>{f.qa.policy.actor='native-fixture[bot]';},
    f=>{f.qa.policy.approval.reviewerId=1;},f=>{f.qa.policy.keyId='disposable-editorial-only';},
  ]){const f=seopressFixture();mutate(f);assert.throws(()=>nativeProtectedQa(f.qa,f.options));}
  const old=fixture();old.options.seopress=true;assert.throws(()=>nativeProtectedQa(old.qa,old.options));
});
test('SEOPress protected credential mode remains explicit and cannot combine licensed cases',()=>{
  const base={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'mrnwebdesigns/MRN',GITHUB_REF:'refs/heads/codex/enhanced-mcp-workflows',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',MRN_EDITORIAL_PREVIEW_ONLY:'0',MRN_DISPOSABLE_PROTECTED_QA:'1',MRN_DISPOSABLE_EDITORIAL_SEOPRESS:'1'};
  for(const patch of [{MRN_DISPOSABLE_EDITORIAL_ACF:'1'},{MRN_DISPOSABLE_EDITORIAL_SEOPRESS:'true'},{MRN_DISPOSABLE_CONTENT_SSH:'1'},{MRN_EDITORIAL_PREVIEW_ONLY:'1'}]){
    const env={...base,...patch,MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY:'SYNTHETIC_INVALID_NOT_A_KEY'};
    assert.throws(()=>takeNativeProtectedCredential(env));assert.equal(Object.hasOwn(env,'MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY'),false);
  }
});
test('private SEOPress staging refuses archive substitution before any runner import or file write',async()=>{
  for(const [free,pro]of [['/private/free.zip','/private/wp-seopress-pro-10-3.zip'],['/private/wp-seopress.10.3.zip','/private/pro.zip'],
    ['/private/wp-seopress.10.3.zip','/other/wp-seopress-pro-10-3.zip']]){
    await assert.rejects(stageNativeProtectedSeopressProfile('/unregistered-runner',free,pro,Buffer.from('synthetic')));
  }
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  assert.ok(source.includes('nativeProtectedProducer(protectedKey,root,compatible.runner.commit,lock,{acf,seopress})'));
  assert.ok(source.includes('await stageNativeProtectedSeopressProfile('));
  assert.ok(source.includes('if(protectedQa&&seopress)assert.deepEqual(profiles,(await nativeProtectedSeopressEnrollment(root)).profiles'));
  assert.ok(source.includes('const privateProfiles = protectedQa&&!acf&&!seopress ? [] :'));
  const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
  assert.match(workflow,/root\.glob\('native-editorial-\*\.json'\)/);
});


test('actual workflow pins only protected SEOPress to its qualified runner and preserves every default source output',()=>{
  const root=fileURLToPath(new URL('../../../',import.meta.url)),workflow=readFileSync(join(root,'.github/workflows/operations-ci.yml'),'utf8');
  const begin=workflow.indexOf('      - name: Read immutable editorial inputs without changing existing source pins');assert.ok(begin>0);
  const match=/node --input-type=module <<'JS'\n([\s\S]*?)\n\s+JS/.exec(workflow.slice(begin));assert.ok(match);
  const code=match[1].split('\n').map(line=>line.replace(/^          /,'')).join('\n');
  function run(protectedQa,seopress,execute){
    const directory=mkdtempSync(join(tmpdir(),'mrn-protected-source-selection-')),file=join(directory,'output');writeFileSync(file,'',{mode:0o600});
    try{
      const result=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:root,encoding:'utf8',timeout:10000,
        env:{PATH:process.env.PATH,GITHUB_OUTPUT:file,EDITORIAL_PROTECTED_QA:protectedQa,EDITORIAL_SEOPRESS:seopress,EDITORIAL_EXECUTE:execute}});
      const lines=readFileSync(file,'utf8').trim().split('\n').filter(Boolean),pairs=lines.map(line=>line.split('='));
      assert.equal(new Set(pairs.map(x=>x[0])).size,pairs.length,'Duplicate source output');
      return {status:result.status,values:Object.fromEntries(pairs)};
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
  const frozen=JSON.parse(readFileSync(new URL('./runtime/editorial-sources.json',import.meta.url))),protectedSource=JSON.parse(readFileSync(new URL('./runtime/protected-editorial-sources.json',import.meta.url)));
  for(const [protectedFlag,seopressFlag,execute]of [['false','true','false'],['true','true','true'],['true','false','true'],['false','false','false']]){
    const got=run(protectedFlag,seopressFlag,execute);assert.equal(got.status,0);const source=protectedFlag==='true'?protectedSource:frozen;
    const expected={runtimeTransport:protectedSource.transport.commit,provider:source.provider.commit,runner:source.runner.commit,transport:source.transport.commit,
      ...(source.providerFixture?{providerFixture:source.providerFixture.commit}:{})};
    if(seopressFlag==='true')Object.assign(expected,{runtimeProvider:'db210b66b13bdd708e75258431f2f0dcf22d6441',
      runtimeRunner:protectedFlag==='true'?nativeSeopressProtectedRunnerCommit:'8123d83fa9c8e0bcdabccac26637aea7e94798c2',providerFixture:'5e5e621759bd4bb596f1c9903ab77936fe087969'});
    assert.deepEqual(got.values,expected);
  }
  const denied=run('false','true','true');assert.notEqual(denied.status,0);assert.equal(denied.values.runtimeRunner,undefined);
});


test('Gateway-owned public-stager namespace keeps exact private custody separate from the Runner job namespace',()=>{
  // Sparse synthetic files exercise descriptor custody only; no ZIP/profile/QA claim.
  const root=mkdtempSync(join(tmpdir(),'mrn-gateway-stager-')),directory=join(root,'mrn-private-fixtures.abcdefgh');
  mkdirSync(directory,{mode:0o700});const free=join(directory,'wp-seopress.10.3.zip'),pro=join(directory,'wp-seopress-pro-10-3.zip');
  for(const [file,size]of [[free,2896155],[pro,4706682]]){writeFileSync(file,'',{mode:0o600});truncateSync(file,size);}
  try{
    assert.equal(nativeProtectedSeopressFixtureDirectory(free,pro,root),directory);
    for(const args of [
      [free,pro,undefined],[free,pro,join(root,'other')],
      [join(root,'mrn-native-seopress.abcdefgh','wp-seopress.10.3.zip'),join(root,'mrn-native-seopress.abcdefgh','wp-seopress-pro-10-3.zip'),root],
      [join(directory,'other.zip'),pro,root],[free,join(directory,'other.zip'),root],
      [join(root,'nested','mrn-private-fixtures.abcdefgh','wp-seopress.10.3.zip'),pro,root],
    ])assert.throws(()=>nativeProtectedSeopressFixtureDirectory(...args));
    chmodSync(directory,0o755);assert.throws(()=>nativeProtectedSeopressFixtureDirectory(free,pro,root));chmodSync(directory,0o700);
    chmodSync(free,0o644);assert.throws(()=>nativeProtectedSeopressFixtureDirectory(free,pro,root));chmodSync(free,0o600);
    truncateSync(free,1);assert.throws(()=>nativeProtectedSeopressFixtureDirectory(free,pro,root));truncateSync(free,2896155);
    const linked=join(root,'hardlink');linkSync(free,linked);assert.throws(()=>nativeProtectedSeopressFixtureDirectory(free,pro,root));unlinkSync(linked);
    unlinkSync(free);symlinkSync(pro,free);assert.throws(()=>nativeProtectedSeopressFixtureDirectory(free,pro,root));unlinkSync(free);
    writeFileSync(free,'',{mode:0o600});truncateSync(free,2896155);
    const alias=join(root,'mrn-private-fixtures.ijklmnop');symlinkSync(directory,alias,'dir');assert.throws(()=>nativeProtectedSeopressFixtureDirectory(join(alias,'wp-seopress.10.3.zip'),join(alias,'wp-seopress-pro-10-3.zip'),root));
    const parentAlias=join(root,'root-alias');symlinkSync(root,parentAlias,'dir');const nested=join(parentAlias,'mrn-private-fixtures.abcdefgh');
    assert.throws(()=>nativeProtectedSeopressFixtureDirectory(join(nested,'wp-seopress.10.3.zip'),join(nested,'wp-seopress-pro-10-3.zip'),parentAlias));
    assert.equal(nativeProtectedSeopressFixtureDirectory(free,pro,root),directory);
  }finally{rmSync(root,{recursive:true,force:true});}
});
