import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync, linkSync, unlinkSync, lstatSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import seopressSupervisor from './runtime/native-seopress-supervisor.cjs';
import { digest } from '../src/contracts.mjs';
import { checkNativeEditorial, editorialFailure, nativeSeopressProfileDiagnosticFrames, nativeSeopressProfileDiagnostic } from './runtime/native-editorial.mjs';
import { contentQaInput } from '../src/content-qa.mjs';
import { makePlan, original as coreOriginal } from './fixtures/content.mjs';
import { seopressProviderCommit, seopressPublicToggleKeys, seopressPublicToggle, seopressRuntimeSources,
  nativeSeopressPreflightPhp, qualifySeopressPreflight, seopressPreflightFailure, seopressOptionSnapshot, seopressOptionDifference, seopressOptionsObservation, seopressCoreSources, qualifySeopressWarmup, qualifySeopressOperationalChanges, seopressDashboardCli, seopressSnapshotCustodyPhp, seopressSnapshotCustodyReceipt, createSeopressRecoveryObserver, seopressRecoveryBinding, seopressRestoreReceipt, captureSeopressEnrollment, recordSeopressForward } from './runtime/native-seopress.mjs';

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
    optionSnapshot:{fixture_public:[1,0,hash,hash,'auto']},optionSchema:{autoIncrement:2,templateSha256:hash},runtimeCoreSources:{...seopressCoreSources},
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


test('diagnostic-only observations retain all nineteen maps and can never authorize full acceptance', () => {
  const x=sample();const base=qualifySeopressPreflight(x.value,x.baseline,x.source);
  const after=structuredClone(base);after.optionSnapshot.new_public=[2,4,hash,hash,'no'];after.tableFingerprints.wp_options.rows=2;
  const proof=seopressOptionsObservation(base,base,after,180001);
  assert.equal(proof.scope,'NOT_FULL_ACCEPTANCE');assert.equal(proof.executionAuthority,false);assert.equal(proof.qaInvocations,0);
  assert.equal(Object.keys(proof.baseline.tableFingerprints).length,19);assert.deepEqual(proof.differences.afterSevenReads.changedTables,[]);
  assert.deepEqual(proof.differences.afterObservation.changedTables,['wp_options']);assert.equal(proof.differences.afterObservation.options.added[0].name,'new_public');
  assert.equal(seopressOptionsObservation(base,base,base,180000).scope,'NOT_FULL_ACCEPTANCE');
  for(const elapsed of [0,179999,300001])assert.throws(()=>seopressOptionsObservation(base,base,base,elapsed));
});

test('option metadata diffs are complete and reject opaque names, duplicates and malformed hashes', () => {
  const a={fixture_public:[1,4,hash,hash,'auto'],removed_public:[2,0,hash,hash,'no']};
  const b={fixture_public:[1,5,'b'.repeat(64),hash,'auto'],added_public:[3,0,hash,hash,'no']};
  const before=structuredClone(a);const diff=seopressOptionDifference(a,b);
  assert.deepEqual(diff.added.map(x=>x.name),['added_public']);assert.deepEqual(diff.removed.map(x=>x.name),['removed_public']);
  assert.deepEqual(diff.changed.map(x=>x.name),['fixture_public']);assert.deepEqual(a,before);
  for(const value of [{private_token:[1,0,hash,hash,'no']},{['cache_'+ 'a'.repeat(32)]:[1,0,hash,hash,'no']},
    {bad:[1,0,'raw-value',hash,'no']},{a:[1,0,hash,hash,'no'],b:[1,0,hash,hash,'no']}])assert.throws(()=>seopressOptionSnapshot(value));
});

test('actual PHP option mapper is pure, complete, bounded and redacts credential or token-bearing names', () => {
  const script=new URL('./runtime/seopress-native-preflight.php',import.meta.url);
  const php=String.raw`require $argv[1];$rows=json_decode(file_get_contents('php://stdin'),true);$original=serialize($rows);$map=mrn_seopress_diagnostic_option_rows($rows);if(serialize($rows)!==$original)throw new RuntimeException('Rows mutated');echo json_encode($map);`;
  const names=['seopress_toggle','mrn_private_key_sensitive','cache_'+ 'a'.repeat(32),'account_123456789012345','cache_qZ73abCd_Ef91FgHi_Jk22LmNo','lowercaseabcdefghijklmnopqrstuvwxyz'];
  const rows=names.map((option_name,index)=>({option_id:String(index+1),option_name,option_value:'private-value-not-for-output',autoload:'auto'}));
  const result=spawnSync('php',['-r',php,fileURLToPath(script)],{encoding:'utf8',input:JSON.stringify(rows)});
  assert.equal(result.status,0,result.stderr);const map=JSON.parse(result.stdout);assert.equal(Object.keys(map).length,6);
  assert.ok(Object.hasOwn(map,'seopress_toggle'));assert.equal(Object.keys(map).filter(x=>x.startsWith('redacted:')).length,5);
  assert.ok(!/private-value-not-for-output|mrn_private_key_sensitive|123456789012345/.test(result.stdout));
  seopressOptionSnapshot(map);
  const bulk=Array.from({length:223},(_,i)=>({...rows[0],option_id:String(i+1),option_name:'public_option_'+i}));
  const complete=spawnSync('php',['-r',php,fileURLToPath(script)],{encoding:'utf8',input:JSON.stringify(bulk)});assert.equal(complete.status,0,complete.stderr);
  assert.equal(Object.keys(JSON.parse(complete.stdout)).length,223);assert.ok(Buffer.byteLength(complete.stdout)<=49152);
  for(const bad of [[...rows,rows[0]],rows.map((x,i)=>i?x:{...x,autoload:'private-value'}),Array.from({length:513},(_,i)=>({...rows[0],option_id:String(i+1),option_name:'public_'+i}))]){
    const refused=spawnSync('php',['-r',php,fileURLToPath(script)],{encoding:'utf8',input:JSON.stringify(bad)});assert.notEqual(refused.status,0);assert.equal(refused.stdout,'');
  }
});



function operationalFrame(){
  const x=sample();const frame=qualifySeopressPreflight(x.value,x.baseline,x.source);
  frame.operationalJournal={child:[],dashboard:[]};return frame;
}
function withReplay(base,number=1){
  const after=structuredClone(base);
  for(let n=0;n<number;n++){
    const record={kind:'replay',signatureMode:'native-legacy',signatureBytesSha256:digest('signature-bytes-'+n),nonceSha256:digest('nonce-'+n),requestRefSha256:digest('reference-'+n),
      createdAt:1797710000+n,requestStartedAt:1797710000+n,function:'code_snippet',
      verifiedCoreSourceSha256:'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656'};
    record.optionNameSha256=digest('mainwp_child_request_id_'+record.signatureBytesSha256);
    record.row=[base.optionSchema.autoIncrement+n,10,digest(String(record.createdAt)),digest('row-'+n),'off'];
    after.optionSnapshot['redacted:'+record.optionNameSha256]=record.row;
    after.operationalJournal.child.push(record);
    after.operationalJournal.dashboard.push({kind:'native-return',function:'code_snippet',siteId:42,status:'succeeded',transportSuccess:true,
      nonceSha256:record.nonceSha256,requestRefSha256:record.requestRefSha256});
  }
  after.optionSchema.autoIncrement+=number;after.tableFingerprints.wp_options.rows+=number;
  after.tableFingerprints.wp_options.schema_sha256=digest('actual schema with new counter');
  after.tableFingerprints.wp_options.data_sha256=digest('actual new raw rows');return after;
}
test('operational comparator keeps all19 raw maps and bijectively accounts authenticated replay insertions',()=>{
  const before=operationalFrame(),after=withReplay(before,2);const original=structuredClone(after);
  const proof=qualifySeopressOperationalChanges(before,after,42);
  assert.equal(proof.result,'PASS');assert.equal(proof.allTablesIdentical,false);assert.equal(proof.authenticatedReplayRows.length,2);
  assert.deepEqual(proof.rawTableFingerprintsAfter,after.tableFingerprints);assert.equal(proof.tableCount,19);assert.deepEqual(after,original);
  after.operationalJournal.dashboard[0].status='failed';
  assert.equal(qualifySeopressOperationalChanges(before,after,42).result,'PASS','A completed native execution failure retains its genuine successful transport envelope');
});
test('operational comparator refuses unknown mutations, old row changes, missing returns and every binding/counter mismatch',()=>{
  const before=operationalFrame();
  for(const change of [
    x=>{x.optionSnapshot.fixture_public[2]=digest('changed');},
    x=>{delete x.optionSnapshot.fixture_public;x.tableFingerprints.wp_options.rows--;},
    x=>{x.optionSnapshot.unrelated=[99,0,hash,hash,'off'];x.tableFingerprints.wp_options.rows++;},
    x=>{x.tableFingerprints.wp_posts.data_sha256=digest('changed');},
    x=>{delete x.tableFingerprints.wp_comments;},
    x=>{x.tableFingerprints.wp_unexpected={rows:0,schema_sha256:hash,data_sha256:hash};},
    x=>{x.optionSchema.templateSha256=digest('DDL');},
    x=>{x.optionSchema.autoIncrement++;},
    x=>{x.operationalJournal.child[0].row[0]++;},
    x=>{x.operationalJournal.child[0].row[4]='on';},
    x=>{x.operationalJournal.child[0].row[2]=digest('wrong creation time');},
    x=>{x.operationalJournal.child[0].requestStartedAt++;},
    x=>{x.operationalJournal.child[0].signatureMode='advanced';},
    x=>{x.operationalJournal.child[0].verifiedCoreSourceSha256=hash;},
    x=>{x.operationalJournal.child[0].signatureBytesSha256=hash;},
    x=>{x.operationalJournal.child[0].kind='added';},
    x=>{x.operationalJournal.dashboard=[];},
    x=>{x.operationalJournal.dashboard[0].nonceSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].requestRefSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].siteId=43;},
    x=>{x.operationalJournal.dashboard.push({...x.operationalJournal.dashboard[0]});},
    x=>{x.operationalJournal.dashboard.push({kind:'native-unadmitted-sender',nativeAction:'stats'});}
  ]){const after=withReplay(before);change(after);assert.throws(()=>qualifySeopressOperationalChanges(before,after,42));}
  const old=withReplay(before);const after=withReplay(old);assert.throws(()=>qualifySeopressOperationalChanges(old,after,42),'Repeated nonce/ref/request hashes are rejected');
});
function warmupFrames(){
  const before=operationalFrame();delete before.optionSnapshot.fixture_public;
  before.optionSnapshot['theme_mods_mrn-qa-fixture']=[1,38,digest('a:1:{s:18:"nav_menu_locations";a:0:{}}'),hash,'auto'];
  before.optionSnapshot._transient_wp_styles_for_blocks=[2,100,hash,hash,'on'];
  before.optionSchema.autoIncrement=3;before.tableFingerprints.wp_options.rows=2;
  const after=structuredClone(before);
  after.optionSnapshot['theme_mods_mrn-qa-fixture']=[1,69,digest('a:2:{s:18:"nav_menu_locations";a:0:{}s:18:"custom_css_post_id";i:-1;}'),digest('actual changed row'),'auto'];
  after.optionSnapshot._transient_wp_styles_for_blocks=[2,90,digest('actual block cache'),digest('actual block row'),'on'];
  after.tableFingerprints.wp_options.data_sha256=digest('cache initialized');
  for(const [name,fun,source]of [['theme_mods_mrn-qa-fixture','wp_get_custom_css_post','theme.php'],['_transient_wp_styles_for_blocks','wp_add_global_styles_for_blocks','global-styles-and-settings.php']])
    after.operationalJournal.child.push({kind:'updated',optionNameSha256:digest(name),cacheName:name,before:before.optionSnapshot[name],after:after.optionSnapshot[name],writer:{function:fun,source,sourceSha256:seopressCoreSources[source]}});
  return {before,after};
}
test('one genuine frontend initialization is limited to exact two cache writers and independently reproduced theme value',()=>{
  const {before,after}=warmupFrames();assert.equal(qualifySeopressWarmup(before,after).httpGetCount,1);
  for(const mutate of [
    x=>{x.operationalJournal.child[0].writer.sourceSha256=hash;},
    x=>{x.operationalJournal.child[0].writer.function='unrelated';},
    x=>{x.operationalJournal.child[0].after=[1,69,hash,hash,'auto'];},
    x=>{x.operationalJournal.child.push({kind:'deleted',optionNameSha256:hash});},
    x=>{x.optionSnapshot['theme_mods_mrn-qa-fixture'][2]=hash;},
    x=>{x.tableFingerprints.wp_postmeta.data_sha256=hash+'a';},
    x=>{x.optionSchema.autoIncrement++;},
    x=>{x.optionSnapshot.extra=[3,0,hash,hash,'off'];x.tableFingerprints.wp_options.rows++;},
    x=>{x.operationalJournal.dashboard.push({kind:'native-return'});}
  ]){const changed=structuredClone(after);mutate(changed);assert.throws(()=>qualifySeopressWarmup(before,changed));}
  assert.throws(()=>qualifySeopressOperationalChanges(before,after,42),'Post-baseline cache changes remain forbidden');
});

