import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync, linkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import seopressSupervisor from './runtime/native-seopress-supervisor.cjs';
import { contentQaInput } from '../src/content-qa.mjs';
import { makePlan, original as coreOriginal } from './fixtures/content.mjs';
import { seopressProviderCommit, seopressPublicToggleKeys, seopressPublicToggle, seopressRuntimeSources,
  nativeSeopressPreflightPhp, qualifySeopressPreflight, seopressPreflightFailure, seopressDashboardCli, createSeopressRecoveryObserver, seopressRecoveryBinding, seopressRestoreReceipt, captureSeopressEnrollment, recordSeopressForward } from './runtime/native-seopress.mjs';

const hash = 'a'.repeat(64);
const toggle = () => Object.fromEntries(seopressPublicToggleKeys.map(key => [key, key === 'toggle-instant-indexing' ? '0' : '1']));
const callbackProof = JSON.parse(readFileSync(new URL('./runtime/seopress-context-callbacks.json', import.meta.url)));
// Synthetic unit data tests the predicate only, never native/recovery acceptance.
function sample() {
  const names = ['commentmeta','comments','links','options','postmeta','posts','term_relationships','term_taxonomy',
    'termmeta','terms','usermeta','users','mainwp_child_changes_logs','mainwp_child_changes_meta',
    'seopress_ai_conversations','seopress_content_analysis','seopress_seo_issues','seopress_significant_keywords','seopress_site_audit_history'];
  const fingerprints = Object.fromEntries(names.map(name => ['wp_' + name, { rows: 1, schema_sha256: hash, data_sha256: hash }]));
  const value = { result: 'PASS', sourceCommit: seopressProviderCommit, scope: 'signed-native-seopress-factory-preflight-only',
    compatible: true, realInspection: true, realParity: true, closuresInvoked: false, protectedEditingQualified: false,
    allTablesUnchanged: true, fingerprintsBefore: fingerprints, fingerprintsAfter: structuredClone(fingerprints),
    prepared: { record_id: 4, target_count: 20, row_count: 40 },
    context: { requestPath: '/wp-admin/admin-ajax.php', is_admin: true, doing_ajax: true, wp_cli: null,
      rest_request: null, plugins_loaded: 1, init: 1, admin_init: 0, callbacks: structuredClone(callbackProof.callbacks) } };
  const baseline = { schema: 1, scenario: 'seopress-10.3-no-external-indexing', target_id: 4,
    target_keyword_rows: 20, unrelated_keyword_rows: 20, public_indexing_toggle: '0', mainwp_logging: '0',
    production_modified: false, default_on_scenario_changed: false };
  const source = { 'child/content-seopress-compat.php': 'f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872' };
  return { value, baseline, source };
}

test('public SEO fixture map is exact, non-secret and indexing disabled', () => {
  assert.deepEqual(seopressPublicToggle(toggle()), toggle());
  for (const mutate of [x => { delete x['toggle-ai']; }, x => { x['toggle-instant-indexing'] = '1'; },
    x => { x['toggle-ai'] = 1; }, x => { x.api_key = 'synthetic'; }, x => { x['toggle-unknown'] = '0'; }]) {
    const x = toggle(); mutate(x); assert.throws(() => seopressPublicToggle(x));
  }
});

test('runtime selection preserves original provider/runner/transport provenance', () => {
  const original = JSON.parse(readFileSync(new URL('./runtime/editorial-sources.json', import.meta.url)));
  const frozen = structuredClone(original);
  const runtime = JSON.parse(readFileSync(new URL('./runtime/seopress-editorial-sources.json', import.meta.url)));
  const selected = seopressRuntimeSources(original, runtime);
  assert.deepEqual(original, frozen); assert.deepEqual(selected.transport, original.transport);
  assert.equal(selected.provider.commit, seopressProviderCommit);
  assert.equal(selected.runner.commit, '8123d83fa9c8e0bcdabccac26637aea7e94798c2');
  for (const key of ['provider','providerFixture','runner']) {
    const bad = structuredClone(runtime); bad[key].repository = 'other/private';
    assert.throws(() => seopressRuntimeSources(original, bad));
  }
  const bad = structuredClone(runtime); bad.provider.extra = true;
  assert.throws(() => seopressRuntimeSources(original, bad));
});

