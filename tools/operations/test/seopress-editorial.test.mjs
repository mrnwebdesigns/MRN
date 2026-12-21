import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync, linkSync, unlinkSync, lstatSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {toolNames} from '../src/mainwp.mjs';
import {contentSchemas} from '../src/content-contract.mjs';
import seopressSupervisor from './runtime/native-seopress-supervisor.cjs';
import { digest } from '../src/contracts.mjs';
import { checkNativeEditorial, editorialFailure, nativeSeopressPreExecutionParity, nativeSeopressDiagnosticTables, nativeEditorialRecoveryObserver, nativeEditorialParityProjectionPhp, nativeSeopressContentQueryWitness } from './runtime/native-editorial.mjs';
import { contentQaInput } from '../src/content-qa.mjs';
import { makePlan, original as coreOriginal } from './fixtures/content.mjs';
import { seopressProviderCommit, seopressFixtureTableNames, seopressNativeBackupSchemaProof, seopressPublicToggleKeys, seopressPublicToggle, seopressRuntimeSources,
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
  const source = { 'child/content-seopress-compat.php': '83893849e4beb91b1bfba40cbff529b20c6377a12abcbf31e64c1f23b7c21684' };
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
  const runtimeFrozen = structuredClone(runtime);
  const selected = seopressRuntimeSources(original, runtime);
  assert.deepEqual(original, frozen); assert.deepEqual(runtime, runtimeFrozen);
  assert.deepEqual(selected.transport, original.transport);
  assert.equal(runtime.provider.commit, '32cd685e1d50ae7edce98d553446499e9138e08c');
  assert.notEqual(selected.provider, runtime.provider);
  assert.deepEqual(selected.provider, { ...runtime.provider, commit: seopressProviderCommit });
  assert.equal(selected.provider.commit, seopressProviderCommit);
  assert.equal(selected.runner.commit, '8123d83fa9c8e0bcdabccac26637aea7e94798c2');
  for (const key of ['provider','providerFixture','runner']) {
    const bad = structuredClone(runtime); bad[key].repository = 'other/private';
    assert.throws(() => seopressRuntimeSources(original, bad));
  }
  const bad = structuredClone(runtime); bad.provider.extra = true;
  assert.throws(() => seopressRuntimeSources(original, bad));
  for (const commit of [seopressProviderCommit, 'f'.repeat(40)]) {
    const substituted = structuredClone(runtime); substituted.provider.commit = commit;
    assert.throws(() => seopressRuntimeSources(original, substituted));
  }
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
    providerCommit:seopressProviderCommit,mode:'preview-only',scenario:'seopress-10.3-no-external-indexing'};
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
  function exercise(body,{oversized=false,badCustody=false,native=false}={}){
    const directory=mkdtempSync(join(tmpdir(),'mrn-preimage-copy-'));chmodSync(directory,0o700);
    const wrapper=join(directory,'wp-fixture-cli'),container='mrn-api-1234-5678-cli';
    writeFileSync(wrapper,'#!/usr/bin/env bash\nset -euo pipefail\ndocker exec "'+container+'" wp --allow-root --path=/var/www/html "$@"\n',{mode:0o700});chmodSync(wrapper,0o700);
    const raw=Buffer.from(JSON.stringify({schema:1,binding,captured_at:1700000000,prefix:'wp_',table_names:seopressFixtureTableNames(native),data:{body},summary:{},...(native?{native_backup_schema:nativeBackupSchemaProof()}:{})}));
    const sha=digest(raw),events=[];
    const host=join(directory,'seopress-preimage-'+operation.id+'.json'),remote='/fixture-private/seopress-preimage-'+operation.id+'.json';
    const observer=createSeopressRecoveryObserver({site,baseline:native?{...baseline,native_backup_schema:nativeBackupSchemaProof()}:baseline,privateDirectory:directory,runtimeCli:wrapper,tableCount:native?20:19,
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
  exercise('SYNTHETIC_PRIVATE_é漢🙂');exercise('SYNTHETIC_PRIVATE_é漢🙂',{native:true});exercise('SYNTHETIC_PRIVATE_é漢🙂',{badCustody:true});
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


function preExecutionMeasurement(){
  const names=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',
    ...['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front','seopress_toggle'].map(x=>'render_options:'+x)];
  return {success:true,sha256:hash,sections:Object.fromEntries(names.map(name=>[name,hash])),
    metadata:{[digest('PRIVATE_METADATA_NAME_CANARY')]:{sha256:hash,types:['string']}},runtime:{extensions:['json','hash'],languagePresent:true}};
}
function preExecutionDiagnostic({actual=preExecutionMeasurement(),mutateAfter,measureFailure,hasMeasureFailure=false,observeAfterFailure,qualifyFailure}={}){
  const expected=preExecutionMeasurement(),before=operationalFrame(),after=withReplay(before),events=[];let observations=0;
  if(mutateAfter)mutateAfter(after);
  const diagnostic=nativeSeopressPreExecutionParity({expected,
    observe(){events.push('observe');if(++observations===2&&observeAfterFailure!==undefined)throw observeAfterFailure;return observations===1?before:after;},
    measure(...args){events.push('measure');assert.deepEqual(args,[]);if(hasMeasureFailure)throw measureFailure;return actual;},
    qualify(first,last){events.push('qualify');assert.equal(first,before);assert.equal(last,after);if(qualifyFailure)throw qualifyFailure;return qualifySeopressOperationalChanges(first,last,42);}});
  return {expected,before,after,events,diagnostic};
}
test('read-only pre-execution parity uses existing strict19-table observer and stops before provider dispatch',()=>{
  const f=preExecutionDiagnostic(),snapshots=[JSON.stringify(f.before),JSON.stringify(f.after)],projection=JSON.stringify(f.expected);
  assert.throws(()=>f.diagnostic.run(),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
  assert.deepEqual(f.events,['observe','measure','observe','qualify']);
  const value=f.diagnostic.evidence;assert.equal(value.mode,'READ_ONLY_PRE_EXECUTION_PARITY_DIAGNOSTIC');
  assert.equal(value.phase,'stopped-before-provider-execution');assert.equal(value.providerExecutionDispatched,false);
  assert.equal(value.fullAcceptance,false);assert.equal(value.readRetryPolicy,'existing-fetch-retry-true-not-apply-equivalence');
  assert.equal(value.noMutation.result,'PASS');assert.equal(value.noMutation.tableCount,19);
  assert.equal(value.noMutation.protectedTablesIdentical,true);assert.equal(value.noMutation.allOldAndUnrelatedOptionsIdentical,true);
  assert.equal(value.noMutation.authenticatedReplayRows,1);
  assert.deepEqual(value.noMutation.before,f.before.tableFingerprints);assert.deepEqual(value.noMutation.after,f.after.tableFingerprints);
  assert.equal(value.measurement.result,'MEASURED');assert.equal(value.measurement.parityMatches,true);
  assert.deepEqual(value.measurement.sections.changedSections,[]);assert.equal(value.measurement.metadata.changedCount,0);
  assert.deepEqual([JSON.stringify(f.before),JSON.stringify(f.after)],snapshots);assert.equal(JSON.stringify(f.expected),projection);
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE_METADATA_NAME_CANARY/);
});
test('read-only parity projects only finite source stages and hash or type differences without content',()=>{
  const actual=preExecutionMeasurement();actual.sha256='b'.repeat(64);actual.sections.target_meta='b'.repeat(64);
  actual.metadata[Object.keys(actual.metadata)[0]]={sha256:'b'.repeat(64),types:['array']};
  actual.runtime={extensions:['json','openssl'],languagePresent:false};
  const f=preExecutionDiagnostic({actual});assert.throws(()=>f.diagnostic.run(),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
  const value=f.diagnostic.evidence.measurement;assert.equal(value.parityMatches,false);
  assert.deepEqual(value.sections.changedSections,['target_meta']);assert.equal(value.metadata.changedCount,1);
  assert.match(value.metadata.changed[0].key,/^[a-f0-9]{64}$/);assert.deepEqual(value.metadata.changed[0].sourceTypes,['string']);
  assert.deepEqual(value.metadata.changed[0].isolatedTypes,['array']);
  assert.deepEqual(value.runtime.sourceOnlyExtensions,['hash']);assert.deepEqual(value.runtime.isolatedOnlyExtensions,['openssl']);
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE_|post_content|new_value|receipt|nonce|actor/);
  for(const stage of ['input','activation','core','extensions','roots','render_options','metadata','encoding','withheld']){
    const refused=preExecutionDiagnostic({actual:{success:false,stage,raw:'PRIVATE_CONTENT_CANARY'}});
    assert.throws(()=>refused.diagnostic.run(),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
    assert.deepEqual(refused.diagnostic.evidence.measurement,{result:'REFUSED',stage});
    assert.equal(refused.diagnostic.evidence.noMutation.result,'PASS');
    assert.doesNotMatch(JSON.stringify(refused.diagnostic.evidence),/PRIVATE_CONTENT_CANARY/);
  }
  for(const change of [
    x=>{x.sections.PRIVATE_SECTION_CANARY=hash;},
    x=>{x.metadata.PRIVATE_METADATA_CANARY={sha256:hash,types:['string']};},
    x=>{x.runtime.secret='PRIVATE_RUNTIME_CANARY';},
    x=>{x.success=false;x.stage='PRIVATE_STAGE_CANARY';},
  ]){
    const body=preExecutionMeasurement();change(body);const refused=preExecutionDiagnostic({actual:body});
    assert.throws(()=>refused.diagnostic.run());assert.equal(refused.diagnostic.evidence.measurement,undefined);
    assert.equal(refused.diagnostic.evidence.providerExecutionDispatched,false);
    assert.doesNotMatch(JSON.stringify(refused.diagnostic.evidence),/PRIVATE_/);
  }
});
test('unexpected protected or unrelated option mutations fail strict read qualification without accepting a measurement',()=>{
  for(const mutateAfter of [
    x=>{x.tableFingerprints.wp_posts.data_sha256='b'.repeat(64);},
    x=>{x.optionSnapshot.fixture_public[2]='b'.repeat(64);},
    x=>{x.optionSnapshot.unrelated=[999,4,hash,hash,'off'];},
    x=>{x.operationalJournal.child[0].function='stats';},
  ]){
    const f=preExecutionDiagnostic({mutateAfter});assert.throws(()=>f.diagnostic.run());
    assert.deepEqual(f.events,['observe','measure','observe','qualify']);
    assert.equal(f.diagnostic.evidence.noMutation.result,'FAIL');assert.equal(f.diagnostic.evidence.measurement.result,'MEASURED');
    assert.deepEqual(f.diagnostic.evidence.tablesBefore,f.before.tableFingerprints);assert.deepEqual(f.diagnostic.evidence.tablesAfter,f.after.tableFingerprints);
    assert.equal(f.diagnostic.evidence.providerExecutionDispatched,false);
  }
});
test('read-only parity retains original measurement errors while still observing and qualifying afterward',()=>{
  for(const original of [Error('PRIVATE_MEASURE_CANARY'),null,undefined,false]){
    for(const secondary of ['none','observe','qualify']){
      const f=preExecutionDiagnostic({hasMeasureFailure:true,measureFailure:original,
        ...(secondary==='observe'?{observeAfterFailure:Error('PRIVATE_SECONDARY_CANARY')}:{}),
        ...(secondary==='qualify'?{qualifyFailure:Error('PRIVATE_SECONDARY_CANARY')}:{})});
      let caught=false;
      try{f.diagnostic.run();}catch(error){caught=true;assert.equal(error,original);}
      assert.equal(caught,true);assert.equal(f.events.filter(x=>x==='measure').length,1);
      assert.equal(f.events.filter(x=>x==='observe').length,2);assert.equal(f.diagnostic.evidence.measurement,undefined);
      assert.equal(f.diagnostic.evidence.noMutation.result,secondary==='none'?'PASS':'FAIL');
      assert.equal(f.diagnostic.evidence.providerExecutionDispatched,false);assert.doesNotMatch(JSON.stringify(f.diagnostic.evidence),/PRIVATE_/);
    }
  }
  const beforeFailure=Error('PRIVATE_BEFORE_CANARY');let measured=0,qualified=0;
  const early=nativeSeopressPreExecutionParity({expected:preExecutionMeasurement(),observe(){throw beforeFailure;},
    measure(){measured++;},qualify(){qualified++;}});
  assert.throws(()=>early.run(),error=>error===beforeFailure);assert.equal(measured,0);assert.equal(qualified,0);
  assert.equal(early.evidence.noMutation,undefined);assert.equal(early.evidence.providerExecutionDispatched,false);
});
test('existing signed parity read keeps identical provider code/request and retry route for the diagnostic flag',()=>{
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  const match=/^  const measureParity = (.*);$/m.exec(source);assert.ok(match);
  const calls=[],measurement=preExecutionMeasurement();
  const measure=runInNewContext('('+match[1]+')',{site:{site_id:1},capture:{post_id:5},renderOptions:['blogname','seopress_toggle'],
    Buffer,JSON,nativeEditorialParityProjectionPhp,cli:php=>{calls.push(php);return JSON.stringify(measurement);}});
  assert.equal(measure().sha256,hash);assert.equal(measure(true).sha256,hash);assert.equal(calls.length,2);
  assert.equal(calls[0].replace('if(false){echo wp_json_encode','if(true){echo wp_json_encode'),calls[1]);
  for(const php of calls){
    assert.ok(php.includes('MRN_MainWP_Code_Transport::fetch($s,'));
    assert.ok(php.includes("'slug'=>'mrn_editorial_parity','type'=>'R','code'=>$code"));
    assert.equal(php.includes('fetch_content('),false);assert.equal(php.includes('diagnostic_packet'),false);
    assert.equal(php.includes("'type'=>'W'"),false);
  }
});
function guardedPreExecution(beforeExecute=null){
  const site={site_id:1,site_url:'https://child.fixture.example.invalid'},operation={id:'11111111-2222-4333-8444-555555555555',digest:hash};
  const actor={subject:'PRIVATE_ACTOR_CANARY',googleSubject:'PRIVATE_GOOGLE_CANARY'},nonce='0123456789ab',receipt='PRIVATE_RECEIPT_CANARY';
  const calls=[],stats={backups:0,claims:0},originalFailure=Error('SYNTHETIC_ORIGINAL_EXECUTE_REACHED'),json=x=>({content:[{type:'text',text:JSON.stringify(x)}]});
  const session={siteId:1,target:{url:site.site_url},actor,contentOperation:operation,authorize(){},
    async callTool(...args){calls.push(args);if(args[0].name===toolNames.backup)return json({provider:'mainwp-native',site_id:1,nonce});
      if(args[0].name===toolNames.backupStatus)return json({site_id:1,nonce,status:'complete',receipt});throw originalFailure;}};
  nativeEditorialRecoveryObserver({site,acf:false,stats,cli(){throw Error('SYNTHETIC_CLI_FORBIDDEN');},
    seopress:{capture(){return {snapshotSha256:hash};}},seopressBeforeBackup(){},seopressProgress(){},
    seopressBeforeExecute:beforeExecute})(session);
  const execute={name:toolNames.contentExecute,arguments:contentSchemas['execute-content-change-v1'].input.parse({
    operation_id:operation.id,reviewed_digest:hash,confirm:true,backup_receipt:{site_id:1,nonce,receipt}})};
  return {session,calls,stats,execute,originalFailure,nonce};
}
test('pre-execution callback follows existing site actor operation receipt guards and cannot dispatch the original mutation',async()=>{
  const written=[],originalWrite=process.stderr.write;process.stderr.write=chunk=>{written.push(String(chunk));return true;};
  try{
    const diagnostic=preExecutionDiagnostic(),f=guardedPreExecution(()=>diagnostic.diagnostic.run());
    await f.session.callTool({name:toolNames.backup,arguments:{site_id:1}});
    await f.session.callTool({name:toolNames.backupStatus,arguments:{site_id:1,nonce:f.nonce}});
    const payloadBefore=JSON.stringify(f.execute);
    await assert.rejects(f.session.callTool(f.execute),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
    assert.equal(f.calls.length,2);assert.ok(f.calls.every(x=>x[0].name!==toolNames.contentExecute));
    assert.equal(JSON.stringify(f.execute),payloadBefore);assert.equal(f.stats.claims,0);
    for(const change of [x=>{x.session.siteId=2;},x=>{x.session.actor={...x.session.actor,subject:'PRIVATE_OTHER_ACTOR_CANARY'};},
      x=>{x.execute.arguments.reviewed_digest='b'.repeat(64);},x=>{x.execute.arguments.backup_receipt.receipt='PRIVATE_OTHER_RECEIPT_CANARY';}]){
      let callback=0;const blocked=guardedPreExecution(()=>{callback++;});
      await blocked.session.callTool({name:toolNames.backup,arguments:{site_id:1}});
      await blocked.session.callTool({name:toolNames.backupStatus,arguments:{site_id:1,nonce:blocked.nonce}});change(blocked);
      await assert.rejects(blocked.session.callTool(blocked.execute));assert.equal(callback,0);assert.equal(blocked.calls.length,2);
    }
    const normal=guardedPreExecution();
    await normal.session.callTool({name:toolNames.backup,arguments:{site_id:1}});
    await normal.session.callTool({name:toolNames.backupStatus,arguments:{site_id:1,nonce:normal.nonce}});
    const schema={unchanged:true},settings={unchanged:true};
    await assert.rejects(normal.session.callTool(normal.execute,schema,settings),error=>error===normal.originalFailure);
    assert.equal(normal.calls.length,3);assert.equal(normal.calls[2][0],normal.execute);
    assert.equal(normal.calls[2][1],schema);assert.equal(normal.calls[2][2],settings);
  }finally{process.stderr.write=originalWrite;}
  assert.doesNotMatch(written.join(''),/PRIVATE_ACTOR_CANARY|PRIVATE_GOOGLE_CANARY|PRIVATE_RECEIPT_CANARY|PRIVATE_OTHER/);
});
test('diagnostic report binds evidence before invocation and never declares editing or recovery qualification',async()=>{
  const diagnostic=preExecutionDiagnostic(),report={},original=Error('SYNTHETIC_AUTHENTICATION_STOP');
  await assert.rejects(checkNativeEditorial({fixture:{seopressParityDiagnostic:diagnostic.diagnostic,
    profiles:[{target:{field:'post_title'}}],stats:{evidence:[],recovery:{}},fingerprint(){return 'unchanged';}},
    service:{editorialSurface:false},report,token:async()=>{throw original;},call:async()=>{throw Error('Unexpected call');}}),error=>error===original);
  assert.equal(report.seopressParityDiagnostic,diagnostic.diagnostic.evidence);
  assert.equal(report.fullAcceptance,false);assert.equal(report.contentWriteVerified,false);
  assert.equal(report.protectedQaVerified,false);assert.equal(report.nativeRecoveryVerified,false);
  assert.equal(report.seopressParityDiagnostic.providerExecutionDispatched,false);
  assert.equal(report.seopressParityDiagnostic.mode,'READ_ONLY_PRE_EXECUTION_PARITY_DIAGNOSTIC');
  assert.equal(report.seopressParityDiagnostic.phase,'not-started');
});


function intervalReadFrames(){
  const base=operationalFrame(),before=withReplay(base,1),after=withReplay(base,2);
  const backup={kind:'native-unadmitted-sender',nativeAction:'withheld',nonceSha256:digest('prior-authenticated-backup-nonce')};
  before.operationalJournal.dashboard.push(backup);
  after.operationalJournal.dashboard.splice(1,0,structuredClone(backup));
  return {before,after,backup};
}
test('interval-only read qualification preserves immutable prior backup history while the default still rejects it',()=>{
  const {before,after}=intervalReadFrames(),saved=[JSON.stringify(before),JSON.stringify(after)];
  assert.throws(()=>qualifySeopressOperationalChanges(before,after,42));
  assert.throws(()=>qualifySeopressOperationalChanges(before,after,42,false));
  const result=qualifySeopressOperationalChanges(before,after,42,true);
  assert.equal(result.result,'PASS');assert.equal(result.tableCount,19);
  assert.equal(result.protectedTablesIdentical,true);assert.equal(result.allOldAndUnrelatedOptionsIdentical,true);
  assert.equal(result.authenticatedReplayRows.length,1);assert.equal(result.matchedNativeReturns.length,1);
  assert.equal(result.matchedNativeReturns[0].nonceSha256,after.operationalJournal.dashboard[2].nonceSha256);
  assert.deepEqual(result.rawTableFingerprintsBefore,before.tableFingerprints);
  assert.deepEqual(result.rawTableFingerprintsAfter,after.tableFingerprints);
  const quiet=qualifySeopressOperationalChanges(before,structuredClone(before),42,true);
  assert.equal(quiet.authenticatedReplayRows.length,0);assert.equal(quiet.matchedNativeReturns.length,0);
  assert.deepEqual([JSON.stringify(before),JSON.stringify(after)],saved);
  for(const mode of [null,undefined,0,1,'true',{},[]]){
    if(mode===undefined)continue;
    assert.throws(()=>qualifySeopressOperationalChanges(before,after,42,mode),/SEOPRESS_INTERVAL_MODE/);
  }
});
test('interval-only qualification still rejects changed prefixes, new unknown actions and nonce or signature reuse',()=>{
  const mutations=[
    x=>{x.after.operationalJournal.dashboard[1].nativeAction='changed';},
    x=>{x.after.operationalJournal.dashboard.splice(1,1);},
    x=>{x.after.operationalJournal.child[0].createdAt++;},
    x=>{x.after.operationalJournal.dashboard[2].kind='native-unadmitted-sender';},
    x=>{x.after.operationalJournal.dashboard[2].nonceSha256=x.backup.nonceSha256;
      x.after.operationalJournal.child[1].nonceSha256=x.backup.nonceSha256;},
    x=>{x.after.operationalJournal.dashboard[2].nonceSha256=x.before.operationalJournal.dashboard[0].nonceSha256;
      x.after.operationalJournal.child[1].nonceSha256=x.before.operationalJournal.child[0].nonceSha256;},
    x=>{x.after.operationalJournal.child[1].signatureBytesSha256=x.before.operationalJournal.child[0].signatureBytesSha256;},
    x=>{x.after.operationalJournal.child[1].requestRefSha256=x.before.operationalJournal.child[0].requestRefSha256;},
    x=>{x.after.operationalJournal.dashboard.push({...x.after.operationalJournal.dashboard[2]});},
  ];
  for(const mutate of mutations){const frame=intervalReadFrames();mutate(frame);
    assert.throws(()=>qualifySeopressOperationalChanges(frame.before,frame.after,42,true));}
});
test('interval-only qualification retains every protected-table old-option schema and accounting rejection',()=>{
  const mutations=[
    x=>{x.after.tableFingerprints.wp_posts.data_sha256='b'.repeat(64);},
    x=>{x.after.optionSnapshot.fixture_public[2]='b'.repeat(64);},
    x=>{delete x.after.optionSnapshot.fixture_public;},
    x=>{x.after.optionSnapshot.unrelated=[999,1,hash,hash,'off'];},
    x=>{x.after.optionSchema.templateSha256='b'.repeat(64);},
    x=>{x.after.optionSchema.autoIncrement++;},
    x=>{x.after.operationalJournal.child[1].row[0]++;},
    x=>{x.after.operationalJournal.child[1].row[4]='on';},
    x=>{x.after.operationalJournal.dashboard[2].siteId=43;},
  ];
  for(const mutate of mutations){const frame=intervalReadFrames();mutate(frame);
    assert.throws(()=>qualifySeopressOperationalChanges(frame.before,frame.after,42,true));}
});
test('bounded table evidence preserves all hashes and counts and refuses raw row data or invalid table snapshots',()=>{
  const frame=operationalFrame(),saved=JSON.stringify(frame),projected=nativeSeopressDiagnosticTables(frame);
  assert.equal(Object.keys(projected).length,19);assert.deepEqual(projected,frame.tableFingerprints);
  assert.notEqual(projected,frame.tableFingerprints);assert.equal(JSON.stringify(frame),saved);
  for(const mutate of [
    x=>{x.tableFingerprints.wp_posts.raw='PRIVATE_ROW_CANARY';},
    x=>{x.tableFingerprints.wp_posts.rows=50001;},
    x=>{x.tableFingerprints.wp_posts.data_sha256='PRIVATE_HASH_CANARY';},
    x=>{x.tableFingerprints['PRIVATE TABLE CANARY']=x.tableFingerprints.wp_posts;},
    x=>{x.tableFingerprints={};},
    x=>{x.tableFingerprints=[];},
  ]){
    const changed=structuredClone(frame);mutate(changed);assert.throws(()=>nativeSeopressDiagnosticTables(changed));
  }
});
test('measurement and both19-table maps survive the real strict qualifier failure without accepting a mutation',()=>{
  const {before,after}=intervalReadFrames(),actual=preExecutionMeasurement(),events=[];
  actual.sha256='b'.repeat(64);actual.sections.target_meta='b'.repeat(64);
  const stopped=nativeSeopressPreExecutionParity({expected:preExecutionMeasurement(),
    observe(){events.push('observe');return events.filter(x=>x==='observe').length===1?before:after;},
    measure(){events.push('measure');return actual;},
    qualify:(first,last)=>qualifySeopressOperationalChanges(first,last,42)});
  assert.throws(()=>stopped.run());
  assert.equal(stopped.evidence.phase,'strict-no-mutation-verification');
  assert.equal(stopped.evidence.noMutation.result,'FAIL');assert.equal(stopped.evidence.measurement.result,'MEASURED');
  assert.equal(stopped.evidence.measurement.parityMatches,false);
  assert.deepEqual(stopped.evidence.measurement.sections.changedSections,['target_meta']);
  assert.deepEqual(stopped.evidence.tablesBefore,before.tableFingerprints);
  assert.deepEqual(stopped.evidence.tablesAfter,after.tableFingerprints);
  assert.equal(Object.keys(stopped.evidence.tablesBefore).length,19);assert.equal(Object.keys(stopped.evidence.tablesAfter).length,19);
  assert.equal(stopped.evidence.noMutation.failure.code,'ERR_ASSERTION');
  assert.equal(stopped.evidence.noMutation.failure.label,'UNLABELED');
  assert.ok(Number.isInteger(stopped.evidence.noMutation.failure.sourceLine));
  assert.deepEqual(Object.keys(stopped.evidence.noMutation.failure).sort(),['actualCount','code','expectedCount','label','sourceLine']);
  assert.equal(stopped.evidence.providerExecutionDispatched,false);assert.equal(stopped.evidence.fullAcceptance,false);
  const interval=nativeSeopressPreExecutionParity({expected:preExecutionMeasurement(),
    observe:(()=>{let count=0;return()=>++count===1?before:after;})(),measure:()=>({success:false,stage:'metadata'}),
    qualify:(first,last)=>qualifySeopressOperationalChanges(first,last,42,true)});
  assert.throws(()=>interval.run(),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
  assert.equal(interval.evidence.noMutation.result,'PASS');assert.deepEqual(interval.evidence.measurement,{result:'REFUSED',stage:'metadata'});
});


function nativeBackupSchemaProof(){
  return {schema:1,source_sha256:'99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3',
    table:'wp_mainwp_child_backup_task',version:'1.2.0',initial_state:'absent',rows:0,column_count:14,index_count:4,
    engine:'InnoDB',columns_verified:true,indexes_verified:true,version_nonautoload:true,schema_sha256:hash};
}
function withNativeBackupTable(frame){
  const value=structuredClone(frame);value.tableNames=seopressFixtureTableNames(true);
  value.tableFingerprints.wp_mainwp_child_backup_task={rows:0,schema_sha256:hash,data_sha256:digest('synthetic-empty-native-table')};
  return value;
}
test('fixture inventories are exact19 by default and add only the pinned native backup task table',()=>{
  const base=seopressFixtureTableNames(),native=seopressFixtureTableNames(true);
  assert.equal(base.length,19);assert.equal(native.length,20);assert.equal(Object.isFrozen(base),true);
  assert.deepEqual(base,Object.keys(sample().value.fingerprintsBefore).sort());
  assert.deepEqual(native.filter(name=>!base.includes(name)),['wp_mainwp_child_backup_task']);
  for(const mode of [null,0,1,'true',{},[]])assert.throws(()=>seopressFixtureTableNames(mode));
  const before=withNativeBackupTable(operationalFrame()),after=withNativeBackupTable(withReplay(operationalFrame()));
  assert.throws(()=>qualifySeopressOperationalChanges(before,after,42));
  const result=qualifySeopressOperationalChanges(before,after,42,false,native);
  assert.equal(result.tableCount,20);assert.equal(result.protectedTablesIdentical,true);
  assert.deepEqual(result.rawTableFingerprintsBefore,before.tableFingerprints);
  assert.deepEqual(result.rawTableFingerprintsAfter,after.tableFingerprints);
  const warmup=warmupFrames();
  assert.equal(qualifySeopressWarmup(withNativeBackupTable(warmup.before),withNativeBackupTable(warmup.after),native).result,'PASS');
  for(const mutate of [
    x=>{x.wp_unknown_table=x.wp_mainwp_child_backup_task;delete x.wp_mainwp_child_backup_task;},
    x=>{delete x.wp_mainwp_child_backup_task;},
    x=>{x.wp_unknown_table={rows:0,schema_sha256:hash,data_sha256:hash};},
  ]){
    const changed=structuredClone(after);mutate(changed.tableFingerprints);
    assert.throws(()=>qualifySeopressOperationalChanges(before,changed,42,false,native));
  }
  for(const names of [native.filter(x=>x!=='wp_posts'),[...native,'wp_unknown_table'],native.map(x=>x==='wp_posts'?'other_posts':x)]){
    assert.throws(()=>qualifySeopressOperationalChanges(before,after,42,false,names));
  }
  const changed=structuredClone(after);changed.tableFingerprints.wp_mainwp_child_backup_task.schema_sha256='b'.repeat(64);
  assert.throws(()=>qualifySeopressOperationalChanges(before,changed,42,false,native),/SEOPRESS_PROTECTED_TABLE_MUTATION/);
});
test('native backup baseline proof is closed and must match the actual empty pinned schema inventory',()=>{
  assert.equal(seopressNativeBackupSchemaProof(null),null);assert.equal(seopressNativeBackupSchemaProof(undefined),null);
  for(const initial_state of ['absent','empty']){
    const proof={...nativeBackupSchemaProof(),initial_state},validated=seopressNativeBackupSchemaProof(proof);
    assert.deepEqual(validated,proof);assert.notEqual(validated,proof);
    const x=sample();x.baseline.native_backup_schema=proof;
    for(const set of [x.value.fingerprintsBefore,x.value.fingerprintsAfter])set.wp_mainwp_child_backup_task={rows:0,schema_sha256:hash,data_sha256:hash};
    const qualified=qualifySeopressPreflight(x.value,x.baseline,x.source);
    assert.deepEqual(qualified.tableNames,seopressFixtureTableNames(true));assert.deepEqual(qualified.nativeBackupSchema,proof);
    for(const mutation of [
      a=>{a.value.fingerprintsBefore.wp_mainwp_child_backup_task.rows=1;a.value.fingerprintsAfter.wp_mainwp_child_backup_task.rows=1;},
      a=>{a.value.fingerprintsBefore.wp_mainwp_child_backup_task.schema_sha256='b'.repeat(64);a.value.fingerprintsAfter.wp_mainwp_child_backup_task.schema_sha256='b'.repeat(64);},
      a=>{delete a.baseline.native_backup_schema;},
      a=>{delete a.value.fingerprintsBefore.wp_mainwp_child_backup_task;delete a.value.fingerprintsAfter.wp_mainwp_child_backup_task;},
    ]){
      const bad=structuredClone(x);mutation(bad);assert.throws(()=>qualifySeopressPreflight(bad.value,bad.baseline,bad.source));
    }
  }
  const running=sample();running.baseline.native_backup_schema=nativeBackupSchemaProof();
  for(const set of [running.value.fingerprintsBefore,running.value.fingerprintsAfter])set.wp_mainwp_child_backup_task={rows:1,schema_sha256:hash,data_sha256:hash};
  assert.throws(()=>qualifySeopressPreflight(running.value,running.baseline,running.source));
  assert.equal(qualifySeopressPreflight(running.value,running.baseline,running.source,false).tableNames.length,20);
  running.value.fingerprintsBefore.wp_mainwp_child_backup_task.schema_sha256='b'.repeat(64);
  running.value.fingerprintsAfter.wp_mainwp_child_backup_task.schema_sha256='b'.repeat(64);
  assert.throws(()=>qualifySeopressPreflight(running.value,running.baseline,running.source,false));
  for(const change of [
    {source_sha256:'b'.repeat(64)},{table:'wp_unknown_table'},{version:'1.2.1'},{initial_state:'nonempty'},{rows:1},
    {column_count:13},{index_count:5},{engine:'MyISAM'},{columns_verified:false},{indexes_verified:false},
    {version_nonautoload:false},{schema_sha256:'PRIVATE_SCHEMA_CANARY'},{extra:'PRIVATE_CONTENT_CANARY'},
  ])assert.throws(()=>seopressNativeBackupSchemaProof({...nativeBackupSchemaProof(),...change}));
});
test('native diagnostic retains all20 baseline and preimage table hashes while default19 stays fixed',()=>{
  const expectedTables=seopressFixtureTableNames(true),before=withNativeBackupTable(operationalFrame()),after=withNativeBackupTable(withReplay(operationalFrame()));
  let observed=0;const diagnostic=nativeSeopressPreExecutionParity({expected:preExecutionMeasurement(),expectedTables,
    observe:()=>++observed===1?before:after,measure:()=>preExecutionMeasurement(),
    qualify:(a,b)=>qualifySeopressOperationalChanges(a,b,42,false,expectedTables)});
  assert.throws(()=>diagnostic.run(),/SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP/);
  assert.equal(diagnostic.evidence.noMutation.tableCount,20);assert.equal(diagnostic.evidence.noMutation.result,'PASS');
  assert.deepEqual(Object.keys(diagnostic.evidence.tablesBefore).sort(),expectedTables);
  assert.deepEqual(Object.keys(diagnostic.evidence.tablesAfter).sort(),expectedTables);
  assert.deepEqual(diagnostic.evidence.tablesBefore.wp_mainwp_child_backup_task,before.tableFingerprints.wp_mainwp_child_backup_task);
  assert.equal(diagnostic.evidence.providerExecutionDispatched,false);
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  assert.ok(source.includes('tableCount: seopressQualification.tableNames.length'));
  assert.equal(source.includes('tableCount:19'),false,'Recovery preimage must use the exact selected table inventory');
});


test('schema-only initializer refuses nonempty or nonbase input before install and verifies exact empty readback',()=>{
  const seed=readFileSync(new URL('./runtime/seopress-editorial-child.php',import.meta.url),'utf8');
  const start=seed.indexOf('function mrn_seopress_initialize_native_backup_schema() {'),end=seed.indexOf('\n}\n',start)+2;
  assert.ok(start>0&&end>start);const original=seed.slice(start,end);
  assert.equal(original.split('::instance()->install();').length,2);
  assert.doesNotMatch(original,/\b(?:create_task|run_task|runner|wp_schedule_event|file_put_contents)\s*\(/);
  const directory=mkdtempSync(join(tmpdir(),'mrn-native-schema-unit-'));chmodSync(directory,0o700);
  const plugins=join(directory,'plugins'),folder=join(plugins,'mainwp-child','class');mkdirSync(folder,{recursive:true,mode:0o700});
  const vendor=join(folder,'class-mainwp-child-backup-task.php'),copy=join(directory,'initializer.php');
  // Synthetic source identity remapping exercises the real MRN custody/schema
  // guards without executing vendor repair code or claiming MariaDB qualification.
  const installer=String.raw`<?php namespace MainWP\Child;final class MainWP_Child_Backup_Task{public static $calls=0;public static function instance(){return new self();}public function install(){++self::$calls;$GLOBALS['wpdb']->installed=true;}}`;
  const source=original.replace('99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3',digest(installer));
  assert.notEqual(source,original);writeFileSync(vendor,installer,{mode:0o600});writeFileSync(copy,'<?php\n'+source,{mode:0o600});
  const columns=[
    ['task_id','varchar(64)','NO','PRI',null,''],['phase','varchar(20)','NO','MUL','queued',''],
    ['active_slot','tinyint(3) unsigned','YES','UNI',null,''],['restore_id','varchar(64)','YES','UNI',null,''],
    ['type','varchar(20)','NO','','full',''],['sub_state','longtext','YES','',null,''],
    ['started_at','datetime','YES','',null,''],['last_progress_at','datetime','YES','',null,''],
    ['max_wall_clock_at','datetime','YES','',null,''],['resume_count','int(11)','NO','','0',''],
    ['max_resumes','int(11)','NO','','6',''],['lease_owner','varchar(64)','YES','',null,''],
    ['lease_expires_at','datetime','YES','',null,''],['version','bigint(20) unsigned','NO','','0',''],
  ].map(row=>Object.fromEntries(['Field','Type','Null','Key','Default','Extra'].map((key,i)=>[key,row[i]])));
  const indexes=[['PRIMARY','0','task_id'],['phase','1','phase'],['uniq_active_task','0','active_slot'],['uniq_restore_id','0','restore_id']]
    .map(([Key_name,Non_unique,Column_name])=>({Key_name,Non_unique,Seq_in_index:'1',Column_name,Sub_part:null,Index_type:'BTREE',Collation:'A'}));
  const program=String.raw`
define('WP_PLUGIN_DIR',$argv[1]);define('ARRAY_A','ARRAY_A');define('ARRAY_N','ARRAY_N');
$input=json_decode(stream_get_contents(STDIN),true);require WP_PLUGIN_DIR.'/mainwp-child/class/class-mainwp-child-backup-task.php';require$argv[2];
function get_option($name){global$input;return$input['version']??'1.2.0';}
class SyntheticSchemaDb{
 public $prefix='wp_';public$options='wp_options';public$last_error='';public$installed=false;public$reads=[];
 public function prepare($sql,...$args){return$sql;}
 public function get_results($sql,$format=null){global$input;$this->reads[]=$sql;
  if(strpos($sql,'SELECT TABLE_NAME')===0){if(($input['case']??'')==='db-error')$this->last_error='synthetic';
   return($input['case']??'')==='absent'?[]:[['TABLE_NAME'=>'wp_mainwp_child_backup_task','TABLE_TYPE'=>($input['case']??'')==='view'?'VIEW':'BASE TABLE']];}
  if(strpos($sql,'SHOW COLUMNS')===0)return$input['columns'];
  if(strpos($sql,'SHOW INDEX')===0)return$input['indexes'];
  if(strpos($sql,'SELECT option_value')===0)return[['option_value'=>$input['version']??'1.2.0','autoload'=>$input['autoload']??'off']];
  throw new RuntimeException('SYNTHETIC_UNKNOWN_QUERY');
 }
 public function get_var($sql){global$input;$this->reads[]=$sql;
  if(strpos($sql,'SELECT COUNT')===0)return(string)($this->installed?($input['afterRows']??0):($input['beforeRows']??0));
  if(strpos($sql,'SELECT ENGINE')===0)return$input['engine']??'InnoDB';
  throw new RuntimeException('SYNTHETIC_UNKNOWN_QUERY');
 }
 public function get_row($sql,$format=null){$this->reads[]=$sql;return['wp_mainwp_child_backup_task','CREATE TABLE synthetic_fixed_task_schema ENGINE=InnoDB'];}
}
$wpdb=new SyntheticSchemaDb();if(($input['case']??'')==='prefix')$wpdb->prefix='other_';
$proof=null;$refused=false;try{$proof=mrn_seopress_initialize_native_backup_schema();}catch(Throwable$e){$refused=true;}
foreach($wpdb->reads as$sql)if(!preg_match('/^(SELECT|SHOW) /',$sql))throw new RuntimeException('SYNTHETIC_WRITE_QUERY');
echo json_encode(['refused'=>$refused,'installCalls'=>\MainWP\Child\MainWP_Child_Backup_Task::$calls,'proof'=>$proof,'readOnlyQueries'=>true,'taskOrBackupStarts'=>0,'vendorQualification'=>false]);
`;
  const run=change=>{
    const input={case:'empty',columns:structuredClone(columns),indexes:structuredClone(indexes),...change};
    const out=spawnSync('php',['-r',program,plugins,copy],{input:JSON.stringify(input),encoding:'utf8',timeout:10000,maxBuffer:65536});
    assert.equal(out.status,0,out.stderr);assert.equal(out.stderr,'');return JSON.parse(out.stdout);
  };
  try{
    for(const state of ['absent','empty']){
      const result=run({case:state});assert.equal(result.refused,false);assert.equal(result.installCalls,1);
      assert.equal(result.proof.initial_state,state);assert.equal(result.proof.rows,0);assert.equal(result.proof.column_count,14);
      assert.equal(result.proof.index_count,4);assert.equal(result.proof.engine,'InnoDB');
      assert.equal(result.proof.schema_sha256,digest('CREATE TABLE synthetic_fixed_task_schema ENGINE=InnoDB'));
      assert.equal(result.taskOrBackupStarts,0);assert.equal(result.vendorQualification,false);assert.equal(result.readOnlyQueries,true);
    }
    for(const change of [{beforeRows:1},{case:'view'},{case:'prefix'},{case:'db-error'}]){
      const result=run(change);assert.equal(result.refused,true);assert.equal(result.installCalls,0);
    }
    const badColumns=structuredClone(columns);badColumns[0].Type='varchar(65)';
    const badIndexes=structuredClone(indexes);badIndexes[2].Non_unique='1';
    for(const change of [{columns:badColumns},{indexes:badIndexes},{engine:'MyISAM'},{version:'1.2.1'},{autoload:'on'},{afterRows:1}]){
      const result=run(change);assert.equal(result.refused,true);assert.equal(result.installCalls,1);assert.equal(result.taskOrBackupStarts,0);
    }
    writeFileSync(vendor,installer+'\n');const changed=run({});assert.equal(changed.refused,true);assert.equal(changed.installCalls,0);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('native schema fixture selection is explicit and initialization precedes baseline and protected preimage capture',()=>{
  const seed=readFileSync(new URL('./runtime/seopress-editorial-child.php',import.meta.url),'utf8');
  const mode=seed.indexOf("$native_schema_mode = getenv( 'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA' );");
  const initialize=seed.indexOf("$native_backup_schema = '1' === $native_schema_mode ? mrn_seopress_initialize_native_backup_schema() : null;");
  const baseline=seed.indexOf("$baseline_path = '/fixture-private/seopress-baseline.json';");
  assert.ok(mode>0&&mode<initialize&&initialize<baseline);assert.ok(seed.includes("'native_backup_schema'        => $native_backup_schema"));
  const path=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const py="import ast,json,sys\ns=ast.parse(open(sys.argv[1]).read());found=[]\nfor n in ast.walk(s):\n if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=='command' and n.args and any(isinstance(c,ast.Constant)and isinstance(c.value,str)and c.value=='MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA='for c in ast.walk(n.args[0])):found.append(n.args[0])\nassert len(found)==1\nout=[]\nfor value in ['1','0',None]:\n env={} if value is None else {'MRN_EDITORIAL_PREVIEW_ONLY':value}\n out.append(eval(compile(ast.Expression(found[0]),'<fixed-fixture-mode>','eval'),{'env':env,'child_cli':'synthetic-child-cli'}))\nprint(json.dumps(out))";
  const result=spawnSync('python3',['-c',py,path],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
  const values=JSON.parse(result.stdout);assert.equal(values[0][3],'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA=0');
  assert.equal(values[1][3],'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA=1');assert.equal(values[2][3],'MRN_SEOPRESS_NATIVE_BACKUP_SCHEMA=1');
  assert.ok(values.every(args=>args.slice(0,3).join(',')==='docker,exec,-e'&&args[4]==='synthetic-child-cli'));
  const main=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  assert.ok(main.includes('tableCount: seopressQualification.tableNames.length'));assert.ok(main.includes('readFrame(true)'));
});


test('default protected fixture leaves the temporary diagnostic disabled and preserves the normal recovery observer wiring',()=>{
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  const start=source.indexOf('export async function nativeEditorialFixture('),end=source.indexOf('\nexport ',start+10);
  assert.ok(start>0&&end>start);const fixture=source.slice(start,end);
  const selected=/^  const seopressParityDiagnostic = (.*);$/m.exec(fixture);assert.ok(selected);
  let helperCalls=0,readCalls=0,observerCalls=0,observed;
  const value=runInNewContext('('+selected[1]+')',{
    nativeSeopressPreExecutionParity(){helperCalls++;throw Error('Temporary diagnostic must not be constructed');},
    measureParity(){readCalls++;throw Error('Extra read must not be invoked');},
  });
  assert.equal(value,null);assert.equal(helperCalls,0);assert.equal(readCalls,0);
  assert.equal(fixture.includes('nativeSeopressPreExecutionParity('),false);assert.equal(fixture.includes('measureParity(true)'),false);
  const observer=/^  const observeRecovery = (.*);$/m.exec(fixture);assert.ok(observer);
  const sentinel=Object.freeze({constructorOnly:true}),site={},stats={},recovery={},progress=()=>{},beforeBackup=()=>{},cli=()=>{};
  assert.equal(runInNewContext('('+observer[1]+')',{site,acf:false,stats,cli,protectedQa:true,seopressRecovery:recovery,
    seopressProgress:progress,seopressBeforeBackup:beforeBackup,
    nativeEditorialRecoveryObserver(options){observerCalls++;observed=options;return sentinel;}}),sentinel);
  assert.equal(observerCalls,1);assert.equal(observed.site,site);assert.equal(observed.stats,stats);
  assert.equal(observed.seopress,recovery);assert.equal(observed.seopressProgress,progress);
  assert.equal(observed.seopressBeforeBackup,beforeBackup);assert.equal(Object.hasOwn(observed,'seopressBeforeExecute'),false);
  assert.equal(observed.seopressQueryDiagnostic,true);
  assert.equal(helperCalls,0);assert.equal(readCalls,0);
});

test('content query observer preserves every SQL byte and records only bounded source-bound attempts',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-query-observer-'));chmodSync(directory,0o700);
  const original=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8');
  let source=original.replace("'/fixture-control/seopress-operations'",JSON.stringify(directory));
  const pins=[['/tmp/mrn-seopress-posts.php','4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3'],
    ['/tmp/mrn-seopress-helper.php','83893849e4beb91b1bfba40cbff529b20c6377a12abcbf31e64c1f23b7c21684'],
    ['/tmp/mrn-content-parity.php','0edd7d26728a8215d65a4f4c259e50c7c1899b914e6bc11e0d63b01106a2b4e7']];
  for(const [i,[path,expected]]of pins.entries()){
    const file=join(directory,'public-'+i+'.php'),bytes='SYNTHETIC_PINNED_PUBLIC_'+i;
    writeFileSync(file,bytes,{mode:0o600});source=source.replace("'"+path+"'",JSON.stringify(file)).replace(expected,digest(bytes));
  }
  const copy=join(directory,'observer.php'),journal=join(directory,'child-query.jsonl');
  writeFileSync(copy,source,{mode:0o600});writeFileSync(journal,'',{mode:0o600});
  const prelude=String.raw`function wp_get_environment_type(){return 'local';}function wp_unslash($v){return stripslashes($v);}
require $argv[1];putenv('MRN_DISPOSABLE_API_FIXTURE=1');
$_SERVER['HTTP_HOST']='child.fixture.example.invalid';
$_POST=['function'=>'code_snippet','action'=>'run_snippet_v2','request'=>addslashes(json_encode(['protocol_version'=>2,'type'=>'R','slug'=>'mrn_content_ops','request_ref'=>'11111111-2222-4333-8444-555555555555']))];
function exact_query($sql){$before=$_POST;$value=MRN_Seopress_Operational_Observer::content_query($sql);if($value!==$sql||$_POST!==$before)throw new RuntimeException('Original SQL or packet changed');}
function wp_update_post($sql){exact_query($sql);}`;
  const php=code=>spawnSync('php',['-r',prelude+code,copy],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  const meta='SELECT meta_key, meta_value FROM wp_postmeta WHERE post_id = 5 ORDER BY meta_id LIMIT 2001';
  const settings="SELECT option_name, CASE WHEN OCTET_LENGTH(option_value) <= 262144 THEN option_value ELSE NULL END AS option_value FROM wp_options WHERE option_name IN ('seopress_instant_indexing_option_name','seopress_can_post_redirect','seopress_advanced_option_name','seopress_toggle','_transient__seopress_freeze_dates_5','_transient_timeout__seopress_freeze_dates_5') ORDER BY option_name FOR UPDATE";
  const keywords='SELECT id, post_id, word, count, tf + 0e0 AS tf FROM '+String.fromCharCode(96)+'wp_seopress_significant_keywords'+String.fromCharCode(96)+' ORDER BY id LIMIT 50001 FOR UPDATE';
  const update='UPDATE '+String.fromCharCode(96)+'wp_posts'+String.fromCharCode(96)+" SET "+String.fromCharCode(96)+'post_title'+String.fromCharCode(96)+" = 'SYNTHETIC_PRIVATE_CONTENT' WHERE "+String.fromCharCode(96)+'ID'+String.fromCharCode(96)+' = 5';
  const literal=x=>JSON.stringify(x),invoke=x=>'exact_query('+literal(x)+');';
  try{
    const code=[invoke(meta),invoke(settings),invoke(keywords),'wp_update_post('+literal(update)+');',invoke(meta),"exact_query('ROLLBACK');",
      "exact_query('UNRECOGNIZED_SYNTHETIC_PRIVATE_SQL');echo json_encode(MRN_Seopress_Operational_Observer::query_snapshot());"].join('');
    const result=php(code);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
    const allEvents=JSON.parse(result.stdout),events=allEvents.filter(x=>x.kind==='content-query-attempt'),unbound=allEvents.filter(x=>x.kind==='content-query-result');assert.equal(unbound.length,2);assert.ok(unbound.every(x=>x.resultVerified===false&&x.previousQueryBound===false));assert.deepEqual(events.map(x=>x.sqlClass),['parity-meta','compat-settings','compat-keywords','target-post-update','parity-meta','transaction-rollback']);
    assert.deepEqual(events.map(x=>x.sequence),[1,2,3,4,5,6]);assert.equal(events[3].saveStack,true);assert.equal(events[4].saveStack,false);
    assert.equal(events[1].targetMatches,true);assert.equal(events[1].locking,true);assert.equal(events[2].targetMatches,false);
    assert.doesNotMatch(result.stdout,/PRIVATE|SELECT|UPDATE|wp_posts|observer\.php/);nativeSeopressContentQueryWitness(allEvents);
    const valid=readFileSync(journal,'utf8');
    for(const setup of ["$_POST['function']='foreign';","$_POST['action']='foreign';","$_SERVER['HTTP_HOST']='foreign.example.invalid';",
      "$_POST['request']='{}';","putenv('MRN_DISPOSABLE_API_FIXTURE=0');"]){
      const denied=php(setup+invoke(meta));assert.equal(denied.status,0,denied.stderr);assert.equal(readFileSync(journal,'utf8'),valid);
    }
    chmodSync(journal,0o644);const mode=php(invoke(meta));assert.equal(mode.status,0,mode.stderr);chmodSync(journal,0o600);
    const hard=join(directory,'hard');linkSync(journal,hard);assert.equal(php(invoke(meta)).status,0);assert.notEqual(php('MRN_Seopress_Operational_Observer::query_snapshot();').status,0);unlinkSync(hard);
    writeFileSync(journal,'');const cap=php('for($i=0;$i<70;$i++)'+invoke(meta)+'echo json_encode(MRN_Seopress_Operational_Observer::query_snapshot());');
    assert.equal(cap.status,0,cap.stderr);const bounded=JSON.parse(cap.stdout);assert.equal(bounded.length,64);assert.equal(bounded[63].sqlClass,'observation-limit');
    writeFileSync(journal,valid);writeFileSync(join(directory,'public-0.php'),'CHANGED_PUBLIC_COPY');assert.equal(php(invoke(meta)).status,0);assert.equal(readFileSync(journal,'utf8'),valid);
    for(const invalid of ['not-json\n',JSON.stringify({...events[0],rawSQL:'SYNTHETIC_PRIVATE_SQL'})+'\n',JSON.stringify({...events[0],sequence:2})+'\n']){
      writeFileSync(journal,invalid);assert.notEqual(php('MRN_Seopress_Operational_Observer::query_snapshot();').status,0);
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('closed query witness rejects missing, injected, reordered and unbounded diagnostic metadata',()=>{
  const event={schema:1,kind:'content-query-attempt',requestRefSha256:'a'.repeat(64),sequence:1,sqlClass:'parity-meta',targetMatches:true,locking:false,saveStack:false};
  assert.deepEqual(nativeSeopressContentQueryWitness([event]),{schema:1,attemptsOnly:true,executionProof:false,events:[event]});
  for(const events of [[],null,[{...event,rawSQL:'PRIVATE'}],[{...event,sqlClass:'SELECT PRIVATE'}],[{...event,sequence:2}],[{...event,locking:1}],[{...event,requestRefSha256:'bad'}],Array(257).fill(event)])
    assert.throws(()=>nativeSeopressContentQueryWitness(events));
  const source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8');
  const callback=source.split('public static function content_query( $sql ) {')[1].split('public static function query_snapshot()')[0];
  assert.ok(!callback.includes('$wpdb'));assert.ok(!callback.includes('self::row('));assert.ok(callback.includes('DEBUG_BACKTRACE_IGNORE_ARGS, 32'));
  assert.ok(source.includes("'query'             => array( 'content_query', 1 )"));
});

test('query result observer binds previous typed SELECT results before every next query without database calls',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-query-result-'));chmodSync(directory,0o700);
  let source=readFileSync(new URL('./runtime/class-mrn-seopress-operational-observer.php',import.meta.url),'utf8').replace("'/fixture-control/seopress-operations'",JSON.stringify(directory));
  const pins=[['/tmp/mrn-seopress-posts.php','4336234f588fa7192a46429c775daa75b7b99776f70df1274419b93920cab6b3'],
    ['/tmp/mrn-seopress-helper.php','83893849e4beb91b1bfba40cbff529b20c6377a12abcbf31e64c1f23b7c21684'],
    ['/tmp/mrn-content-parity.php','0edd7d26728a8215d65a4f4c259e50c7c1899b914e6bc11e0d63b01106a2b4e7']];
  for(const [i,[path,expected]]of pins.entries()){
    const file=join(directory,'public-'+i+'.php'),bytes='SYNTHETIC_PUBLIC_'+i;
    writeFileSync(file,bytes,{mode:0o600});source=source.replace("'"+path+"'",JSON.stringify(file)).replace(expected,digest(bytes));
  }
  const copy=join(directory,'observer.php'),journal=join(directory,'child-query.jsonl');
  writeFileSync(copy,source,{mode:0o600});writeFileSync(journal,'',{mode:0o600});
  const program=String.raw`function wp_get_environment_type(){return 'local';}function wp_unslash($v){return stripslashes($v);}
function is_serialized($s){return is_string($s)&&preg_match('/^a:[0-9]+:/',$s);}
final class wpdb {public $last_query='';public $last_result=[];public $last_error='';public $num_rows=0;}
$wpdb=new wpdb();require $argv[1];putenv('MRN_DISPOSABLE_API_FIXTURE=1');
$_SERVER['HTTP_HOST']='child.fixture.example.invalid';$ref='11111111-2222-4333-8444-555555555555';
$_POST=['function'=>'code_snippet','action'=>'run_snippet_v2','request'=>addslashes(json_encode(['protocol_version'=>2,'type'=>'R','slug'=>'mrn_content_ops','request_ref'=>$ref]))];
$settings="SELECT option_name, CASE WHEN OCTET_LENGTH(option_value) <= 262144 THEN option_value ELSE NULL END AS option_value FROM wp_options WHERE option_name IN ('seopress_instant_indexing_option_name','seopress_can_post_redirect','seopress_advanced_option_name','seopress_toggle','_transient__seopress_freeze_dates_5','_transient_timeout__seopress_freeze_dates_5') ORDER BY option_name";
$keywords='SELECT id, post_id, word, count, tf + 0e0 AS tf FROM '.chr(96).'wp_seopress_significant_keywords'.chr(96).' ORDER BY id LIMIT 50001';
$schema='SHOW COLUMNS FROM '.chr(96).'wp_seopress_significant_keywords'.chr(96);
function send_query($sql,$rows){global $wpdb;$post=$_POST;$actual=MRN_Seopress_Operational_Observer::content_query($sql);if($actual!==$sql||$_POST!==$post)throw new RuntimeException('Mutation');
$wpdb->last_query=$sql;$wpdb->last_error='';$wpdb->last_result=array_map(static function($x){return(object)$x;},$rows);$wpdb->num_rows=count($rows);}
$settings_rows=[['option_name'=>'seopress_advanced_option_name','option_value'=>serialize([])],['option_name'=>'seopress_toggle','option_value'=>serialize(['toggle-instant-indexing'=>'0'])],['option_name'=>'seopress_instant_indexing_option_name','option_value'=>serialize(['secret_key'=>'PRIVATE_UNUSED_CREDENTIAL_CANARY'])]];
$rows=[['id'=>'1','post_id'=>'5','word'=>'PRIVATE_WORD_ALPHA','count'=>'2','tf'=>'0.5'],['id'=>'2','post_id'=>'6','word'=>'PRIVATE_SENTINEL_WORD','count'=>'1','tf'=>'0.25']];
$mode=$argv[2];$settings_rows[]=['option_name'=>'seopress_can_post_redirect','option_value'=>serialize([])];
if($mode==='six-rows'){$settings_rows[]=['option_name'=>'_transient__seopress_freeze_dates_5','option_value'=>'PRIVATE_FREEZE_VALUE'];$settings_rows[]=['option_name'=>'_transient_timeout__seopress_freeze_dates_5','option_value'=>'12345'];}
send_query($settings,$settings_rows);
if($mode==='elapsed'){$r=new ReflectionProperty('MRN_Seopress_Operational_Observer','query_started');$r->setAccessible(true);$r->setValue(null,['ref'=>hash('sha256',$ref),'clock'=>hrtime(true)-11000000000]);}
send_query($schema,[['Field'=>'id','Type'=>'bigint(20)','Null'=>'NO','Key'=>'PRI','Default'=>null,'Extra'=>'auto_increment']]);
send_query($keywords,$rows);
if($mode==='mismatched-sql')$wpdb->last_query='SELECT FOREIGN_PRIVATE_SQL';
if($mode==='sql-error')$wpdb->last_error='PRIVATE_DATABASE_ERROR';
if($mode==='wrong-count')$wpdb->num_rows=999;
if($mode==='wrong-row-type')$wpdb->last_result=[$rows[0],$rows[1]];
if($mode==='wrong-column')$wpdb->last_result[0]->extra='PRIVATE_FIELD';
send_query('SELECT unrelated_intervening_query',[]);
$rows[0]['id']='3';send_query($keywords.' FOR UPDATE',$rows);send_query('SELECT another_unclassified_query',[]);
$rows[0]['tf']='0.25';$rows[1]['count']='2';send_query($keywords.' FOR UPDATE',$rows);send_query('ROLLBACK',[]);
echo json_encode(MRN_Seopress_Operational_Observer::query_snapshot());`;
  const run=mode=>spawnSync('php',['-r',program,copy,mode],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  try{
    for(const mode of ['positive','mismatched-sql','sql-error','wrong-count','wrong-row-type','wrong-column','elapsed','six-rows']){
      writeFileSync(journal,'');const result=run(mode);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
      const events=JSON.parse(result.stdout),results=events.filter(x=>x.kind==='content-query-result');
      nativeSeopressContentQueryWitness(events);assert.equal(results.length,5);
      const [settings,schema,first,second,third]=results;
      assert.equal(settings.resultVerified,true);
      if(mode==='six-rows'){assert.equal(settings.rowCount,6);assert.equal(settings.freezeTransientRows,2);assert.equal(settings.helperStateEligible,false);assert.equal(settings.stateSha256,null);}
      else{assert.equal(settings.analysisDisabled,false);assert.equal(settings.freezeTransientRows,0);assert.equal(settings.helperStateEligible,true);assert.equal(settings.stateSha256,digest(JSON.stringify({analysis_disabled:false,automatic_submission:false,indexing_toggle:'0',notices:[]})));}
      assert.equal(schema.resultVerified,true);assert.match(schema.schemaSha256,/^[a-f0-9]{64}$/);
      if(mode==='positive'||mode==='elapsed'||mode==='six-rows'){
        assert.equal(first.resultVerified,true);assert.equal(first.targetCount,1);assert.equal(first.unrelatedCount,1);
        assert.notEqual(first.ownSha256,second.ownSha256);assert.equal(first.ownSemanticSha256,second.ownSemanticSha256);
        assert.equal(first.unrelatedSha256,second.unrelatedSha256);assert.notEqual(second.ownSemanticSha256,third.ownSemanticSha256);
        assert.notEqual(second.unrelatedSha256,third.unrelatedSha256);
      }else{assert.equal(first.resultVerified,false);assert.equal(first.ownSemanticSha256,null);}
      if(mode==='mismatched-sql')assert.equal(first.previousQueryBound,false);
      if(mode==='sql-error')assert.equal(first.sqlErrorPresent,true);
      if(mode==='elapsed')assert.ok(first.elapsedLowerBoundMicros>=11000000);
      assert.ok(settings.elapsedLowerBoundMicros>=0);assert.doesNotMatch(result.stdout,/PRIVATE_|SELECT|option_name|wp_seopress|last_query|post_id/);
      const tampered=structuredClone(events);tampered.find(x=>x.kind==='content-query-result').rawOption='PRIVATE_CANARY';
      assert.throws(()=>nativeSeopressContentQueryWitness(tampered));
    }
    const callback=source.split('private static function query_result() {')[1].split('public static function content_query(')[0];
    for(const forbidden of ['->query(','->get_results(','get_option(','seopress_pro_get_service(','seopress_get_service(','retrieveSignificantKeywords('])assert.ok(!callback.includes(forbidden),forbidden);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