test('closed diagnostic saves real after-state before strict failure and cannot invoke QA',async()=>{
 const before=operationalFrame(),after=withReplay(before);after.operationalJournal.dashboard=[];
 const report={};let calls=0;const previous=process.env.MRN_EDITORIAL_PREVIEW_ONLY;process.env.MRN_EDITORIAL_PREVIEW_ONLY='1';
 try{
  await assert.rejects(checkNativeEditorial({fixture:{seopress:before,site:{site_id:42},observeSeopressOptions(){return after;},stats:{evidence:[],recovery:{}}},service:{editorialSurface:false},report,token:async()=>{calls++;},call:async()=>{calls++;}}));
  assert.deepEqual(report.seopressSevenReadObservedFrame,after);assert.equal(report.seopressSevenReadOperationalChanges,undefined);assert.equal(calls,0);
 }finally{if(previous===undefined)delete process.env.MRN_EDITORIAL_PREVIEW_ONLY;else process.env.MRN_EDITORIAL_PREVIEW_ONLY=previous;}
});
test('final preview failure retains the actual after-frame before unchanged strict option assertions',async()=>{
  // Synthetic lifecycle unit only: no MCP, browser, producer, backup or native request is executed.
  const before=operationalFrame(),seven=withReplay(before),after=structuredClone(seven),report={};
  after.optionSnapshot.fixture_public[2]='b'.repeat(64);
  const previous=process.env.MRN_EDITORIAL_PREVIEW_ONLY;process.env.MRN_EDITORIAL_PREVIEW_ONLY='1';
  let observations=0;
  try{
    await assert.rejects(checkNativeEditorial({fixture:{seopress:before,site:{site_id:42},profiles:[],
      observeSeopressOptions(){return seven;},stats:{qa:2,backups:0,claims:0,evidence:[],recovery:{}},auditRequests(){return 0;},
      verifySeopressNoMutation(retain){observations++;retain(after);return qualifySeopressOperationalChanges(before,after,42);}},
      service:{editorialSurface:false},report,network:()=>[],token:async()=>{throw new Error('No synthetic authentication');},
      call:async()=>{throw new Error('No synthetic QA execution');}}),/SEOPRESS_OLD_OPTIONS_CHANGED/);
    assert.equal(observations,1);assert.deepEqual(report.seopressFinalObservedFrame,after);
    assert.equal(report.seopressNoMutation,undefined);assert.equal(report.actualQaRuns,undefined);assert.deepEqual(report.qaEvidence,[]);
    const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
    const body=source.slice(source.indexOf('    verifySeopressNoMutation = retainFrame => {'),source.indexOf('    verifySeopressNoMutation = retainFrame => {')+400);
    assert.ok(body.indexOf('retainFrame(after);')<body.indexOf('qualifySeopressOperationalChanges('));
  }finally{if(previous===undefined)delete process.env.MRN_EDITORIAL_PREVIEW_ONLY;else process.env.MRN_EDITORIAL_PREVIEW_ONLY=previous;}
});

test('healthy strict observations may continue to the normal preview path without claiming QA',async()=>{
  const before=operationalFrame(),after=withReplay(before),report={};let calls=0;
  const previous=process.env.MRN_EDITORIAL_PREVIEW_ONLY;process.env.MRN_EDITORIAL_PREVIEW_ONLY='1';
  try{
    await assert.rejects(checkNativeEditorial({fixture:{seopress:before,site:{site_id:42},profiles:[{target:{field:'post_title'}}],
      fingerprint(){return 'unchanged';},observeSeopressOptions(){return after;},stats:{qa:0,evidence:[],recovery:{}}},
      service:{editorialSurface:false},report,token:async()=>{calls++;throw new Error('NORMAL_PREVIEW_REACHED');},
      call:async()=>{throw new Error('No synthetic QA execution');}}),/NORMAL_PREVIEW_REACHED/);
    assert.equal(report.seopressSevenReadOperationalChanges.result,'PASS');assert.equal(calls,1);assert.notEqual(report.actualQaRuns,2);
  }finally{if(previous===undefined)delete process.env.MRN_EDITORIAL_PREVIEW_ONLY;else process.env.MRN_EDITORIAL_PREVIEW_ONLY=previous;}
});

test('observer cannot mutate database or emit raw packet/option contents and preserves data filter identity',()=>{
  const path=fileURLToPath(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url));
  const code="require $argv[1];$data=['nonce'=>'unchanged'];$copy=$data;$returned=MRN_Seopress_Operational_Observer::sender($data,null,'code_snippet',[],true);if($data!==$copy||$returned!==$data)throw new RuntimeException('Data changed');echo 'PASS';";
  const r=spawnSync('php',['-r',code,path],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'PASS');
  const source=readFileSync(path,'utf8');
  for(const forbidden of ['add_option(', 'update_option(', 'delete_option(', 'connect_verify(', 'openssl_verify(', 'openssl_sign(', 'wp_set_current_user(', '$_POST ='])assert.ok(!source.includes(forbidden),forbidden);
  assert.ok(source.includes('DEBUG_BACKTRACE_IGNORE_ARGS'));assert.ok(source.includes('verify_authed_request'));
  assert.ok(!source.includes('ob_start('));assert.ok(!source.includes('print_r('));assert.ok(!source.includes('var_dump('));
});