test('signed factory gate uses fixed native transport and rejects unsafe selectors/options', () => {
  const input = { siteId: 1, postId: 4, preflightSha256: hash, renderOptions: ['seopress_toggle'] };
  const php = nativeSeopressPreflightPhp(input);
  assert.ok(php.includes('MRN_MainWP_Code_Transport::fetch_content'));
  assert.ok(php.includes('run_snippet_v2')); assert.ok(!php.includes('TESTING_MODE'));
  for (const change of [{ siteId: 0 }, { postId: 1.2 }, { preflightSha256: 'bad' },
    { renderOptions: ['api_key','seopress_toggle'] }, { renderOptions: [] }])
    assert.throws(() => nativeSeopressPreflightPhp({ ...input, ...change }));
});

test('predicate requires exact real context, source, callbacks and no mutation', () => {
  const x = sample(); const pass = qualifySeopressPreflight(x.value, x.baseline, x.source);
  assert.equal(pass.result, 'PASS'); assert.equal(pass.tableNames.length, 19);
  assert.equal(pass.protectedEditingQualified, false); assert.equal(pass.readOnlyFactoryPreflight, true);
  for (const mutate of [
    x => { x.value.context.requestPath = '/'; }, x => { x.value.context.is_admin = false; },
    x => { x.value.context.doing_ajax = false; }, x => { x.value.context.wp_cli = true; },
    x => { x.value.context.rest_request = true; }, x => { x.value.context.admin_init = 1; },
    x => { x.value.context.callbacks[0].source_sha256 = 'b'.repeat(64); },
    x => { x.value.context.callbacks.push(structuredClone(x.value.context.callbacks[0])); },
    x => { x.value.context.callbacks.pop(); }, x => { x.value.closuresInvoked = true; },
    x => { x.value.fingerprintsAfter.wp_posts.data_sha256 = 'b'.repeat(64); },
    x => { delete x.value.fingerprintsBefore.wp_seopress_significant_keywords; delete x.value.fingerprintsAfter.wp_seopress_significant_keywords; },
    x => { x.value.prepared.row_count = 20; }, x => { x.baseline.unrelated_keyword_rows = 0; },
    x => { x.source['child/content-seopress-compat.php'] = hash; },
  ]) {
    const negative = sample(); mutate(negative);
    assert.throws(() => qualifySeopressPreflight(negative.value, negative.baseline, negative.source));
  }
});


test('recovery witness binds the actual requester, site, operation and both records', () => {
  const site = { site_id: 1, site_url: 'https://child.fixture.example.invalid' };
  const baseline = { target_id: 5, unrelated_id: 7 };
  const operation = { id: '11111111-2222-4333-8444-555555555555', digest: hash };
  const actor = { subject: 'google-oauth2|111111', googleSubject: '111111' };
  const bound = seopressRecoveryBinding(site, baseline, operation, actor);
  assert.equal(bound.operation_id, operation.id); assert.equal(bound.target_id, 5); assert.equal(bound.sentinel_id, 7);
  assert.match(bound.oauth_subject_sha256, /^[a-f0-9]{64}$/); assert.ok(!JSON.stringify(bound).includes('google-oauth2'));
  for (const invalid of [{ subject: 'service|111111', googleSubject: '111111' },
    { subject: 'google-oauth2|111111', googleSubject: '222222' }])
    assert.throws(() => seopressRecoveryBinding(site, baseline, operation, invalid));
  assert.throws(() => seopressRecoveryBinding({ ...site, site_url: 'https://platform.mrndev.io' }, baseline, operation, actor));
  assert.throws(() => seopressRecoveryBinding(site, baseline, { ...operation, id: 'bad' }, actor));
  assert.throws(() => seopressRecoveryBinding(site, { ...baseline, unrelated_id: 5 }, operation, actor));
});

test('restore receipt retains precise comparisons while exporting only closed hash/count metadata', () => {
  const binding = { operation_id: '11111111-2222-4333-8444-555555555555', digest: hash, site_id: 1 };
  const summary = { counts: { keyword_rows: 20, target_post: 1, target_meta: 4, sentinel_post: 1,
    sentinel_meta: 1, target_keywords: 0, sentinel_keywords: 20, unrelated_keywords: 20 },
    hashes: Object.fromEntries(['keyword_rows','target_post','target_meta','sentinel_post','sentinel_meta'].map(k => [k,hash])),
    keyword_column_hashes: Object.fromEntries(['id','post_id','word','count','tf'].map(k => [k,hash])) };
  const input = { result: 'PASS', stage: 'verified', cleanup_verified: true, operation_id: binding.operation_id,
    digest: hash, site_id: 1, nonce: 'abcdef012345', snapshot_sha256: hash, restored_tables: 19,
    mismatches: [], expected: summary, observed: structuredClone(summary), archive_sha256: hash, claim_evidence_sha256: hash };
  const receipt = seopressRestoreReceipt(input,binding,input.nonce,hash,19);
  assert.equal(receipt.exactKeywordIdsAndValuesRestored,true); assert.equal(receipt.summary.counts.target_keywords,0);
  assert.ok(!Object.hasOwn(receipt,'nonce')); assert.ok(!Object.hasOwn(receipt,'data'));
  for (const mutate of [x=>{x.cleanup_verified=false;},x=>{x.nonce='abcdef000000';},x=>{x.observed.keyword_column_hashes.tf='b'.repeat(64);},
    x=>{x.observed.hashes.sentinel_meta='b'.repeat(64);},x=>{x.restored_tables=18;},x=>{x.mismatches=['keyword_rows'];}]) {
    const bad=structuredClone(input);mutate(bad);assert.throws(()=>seopressRestoreReceipt(bad,binding,input.nonce,hash,19));
  }
});

