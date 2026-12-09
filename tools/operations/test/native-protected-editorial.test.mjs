import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ProtectedContentQa, contentQaPolicySchema } from '../src/content-qa.mjs';
import { GithubApp } from '../src/github.mjs';
import { nativeProtectedQa, nativeProtectedSigner, nativeProtectedApproval, takeNativeProtectedCredential } from './runtime/native-protected-editorial.mjs';
import { profile } from './fixtures/content.mjs';
// Unit data only. This proves composition guards, not hosted approval or QA.
const key=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
function fixture() {
 const profiles=['post_title','post_content'].map(field=>({
  site_url:'https://child.fixture.example.invalid',
  target:{kind:'post',post_type:'page',post_id:12,field},
  stable_selector:{post_type:'page',post_path:'native-child-fixture'},
  descriptor:{...profile,id:'native-editorial-'+field,covered_fields:[field]},
  selector:field==='post_title'?'.qa-title':'.qa-content',
 }));
 const options={profiles,runnerCommit:'a'.repeat(40),engineCommit:'b'.repeat(40),stats:{qa:0,evidence:[]}};
 const policy=contentQaPolicySchema.parse({version:1,repository:'mrnwebdesigns/mrn-code-qa-runner',
  workflowCommit:options.runnerCommit,...nativeProtectedSigner,engineCommit:options.engineCommit,
  approval:nativeProtectedApproval,profiles:profiles.map(p=>({siteUrl:p.site_url,profile:p.descriptor,targets:[{target:p.target,selector:p.selector}]}))});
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
 for(const method of ['dispatch','receipt','qualifyRequest','verifyReceipt','profile']) {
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
 assert.match(source,/NATIVE_PROTECTED_ACF_NOT_ENROLLED/);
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
test('hosted protected mode is explicit, independently gated and cannot use the SSH/ACF fixture path',()=>{
 const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
 assert.match(workflow,/editorial_protected_qa:/);
 assert.match(workflow,/EDITORIAL_PROTECTED_QA.*true/);
 assert.match(workflow,/EDITORIAL_ACF.*false.*EDITORIAL_SSH.*false/);
 assert.match(workflow,/pinNativeRuntime/);
 const source=readFileSync(new URL('./runtime/check-provider.mjs',import.meta.url),'utf8');
 assert.ok(source.indexOf('takeNativeProtectedCredential(process.env)')<source.indexOf('await nativeEditorialFixture'));
});

test('protected runtime enrollment never replaces the accepted keyless source baseline',()=>{
 const original=JSON.parse(readFileSync(new URL('./runtime/editorial-sources.json',import.meta.url)));
 const protectedSource=JSON.parse(readFileSync(new URL('./runtime/protected-editorial-sources.json',import.meta.url)));
 assert.equal(original.runner.commit,'82782c9df6f982af9daadb1248b3a1c6877b71ed');
 // Reviewed PR 17 head 756c480; merge tree 1a5ed48c39d9cc2078861065d06f4141d34fadd2 is identical.
 assert.equal(protectedSource.runner.commit,'1d986a3b6948da2e2710b22b76a9644614b6be76');
 assert.deepEqual(protectedSource.provider,original.provider);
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