test('actual staging bootstrap creates private journals under077 without changing unrelated files',()=>{
  const setup=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const directory=mkdtempSync(join(tmpdir(),'mrn-observer-bootstrap-'));chmodSync(directory,0o700);
  try{
    const extract="import ast,json,sys\nx=ast.parse(open(sys.argv[1]).read());v=[n.value.value for n in ast.walk(x)if isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id=='bootstrap'for t in n.targets)];assert len(v)==1;print(json.dumps(v[0]))";
    const extracted=spawnSync('python3',['-c',extract,setup],{encoding:'utf8'});assert.equal(extracted.status,0,extracted.stderr);
    const original=JSON.parse(extracted.stdout);assert.equal(original.split('/fixture-control/seopress-operations').length,2);
    const destination=join(directory,'owned'),bootstrap=original.replace('/fixture-control/seopress-operations',destination);
    const result=spawnSync('php',['-r','umask(0077);'+bootstrap+'echo json_encode([decoct(fileperms($d)&0777),decoct(fileperms($d."/child.jsonl")&0777),decoct(fileperms($d."/dashboard.jsonl")&0777)]);',String(process.getuid()),String(process.getgid())],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),['700','600','600']);
    const twice=spawnSync('php',['-r',bootstrap,String(process.getuid()),String(process.getgid())],{encoding:'utf8'});assert.notEqual(twice.status,0,'Existing custody is never silently overwritten');
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('actual journal reader is descriptor-bound and refuses symlinks, hardlinks, modes, bad JSON and budgets',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-observer-custody-'));chmodSync(directory,0o700);
  const source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8');
  assert.equal(source.split("'/fixture-control/seopress-operations'").length,2);
  const copy=join(directory,'observer.php');writeFileSync(copy,source.replace("'/fixture-control/seopress-operations'",JSON.stringify(directory)),{mode:0o600});
  const child=join(directory,'child.jsonl'),dashboard=join(directory,'dashboard.jsonl');
  const read=()=>spawnSync('php',['-r',"require $argv[1];echo json_encode(MRN_Seopress_Operational_Observer::snapshot());",copy],{encoding:'utf8'});
  try{
    writeFileSync(child,'',{mode:0o600});writeFileSync(dashboard,'',{mode:0o600});
    assert.equal(read().status,0);
    for(const input of ['not-json\n',Array.from({length:513},()=>({kind:'synthetic'})).map(JSON.stringify).join('\n'), ' '.repeat(524289)]){
      writeFileSync(child,input);assert.notEqual(read().status,0);writeFileSync(child,'');
    }
    chmodSync(child,0o644);assert.notEqual(read().status,0);chmodSync(child,0o600);
    const linked=join(directory,'linked');linkSync(child,linked);assert.notEqual(read().status,0);unlinkSync(linked);
    unlinkSync(child);symlinkSync(dashboard,child);assert.notEqual(read().status,0);assert.equal(readFileSync(dashboard,'utf8'),'');
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('router amendment rejects every unreviewed source and staged code contains real PHP newlines',()=>{
  const setup=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const script="import importlib.util,sys,ast\np=sys.argv[1];sp=importlib.util.spec_from_file_location('stage',p);m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)\nfor b in [b'',b'<?php',b'$root = realpath( '+bytes([39])+b'x'+bytes([39])+b' );']:\n try:m.operational_router(b);raise AssertionError('unreviewed router accepted')\n except ValueError:pass\nx=ast.parse(open(p).read());vals=[n.value for n in ast.walk(x)if isinstance(n,ast.Constant)and isinstance(n.value,(bytes,str))and '/tmp/mrn-seopress-operational.php' in str(n.value)];assert vals\nfor v in vals:\n if isinstance(v,bytes):assert b'\\\\n'not in v and b'\\n'in v\n if isinstance(v,str)and v.startswith('<?php'):assert '\\\\n'not in v and '\\n'in v\nprint('PASS')";
  const result=spawnSync('python3',['-c',script,setup],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'PASS');
});

test('actual observer refuses prefix-only authentication and bridges unchanged legacy nonce to real native return',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-observer-native-'));chmodSync(directory,0o700);
  const source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8');
  const copy=join(directory,'observer.php');writeFileSync(copy,source.replace("'/fixture-control/seopress-operations'",JSON.stringify(directory)),{mode:0o600});
  for(const name of ['child','dashboard'])writeFileSync(join(directory,name+'.jsonl'),'',{mode:0o600});
  const script=[
    "define('ARRAY_A','ARRAY_A');define('WP_PLUGIN_DIR','/never-a-real-fixture-plugin');function wp_get_environment_type(){return 'local';}function wp_unslash($x){return $x;}",
    "final class StubReadOnlyDB{public $options='wp_options';public $last_error='';public function prepare($s,...$a){if(strpos($s,'SELECT ')!==0)throw new RuntimeException('Unexpected query');return $s;}public function get_row($s,$m){return ['option_id'=>'1','option_name'=>'synthetic','option_value'=>'PRIVATE_RAW_OPTION','autoload'=>'off'];}}",
    "require $argv[1];$wpdb=new StubReadOnlyDB;putenv('MRN_DISPOSABLE_API_FIXTURE=1');",
    "$nonce=str_repeat('a',32);$ref='11111111-2222-4333-8444-555555555555';$wire=base64_encode(str_repeat('s',256));$packet=['protocol_version'=>2,'request_ref'=>$ref,'slug'=>'mrn_content_ops','type'=>'R','code'=>'PRIVATE_CODE_NEVER_LOG'];",
    "$_POST=['function'=>'code_snippet','action'=>'run_snippet_v2','mainwpsignature'=>$wire,'nonce'=>$nonce,'request'=>json_encode($packet)];",
    "MRN_Seopress_Operational_Observer::added('mainwp_child_request_id_'.hash('sha256',str_repeat('s',256)),time());",
    "$data=['nonce'=>$nonce];$site=(object)['id'=>42,'url'=>'https://child.fixture.example.invalid'];$params=['request'=>json_encode($packet)];",
    "$returned=MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);if($returned!==$data)throw new RuntimeException('Original packet changed');",
    "MRN_Seopress_Operational_Observer::returned($site,['success'=>false,'request_ref'=>$ref,'error_code'=>'invalid_request','warning_codes'=>[]],'code_snippet',$params,[]);",
    "$data['nonce']=str_repeat('b',32);$packet['request_ref']='11111111-2222-4333-8444-666666666666';$params['request']=json_encode($packet);MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);try{MRN_Seopress_Operational_Observer::returned($site,(object)['secret'=>'PRIVATE_UNEXPECTED_RESPONSE'],'code_snippet',$params,[]);throw new RuntimeException('Expected refusal');}catch(RuntimeException $e){if($e->getMessage()!=='SEOPRESS_OBSERVER_NATIVE_RETURN')throw $e;}",
    "$data['nonce']=str_repeat('c',32);$packet['request_ref']='11111111-2222-4333-8444-777777777777';$params['request']=json_encode($packet);MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);$data['nonce']=str_repeat('d',32);try{MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);throw new RuntimeException('Expected duplicate');}catch(RuntimeException $e){if($e->getMessage()!=='SEOPRESS_OBSERVER_DUPLICATE_REQUEST')throw $e;}",
    "echo json_encode(MRN_Seopress_Operational_Observer::snapshot());"
  ].join('');
  try{
    const result=spawnSync('php',['-r',script,copy],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
    const output=JSON.parse(result.stdout);assert.equal(output.child[0].kind,'added','A matching-looking prefix without genuine verified Core stack is never accepted');
    assert.equal(output.dashboard[0].nonceSha256,digest('a'.repeat(32)));assert.equal(output.dashboard[0].transportSuccess,false);
    assert.equal(output.dashboard[0].siteId,42);assert.equal(output.dashboard[0].responseShape,'snippet-v2-read-error');assert.equal(Object.hasOwn(output.dashboard[0],'status'),false);
    assert.equal(output.child[0].nativeAction,'code_snippet');assert.equal(output.child[0].verifiedNativeLegacyFrame,false);
    assert.equal(output.dashboard[1].stage,'return-shape');assert.equal(output.dashboard[1].responseType,'object');assert.equal(output.dashboard[1].pendingFound,true);
    assert.equal(output.dashboard[2].stage,'sender-duplicate');assert.equal(output.dashboard[2].nonceSha256,digest('d'.repeat(32)));
    assert.ok(!/PRIVATE_RAW_OPTION|PRIVATE_CODE_NEVER_LOG|PRIVATE_UNEXPECTED_RESPONSE|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|c3Nzc3Nzc3Nz/.test(result.stdout));
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('actual Dashboard bootstrap registers exact lowercase fixture schema and rejects the branding case variant',()=>{
  const path=fileURLToPath(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url));
  const code="define('ABSPATH','/fixture/');define('DB_NAME',$argv[2]);putenv('MRN_DISPOSABLE_API_FIXTURE='.$argv[3]);$hooks=[];function add_filter($n,$f,$p,$a){global $hooks;$hooks[]=[$n,$f,$p===PHP_INT_MAX?'max':($p===PHP_INT_MAX-1?'max-minus-1':'invalid'),$a];}function add_action($n,$f,$p,$a){add_filter($n,$f,$p,$a);}require $argv[1];echo json_encode($hooks);";
  const invoke=(name,enabled='1')=>{const result=spawnSync('php',['-r',code,path,name,enabled],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);};
  const hooks=invoke('wordpress');assert.deepEqual(hooks,[
    ['mainwp_get_post_data_authed',['MRN_Seopress_Operational_Observer','sender'],'max-minus-1',5],
    ['mainwp_fetch_url_authed',['MRN_Seopress_Operational_Observer','returned'],'max',5]
  ]);
  for(const name of ['WordPress','wordpress_child','other'])assert.deepEqual(invoke(name),[]);
  assert.deepEqual(invoke('wordpress','0'),[]);
  const source=readFileSync(path,'utf8');assert.ok(source.includes("DB_NAME === 'wordpress'"));assert.ok(!source.includes("DB_NAME === 'WordPress'"));
});

function stackReplay(base){
  const after=withReplay(base),record=after.operationalJournal.child.at(-1);
  delete record.requestRefSha256;record.function='extra_execution';record.nativeContract='stack-runtime-report';
  record.requestBindingSha256=digest('extra_execution:mrn_stack_report_action=report:optimize=1');
  after.operationalJournal.dashboard[after.operationalJournal.dashboard.length-1]={kind:'native-return',function:'extra_execution',siteId:42,
    nonceSha256:record.nonceSha256,nativeContract:record.nativeContract,requestBindingSha256:record.requestBindingSha256,
    callerSourceSha256:'88a533875478feef3601988ef03c033fb92e9c123cbccc3ae855ca3cb870ba75',
    responseShape:'stack-report-empty',outputMetadataPresent:true};
  return after;
}
function snippetReadError(base,errorCode='invalid_request'){
  const after=withReplay(base),record=after.operationalJournal.dashboard.at(-1);
  delete record.status;record.transportSuccess=false;record.responseShape='snippet-v2-read-error';
  record.errorCode=errorCode;record.warningCodes=[];record.outputMetadataPresent=true;return after;
}
test('only the exact native Stack report gets nonce-bound accounting without an invented status or ref',()=>{
  const before=operationalFrame(),after=stackReplay(before),copy=structuredClone(after);
  const proof=qualifySeopressOperationalChanges(before,after,42);
  assert.equal(proof.result,'PASS');assert.deepEqual(after,copy);
  assert.equal(Object.hasOwn(proof.matchedNativeReturns[0],'status'),false);
  assert.equal(Object.hasOwn(proof.authenticatedReplayRows[0],'requestRefSha256'),false);
  for(const mutate of [
    x=>{x.operationalJournal.child[0].requestRefSha256=hash;},
    x=>{x.operationalJournal.child[0].nativeContract='different';},
    x=>{x.operationalJournal.child[0].requestBindingSha256=hash;},
    x=>{x.operationalJournal.child[0].function='stats';},
    x=>{x.operationalJournal.dashboard[0].callerSourceSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].requestBindingSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].nativeContract='different';},
    x=>{x.operationalJournal.dashboard[0].responseShape='stack-report-success';},
    x=>{x.operationalJournal.dashboard[0].status='succeeded';},
    x=>{x.operationalJournal.dashboard[0].transportSuccess=true;},
    x=>{x.operationalJournal.dashboard[0].requestRefSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].outputMetadataPresent=1;},
    x=>{x.operationalJournal.dashboard[0].nonceSha256=hash;},
    x=>{x.operationalJournal.dashboard[0].siteId=43;}
  ]){const changed=structuredClone(after);mutate(changed);assert.throws(()=>qualifySeopressOperationalChanges(before,changed,42));}
});
test('real statusless snippet read errors are bound and never become fabricated execution success',()=>{
  const before=operationalFrame();
  for(const code of ['invalid_request','execution_failed']){
    const after=snippetReadError(before,code),proof=qualifySeopressOperationalChanges(before,after,42);
    assert.equal(proof.result,'PASS');assert.equal(proof.matchedNativeReturns[0].transportSuccess,false);
    assert.equal(Object.hasOwn(proof.matchedNativeReturns[0],'status'),false);
    for(const mutate of [
      x=>{x.operationalJournal.dashboard[0].status='failed';},
      x=>{x.operationalJournal.dashboard[0].transportSuccess=true;},
      x=>{x.operationalJournal.dashboard[0].errorCode='lock_busy';},
      x=>{x.operationalJournal.dashboard[0].warningCodes=['lock_release_failed'];},
      x=>{x.operationalJournal.dashboard[0].requestRefSha256=hash;},
      x=>{x.operationalJournal.dashboard[0].outputMetadataPresent='true';},
      x=>{x.operationalJournal.dashboard[0].function='extra_execution';}
    ]){const changed=structuredClone(after);mutate(changed);assert.throws(()=>qualifySeopressOperationalChanges(before,changed,42));}
  }
  const fake=withReplay(before);fake.operationalJournal.dashboard[0].transportSuccess=false;
  assert.throws(()=>qualifySeopressOperationalChanges(before,fake,42));
});
test('actual PHP helpers enforce the pinned closed Stack params and upstream read-only error union',()=>{
  const path=fileURLToPath(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url));
  const invoke=(method,value)=>{
    assert.ok(['stack_params','empty_stack_response','snippet_read_error'].includes(method));
    const php="require $argv[1];$v=json_decode(stream_get_contents(STDIN),true);echo json_encode(call_user_func(['MRN_Seopress_Operational_Observer',$argv[2]],$v));";
    const result=spawnSync('php',['-r',php,path,method],{encoding:'utf8',input:JSON.stringify(value)});
    assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  for(const optimize of [1,'1'])assert.equal(invoke('stack_params',{mrn_stack_report_action:'report',optimize}),true);
  for(const value of [null,{}, {mrn_stack_report_action:'report'}, {mrn_stack_report_action:'write',optimize:1},
    {mrn_stack_report_action:'report',optimize:true},{mrn_stack_report_action:'report',optimize:0},
    {mrn_stack_report_action:'report',optimize:1,extra:'unknown'}])assert.equal(invoke('stack_params',value),false);
  for(const value of [[],{fetch_url_output:{}}])assert.equal(invoke('empty_stack_response',value),true);
  for(const value of [null,'', {success:true,report:{}},{fetch_url_output:'not-array'}, {fetch_url_output:{},unknown:true}])
    assert.equal(invoke('empty_stack_response',value),false);
  const ref='11111111-2222-4333-8444-555555555555';
  for(const error_code of ['invalid_request','execution_failed']){
    const value={success:false,request_ref:ref,error_code,warning_codes:[]};
    assert.equal(invoke('snippet_read_error',value),true);
    assert.equal(invoke('snippet_read_error',{...value,fetch_url_output:{}}),true);
    for(const change of [{status:'failed'},{success:true},{success:0},{request_ref:null},{error_code:'lock_busy'},
      {error_code:'storage_failed'},{warning_codes:['lock_release_failed']},{fetch_url_output:'not-array'},{unknown:'withheld'}])
      assert.equal(invoke('snippet_read_error',{...value,...change}),false);
  }
});

test('actual PHP completion rejects cross-ID same-URL responses before every accepted union',()=>{
 const directory=mkdtempSync(join(tmpdir(),'mrn-observer-site-binding-'));chmodSync(directory,0o700);
 const source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8'),copy=join(directory,'observer.php');
 writeFileSync(copy,source.replace("'/fixture-control/seopress-operations'",JSON.stringify(directory)),{mode:0o600});
 for(const role of ['child','dashboard'])writeFileSync(join(directory,role+'.jsonl'),'',{mode:0o600});
 const php="function wp_get_environment_type(){return 'local';}require $argv[1];putenv('MRN_DISPOSABLE_API_FIXTURE=1');$site=(object)['id'=>42,'url'=>'https://child.fixture.example.invalid'];$bad=(object)['id'=>43,'url'=>$site->url];$ref='11111111-2222-4333-8444-555555555555';$params=['request'=>json_encode(['request_ref'=>$ref])];$n=0;foreach([['success'=>true,'status'=>'succeeded','request_ref'=>$ref],['success'=>false,'error_code'=>'invalid_request','request_ref'=>$ref,'warning_codes'=>[]]]as$info){$data=['nonce'=>str_repeat(dechex(++$n),32)];MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);try{MRN_Seopress_Operational_Observer::returned($bad,$info,'code_snippet',$params,[]);throw new RuntimeException('Cross-site accepted');}catch(RuntimeException $e){if($e->getMessage()!=='SEOPRESS_OBSERVER_NATIVE_RETURN')throw $e;}$data=['nonce'=>str_repeat(dechex(++$n),32)];MRN_Seopress_Operational_Observer::sender($data,$site,'code_snippet',$params,false);MRN_Seopress_Operational_Observer::returned($site,$info,'code_snippet',$params,[]);}echo json_encode(MRN_Seopress_Operational_Observer::snapshot());";
 try{const result=spawnSync('php',['-r',php,copy],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
  const rows=JSON.parse(result.stdout).dashboard;assert.deepEqual(rows.map(x=>x.kind),['observer-refused','native-return','observer-refused','native-return']);
  assert.ok(rows.filter(x=>x.kind==='native-return').every(x=>x.siteId===42));assert.equal(rows[3].responseShape,'snippet-v2-read-error');
 }finally{rmSync(directory,{recursive:true,force:true});}
});


test('unknown native sender diagnostics retain only fixed caller metadata and never authorize or change requests',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-native-unknown-'));chmodSync(directory,0o700);
  const source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8');
  const copy=join(directory,'observer.php');writeFileSync(copy,source.replace("'/fixture-control/seopress-operations'",JSON.stringify(directory)),{mode:0o600});
  const script=String.raw`define('WP_PLUGIN_DIR','/not-a-verified-plugin');
function wp_get_environment_type(){return 'local';}
putenv('MRN_DISPOSABLE_API_FIXTURE=1');define('DOING_CRON',$argv[2]==='cron');define('WP_CLI',$argv[2]==='cli');
require $argv[1];
eval('namespace MainWP\\Dashboard;final class MainWP_Sync{public static function sync_site($cb){return $cb();}}');
$site=(object)['id'=>42,'url'=>'https://child.fixture.example.invalid'];
$data=['function'=>'stats','nonce'=>str_repeat('a',32),'secret'=>'PRIVATE_REQUEST_DATA'];
$original=$data;$params=['private'=>'PRIVATE_PARAMS'];
$returned=\MainWP\Dashboard\MainWP_Sync::sync_site(function()use($data,$site,$params){return MRN_Seopress_Operational_Observer::sender($data,$site,'stats',$params,false);});
if($returned!==$original||$data!==$original)throw new RuntimeException('Native request changed');
$data=['function'=>'PRIVATE_UNKNOWN_ACTION','nonce'=>'PRIVATE_NONCE','secret'=>'PRIVATE_REQUEST_DATA'];
if(MRN_Seopress_Operational_Observer::sender($data,$site,'PRIVATE_UNKNOWN_ACTION',$params,false)!==$data)throw new RuntimeException('Unknown request changed');
$foreign=(object)['id'=>43,'url'=>'https://other.example.invalid'];
if(MRN_Seopress_Operational_Observer::sender($data,$foreign,'stats',$params,false)!==$data)throw new RuntimeException('Foreign request changed');
echo json_encode(MRN_Seopress_Operational_Observer::snapshot());`;
  try{
    for(const mode of ['web','cron','cli']){
      for(const name of ['child','dashboard'])writeFileSync(join(directory,name+'.jsonl'),'',{mode:0o600});
      const result=spawnSync('php',['-r',script,copy,mode],{encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout);assert.deepEqual(output.child,[]);
      assert.equal(output.dashboard.length,2);const [stats,unknown]=output.dashboard;
      assert.deepEqual(Object.keys(stats).sort(),['callers','dataFunctionMatches','doingCron','kind','nativeAction','nativeActionSha256','nonceSha256','siteId','verifySignatureRequested','wpCli']);
      assert.equal(stats.kind,'native-unadmitted-sender');assert.equal(stats.nativeAction,'stats');
      assert.equal(stats.nativeActionSha256,digest('stats'));assert.equal(stats.nonceSha256,digest('a'.repeat(32)));
      assert.equal(stats.siteId,42);assert.equal(stats.verifySignatureRequested,false);assert.equal(stats.dataFunctionMatches,true);
      assert.equal(stats.doingCron,mode==='cron');assert.equal(stats.wpCli,mode==='cli');
      assert.deepEqual(stats.callers,[{caller:'sync-site',sourceSha256:null,sourceVerified:false}],'A same-named synthetic method is never source-verified');
      assert.equal(unknown.nativeAction,'withheld');assert.equal(unknown.nativeActionSha256,digest('PRIVATE_UNKNOWN_ACTION'));
      assert.equal(unknown.nonceSha256,null);assert.deepEqual(unknown.callers,[]);
      assert.ok(!/PRIVATE_|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|MainWP_Sync|not-a-verified-plugin/.test(result.stdout));
      assert.ok(!Object.hasOwn(stats,'status')&&!Object.hasOwn(stats,'transportSuccess'),'Sender observation never fabricates completion or authentication');
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});


function snapshotCustodyUnit(size=37) {
  const operation='11111111-2222-4333-8444-555555555555',sha=digest('synthetic-private-snapshot');
  const uid=process.getuid(),gid=process.getgid();
  const before={dev:1,ino:2,mode:0o100600,nlink:1,uid,gid,size,mtime:1700000000};
  const value={result:'PASS',operation_sha256:digest(operation),snapshot_sha256:sha,snapshot_bytes:size,
    actor_uid:0,actor_gid:0,parent:{mode:0o40700,uid:0,gid:0},before,after:{...before,uid:0,gid:0},ownership_only_changed:true};
  return {operation,sha,uid,gid,size,value};
}
test('private preimage custody accepts only the exact operation bytes and closed root-owned identity proof',()=>{
  const f=snapshotCustodyUnit(),original=structuredClone(f.value);
  const proof=seopressSnapshotCustodyReceipt(f.value,f.operation,f.sha,f.size,f.uid,f.gid);
  assert.equal(proof.scope,'owned-operation-preimage-custody-only');assert.equal(proof.fileIdentityAndBytesPreserved,true);
  assert.deepEqual(f.value,original);assert.ok(!JSON.stringify(proof).includes(f.operation));
  for(const mutate of[
    x=>{x.operation_sha256='b'.repeat(64);},x=>{x.snapshot_sha256='b'.repeat(64);},x=>{x.snapshot_bytes++;},
    x=>{x.parent.mode=0o40755;},x=>{x.parent.uid=33;},x=>{x.actor_uid=33;},x=>{x.actor_gid=33;},
    x=>{x.before.uid=f.uid+99;},x=>{x.before.gid=f.gid+99;},x=>{x.after.uid=33;},x=>{x.after.gid=33;},
    x=>{x.before.mode=0o100644;},x=>{x.after.nlink=2;},x=>{x.after.ino++;},x=>{x.after.dev++;},x=>{x.after.mtime++;},
    x=>{x.after.size++;},x=>{x.before.size=-1;},x=>{x.ownership_only_changed=false;},x=>{x.raw_snapshot='SYNTHETIC_PRIVATE_BODY';},
  ]){const changed=structuredClone(f.value);mutate(changed);assert.throws(()=>seopressSnapshotCustodyReceipt(changed,f.operation,f.sha,f.size,f.uid,f.gid));}
  for(const args of[
    ['wrong',f.sha,f.size,f.uid,f.gid],[f.operation,'wrong',f.size,f.uid,f.gid],
    [f.operation,f.sha,0,f.uid,f.gid],[f.operation,f.sha,1048577,f.uid,f.gid],
    [f.operation,f.sha,f.size,-1,f.gid],[f.operation,f.sha,f.size,true,f.gid],
  ])assert.throws(()=>seopressSnapshotCustodyPhp(...args));
});

test('generated private custody filesystem checks preserve0600 and bytes and refuse links modes hash size or actor changes',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-preimage-custody-'));chmodSync(directory,0o700);
  const owned=join(directory,'private');mkdirSync(owned,{mode:0o700});chmodSync(owned,0o700);
  const f=snapshotCustodyUnit(),data=Buffer.from('SYNTHETIC_PRIVATE_é漢🙂'),sha=digest(data);
  const path=join(owned,'seopress-preimage-'+f.operation+'.json');writeFileSync(path,data,{mode:0o600});chmodSync(path,0o600);
  const source=seopressSnapshotCustodyPhp(f.operation,sha,data.length,f.uid,f.gid);
  assert.match(source,/lchown\(/);assert.match(source,/lchgrp\(/);assert.doesNotMatch(source,/(?<!l)chown\(|chmod\(|mkdir\(/);
  // Only the private test path/root identity is remapped. These checks prove
  // guards/idempotence; hosted1001->root0 remains an actual native gate.
  const program=source.replaceAll('/fixture-private',owned).replace('$root_uid=0;$root_gid=0;','$root_uid='+f.uid+';$root_gid='+f.gid+';');
  const run=(code=program,marker='1')=>spawnSync('php',['-r',code],{env:{...process.env,MRN_DISPOSABLE_API_FIXTURE:marker},encoding:'utf8',timeout:10000,maxBuffer:65536});
  const refused=code=>{const result=run(code);assert.notEqual(result.status,0);assert.equal(result.stdout,'');assert.match(result.stderr,/SEOPRESS_PRIVATE_PREIMAGE_CUSTODY_REFUSED/);};
  try{
    const before=lstatSync(path),parent=lstatSync(owned),result=run();
    assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
    const value=JSON.parse(result.stdout);assert.equal(value.result,'PASS');assert.equal(value.snapshot_bytes,data.length);
    assert.equal(value.actor_uid,f.uid);assert.equal(value.actor_gid,f.gid);assert.equal(value.snapshot_sha256,sha);
    assert.doesNotMatch(result.stdout,/SYNTHETIC_PRIVATE|mrn-preimage-custody-/);
    assert.ok(readFileSync(path).equals(data));
    for(const key of['dev','ino','mode','nlink','uid','gid','size','mtimeMs'])assert.equal(lstatSync(path)[key],before[key]);
    for(const key of['dev','ino','mode','nlink','uid','gid'])assert.equal(lstatSync(owned)[key],parent[key]);
    assert.equal(run().status,0);
    for(const mode of[0o644,0o660,0o4600]){chmodSync(path,mode);refused(program);assert.equal(lstatSync(path).mode&0o7777,mode);}chmodSync(path,0o600);
    chmodSync(owned,0o755);refused(program);chmodSync(owned,0o700);
    assert.notEqual(run(program,'0').status,0);
    refused(program.replace('posix_geteuid()!==$root_uid','posix_geteuid()!=='+(f.uid+1)));
    refused(program.replace('posix_getegid()!==$root_gid','posix_getegid()!=='+(f.gid+1)));
    const hard=join(owned,'hard');linkSync(path,hard);refused(program);assert.equal(lstatSync(path).nlink,2);unlinkSync(hard);
    const target=join(owned,'target');writeFileSync(target,data,{mode:0o600});chmodSync(target,0o600);
    const targetBefore=lstatSync(target);unlinkSync(path);symlinkSync(target,path);refused(program);assert.deepEqual(lstatSync(target),targetBefore);unlinkSync(path);
    writeFileSync(path,Buffer.alloc(data.length,65),{mode:0o600});chmodSync(path,0o600);refused(program);assert.ok(readFileSync(path).equals(Buffer.alloc(data.length,65)));
    writeFileSync(path,data.subarray(1));refused(program);
    unlinkSync(path);mkdirSync(path,{mode:0o700});const sentinel=join(path,'unrelated');writeFileSync(sentinel,'SYNTHETIC_UNRELATED',{mode:0o600});
    const dirBefore=lstatSync(path);refused(program);assert.equal(readFileSync(sentinel,'utf8'),'SYNTHETIC_UNRELATED');
    for(const key of['dev','ino','mode','nlink','uid','gid'])assert.equal(lstatSync(path)[key],dirBefore[key]);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('private capture initializes the exact copied snapshot through explicit root php before returning and keeps UTF8 byte budget',()=>{
  const operation={id:'11111111-2222-4333-8444-555555555555',digest:'a'.repeat(64)},actor={subject:'google-oauth2|111111',googleSubject:'111111'};
  const site={site_id:42,site_url:'https://child.fixture.example.invalid'},baseline={target_id:5,unrelated_id:6};
  const binding=seopressRecoveryBinding(site,baseline,operation,actor);
  function exercise(body,{oversized=false,badCustody=false}={}){
    const directory=mkdtempSync(join(tmpdir(),'mrn-preimage-copy-'));chmodSync(directory,0o700);
    const wrapper=join(directory,'wp-fixture-cli'),container='mrn-api-1234-5678-cli';
    writeFileSync(wrapper,'#!/usr/bin/env bash\nset -euo pipefail\ndocker exec "'+container+'" wp --allow-root --path=/var/www/html "$@"\n',{mode:0o700});chmodSync(wrapper,0o700);
    const raw=Buffer.from(JSON.stringify({schema:1,binding,captured_at:1700000000,prefix:'wp_',table_names:[],data:{body},summary:{}}));
    const sha=digest(raw),events=[];
    const host=join(directory,'seopress-preimage-'+operation.id+'.json'),remote='/fixture-private/seopress-preimage-'+operation.id+'.json';
    const observer=createSeopressRecoveryObserver({site,baseline,privateDirectory:directory,runtimeCli:wrapper,tableCount:19,
      cli(code){
        assert.ok(!code.includes(body));
        if(code.includes('mrn_seopress_preimage')){events.push('capture');return raw.toString('utf8');}
        if(code.startsWith('if(file_exists(')){events.push('exclusive');assert.ok(code.includes(remote));return '';}
        if(code.includes('Private fixture snapshot cleanup refused')){events.push('cleanup');return '';}
        assert.fail('Unexpected WordPress boot or command in custody initialization');
      },
      privateExec(command,args,settings,stage){
        assert.equal(command,'docker');
        if(args[0]==='cp'){
          events.push('copy');assert.deepEqual(args,['cp',host,container+':'+remote]);
          assert.deepEqual(settings,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
          assert.ok(readFileSync(host).equals(raw));return '';
        }
        events.push('initialize');assert.deepEqual(args.slice(0,7),['exec','--user','0:0',container,'php','-r',args[6]]);
        assert.equal(args.length,7);assert.equal(stage,'seopress-private-preimage-custody');
        assert.deepEqual(settings,{encoding:'utf8',maxBuffer:16384,stdio:['ignore','pipe','pipe'],timeout:30000});
        assert.ok(args[6].includes(sha)&&args[6].includes(remote.split('/').at(-1)));assert.ok(!args[6].includes(body));
        const proof=snapshotCustodyUnit(raw.length).value;proof.operation_sha256=digest(operation.id);proof.snapshot_sha256=sha;
        if(badCustody)proof.after.uid=33;
        return JSON.stringify(proof);
      }});
    try{
      if(oversized){assert.ok(raw.length>1048576&&raw.toString('utf8').length<1048576);assert.throws(()=>observer.capture(operation,actor));assert.deepEqual(events,['capture']);}
      else if(badCustody){assert.throws(()=>observer.capture(operation,actor));assert.deepEqual(events,['capture','exclusive','copy','initialize']);}
      else{
        assert.ok(raw.length>raw.toString('utf8').length);
        assert.deepEqual(observer.capture(operation,actor),{snapshotSha256:sha});assert.deepEqual(events,['capture','exclusive','copy','initialize']);
        assert.equal(lstatSync(host).size,raw.length);observer.close();assert.equal(events.at(-1),'cleanup');assert.throws(()=>lstatSync(host));
      }
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
  exercise('SYNTHETIC_PRIVATE_é漢🙂');exercise('SYNTHETIC_PRIVATE_é漢🙂',{badCustody:true});
  exercise('é'.repeat(600000),{oversized:true});
});


test('private preimage initializer diagnostics expose only its exact stage class code and exit',()=>{
  const stage='seopress-private-preimage-custody',canary='SYNTHETIC_PRIVATE_PREIMAGE_BODY';
  const error={status:1,code:'ENOENT',stdout:canary,stderr:'PHP Fatal error: Uncaught RuntimeException: SEOPRESS_PRIVATE_PREIMAGE_CUSTODY_REFUSED in /private/'+canary+' on line 1'};
  const value=editorialFailure(error,stage);
  assert.deepEqual(value,{editorialStage:stage,exitCode:1,processCode:null,knownExceptionClass:'RuntimeException',privatePreimageCode:'SEOPRESS_PRIVATE_PREIMAGE_CUSTODY_REFUSED'});
  assert.ok(!JSON.stringify(value).includes(canary));
  const unknown=editorialFailure({...error,stderr:'PrivateException: '+canary,status:null},stage);
  assert.deepEqual(unknown,{editorialStage:stage,exitCode:null,processCode:null,knownExceptionClass:'withheld',privatePreimageCode:'withheld'});
  const wrongStage=editorialFailure(error,'seopress-private-preimage-custody-other');
  assert.equal(wrongStage.editorialStage,'private-command');assert.equal(wrongStage.privatePreimageCode,undefined);
  assert.equal(editorialFailure({...error,stderr:'SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED'},stage).privatePreimageCode,'withheld');
});


function profileDiagnosticFrame(change={}){
  return {schema:1,stage:'packet',flags:{sourceVerified:true,writerPreserved:true},sections:{},metadata:{},
    counts:{originalBytes:42,instrumentedBytes:84},hashes:{compilerSha256:hash},exceptionClass:null,...change};
}
test('instrumented profile log reader accepts only bounded closed metadata and is silent by default',()=>{
  assert.deepEqual(nativeSeopressProfileDiagnosticFrames('unrelated PRIVATE_LOG_CANARY\n'),[]);
  const frame=profileDiagnosticFrame(),raw='[fixed PHP prefix] MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify(frame)+'\n';
  assert.deepEqual(nativeSeopressProfileDiagnosticFrames(raw),[frame]);
  for(const stage of ['packet','parity-pre','parity-post','parity-extra','compat-after','compat-branch','keyword-actual','keyword-expected','keyword-extra']){
    const item=profileDiagnosticFrame({stage});assert.deepEqual(nativeSeopressProfileDiagnosticFrames('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify(item)),[item]);
  }
  const unknown=[
    profileDiagnosticFrame({stage:'PRIVATE_STAGE_CANARY'}),profileDiagnosticFrame({secret:'PRIVATE_CONTENT_CANARY'}),
    profileDiagnosticFrame({flags:{sourceVerified:'PRIVATE_CONTENT_CANARY'}}),
    profileDiagnosticFrame({flags:{PRIVATE_FLAG_CANARY:true}}),profileDiagnosticFrame({sections:{PRIVATE_SECTION_CANARY:true}}),
    profileDiagnosticFrame({metadata:{PRIVATE_META_CANARY:{presentMatch:true,valueHashMatches:true,typesMatch:true,countMatches:true}}}),
    profileDiagnosticFrame({metadata:{[hash]:{presentMatch:true,valueHashMatches:true,typesMatch:true,countMatches:true,secret:'PRIVATE_CONTENT_CANARY'}}}),
    profileDiagnosticFrame({metadata:{[hash]:{presentMatch:true,valueHashMatches:true,typesMatch:true,countMatches:'PRIVATE_CONTENT_CANARY'}}}),
    profileDiagnosticFrame({counts:{sourceLine:-1}}),profileDiagnosticFrame({counts:{sourceLine:60001}}),
    profileDiagnosticFrame({hashes:{compilerSha256:'PRIVATE_HASH_CANARY'}}),profileDiagnosticFrame({exceptionClass:'PRIVATE_CLASS_CANARY'}),
  ];
  for(const item of unknown)assert.throws(()=>nativeSeopressProfileDiagnosticFrames('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify(item)),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames(null),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames('x'.repeat(1048577)),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames('MRN_SEOPRESS_PROFILE_DIAGNOSTIC not-json'),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames(Array.from({length:33},()=>raw).join('')),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  const metadata=count=>Object.fromEntries(Array.from({length:count},(_,index)=>[digest('synthetic-metadata-'+index),
    {presentMatch:true,valueHashMatches:true,typesMatch:true,countMatches:true}]));
  const oversized=JSON.stringify(profileDiagnosticFrame({metadata:metadata(64)}));
  assert.ok(Buffer.byteLength(oversized)>8192);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+oversized),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  const bounded=JSON.stringify(profileDiagnosticFrame({metadata:metadata(24)})),copies=Math.floor(65536/Buffer.byteLength(bounded))+1;
  assert.ok(Buffer.byteLength(bounded)<=8192&&copies<=32);
  assert.throws(()=>nativeSeopressProfileDiagnosticFrames(Array.from({length:copies},()=>'MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+bounded+'\n').join('')),/SEOPRESS_PROFILE_DIAGNOSTIC_REFUSED/);
  const safe=JSON.stringify(nativeSeopressProfileDiagnosticFrames(raw));assert.doesNotMatch(safe,/PRIVATE_|fixed PHP prefix/);
});
function profileDiagnosticPhp(program,{marker='1',environment='local'}={}){
  const path=fileURLToPath(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url));
  const setup="function wp_get_environment_type(){return getenv('MRN_SYNTHETIC_ENVIRONMENT');}function need($v){if(!$v)throw new RuntimeException('SYNTHETIC_DIAGNOSTIC_ASSERTION_FAILED');}require $argv[1];";
  const run=spawnSync('php',['-d','display_errors=0','-d','log_errors=1','-r',setup+program,path],{
    encoding:'utf8',timeout:10000,maxBuffer:1048576,env:{...process.env,MRN_DISPOSABLE_API_FIXTURE:marker,MRN_SYNTHETIC_ENVIRONMENT:environment}});
  assert.equal(run.status,0,run.stderr);
  assert.doesNotMatch(run.stderr,/PRIVATE_[A-Z_]+_CANARY/);
  return {value:JSON.parse(run.stdout),frames:nativeSeopressProfileDiagnosticFrames(run.stderr),stderr:run.stderr};
}
test('real measure and compat-after wrappers preserve one invocation, exact return identity and original throwables',()=>{
  const program=String.raw`
$n=0;$returned=['success'=>false,'manifest'=>[],'secret'=>'PRIVATE_RETURN_CANARY'];$post=(object)['ID'=>5];$options=['secret'=>'PRIVATE_OPTION_CANARY'];
$measure=static function($p,$o)use(&$n,$post,$options,$returned){++$n;need($p===$post&&$o===$options);return $returned;};
$wrapped=MRN_Seopress_Operational_Observer::diagnostic_measure($measure,[]);
need($wrapped($post,$options)===$returned&&$n===1);need($wrapped($post,$options)===$returned&&$n===2);need($wrapped($post,$options)===$returned&&$n===3);
$afterCount=0;$locked=(object)['secret'=>'PRIVATE_LOCKED_CANARY'];$after=MRN_Seopress_Operational_Observer::diagnostic_after(static function($v)use(&$afterCount,$locked,$returned){++$afterCount;need($v===$locked);return $returned;});
need($after($locked)===$returned&&$afterCount===1);
$falseCount=0;$false=MRN_Seopress_Operational_Observer::diagnostic_after(static function($v)use(&$falseCount){++$falseCount;return false;});need($false($locked)===false&&$falseCount===1);
$original=new RuntimeException('PRIVATE_EXCEPTION_CANARY');$throws=0;
foreach(['measure','after']as$kind){
 $fn=static function(...$args)use(&$throws,$original){++$throws;throw $original;};
 $decorated=$kind==='measure'?MRN_Seopress_Operational_Observer::diagnostic_measure($fn,[]):MRN_Seopress_Operational_Observer::diagnostic_after($fn);
 try{$decorated($post,$options);need(false);}catch(Throwable$e){need($e===$original);}
}
need($throws===2);
echo json_encode(['measureCalls'=>$n,'afterCalls'=>$afterCount,'falseCalls'=>$falseCount,'throwCalls'=>$throws,'returnIdentity'=>true,'errorIdentity'=>true]);
`;
  const result=profileDiagnosticPhp(program);assert.deepEqual(result.value,{measureCalls:3,afterCalls:1,falseCalls:1,throwCalls:2,returnIdentity:true,errorIdentity:true});
  assert.deepEqual(result.frames.map(x=>x.stage),['parity-pre','parity-post','parity-extra','compat-after','compat-after','parity-pre','compat-after']);
  assert.equal(result.frames.filter(x=>x.flags.threw).length,2);
  assert.equal(result.frames.filter(x=>x.stage==='compat-after'&&x.flags.returnedFalse===true).length,1);
  const silent=profileDiagnosticPhp(program,{marker:'0'});assert.deepEqual(silent.value,result.value);assert.deepEqual(silent.frames,[]);assert.equal(silent.stderr,'');
});
test('parity instrumentation hashes secret metadata and malformed observations cannot change original measure returns',()=>{
  const program=String.raw`
$manifest=['schema'=>1,'render_options'=>[['key'=>'seopress_toggle','value'=>'PRIVATE_OPTION_CANARY']], 'target_meta'=>[['key'=>'PRIVATE_META_CANARY','values'=>[['type'=>'string','value'=>'PRIVATE_CONTENT_CANARY']]]]];
$expected=['parity_sha256'=>str_repeat('a',64),'sections'=>[],'metadata'=>[hash('sha256',json_encode('PRIVATE_META_CANARY'))=>['sha256'=>str_repeat('b',64),'types'=>['string']]]];
$v=['success'=>true,'sha256'=>str_repeat('a',64),'manifest'=>$manifest];$n=0;
$f=MRN_Seopress_Operational_Observer::diagnostic_measure(static function()use(&$n,$v){++$n;return $v;},$expected);need($f(null,[])===$v&&$n===1);
$bad=['success'=>true,'manifest'=>['render_options'=>'PRIVATE_MALFORMED_CANARY','target_meta'=>[null,'PRIVATE_MALFORMED_CANARY']]];
$g=MRN_Seopress_Operational_Observer::diagnostic_measure(static function()use(&$n,$bad){++$n;return $bad;},$expected);need($g(null,[])===$bad&&$n===2);
$object=(object)['secret'=>'PRIVATE_OBJECT_CANARY'];$h=MRN_Seopress_Operational_Observer::diagnostic_measure(static function()use(&$n,$object){++$n;return$object;},$expected);need($h(null,[])===$object&&$n===3);
echo json_encode(['calls'=>$n,'unchangedReturns'=>true]);
`;
  const result=profileDiagnosticPhp(program);assert.deepEqual(result.value,{calls:3,unchangedReturns:true});
  assert.ok(result.frames.some(x=>x.stage==='parity-pre'&&x.flags.measuredHashMatches===true));
  for(const frame of result.frames)for(const key of Object.keys(frame.metadata))assert.match(key,/^[a-f0-9]{64}$/);
});
test('keyword wrapper observes each actual invocation once and emits only count/hash metadata',()=>{
  const program=String.raw`
$n=0;$rows=[['secret'=>'PRIVATE_ROW_CANARY']];$value=['PRIVATE_KEYWORD_CANARY'=>['PRIVATE_VALUE_CANARY']];
$wrapped=MRN_Seopress_Operational_Observer::diagnostic_keyword_map(static function($r)use(&$n,$rows,$value){++$n;need($r===$rows);return$value;});
need($wrapped($rows)===$value&&$n===1);need($wrapped($rows)===$value&&$n===2);need($wrapped($rows)===$value&&$n===3);
$original=new RuntimeException('PRIVATE_MAP_EXCEPTION_CANARY');$failed=MRN_Seopress_Operational_Observer::diagnostic_keyword_map(static function()use(&$n,$original){++$n;throw$original;});
try{$failed($rows);need(false);}catch(Throwable$e){need($e===$original);}need($n===4);
echo json_encode(['calls'=>$n,'unchangedReturns'=>true,'errorIdentity'=>true]);`;
  const result=profileDiagnosticPhp(program);assert.deepEqual(result.value,{calls:4,unchangedReturns:true,errorIdentity:true});
  assert.deepEqual(result.frames.map(x=>x.stage),['keyword-actual','keyword-expected','keyword-extra']);
  assert.ok(result.frames.every(x=>x.counts.mapRows===1&&x.flags.mapValid===true&&/^[a-f0-9]{64}$/.test(x.hashes.mapSha256)));
});


test('PHP diagnostic emitter rejects content-bearing or unknown fields before logging and retains strict frame budgets',()=>{
  const program=String.raw`
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',['sourceVerified'=>true]);
MRN_Seopress_Operational_Observer::diagnostic_emit('PRIVATE_STAGE_CANARY');
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',['sourceVerified'=>'PRIVATE_CONTENT_CANARY']);
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',['PRIVATE_FLAG_CANARY'=>true]);
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',[],['PRIVATE_SECTION_CANARY'=>true]);
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',[],[],['PRIVATE_META_CANARY'=>['secret'=>'PRIVATE_CONTENT_CANARY']]);
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',[],[],[],['sourceLine'=>60001]);
MRN_Seopress_Operational_Observer::diagnostic_emit('packet',[],[],[],[],['helperSha256'=>'PRIVATE_HASH_CANARY']);
MRN_Seopress_Operational_Observer::diagnostic_emit('compat-branch',[],[],[],['sourceLine'=>42],[],'PRIVATE_CLASS_CANARY');
echo json_encode(['rawInputWithheld'=>true]);
`;
  const result=profileDiagnosticPhp(program);assert.deepEqual(result.value,{rawInputWithheld:true});
  assert.equal(result.frames.length,2);assert.equal(result.frames[0].stage,'packet');
  assert.equal(result.frames[1].exceptionClass,'withheld');assert.equal(result.frames[1].counts.sourceLine,42);
  const capped=profileDiagnosticPhp("for($i=0;$i<40;++$i)MRN_Seopress_Operational_Observer::diagnostic_emit('packet');echo json_encode(['calls'=>40]);");
  assert.equal(capped.frames.length,32);assert.equal(capped.value.calls,40);
  const quiet=profileDiagnosticPhp(program,{environment:'production'});assert.equal(quiet.stderr,'');assert.deepEqual(quiet.frames,[]);
});


test('factory instrumentation invokes the original once and changes only the returned after callable',()=>{
  const program=String.raw`
$n=0;$afterN=0;$locked=(object)['secret'=>'PRIVATE_LOCKED_CANARY'];$token=(object)['secret'=>'PRIVATE_FACTORY_CANARY'];
$before=static function()use($token){return$token;};$after=static function($v)use(&$afterN,$locked,$token){++$afterN;need($v===$locked);return$token;};
$factory=static function(...$args)use(&$n,$token,$before,$after){++$n;need($args===[$token,17]);return['before'=>$before,'after'=>$after,'other'=>$token];};
$wrapped=MRN_Seopress_Operational_Observer::diagnostic_factory($factory);$value=$wrapped($token,17);
need($n===1&&$afterN===0&&$value['before']===$before&&$value['other']===$token);
need($value['after']($locked)===$token&&$afterN===1);
$obj=MRN_Seopress_Operational_Observer::diagnostic_factory(static function()use(&$n,$token){++$n;return$token;});need($obj()===$token&&$n===2);
$original=new RuntimeException('PRIVATE_FACTORY_EXCEPTION_CANARY');$fail=MRN_Seopress_Operational_Observer::diagnostic_factory(static function()use(&$n,$original){++$n;throw$original;});
try{$fail();need(false);}catch(Throwable$e){need($e===$original);}need($n===3);
echo json_encode(['factoryCalls'=>$n,'afterCalls'=>$afterN,'unchangedOtherIdentity'=>true,'errorIdentity'=>true]);
`;
  const result=profileDiagnosticPhp(program);assert.deepEqual(result.value,{factoryCalls:3,afterCalls:1,unchangedOtherIdentity:true,errorIdentity:true});
  assert.deepEqual(result.frames.map(x=>x.stage),['compat-after']);
});
const diagnosticHelperSource=process.env.MRN_SEOPRESS_DIAGNOSTIC_HELPER_SOURCE;
test('pinned helper decoration rejects source/seam drift and preserves synthetic surrounding writer bytes',
  {skip:!diagnosticHelperSource},()=>{
    assert.equal(digest(readFileSync(diagnosticHelperSource)),'f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872');
    const program=String.raw`
$helper=file_get_contents(getenv('MRN_SEOPRESS_DIAGNOSTIC_HELPER_SOURCE'));
$ref=new ReflectionMethod('MRN_Seopress_Operational_Observer','diagnostic_compact');$ref->setAccessible(true);
$compact=$ref->invoke(null,$helper);$old='$mrn_content_compat_factory=(static function(){'.substr($compact,5).'})();';
$prefix='$writer=static function($post){return $post;};';$suffix='$untouched=17;';$code=$prefix.$old.$suffix;
$keys=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies'];
foreach(['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front','seopress_toggle']as$key)$keys[]='render_options:'.$key;
$expected=['schema'=>1,'site_id'=>1,'site_url'=>'https://child.fixture.example.invalid','target_id'=>5,'parity_sha256'=>str_repeat('a',64),'sections'=>array_fill_keys($keys,str_repeat('b',64)),'metadata'=>[]];
$out=MRN_Seopress_Operational_Observer::diagnostic_packet($code,$code,$helper,$expected);
need(str_starts_with($out,$prefix)&&str_ends_with($out,$suffix));need(substr_count($out,$prefix)===1&&substr_count($out,$suffix)===1);
token_get_all('<?php '.$out,TOKEN_PARSE);
preg_match_all('/diagnostic_branch\(([0-9]+),/',$out,$markers);$actual=array_map('intval',$markers[1]);$wanted=[];
foreach(explode("\n",$helper)as$i=>$line)if(strpos($line,'return false;')!==false)$wanted[]=$i+1;
need($actual===$wanted&&count($actual)>=3);
$cases=[[$code.' ',$code,$helper,$expected],[$code.$old,$code.$old,$helper,$expected],[$prefix.$suffix,$prefix.$suffix,$helper,$expected],[$code,$code,$helper.' ',$expected],[$code,$code,$helper,array_merge($expected,['target_id'=>6])],[$code,$code,$helper,array_merge($expected,['site_id'=>2])],[$code,$code,$helper,array_merge($expected,['private'=>'PRIVATE_EXPECTED_CANARY'])],[$code,$code,$helper,array_merge($expected,['metadata'=>[str_repeat('a',64)=>['sha256'=>str_repeat('b',64),'types'=>['string'],'private'=>'PRIVATE_EXPECTED_CANARY']]])]];
$refused=0;foreach($cases as$args){try{MRN_Seopress_Operational_Observer::diagnostic_packet(...$args);need(false);}catch(RuntimeException$e){need($e->getMessage()==='SEOPRESS_PROFILE_DIAGNOSTIC_SOURCE');++$refused;}}
need(preg_match('/try\{MRN_Seopress_Operational_Observer::diagnostic_branch\(291,.*?return false;/s',$out,$branch)===1);
$after=['proof'=>['schema_sha256'=>'a','state_sha256'=>'b'],'other'=>[]];$locked=$after;$jsonCalls=0;
$json=static function()use(&$jsonCalls){++$jsonCalls;throw new RuntimeException('PRIVATE_JSON_ARGUMENT_CANARY');};
eval('$branch_test=static function()use($after,$locked,$json){'.$branch[0].'};');
need($branch_test()===false&&$jsonCalls===1);
need(strlen($out)<=60000);echo json_encode(['syntheticPacketOnly'=>true,'nativeQualification'=>false,'writerBytesPreserved'=>true,'allFalseBranchLinesMarked'=>$actual,'refusals'=>$refused,'originalBytes'=>strlen($code),'instrumentedBytes'=>strlen($out)]);
`;
    const result=profileDiagnosticPhp(program);assert.equal(result.value.syntheticPacketOnly,true);
    assert.equal(result.value.nativeQualification,false);assert.equal(result.value.writerBytesPreserved,true);
    assert.equal(result.value.refusals,8);assert.ok(result.value.allFalseBranchLinesMarked.length>=3);
    assert.equal(result.frames.filter(x=>x.stage==='packet').length,1);
    const frame=result.frames.find(x=>x.stage==='packet');assert.equal(frame.flags.sourceVerified,true);assert.equal(frame.flags.writerPreserved,true);
    assert.ok(result.value.instrumentedBytes>result.value.originalBytes);
  });


function profileDiagnosticInput(){
  const directory=mkdtempSync(join(tmpdir(),'mrn-profile-diagnostic-'));chmodSync(directory,0o700);
  const runtimeCli=join(directory,'wp-fixture-cli'),container='mrn-api-1234-5678-cli';
  const wrapper='#!/usr/bin/env bash\nset -euo pipefail\ndocker exec "'+container+'" wp --allow-root --path=/var/www/html "$@"\n';
  writeFileSync(runtimeCli,wrapper,{mode:0o700});chmodSync(runtimeCli,0o700);
  const names=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',
    ...['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front','seopress_toggle'].map(x=>'render_options:'+x)];
  const calls=[],input={site:{site_id:1,site_url:'https://child.fixture.example.invalid'},postId:5,runtimeCli,privateDirectory:directory,
    parityMeasurement:{sha256:hash,sections:Object.fromEntries(names.map(name=>[name,hash])),metadata:{}},
    privateExec(...args){calls.push(args);return 'PASS';}};
  return {directory,runtimeCli,wrapper,calls,input};
}
test('diagnostic setup uses only exact owned CLI and hash-only projection with real private write refusal',()=>{
  const f=profileDiagnosticInput();
  try{
    const diagnostic=nativeSeopressProfileDiagnostic(f.input);
    assert.equal(diagnostic.mode,'INSTRUMENTED_DIAGNOSTIC_ONLY');assert.equal(diagnostic.fullAcceptance,false);
    assert.equal(f.calls.length,1);const [command,args,settings,stage]=f.calls[0];
    assert.equal(command,'docker');assert.deepEqual(args.slice(0,6),['exec','--user','www-data','mrn-api-1234-5678-wp','php','-r']);
    assert.equal(stage,'seopress-profile-diagnostic-setup');
    assert.deepEqual(settings,{encoding:'utf8',maxBuffer:16384,timeout:30000,stdio:['ignore','pipe','pipe']});
    const encoded=/base64_decode\('([A-Za-z0-9+/=]+)',true\)/.exec(args[6]);assert.ok(encoded);
    const expected=JSON.parse(Buffer.from(encoded[1],'base64').toString('utf8'));
    assert.deepEqual(Object.keys(expected).sort(),['metadata','parity_sha256','schema','sections','site_id','site_url','target_id']);
    assert.deepEqual(expected.sections,f.input.parityMeasurement.sections);assert.deepEqual(expected.metadata,{});
    const control=join(f.directory,'control'),observer=join(f.directory,'observer.php');
    mkdirSync(control,{mode:0o700});chmodSync(control,0o700);
    writeFileSync(observer,readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url)),{mode:0o600});
    const php=args[6].replaceAll('/fixture-control/seopress-operations',control).replaceAll('/tmp/mrn-seopress-operational.php',observer);
    const run=()=>spawnSync('php',['-d','display_errors=0','-r',php],{encoding:'utf8',timeout:10000,maxBuffer:65536,
      env:{...process.env,MRN_DISPOSABLE_API_FIXTURE:'1'}});
    const written=run();assert.equal(written.status,0,written.stderr);assert.equal(written.stdout,'PASS');
    const saved=join(control,'profile-expected.json'),before=lstatSync(saved),bytes=readFileSync(saved);
    assert.equal(before.mode&0o777,0o600);assert.equal(before.nlink,1);assert.equal(before.uid,process.getuid());
    assert.deepEqual(JSON.parse(bytes),expected);
    const refused=run();assert.notEqual(refused.status,0);assert.equal(refused.stdout,'');assert.deepEqual(readFileSync(saved),bytes);
    for(const key of ['ino','dev','uid','gid','mode','nlink','mtimeMs','size'])assert.equal(lstatSync(saved)[key],before[key]);
    for(const change of [
      x=>{x.site.site_id=2;},x=>{x.site.site_url='https://other.fixture.example.invalid';},x=>{x.postId=6;},
      x=>{x.runtimeCli+='-other';},
    ]){
      const value={...f.input,site:{...f.input.site}};change(value);const count=f.calls.length;
      assert.throws(()=>nativeSeopressProfileDiagnostic(value));assert.equal(f.calls.length,count);
    }
    chmodSync(f.runtimeCli,0o755);assert.throws(()=>nativeSeopressProfileDiagnostic(f.input));chmodSync(f.runtimeCli,0o700);
    assert.equal(f.calls.length,1);
  }finally{rmSync(f.directory,{recursive:true,force:true});}
});
test('diagnostic collector invokes only fixed local log reads and returns closed metadata without raw log content',()=>{
  const f=profileDiagnosticInput(),savedPath=process.env.PATH;
  try{
    const diagnostic=nativeSeopressProfileDiagnostic(f.input),bin=join(f.directory,'bin');mkdirSync(bin,{mode:0o700});
    const fake=join(bin,'docker'),mode=join(bin,'mode');writeFileSync(mode,'good',{mode:0o600});
    const packet=profileDiagnosticFrame(),parity=profileDiagnosticFrame({stage:'parity-pre',flags:{measuredSuccess:true},counts:{callIndex:1},hashes:{}});
    const program='#!'+process.execPath+'\n'+
      "const fs=require('node:fs'),path=require('node:path');const args=process.argv.slice(2),mode=fs.readFileSync(path.join(__dirname,'mode'),'utf8');"+
      "if(args.length!==4||args[0]!=='logs'||args[1]!=='--tail'||args[2]!=='1000'||!['mrn-api-1234-5678-wp','mrn-api-1234-5678-child-wp'].includes(args[3]))process.exit(77);"+
      "if(mode==='exit')process.exit(3);if(mode==='oversized'){process.stdout.write('x'.repeat(1100000));process.exit(0);}"+
      "if(mode==='excess'){for(let i=0;i<2;i++)console.log('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify("+JSON.stringify(packet)+"));process.exit(0);}if(mode==='none')process.exit(0);if(mode==='malformed'){console.log('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify({secret:'PRIVATE_LOG_CANARY'}));process.exit(0);}"+
      "console.log('unrelated PRIVATE_LOG_CANARY');const value=args[3].endsWith('-5678-wp')?"+JSON.stringify(packet)+":"+JSON.stringify(parity)+";"+
      "console.log('MRN_SEOPRESS_PROFILE_DIAGNOSTIC '+JSON.stringify(value));";
    writeFileSync(fake,program,{mode:0o700});chmodSync(fake,0o700);process.env.PATH=bin+':'+savedPath;
    const frames=diagnostic.collect();assert.deepEqual(frames,[packet,parity]);assert.doesNotMatch(JSON.stringify(frames),/PRIVATE_|unrelated/);
    assert.equal(f.calls.length,1,'Collection must not call the setup transport again');
    for(const value of ['exit','oversized','none','malformed','excess']){
      writeFileSync(mode,value);
      assert.throws(()=>diagnostic.collect());assert.equal(f.calls.length,1);
    }
  }finally{process.env.PATH=savedPath;rmSync(f.directory,{recursive:true,force:true});}
});
async function syntheticDiagnosticEditorial(options={}){
  const {executionFailure,collectionFailure,diagnostic=true}=options,failExecution=Object.hasOwn(options,'executionFailure');
  const report={},events=[],original='Original synthetic title',after='Reviewed native MCP title';let executed=false,collections=0,executions=0;
  const fixture={profiles:[{target:{field:'post_title'}},{target:{field:'post_content'}}],stats:{evidence:[],recovery:{}},fingerprint(){return 'synthetic';},
    ...(diagnostic?{seopressProfileDiagnostic:{collect(){collections++;if(collectionFailure)throw collectionFailure;return [profileDiagnosticFrame()];}}}:{})};
  const service={editorialSurface:false,jobs:{async get(){}}};
  const call=async(subject,method,request)=>{
    const name=request.name,args=request.arguments;events.push({subject,name,args});
    if(subject==='222222')return {body:{result:{isError:true}}};
    if(name==='inspect_content_record')return {snapshot:{post_title:executed?after:original},snapshot_sha256:hash};
    if(name==='prepare_content_edit')return {id:'synthetic-operation'};
    if(name==='get_operation'){
      const inverse=args.operationId==='synthetic-inverse',done=inverse?executions>=2:executions>=1;
      return done?{id:args.operationId,status:'verified',result:{contentSnapshotVerified:true,publicHtmlContentVerified:true}}:
        {id:args.operationId,status:'prepared',planDigest:hash,preview:{after:inverse?original:after}};
    }
    if(name==='prepare_rollback')return {id:'synthetic-inverse'};
    if(name==='approve_operation')return {};
    if(name==='execute_operation'){if(failExecution)throw executionFailure;executions++;executed=executions===1;return {};}
    throw new Error('SYNTHETIC_UNEXPECTED_INVERSE_OR_BODY');
  };
  let error,failed=false;
  try{await checkNativeEditorial({fixture,service,report,token:async subject=>subject,call,toolResult:x=>x,
    pass(){throw Error('SYNTHETIC_QUALIFICATION_PASS_FORBIDDEN');},network:()=>[],store:{}});}
  catch(caught){failed=true;error=caught;}
  return {report,events,collections,error,failed};
}
test('instrumented workflow always stays diagnostic-only, collects once and preserves title inverse and cannot proceed to body or qualification',async()=>{
  const saved=process.env.MRN_EDITORIAL_PREVIEW_ONLY;process.env.MRN_EDITORIAL_PREVIEW_ONLY='0';
  try{
    const value=await syntheticDiagnosticEditorial();assert.equal(value.failed,true);
    assert.equal(value.error.message,'SEOPRESS_INSTRUMENTED_DIAGNOSTIC_NOT_FULL_ACCEPTANCE');
    assert.equal(value.collections,1);assert.equal(value.report.instrumentedDiagnosticOnly,true);assert.equal(value.report.fullAcceptance,false);
    assert.equal(value.report.contentWriteVerified,false);assert.equal(value.report.protectedQaVerified,false);assert.equal(value.report.nativeRecoveryVerified,false);
    assert.equal(value.report.seopressProfileDiagnostic.mode,'INSTRUMENTED_DIAGNOSTIC_ONLY');
    assert.equal(value.report.seopressProfileDiagnostic.collection,'PASS');assert.equal(value.report.seopressProfileDiagnostic.frames.length,1);
    assert.equal(value.events.filter(x=>x.name==='execute_operation').length,2);
    assert.equal(value.events.filter(x=>x.name==='inspect_content_record').length,3);
    assert.equal(value.events.filter(x=>x.name==='prepare_rollback').length,1);
    assert.deepEqual(value.events.filter(x=>x.name==='prepare_content_edit').map(x=>x.args.target.field),['post_title']);
    for(const original of [Error('PRIVATE_EXECUTION_CANARY'),null,undefined,false]){
      const denied=await syntheticDiagnosticEditorial({executionFailure:original,collectionFailure:Error('PRIVATE_COLLECTION_CANARY')});
      assert.equal(denied.failed,true);assert.equal(denied.error,original);assert.equal(denied.collections,1);
      assert.equal(denied.report.seopressProfileDiagnostic.collection,'FAIL');assert.equal(denied.report.fullAcceptance,false);
    }
    const normal=await syntheticDiagnosticEditorial({executionFailure:Error('PRIVATE_DEFAULT_CANARY'),diagnostic:false});
    assert.equal(normal.collections,0);assert.equal(Object.hasOwn(normal.report,'instrumentedDiagnosticOnly'),false);
    assert.equal(Object.hasOwn(normal.report,'seopressProfileDiagnostic'),false);
  }finally{if(saved===undefined)delete process.env.MRN_EDITORIAL_PREVIEW_ONLY;else process.env.MRN_EDITORIAL_PREVIEW_ONLY=saved;}
});