test('fresh enrollment capture excludes vendor bytes and creates data-only inverse expectations after actual evidence', () => {
  const privateMarker='synthetic-vendor-private-content-do-not-export';
  const profile={schema:2,fixtures:{options:{seopress_toggle:toggle()},pages:[{slug:'native-child-fixture',title:'Original',content:'<p>Original.</p>',meta:{}}]},
    files:[{path:'wp-content/plugins/wp-seopress-pro/example.php',content_base64:Buffer.from(privateMarker).toString('base64')}]};
  const profiles=['post_title','post_content'].map(field=>({target:{kind:'post',post_type:'page',post_id:5,field},descriptor:{sha256:hash}}));
  const providerSource=Object.fromEntries(Array.from({length:73},(_,i)=>['file-'+i+'.php',hash]));providerSource['release-source.json']=hash;
  const report=captureSeopressEnrollment({profiles,profile,profileBytes:Buffer.from(JSON.stringify(profile)),providerSource,
    runtimeRunner:{commit:'8123d83fa9c8e0bcdabccac26637aea7e94798c2'},gatewayCommit:'a'.repeat(40),
    sourceProof:{result:'PASS',runtimeFiles:73,sourceCommit:seopressProviderCommit,releaseStampSha256:hash}});
  assert.equal(report.execute,false);assert.equal(report.protectedSigning,false);assert.equal(report.executionAuthority,false);
  assert.equal(report.inversesExecuted,false);assert.equal(report.backups,0);
  assert.ok(!JSON.stringify(report).includes(privateMarker));assert.ok(!JSON.stringify(report).includes('content_base64'));
  const before={...coreOriginal,site_url:'https://child.fixture.example.invalid',post_name:'native-child-fixture',
    post_title:'Original',target:{kind:'post',post_type:'page',post_id:5,field:'post_title'}};
  const request=contentQaInput(makePlan(before,'Reviewed').plan,'1'.repeat(32));
  assert.equal(request.rollback_operation_id,'');
  assert.throws(()=>recordSeopressForward(structuredClone(report),{...request,rollback_operation_id:null},
    {parentRunId:123,reportSha256:hash,qualificationSha256:hash,lifecycleSha256:hash}));
  recordSeopressForward(report,request,{parentRunId:123,reportSha256:hash,qualificationSha256:hash,lifecycleSha256:hash});
  assert.equal(report.forwardVectors.length,1);assert.equal(report.inverseExpectations[0].scope,'DATA-ONLY-NOT-EXECUTED');
  assert.equal(report.inverseExpectations[0].expected_new_value,'Original');
  assert.equal(report.inverseExpectations[0].expected_before_snapshot.post_title,'Reviewed');
  assert.ok(!JSON.stringify(report).includes('content_base64'));assert.equal(report.actualQaReferences.length,1);
  assert.throws(()=>recordSeopressForward(report,request,{parentRunId:123,reportSha256:hash,qualificationSha256:hash,lifecycleSha256:hash}));
});


test('signed preflight requires only the same three checksum-verified staged source aliases', () => {
  const preflight=readFileSync(new URL('./runtime/seopress-native-preflight.php',import.meta.url),'utf8');
  const setup=readFileSync(new URL('./runtime/setup-seopress-editorial.py',import.meta.url),'utf8');
  const aliases=['mrn-content-parity.php','mrn-seopress-helper.php','mrn-seopress-posts.php'];
  const requires=[...preflight.matchAll(/require '\/tmp\/([^']+)'/g)].map(match=>match[1]).sort();
  assert.deepEqual(requires,aliases);
  for(const name of aliases){assert.ok(preflight.includes("'"+name+"'"));assert.ok(setup.includes("'"+name+"'"));}
  assert.ok(!/raw-content-(?:parity|posts)-68|signed-compat-32cd/.test(preflight));
  assert.ok(preflight.includes("hash_file( 'sha256', $p ) !== $sha"));
});

