import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ProtectedContentQa, contentQaPolicySchema } from '../src/content-qa.mjs';
import { GithubApp } from '../src/github.mjs';
import { nativeProtectedQa, nativeProtectedSigner, nativeProtectedApproval } from './runtime/native-protected-editorial.mjs';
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