test('factory refusal retains only closed stages, hashes and changed table names', () => {
  const x=sample().value;x.result='FAIL';x.stage='real-inspection';x.errorClass='Error';x.errorMessageSha256=hash;
  x.sourceBasename='seopress-native-preflight.php';x.sourceLine=64;x.realInspection=false;
  x.fingerprintsAfter.wp_posts.data_sha256='b'.repeat(64);x.allTablesUnchanged=false;
  const result=seopressPreflightFailure(x);
  assert.equal(result.code,'SEOPRESS_NATIVE_FACTORY_REFUSED');assert.equal(result.stage,'real-inspection');assert.equal(result.errorClass,'Error');
  assert.equal(result.sourceLine,64);assert.equal(result.errorMessageSha256,hash);
  assert.deepEqual(result.changedTables,['wp_posts']);assert.equal(result.tableCount,19);
  assert.throws(()=>qualifySeopressPreflight(x,sample().baseline,sample().source),/SEOPRESS_FACTORY_REFUSED/);
  const marker='private-error-message-never-export';
  const redacted=seopressPreflightFailure({result:'FAIL',stage:marker,errorClass:marker,sourceBasename:marker,
    sourceLine:marker,errorMessageSha256:marker,extra:marker,fingerprintsBefore:{[marker]:{value:marker}}});
  assert.equal(redacted.stage,'withheld');assert.equal(redacted.errorClass,null);assert.equal(redacted.tableCount,null);
  assert.ok(!JSON.stringify(redacted).includes(marker));assert.equal(seopressPreflightFailure({result:'PASS'}),null);
});


test('recovery observer accepts only the complete immutable composer CLI wrapper and secure custody', () => {
  const container='mrn-api-1234-5678-cli';
  const wrapper='#!/usr/bin/env bash\nset -euo pipefail\ndocker exec "'+container+'" wp --allow-root --path=/var/www/html "$@"\n';
  assert.equal(seopressDashboardCli(wrapper),container);
  for(const changed of [wrapper.replace('docker exec','exec docker exec'),wrapper.replace('set -euo pipefail\n',''),
    wrapper.replace(container,'production-cli'),wrapper.replace(container,'mrn-api-1234-5678-child-cli'),
    wrapper.replace('docker exec','docker exec --privileged'),wrapper.replace('/var/www/html','/other'),
    wrapper+'echo injected\n',wrapper+'\n',wrapper+wrapper,wrapper.replace('"$@"','"$(echo injected)"'),null])
    assert.throws(()=>seopressDashboardCli(changed),/SEOPRESS_OWNED_DASHBOARD_CLI_REQUIRED/);
  const directory=mkdtempSync(join(tmpdir(),'mrn-observer-wrapper-'));chmodSync(directory,0o700);
  const runtimeCli=join(directory,'wp-fixture-cli');let commands=0;
  const input={site:{},baseline:{},privateDirectory:directory,runtimeCli,tableCount:19,
    cli(){commands++;throw new Error('Unexpected CLI');},privateExec(){commands++;throw new Error('Unexpected command');}};
  try{
    writeFileSync(runtimeCli,wrapper,{mode:0o700});
    const observer=createSeopressRecoveryObserver(input);assert.equal(typeof observer.capture,'function');assert.equal(commands,0);observer.close();
    writeFileSync(runtimeCli,wrapper+'echo injected\n');assert.throws(()=>createSeopressRecoveryObserver(input));assert.equal(commands,0);
    writeFileSync(runtimeCli,wrapper);chmodSync(runtimeCli,0o755);assert.throws(()=>createSeopressRecoveryObserver(input));
    chmodSync(runtimeCli,0o700);const alias=runtimeCli+'.link';linkSync(runtimeCli,alias);assert.throws(()=>createSeopressRecoveryObserver(input));unlinkSync(alias);
    unlinkSync(runtimeCli);const source=join(directory,'source');writeFileSync(source,wrapper,{mode:0o700});symlinkSync(source,runtimeCli);assert.throws(()=>createSeopressRecoveryObserver(input));
    assert.equal(commands,0);
  }finally{rmSync(directory,{recursive:true,force:true});}
});


test('supervisor observer preserves original arguments, result identity and failure propagation without secret output', () => {
  const marker='private-credential-must-not-escape';
  const result=Object.freeze({status:255,signal:null,error:null,stdout:marker,stderr:'PHP Fatal error: '+marker});
  const args=['exec','--env','SECRET='+marker],settings={env:{PRIVATE_KEY:marker},maxBuffer:8388608};let calls=0;
  const observer=seopressSupervisor.observeSpawn(function(name,actualArgs,actualSettings){calls++;assert.equal(name,'docker');assert.equal(actualArgs,args);assert.equal(actualSettings,settings);return result;},()=>258);
  assert.equal(observer.spawnSync('docker',args,settings),result);assert.equal(calls,1);
  const diagnostic=observer.diagnostic();assert.equal(diagnostic.stage,'fixture-seed');assert.equal(diagnostic.exitCode,255);assert.equal(diagnostic.reason,'php-fatal');
  assert.match(diagnostic.stdoutSha256,/^[a-f0-9]{64}$/);assert.equal(diagnostic.stdoutBytes,Buffer.byteLength(marker));
  assert.ok(!JSON.stringify(diagnostic).includes(marker));assert.ok(!/PRIVATE_KEY|SECRET=|docker/.test(JSON.stringify(diagnostic)));
  assert.equal(seopressSupervisor.sanitizeDiagnostic({...diagnostic,args}),null);
  const error=new Error(marker);error.code='EACCES';
  const rejected=seopressSupervisor.observeSpawn(()=>{throw error;},()=>184);
  assert.throws(()=>rejected.spawnSync('docker',args,settings),actual=>actual===error);
  assert.equal(rejected.diagnostic().stage,'browser-image-build');assert.equal(rejected.diagnostic().processCode,'EACCES');
  assert.ok(!JSON.stringify(rejected.diagnostic()).includes(marker));
});

test('expected probes and cleanup cannot replace the first pinned mandatory supervisor failure', () => {
  let line=257,status=1;
  const observer=seopressSupervisor.observeSpawn(()=>({status,stdout:'',stderr:'unclassified synthetic failure'}),()=>line);
  for(line of [243,257,265,291,325,343,369,382,400,454,455,456,458]){
    observer.spawnSync('docker',[]);assert.equal(observer.diagnostic(),null);
  }
  line=258;status=73;observer.spawnSync('docker',[]);const first=observer.diagnostic();
  assert.equal(first.reason,'seed-parity-input');assert.equal(first.callsiteLine,258);
  for(line of [454,455,456,457,458,292])observer.spawnSync('docker',[]);
  assert.deepEqual(observer.diagnostic(),first);
  const wrongStage=seopressSupervisor.observeSpawn(()=>({status:73,stdout:'',stderr:''}),()=>184);wrongStage.spawnSync('docker',[]);
  assert.equal(wrongStage.diagnostic().reason,'withheld');
});


test('supervisor diagnostic failures cannot change delegation and fixed Docker classifications expose no text', () => {
  const result=Object.freeze({status:1,get stdout(){throw new Error('private-getter');},stderr:''});
  const original=seopressSupervisor.observeSpawn(()=>result,()=>258);assert.equal(original.spawnSync('docker',[]),result);assert.equal(original.diagnostic(),null);
  for(const [text,reason]of [['Pool overlaps with other one on this address space','network-pool-overlap'],
    ['could not find an available, non-overlapping IPv4 address pool','network-pool-overlap'],['bind: address already in use','port-in-use'],
    ['no matching manifest for linux/amd64','image-platform-unavailable'],['Permission denied private-path','permission-denied'],
    ['Allowed memory size exhausted private-value','memory-limit']]){
    const observed=seopressSupervisor.observeSpawn(()=>({status:1,stdout:'',stderr:text}),()=>249);observed.spawnSync('docker',[]);
    assert.equal(observed.diagnostic().reason,reason);assert.ok(!JSON.stringify(observed.diagnostic()).includes(text));
  }
});


test('supervisor observer rejects the frozen old runner instead of falling back to an earlier source', () => {
  const authority={runnerRoot:'/unavailable-fixture-only',runnerCommit:'f0cb7971269468d753555ff70d33bf61c05f549d',
    providerCommit:'32cd685e1d50ae7edce98d553446499e9138e08c',mode:'preview-only',scenario:'seopress-10.3-no-external-indexing'};
  assert.throws(()=>seopressSupervisor.install(authority),/SEOPRESS_SUPERVISOR_OBSERVER_REFUSED/);
  const oldLine=seopressSupervisor.observeSpawn(()=>({status:70,stdout:'',stderr:''}),()=>219);oldLine.spawnSync('docker',[]);
  assert.equal(oldLine.diagnostic(),null);
});
