// Optional existing-fixture qualification only; never an owner-site admission.
import assert from 'node:assert/strict';
import { readFileSync, lstatSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from '../../src/contracts.mjs';

export const seopressProviderCommit = 'db210b66b13bdd708e75258431f2f0dcf22d6441';
export const seopressPublicToggleKeys = Object.freeze(['toggle-titles', 'toggle-xml-sitemap', 'toggle-social',
  'toggle-google-analytics', 'toggle-instant-indexing', 'toggle-advanced', 'toggle-dublin-core',
  'toggle-local-business', 'toggle-rich-snippets', 'toggle-breadcrumbs', 'toggle-robots', 'toggle-llms',
  'toggle-404', 'toggle-bot', 'toggle-inspect-url', 'toggle-ai', 'toggle-ai-assistant']);

export function seopressPublicToggle(value) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'SEOPRESS_PUBLIC_TOGGLE_SHAPE');
  assert.deepEqual(Object.keys(value).sort(), [...seopressPublicToggleKeys].sort(), 'SEOPRESS_PUBLIC_TOGGLE_KEYS');
  for (const key of seopressPublicToggleKeys) assert.equal(value[key], key === 'toggle-instant-indexing' ? '0' : '1', 'SEOPRESS_PUBLIC_TOGGLE_VALUE');
  return value;
}

export function seopressRuntimeSources(original, runtime) {
  assert.equal(runtime.schema, 1);
  assert.deepEqual(Object.keys(runtime).sort(), ['provider', 'providerFixture', 'runner', 'schema']);
  for (const key of ["provider", "runner", "providerFixture"]) assert.deepEqual(Object.keys(runtime[key]).sort(), ["commit", "repository"]);
  assert.equal(original.provider.repository, runtime.provider.repository);
  assert.equal(original.runner.repository, runtime.runner.repository);
  assert.equal(runtime.provider.commit, '32cd685e1d50ae7edce98d553446499e9138e08c');
  assert.equal(runtime.providerFixture.repository, original.provider.repository);
  assert.equal(runtime.providerFixture.commit, '5e5e621759bd4bb596f1c9903ab77936fe087969');
  assert.equal(runtime.runner.commit, '8123d83fa9c8e0bcdabccac26637aea7e94798c2');
  return { ...original, provider: { ...runtime.provider, commit: seopressProviderCommit }, runner: runtime.runner, providerFixture: runtime.providerFixture };
}

export function nativeSeopressPreflightPhp({ siteId, postId, preflightSha256, renderOptions }) {
  assert.ok(Number.isSafeInteger(siteId) && siteId > 0 && Number.isSafeInteger(postId) && postId > 0);
  assert.match(preflightSha256, /^[a-f0-9]{64}$/);
  assert.ok(Array.isArray(renderOptions) && renderOptions.length <= 20
    && renderOptions.includes('seopress_toggle') && renderOptions.every(x => /^[A-Za-z0-9_]{1,100}$/.test(x) && !/secret|password|credential|token|auth|salt|cron|transient|api_?key|license|cookie|session/i.test(x)));
  const input = Buffer.from(JSON.stringify({ siteId, postId, renderOptions })).toString('base64');
  // Only this fixed, checksum-bound fixture function crosses normal MainWP signing.
  const child = `$p='/tmp/mrn-seopress-preflight.php';if(!is_file($p)||is_link($p)||hash_file('sha256',$p)!=='${preflightSha256}')throw new RuntimeException('Exact read-only fixture preflight required');$f=require $p;$i=json_decode(base64_decode('${input}',true),true);echo wp_json_encode($f($i['siteId'],$i['postId'],$i['renderOptions']));`;
  return `$s=MRN_MainWP_Operations_API::get_website(${siteId});if(is_wp_error($s)||untrailingslashit($s->url)!=='https://child.fixture.example.invalid')throw new RuntimeException('Exact registered Child required');$ref=wp_generate_uuid4();$r=MRN_MainWP_Code_Transport::fetch_content($s,array('action'=>'run_snippet_v2','request'=>wp_json_encode(array('protocol_version'=>2,'request_ref'=>$ref,'slug'=>'mrn_seopress_preflight','type'=>'R','code'=>base64_decode('${Buffer.from(child).toString('base64')}',true)))));if(is_wp_error($r)||($r['success']??false)!==true||($r['request_ref']??null)!==$ref||($r['status']??null)!=='succeeded'||!empty($r['output_truncated'])||!is_string($r['output']??null))throw new RuntimeException('Signed factory preflight refused');echo $r['output'];`;
}

export function seopressPreflightFailure(value) {
  if (value?.result === 'PASS') return null;
  const stages=['source-integrity','real-inspection','real-parity','read-only-helper-factory'];
  const classes=['Error','TypeError','RuntimeException','Exception','ParseError','ValueError'];
  const sources=['seopress-native-preflight.php','mrn-seopress-helper.php','mrn-seopress-posts.php','mrn-content-parity.php'];
  const before=value?.fingerprintsBefore,after=value?.fingerprintsAfter;
  const tables=before&&typeof before==='object'&&!Array.isArray(before)?Object.keys(before):[];
  const tableNamesValid=tables.length>0&&tables.length<=120&&tables.every(name=>/^[A-Za-z0-9_]{1,191}$/.test(name));
  return { result:'FAIL',code:'SEOPRESS_NATIVE_FACTORY_REFUSED',stage:stages.includes(value?.stage)?value.stage:'withheld',
    errorClass:classes.includes(value?.errorClass)?value.errorClass:null,
    errorMessageSha256:/^[a-f0-9]{64}$/.test(value?.errorMessageSha256??'')?value.errorMessageSha256:null,
    sourceBasename:sources.includes(value?.sourceBasename)?value.sourceBasename:null,
    sourceLine:Number.isSafeInteger(value?.sourceLine)&&value.sourceLine>0&&value.sourceLine<=10000?value.sourceLine:null,
    realInspection:typeof value?.realInspection==='boolean'?value.realInspection:null,
    realParity:typeof value?.realParity==='boolean'?value.realParity:null,
    compatible:typeof value?.compatible==='boolean'?value.compatible:null,
    allTablesUnchanged:typeof value?.allTablesUnchanged==='boolean'?value.allTablesUnchanged:null,
    tableCount:tableNamesValid?tables.length:null,
    changedTables:tableNamesValid&&after&&typeof after==='object'&&!Array.isArray(after)
      ?tables.filter(name=>JSON.stringify(before[name])!==JSON.stringify(after[name])).sort():[] };
}

export function seopressOptionSnapshot(value) {
  assert.ok(value&&typeof value==='object'&&!Array.isArray(value));
  const names=Object.keys(value);assert.ok(names.length>0&&names.length<=512);
  assert.ok(Buffer.byteLength(JSON.stringify(value))<=49152);
  const ids=new Set();
  for(const name of names){
    const redacted=/^redacted:[a-f0-9]{64}$/.test(name);
    assert.ok(redacted||/^[A-Za-z_][A-Za-z0-9_.-]{0,190}$/.test(name)
      && !/secret|password|credential|token|nonce|auth|license|api[_-]?key|access[_-]?key|private|salt|cookie|session|(?:^|[_.-])keys?(?:$|[_.-])|[a-f0-9]{24,}|[0-9]{12,}/i.test(name)
      && !/(?:^|[_.-])[A-Za-z0-9]{24,}(?:$|[_.-])|^(?=.{24,}$)(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])/.test(name));
    const row=value[name];assert.ok(Array.isArray(row)&&row.length===5);
    assert.ok(Number.isSafeInteger(row[0])&&row[0]>0&&!ids.has(row[0]));ids.add(row[0]);
    assert.ok(Number.isSafeInteger(row[1])&&row[1]>=0&&row[1]<=8388608);
    assert.match(row[2],/^[a-f0-9]{64}$/);assert.match(row[3],/^[a-f0-9]{64}$/);
    assert.ok(['yes','no','auto','auto-on','auto-off','on','off'].includes(row[4]));
  }
  return value;
}
export function seopressOptionDifference(before,after) {
  seopressOptionSnapshot(before);seopressOptionSnapshot(after);
  const added=Object.keys(after).filter(name=>!Object.hasOwn(before,name)).sort();
  const removed=Object.keys(before).filter(name=>!Object.hasOwn(after,name)).sort();
  const changed=Object.keys(before).filter(name=>Object.hasOwn(after,name)&&JSON.stringify(before[name])!==JSON.stringify(after[name])).sort();
  return {added:added.map(name=>({name,after:after[name]})),removed:removed.map(name=>({name,before:before[name]})),
    changed:changed.map(name=>({name,before:before[name],after:after[name]}))};
}
export function seopressOptionsObservation(baseline,afterReads,afterInterval,elapsedMs) {
  assert.ok(Number.isSafeInteger(elapsedMs)&&elapsedMs>=180000&&elapsedMs<=300000);
  const frames=[baseline,afterReads,afterInterval];
  for(const frame of frames){assert.equal(frame.result,'PASS');seopressOptionSnapshot(frame.optionSnapshot);}
  const difference=frame=>({changedTables:Object.keys(baseline.tableFingerprints).filter(name=>JSON.stringify(baseline.tableFingerprints[name])!==JSON.stringify(frame.tableFingerprints[name])).sort(),
    options:seopressOptionDifference(baseline.optionSnapshot,frame.optionSnapshot)});
  return {scope:'NOT_FULL_ACCEPTANCE',diagnosticOnly:true,executionAuthority:false,qaInvocations:0,backupStarts:0,
    observationIntervalMs:180000,elapsedMs,baseline,afterSevenReads:afterReads,afterObservation:afterInterval,
    differences:{afterSevenReads:difference(afterReads),afterObservation:difference(afterInterval)}};
}

export const seopressCoreSources = Object.freeze({
  'theme.php':'b32dd01a7df72ad34fd6770ace7db730759fc0e5bd06b9ed82a3c7c92da428e9',
  'global-styles-and-settings.php':'45b501595e73a72b29719b141ff27b8c8b926409052f3e6ec6c5e957bdbaddfb'
});
const cacheWriters = {
  'theme_mods_mrn-qa-fixture':{function:'wp_get_custom_css_post',source:'theme.php',sourceSha256:seopressCoreSources['theme.php']},
  '_transient_wp_styles_for_blocks':{function:'wp_add_global_styles_for_blocks',source:'global-styles-and-settings.php',sourceSha256:seopressCoreSources['global-styles-and-settings.php']}
};
const seopressBaseTables = Object.freeze(['wp_commentmeta','wp_comments','wp_links','wp_mainwp_child_changes_logs',
  'wp_mainwp_child_changes_meta','wp_options','wp_postmeta','wp_posts','wp_seopress_ai_conversations',
  'wp_seopress_content_analysis','wp_seopress_seo_issues','wp_seopress_significant_keywords','wp_seopress_site_audit_history',
  'wp_term_relationships','wp_term_taxonomy','wp_termmeta','wp_terms','wp_usermeta','wp_users'].sort());

export function seopressFixtureTableNames(nativeBackup = false) {
  assert.equal(typeof nativeBackup, 'boolean');
  return Object.freeze([...seopressBaseTables, ...(nativeBackup ? ['wp_mainwp_child_backup_task'] : [])].sort());
}

export function seopressNativeBackupSchemaProof(value) {
  if (value === null || value === undefined) return null;
  assert.ok(value && typeof value === 'object' && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), ['schema','source_sha256','table','version','initial_state','rows',
    'column_count','index_count','engine','columns_verified','indexes_verified','version_nonautoload','schema_sha256'].sort());
  assert.equal(value.schema, 1); assert.equal(value.source_sha256, '99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3');
  assert.equal(value.table, 'wp_mainwp_child_backup_task'); assert.equal(value.version, '1.2.0');
  assert.ok(['absent','empty'].includes(value.initial_state)); assert.equal(value.rows, 0);
  assert.equal(value.column_count, 14); assert.equal(value.index_count, 4); assert.equal(value.engine, 'InnoDB');
  for (const key of ['columns_verified','indexes_verified','version_nonautoload']) assert.equal(value[key], true);
  assert.match(value.schema_sha256, /^[a-f0-9]{64}$/);
  return structuredClone(value);
}

function seopressExpectedTables(value) {
  assert.ok(Array.isArray(value));
  const native = value.includes('wp_mainwp_child_backup_task');
  assert.deepEqual(value, seopressFixtureTableNames(native), 'SEOPRESS_EXPECTED_TABLE_INVENTORY');
  return value;
}

function frameCheck(frame, expectedTables = seopressFixtureTableNames()) {
  seopressOptionSnapshot(frame.optionSnapshot);
  const tables=Object.keys(frame.tableFingerprints).sort();assert.deepEqual(tables,seopressExpectedTables(expectedTables),'SEOPRESS_TABLE_INVENTORY');
  const options=tables.filter(x=>x.endsWith('_options'));assert.equal(options.length,1);
  assert.equal(frame.tableFingerprints[options[0]].rows,Object.keys(frame.optionSnapshot).length);
  assert.match(frame.optionSchema.templateSha256,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(frame.optionSchema.autoIncrement)&&frame.optionSchema.autoIncrement>Math.max(...Object.values(frame.optionSnapshot).map(x=>x[0])));
  for(const role of ['child','dashboard'])assert.ok(Array.isArray(frame.operationalJournal[role])&&frame.operationalJournal[role].length<=512);
  return options[0];
}
export function qualifySeopressWarmup(before,after,expectedTables=seopressFixtureTableNames()) {
  const options=frameCheck(before,expectedTables);assert.equal(frameCheck(after,expectedTables),options);
  assert.deepEqual(Object.keys(before.tableFingerprints).sort(),Object.keys(after.tableFingerprints).sort());
  for(const table of Object.keys(before.tableFingerprints))if(table!==options)assert.deepEqual(after.tableFingerprints[table],before.tableFingerprints[table],'SEOPRESS_WARMUP_PROTECTED_TABLE');
  assert.deepEqual(after.optionSchema,before.optionSchema);
  assert.equal(after.tableFingerprints[options].schema_sha256,before.tableFingerprints[options].schema_sha256);
  const difference=seopressOptionDifference(before.optionSnapshot,after.optionSnapshot);
  assert.deepEqual(difference.added,[]);assert.deepEqual(difference.removed,[]);
  assert.deepEqual(difference.changed.map(x=>x.name).sort(),Object.keys(cacheWriters).sort());
  assert.deepEqual(after.operationalJournal.dashboard,before.operationalJournal.dashboard);
  assert.deepEqual(after.operationalJournal.child.slice(0,before.operationalJournal.child.length),before.operationalJournal.child);
  const events=after.operationalJournal.child.slice(before.operationalJournal.child.length);
  assert.equal(events.length,2);
  for(const change of difference.changed){
    const matches=events.filter(x=>x.cacheName===change.name);assert.equal(matches.length,1);
    const event=matches[0];assert.deepEqual(Object.keys(event).sort(),['after','before','cacheName','kind','optionNameSha256','writer']);
    assert.equal(event.kind,'updated');assert.equal(event.optionNameSha256,digest(change.name));
    assert.deepEqual(event.before,change.before);assert.deepEqual(event.after,change.after);assert.deepEqual(event.writer,cacheWriters[change.name]);
    assert.equal(change.before[0],change.after[0]);assert.equal(change.before[4],change.after[4]);
  }
  const mods=difference.changed.find(x=>x.name==='theme_mods_mrn-qa-fixture');
  assert.equal(mods.before[1],38);assert.equal(mods.before[2],digest('a:1:{s:18:"nav_menu_locations";a:0:{}}'));
  assert.equal(mods.after[1],69);assert.equal(mods.after[2],digest('a:2:{s:18:"nav_menu_locations";a:0:{}s:18:"custom_css_post_id";i:-1;}'));
  return {result:'PASS',scope:'prebaseline-genuine-frontend-cache-initialization',httpGetCount:1,
    sourceBytes:seopressCoreSources,before,after,changes:difference,onlyTwoLazyCacheRowsChanged:true};
}
export function qualifySeopressOperationalChanges(before,after,siteId,intervalOnly=false,expectedTables=seopressFixtureTableNames()) {
  assert.equal(typeof intervalOnly,'boolean','SEOPRESS_INTERVAL_MODE');
  const options=frameCheck(before,expectedTables);assert.equal(frameCheck(after,expectedTables),options);
  assert.deepEqual(Object.keys(after.tableFingerprints).sort(),Object.keys(before.tableFingerprints).sort());
  for(const table of Object.keys(before.tableFingerprints))if(table!==options)assert.deepEqual(after.tableFingerprints[table],before.tableFingerprints[table],'SEOPRESS_PROTECTED_TABLE_MUTATION');
  assert.deepEqual(after.optionSchema.templateSha256,before.optionSchema.templateSha256,'SEOPRESS_OPTIONS_SCHEMA_CHANGED');
  const difference=seopressOptionDifference(before.optionSnapshot,after.optionSnapshot);
  assert.deepEqual(difference.removed,[],'SEOPRESS_OPTIONS_DELETED');assert.deepEqual(difference.changed,[],'SEOPRESS_OLD_OPTIONS_CHANGED');
  for(const role of ['child','dashboard'])assert.deepEqual(after.operationalJournal[role].slice(0,before.operationalJournal[role].length),before.operationalJournal[role]);
  const added=after.operationalJournal.child.slice(before.operationalJournal.child.length);
  const returned=after.operationalJournal.dashboard.slice(before.operationalJournal.dashboard.length);
  assert.equal(added.length,difference.added.length);assert.equal(returned.length,added.length);
  const nonces=new Set(),requests=new Set(),refs=new Set(),names=new Set();
  const stackBinding=digest('extra_execution:mrn_stack_report_action=report:optimize=1');
  const stackCaller='88a533875478feef3601988ef03c033fb92e9c123cbccc3ae855ca3cb870ba75';
  for(const record of after.operationalJournal.child.filter(x=>x.kind==='replay')){
    assert.ok(['code_snippet','extra_execution'].includes(record.function),'SEOPRESS_REPLAY_FUNCTION');
    for(const [key,set]of [['nonceSha256',nonces],['signatureBytesSha256',requests]]){
      assert.match(record[key],/^[a-f0-9]{64}$/);assert.ok(!set.has(record[key]),'SEOPRESS_REPLAY_DUPLICATE');set.add(record[key]);
    }
    if(record.function==='code_snippet'){
      assert.match(record.requestRefSha256,/^[a-f0-9]{64}$/);assert.ok(!refs.has(record.requestRefSha256),'SEOPRESS_REPLAY_DUPLICATE');refs.add(record.requestRefSha256);
    }else{
      assert.equal(record.nativeContract,'stack-runtime-report');assert.equal(record.requestBindingSha256,stackBinding);
      assert.equal(Object.hasOwn(record,'requestRefSha256'),false);
    }
  }
  const dashboardNonces=new Set();
  if(intervalOnly)for(const record of before.operationalJournal.dashboard){
    if(typeof record.nonceSha256==='string'&&/^[a-f0-9]{64}$/.test(record.nonceSha256))dashboardNonces.add(record.nonceSha256);
  }
  for(const record of intervalOnly?returned:after.operationalJournal.dashboard){
    assert.equal(record.kind,'native-return');assert.match(record.nonceSha256,/^[a-f0-9]{64}$/);
    assert.ok(!dashboardNonces.has(record.nonceSha256));dashboardNonces.add(record.nonceSha256);
  }
  const sorted=[...added].sort((a,b)=>a.row[0]-b.row[0]);
  for(const [index,record]of sorted.entries()){
    const stack=record.function==='extra_execution';
    const common=['createdAt','function','kind','nonceSha256','optionNameSha256','requestStartedAt','row','signatureBytesSha256','signatureMode','verifiedCoreSourceSha256'];
    assert.deepEqual(Object.keys(record).sort(),[...common,...(stack?['nativeContract','requestBindingSha256']:['requestRefSha256'])].sort());
    assert.equal(record.kind,'replay');assert.ok(['code_snippet','extra_execution'].includes(record.function));
    assert.equal(record.verifiedCoreSourceSha256,'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656');
    assert.equal(record.signatureMode,'native-legacy');
    assert.equal(record.optionNameSha256,digest('mainwp_child_request_id_'+record.signatureBytesSha256));
    assert.ok(!names.has(record.optionNameSha256));names.add(record.optionNameSha256);
    const option=difference.added.filter(x=>x.name==='redacted:'+record.optionNameSha256);assert.equal(option.length,1);assert.deepEqual(option[0].after,record.row);
    assert.equal(record.row[0],before.optionSchema.autoIncrement+index,'SEOPRESS_REPLAY_ID_ACCOUNTING');
    assert.equal(record.row[1],10);assert.equal(record.row[2],digest(String(record.createdAt)));assert.equal(record.row[4],'off');
    assert.ok(Number.isSafeInteger(record.createdAt)&&Number.isSafeInteger(record.requestStartedAt)&&record.createdAt>=record.requestStartedAt&&record.createdAt<=record.requestStartedAt+60);
    const matches=returned.filter(x=>x.nonceSha256===record.nonceSha256);assert.equal(matches.length,1);
    const match=matches[0],returnCommon=['function','kind','nonceSha256','siteId'];
    assert.equal(match.siteId,siteId);assert.equal(match.function,record.function);
    if(stack){
      assert.deepEqual(Object.keys(match).sort(),[...returnCommon,'nativeContract','requestBindingSha256','callerSourceSha256','responseShape','outputMetadataPresent'].sort());
      assert.equal(match.nativeContract,'stack-runtime-report');assert.equal(match.requestBindingSha256,stackBinding);
      assert.equal(match.callerSourceSha256,stackCaller);assert.equal(match.responseShape,'stack-report-empty');
      assert.equal(typeof match.outputMetadataPresent,'boolean');
    }else if(match.responseShape==='snippet-v2-read-error'){
      assert.deepEqual(Object.keys(match).sort(),[...returnCommon,'requestRefSha256','responseShape','transportSuccess','errorCode','warningCodes','outputMetadataPresent'].sort());
      assert.equal(match.requestRefSha256,record.requestRefSha256);assert.equal(match.transportSuccess,false);
      assert.ok(['invalid_request','execution_failed'].includes(match.errorCode));assert.deepEqual(match.warningCodes,[]);
      assert.equal(typeof match.outputMetadataPresent,'boolean');
    }else{
      assert.deepEqual(Object.keys(match).sort(),[...returnCommon,'requestRefSha256','status','transportSuccess'].sort());
      assert.equal(match.requestRefSha256,record.requestRefSha256);
      assert.ok(['succeeded','failed'].includes(match.status));assert.equal(match.transportSuccess,true);
    }
  }
  assert.equal(after.optionSchema.autoIncrement,before.optionSchema.autoIncrement+added.length,'SEOPRESS_AUTO_INCREMENT_ACCOUNTING');
  if(!added.length)assert.deepEqual(after.tableFingerprints[options],before.tableFingerprints[options]);
  return {result:'PASS',scope:'content-protected-tables-strict-with-verified-native-replay-ledger',allTablesIdentical:false,
    rawTableFingerprintsBefore:before.tableFingerprints,rawTableFingerprintsAfter:after.tableFingerprints,
    optionSchemaBefore:before.optionSchema,optionSchemaAfter:after.optionSchema,operationalOptionDifferences:difference,
    authenticatedReplayRows:added,matchedNativeReturns:returned,allOldAndUnrelatedOptionsIdentical:true,
    protectedTablesIdentical:true,tableCount:expectedTables.length};
}

export function qualifySeopressPreflight(value, baseline, source, requireEmptyNativeSchema = true) {
  assert.equal(typeof requireEmptyNativeSchema,'boolean');
  if(value?.result!=='PASS')process.stderr.write(JSON.stringify({seopressFactoryDiagnostic:seopressPreflightFailure(value)})+'\n');
  assert.equal(value.result, 'PASS', 'SEOPRESS_FACTORY_REFUSED');
  assert.equal(value.sourceCommit, seopressProviderCommit);
  assert.equal(value.scope, 'signed-native-seopress-factory-preflight-only');
  assert.equal(value.compatible, true); assert.equal(value.realInspection, true); assert.equal(value.realParity, true);
  assert.equal(value.closuresInvoked, false); assert.equal(value.protectedEditingQualified, false);
  assert.equal(value.allTablesUnchanged, true);
  assert.deepEqual(value.fingerprintsBefore, value.fingerprintsAfter, 'SEOPRESS_PREFLIGHT_MUTATION');
  const tables = Object.keys(value.fingerprintsBefore).sort();
  const nativeBackupSchema = seopressNativeBackupSchemaProof(baseline.native_backup_schema);
  assert.deepEqual(tables,seopressFixtureTableNames(Boolean(nativeBackupSchema)),'SEOPRESS_PREFLIGHT_TABLE_INVENTORY');
  if (nativeBackupSchema) {
    const actual = value.fingerprintsBefore[nativeBackupSchema.table];
    assert.equal(actual.schema_sha256,nativeBackupSchema.schema_sha256,'SEOPRESS_NATIVE_BACKUP_SCHEMA_DRIFT');
    if (requireEmptyNativeSchema) assert.equal(actual.rows,0,'SEOPRESS_NATIVE_BACKUP_PREBASELINE_TASKS');
  }
  for (const row of Object.values(value.fingerprintsBefore)) {
    assert.ok(Number.isSafeInteger(row.rows) && row.rows >= 0 && row.rows <= 50000);
    assert.match(row.schema_sha256, /^[a-f0-9]{64}$/); assert.match(row.data_sha256, /^[a-f0-9]{64}$/);
  }
  for (const suffix of ['seopress_ai_conversations', 'seopress_content_analysis', 'seopress_seo_issues',
    'seopress_significant_keywords', 'seopress_site_audit_history']) assert.equal(tables.filter(name => name.endsWith(suffix)).length, 1);
  assert.equal(value.context.requestPath, '/wp-admin/admin-ajax.php');
  assert.equal(value.context.is_admin, true); assert.equal(value.context.doing_ajax, true);
  assert.equal(value.context.wp_cli, null); assert.equal(value.context.rest_request, null);
  assert.equal(value.context.plugins_loaded, 1); assert.equal(value.context.init, 1); assert.equal(value.context.admin_init, 0);
  const expected = JSON.parse(readFileSync(new URL('./seopress-context-callbacks.json', import.meta.url)));
  assert.equal(expected.dashboard_commit, 'a3f43bdbd3183ae046f9959bb60a6e7aeeb6e160');
  assert.equal(expected.child_commit, '68015d3b1fd0ecbbe3122bb076f91ed4590fe56f');
  const ordered = rows => [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
  assert.deepEqual(ordered(value.context.callbacks), ordered(expected.callbacks), 'SEOPRESS_NATIVE_CALLBACK_DRIFT');
  assert.equal(baseline.schema, 1); assert.equal(baseline.scenario, 'seopress-10.3-no-external-indexing');
  assert.equal(baseline.target_id, value.prepared.record_id);
  assert.ok(baseline.target_keyword_rows > 0 && baseline.unrelated_keyword_rows > 0);
  assert.equal(baseline.target_keyword_rows, value.prepared.target_count);
  assert.equal(baseline.unrelated_keyword_rows, value.prepared.row_count - value.prepared.target_count);
  assert.ok(value.prepared.target_count > 0 && value.prepared.row_count > value.prepared.target_count,
    'SEOPRESS_NON_TARGET_INDEX_REQUIRED');
  assert.equal(baseline.public_indexing_toggle, '0'); assert.equal(baseline.mainwp_logging, '0');
  assert.equal(baseline.production_modified, false); assert.equal(baseline.default_on_scenario_changed, false);
  assert.equal(source['child/content-seopress-compat.php'], '83893849e4beb91b1bfba40cbff529b20c6377a12abcbf31e64c1f23b7c21684');
  seopressOptionSnapshot(value.optionSnapshot);
  assert.deepEqual(value.runtimeCoreSources,seopressCoreSources);
  assert.ok(Number.isSafeInteger(value.optionSchema.autoIncrement));
  const optionsTable=tables.filter(name=>name.endsWith('_options'));assert.equal(optionsTable.length,1);
  assert.equal(Object.keys(value.optionSnapshot).length,value.fingerprintsAfter[optionsTable[0]].rows);
  return { result: 'PASS', providerCommit: seopressProviderCommit, protectedEditingQualified: false,
    exactNativeRecoveryPins: true, actualContext: value.context, tableNames: tables, nativeBackupSchema,
    tableFingerprints: value.fingerprintsAfter, optionSnapshot:value.optionSnapshot, optionSchema:value.optionSchema, runtimeCoreSources:value.runtimeCoreSources, baselineSha256: digest(baseline),
    targetKeywordRows: value.prepared.target_count, unrelatedKeywordRows: value.prepared.row_count - value.prepared.target_count,
    readOnlyFactoryPreflight: true, allTablesUnchanged: true, providerSourceMapSha256: digest(source) };
}


export function seopressRecoveryBinding(site, baseline, operation, actor) {
  assert.equal(site.site_url, 'https://child.fixture.example.invalid');
  assert.ok(Number.isSafeInteger(site.site_id) && site.site_id > 0);
  assert.match(operation?.id ?? '', /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.match(operation?.digest ?? '', /^[a-f0-9]{64}$/);
  assert.match(actor?.subject ?? '', /^google-oauth2\|[0-9]{1,64}$/);
  assert.match(actor?.googleSubject ?? '', /^[0-9]{1,64}$/);
  assert.equal(actor.subject, 'google-oauth2|' + actor.googleSubject);
  assert.ok(Number.isSafeInteger(baseline.target_id) && baseline.target_id > 0
    && Number.isSafeInteger(baseline.unrelated_id) && baseline.unrelated_id > 0 && baseline.unrelated_id !== baseline.target_id);
  return { site_id: site.site_id, site_url: site.site_url, operation_id: operation.id, digest: operation.digest,
    target_id: baseline.target_id, sentinel_id: baseline.unrelated_id,
    oauth_subject_sha256: digest(actor.subject), google_subject_sha256: digest(actor.googleSubject) };
}

export function seopressRestoreReceipt(value, binding, nonce, snapshotSha256, tableCount) {
  assert.match(nonce, /^[a-f0-9]{12}$/); assert.match(snapshotSha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(tableCount) && tableCount >= 19 && tableCount <= 120);
  assert.equal(value?.result, 'PASS', 'SEOPRESS_EXACT_RESTORE_REFUSED');
  assert.equal(value.stage, 'verified'); assert.equal(value.cleanup_verified, true);
  assert.equal(value.operation_id, binding.operation_id); assert.equal(value.digest, binding.digest);
  assert.equal(value.site_id, binding.site_id); assert.equal(value.nonce, nonce);
  assert.equal(value.snapshot_sha256, snapshotSha256); assert.equal(value.restored_tables, tableCount);
  assert.deepEqual(value.mismatches, []); assert.deepEqual(value.expected, value.observed);
  assert.match(value.archive_sha256, /^[a-f0-9]{64}$/); assert.match(value.claim_evidence_sha256, /^[a-f0-9]{64}$/);
  const counts = ['keyword_rows','target_post','target_meta','sentinel_post','sentinel_meta','target_keywords','sentinel_keywords','unrelated_keywords'];
  const groups = ['keyword_rows','target_post','target_meta','sentinel_post','sentinel_meta'];
  const columns = ['id','post_id','word','count','tf'];
  assert.deepEqual(Object.keys(value.observed).sort(), ['counts','hashes','keyword_column_hashes']);
  assert.deepEqual(Object.keys(value.observed.counts).sort(), counts.sort());
  assert.deepEqual(Object.keys(value.observed.hashes).sort(), groups.sort());
  assert.deepEqual(Object.keys(value.observed.keyword_column_hashes).sort(), columns.sort());
  for (const count of Object.values(value.observed.counts)) assert.ok(Number.isSafeInteger(count) && count >= 0 && count <= 50000);
  assert.ok(value.observed.counts.sentinel_keywords > 0 && value.observed.counts.unrelated_keywords > 0);
  for (const hash of [...Object.values(value.observed.hashes), ...Object.values(value.observed.keyword_column_hashes)])
    assert.match(hash, /^[a-f0-9]{64}$/);
  // Project only closed metadata. The source snapshot/raw values never enter artifacts.
  return { result: 'PASS', operationId: binding.operation_id, operationDigest: binding.digest, siteId: binding.site_id,
    nonceSha256: digest(nonce), archiveSha256: value.archive_sha256, claimEvidenceSha256: value.claim_evidence_sha256,
    snapshotSha256, restoredTables: value.restored_tables, summary: value.observed, cleanupVerified: true,
    exactKeywordIdsAndValuesRestored: true, targetAndSentinelPostMetadataRestored: true };
}

export function seopressDashboardCli(wrapper) {
  assert.equal(typeof wrapper,'string','SEOPRESS_OWNED_DASHBOARD_CLI_REQUIRED');
  const match=/^#!\/usr\/bin\/env bash\nset -euo pipefail\ndocker exec "(mrn-api-[0-9]+-[0-9]+-cli)" wp --allow-root --path=\/var\/www\/html "\$@"\n(?![\s\S])/.exec(wrapper);
  assert.ok(match,'SEOPRESS_OWNED_DASHBOARD_CLI_REQUIRED');
  return match[1];
}


export function seopressSnapshotCustodyPhp(operationId,snapshotSha256,size,sourceUid,sourceGid) {
  assert.match(operationId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.match(snapshotSha256,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(size)&&size>0&&size<=1048576);
  for(const value of[sourceUid,sourceGid])assert.ok(Number.isSafeInteger(value)&&value>=0&&value<=4294967295);
  return `$d='/fixture-private';$p=$d.'/seopress-preimage-${operationId}.json';$expected='${snapshotSha256}';$expected_size=${size};$source_uid=${sourceUid};$source_gid=${sourceGid};
$root_uid=0;$root_gid=0;
$refuse=static function(){throw new RuntimeException('SEOPRESS_PRIVATE_PREIMAGE_CUSTODY_REFUSED');};
if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!function_exists('posix_geteuid')||!function_exists('posix_getegid')||posix_geteuid()!==$root_uid||posix_getegid()!==$root_gid||!function_exists('lchown')||!function_exists('lchgrp'))$refuse();
clearstatcache(true,$p);$parent=@lstat($d);$s=@lstat($p);
if(!is_array($parent)||is_link($d)||is_link(dirname($d))||($parent['mode']&0170000)!==0040000||($parent['mode']&07777)!==0700||$parent['uid']!==$root_uid||$parent['gid']!==$root_gid)$refuse();
if(!is_array($s)||is_link($p)||($s['mode']&0170000)!==0100000||($s['mode']&07777)!==0600||$s['nlink']!==1||$s['size']!==$expected_size
||!(($s['uid']===$root_uid&&$s['gid']===$root_gid)||($s['uid']===$source_uid&&$s['gid']===$source_gid))||hash_file('sha256',$p)!==$expected)$refuse();
$keys=array('dev','ino','mode','nlink','uid','gid','size','mtime');$before=array_intersect_key($s,array_flip($keys));
if(($s['uid']!==$root_uid&&!lchown($p,$root_uid))||($s['gid']!==$root_gid&&!lchgrp($p,$root_gid)))$refuse();
clearstatcache(true,$p);$after=@lstat($p);$parent_after=@lstat($d);
if(!is_array($after)||!is_array($parent_after)||is_link($p)||is_link($d)||$after['uid']!==$root_uid||$after['gid']!==$root_gid)$refuse();
foreach(array('dev','ino','mode','nlink','size','mtime')as$key)if($after[$key]!==$s[$key])$refuse();
foreach(array('dev','ino','mode','nlink','uid','gid')as$key)if($parent_after[$key]!==$parent[$key])$refuse();
if(hash_file('sha256',$p)!==$expected)$refuse();
echo json_encode(array('result'=>'PASS','operation_sha256'=>hash('sha256','${operationId}'),'snapshot_sha256'=>$expected,'snapshot_bytes'=>$expected_size,
'actor_uid'=>posix_geteuid(),'actor_gid'=>posix_getegid(),'parent'=>array_intersect_key($parent,array_flip(array('mode','uid','gid'))),
'before'=>$before,'after'=>array_intersect_key($after,array_flip($keys)),'ownership_only_changed'=>true));`;
}

export function seopressSnapshotCustodyReceipt(value,operationId,snapshotSha256,size,sourceUid,sourceGid) {
  assert.deepEqual(Object.keys(value??{}).sort(),['result','operation_sha256','snapshot_sha256','snapshot_bytes','actor_uid','actor_gid','parent','before','after','ownership_only_changed'].sort());
  assert.equal(value.result,'PASS');assert.equal(value.operation_sha256,digest(operationId));
  assert.equal(value.snapshot_sha256,snapshotSha256);assert.equal(value.snapshot_bytes,size);
  assert.equal(value.actor_uid,0);assert.equal(value.actor_gid,0);assert.equal(value.ownership_only_changed,true);
  assert.deepEqual(value.parent,{mode:0o40700,uid:0,gid:0});
  const fields=['dev','ino','mode','nlink','uid','gid','size','mtime'];
  for(const state of['before','after']){
    assert.deepEqual(Object.keys(value[state]).sort(),[...fields].sort());
    for(const number of Object.values(value[state]))assert.ok(Number.isSafeInteger(number)&&number>=0);
    assert.equal(value[state].mode,0o100600);assert.equal(value[state].nlink,1);assert.equal(value[state].size,size);
  }
  const owner=value.before;
  assert.ok((owner.uid===0&&owner.gid===0)||(owner.uid===sourceUid&&owner.gid===sourceGid));
  assert.equal(value.after.uid,0);assert.equal(value.after.gid,0);
  for(const field of['dev','ino','mode','nlink','size','mtime'])assert.equal(value.before[field],value.after[field]);
  return {result:'PASS',scope:'owned-operation-preimage-custody-only',operationSha256:value.operation_sha256,
    snapshotSha256,snapshotBytes:size,actor:{uid:0,gid:0},parent:{...value.parent},before:{...value.before},after:{...value.after},
    fileIdentityAndBytesPreserved:true};
}

export function createSeopressRecoveryObserver({ site, baseline, privateDirectory, runtimeCli, cli, privateExec, tableCount }) {
  const nativeBackupSchema = seopressNativeBackupSchemaProof(baseline.native_backup_schema);
  assert.equal(tableCount, seopressFixtureTableNames(Boolean(nativeBackupSchema)).length);
  const schemaSelection = nativeBackupSchema ? { native_backup_schema: nativeBackupSchema } : {};
  const parent = lstatSync(privateDirectory);
  assert.ok(parent.isDirectory() && !parent.isSymbolicLink() && (parent.mode & 0o077) === 0 && parent.uid === process.getuid());
  assert.equal(runtimeCli,join(privateDirectory,'wp-fixture-cli'),'SEOPRESS_OWNED_DASHBOARD_CLI_REQUIRED');
  const wrapperStat=lstatSync(runtimeCli);
  assert.ok(wrapperStat.isFile()&&!wrapperStat.isSymbolicLink()&&wrapperStat.nlink===1&&(wrapperStat.mode&0o777)===0o700&&wrapperStat.uid===process.getuid(),'SEOPRESS_OWNED_DASHBOARD_CLI_REQUIRED');
  const dashboard=seopressDashboardCli(readFileSync(runtimeCli,'utf8'));
  const sha = digest(readFileSync(new URL('./seopress-recovery-observer.php', import.meta.url)));
  const pending = new Map();
  const invoke = (input, signed) => {
    const code = `$p='/tmp/mrn-seopress-recovery-observer.php';if(!is_file($p)||is_link($p)||hash_file('sha256',$p)!=='${sha}')throw new RuntimeException('Exact fixture recovery witness required');$f=require $p;echo wp_json_encode($f(json_decode(base64_decode('${Buffer.from(JSON.stringify(input)).toString('base64')}',true),true)));`;
    if (!signed) return cli(code);
    return cli(`$s=MRN_MainWP_Operations_API::get_website(${site.site_id});if(is_wp_error($s)||untrailingslashit($s->url)!=='${site.site_url}')throw new RuntimeException('Exact fixture required');$ref=wp_generate_uuid4();$r=MRN_MainWP_Code_Transport::fetch_content($s,array('action'=>'run_snippet_v2','request'=>wp_json_encode(array('protocol_version'=>2,'request_ref'=>$ref,'slug'=>'mrn_seopress_preimage','type'=>'R','code'=>base64_decode('${Buffer.from(code).toString('base64')}',true)))));if(is_wp_error($r)||($r['success']??false)!==true||($r['request_ref']??null)!==$ref||($r['status']??null)!=='succeeded'||!empty($r['output_truncated'])||!is_string($r['output']??null))throw new RuntimeException('Signed preimage capture refused');echo $r['output'];`);
  };
  return {
    capture(operation, actor) {
      const binding = seopressRecoveryBinding(site, baseline, operation, actor);
      assert.ok(!pending.has(operation.id), 'SEOPRESS_DUPLICATE_PREIMAGE');
      const raw = Buffer.from(invoke({ mode: 'capture', ...binding, ...schemaSelection }, true));
      assert.ok(raw.length > 0 && raw.length <= 1048576);
      const parsed = JSON.parse(raw);
      assert.equal(parsed.schema, 1); assert.deepEqual(parsed.binding, binding);
      assert.deepEqual(parsed.table_names, seopressFixtureTableNames(Boolean(nativeBackupSchema)));
      if (nativeBackupSchema) assert.deepEqual(parsed.native_backup_schema, nativeBackupSchema);
      else assert.equal(Object.hasOwn(parsed, 'native_backup_schema'), false);
      const path = join(privateDirectory, `seopress-preimage-${operation.id}.json`);
      const remote = `/fixture-private/seopress-preimage-${operation.id}.json`;
      writeFileSync(path, raw, { mode: 0o600, flag: 'wx' });
      const snapshotSha256 = digest(raw);
      cli(`if(file_exists('${remote}')||is_link('${remote}'))throw new RuntimeException('Exclusive private snapshot required');`);
      privateExec('docker', ['cp', path, `${dashboard}:${remote}`], { encoding: 'utf8', stdio: ['ignore','pipe','pipe'], timeout: 30000 });
      const sourceStat=lstatSync(path);
      assert.ok(sourceStat.isFile()&&!sourceStat.isSymbolicLink()&&sourceStat.nlink===1&&(sourceStat.mode&0o7777)===0o600
        &&sourceStat.uid===process.getuid()&&sourceStat.gid===process.getgid()&&sourceStat.size===raw.length);
      assert.equal(digest(readFileSync(path)),snapshotSha256);
      const custodyResult=privateExec('docker',['exec','--user','0:0',dashboard,'php','-r',
        seopressSnapshotCustodyPhp(operation.id,snapshotSha256,raw.length,sourceStat.uid,sourceStat.gid)],
      {encoding:'utf8',maxBuffer:16384,stdio:['ignore','pipe','pipe'],timeout:30000},'seopress-private-preimage-custody');
      const custody=seopressSnapshotCustodyReceipt(JSON.parse(custodyResult),
        operation.id,snapshotSha256,raw.length,sourceStat.uid,sourceStat.gid);
      process.stdout.write(JSON.stringify({seopressPrivatePreimageCustody:custody})+'\n');
      pending.set(operation.id, { binding, path, remote, snapshotSha256 });
      return { snapshotSha256 };
    },
    restore(operation, nonce, actor) {
      const record = pending.get(operation.id);
      assert.ok(record, 'SEOPRESS_PREIMAGE_MISSING');
      assert.match(nonce, /^[a-f0-9]{12}$/);
      assert.deepEqual(seopressRecoveryBinding(site, baseline, operation, actor), record.binding);
      const stat = lstatSync(record.path);
      assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && stat.uid === process.getuid());
      assert.equal(digest(readFileSync(record.path)), record.snapshotSha256);
      const proof = JSON.parse(invoke({ mode: 'restore', ...record.binding, ...schemaSelection, nonce,
        snapshot_path: record.remote, snapshot_sha256: record.snapshotSha256 }, false));
      return seopressRestoreReceipt(proof, record.binding, nonce, record.snapshotSha256, tableCount);
    },
    close() {
      for (const record of pending.values()) {
        assert.equal(digest(readFileSync(record.path)), record.snapshotSha256);
        cli(`$p='${record.remote}';if(!is_file($p)||is_link($p)||hash_file('sha256',$p)!=='${record.snapshotSha256}'||!unlink($p))throw new RuntimeException('Private fixture snapshot cleanup refused');`);
        unlinkSync(record.path);
      }
    },
  };
}


export function captureSeopressEnrollment({ profiles, profile, profileBytes, providerSource, runtimeRunner, gatewayCommit, sourceProof }) {
  assert.equal(profiles.length, 2); assert.deepEqual(profiles.map(p => p.target.field), ['post_title','post_content']);
  assert.match(gatewayCommit, /^[a-f0-9]{40}$/); assert.equal(runtimeRunner.commit, '8123d83fa9c8e0bcdabccac26637aea7e94798c2');
  assert.equal(sourceProof.result, 'PASS'); assert.equal(sourceProof.runtimeFiles, 73);
  assert.equal(sourceProof.sourceCommit, seopressProviderCommit);
  assert.equal(Object.keys(providerSource).filter(path => path !== 'release-source.json').length, 73);
  for (const sha of Object.values(providerSource)) assert.match(sha, /^[a-f0-9]{64}$/);
  assert.equal(providerSource['release-source.json'], sourceProof.releaseStampSha256);
  const template = structuredClone(profile), files = template.files;
  delete template.files;
  seopressPublicToggle(template.fixtures.options.seopress_toggle);
  let decoded = 0;
  const manifest = files.map(entry => {
    assert.deepEqual(Object.keys(entry).sort(), ['content_base64','path']);
    const bytes = Buffer.from(entry.content_base64, 'base64'); assert.equal(bytes.toString('base64'), entry.content_base64);
    assert.ok(bytes.length <= 8 * 1048576); decoded += bytes.length;
    let origin;
    if (entry.path.startsWith('wp-content/plugins/wp-seopress/')) origin = 'verified-free-10.3-zip';
    else if (entry.path.startsWith('wp-content/plugins/wp-seopress-pro/')) origin = 'verified-pro-10.3-zip';
    else if (entry.path.startsWith('wp-content/plugins/mainwp-child/')) origin = 'pinned-mainwp-child-68015d3';
    else origin = 'pinned-fixture-bootstrap-and-renderer';
    return { path: entry.path, sha256: digest(bytes), decodedBytes: bytes.length, origin };
  });
  assert.ok(decoded <= 44 * 1048576 && profileBytes.length <= 64 * 1048576 && files.length <= 5000);
  const capture = { schema: 1, scope: 'fresh-seopress-protected-enrollment-candidate-only',
    executionAuthority: false, execute: false, protectedSigning: false, backups: 0, inversesExecuted: false,
    gatewayCommit, providerRuntimeCommit: seopressProviderCommit, runnerRuntime: runtimeRunner,
    sourceProof, providerSourceHashes: providerSource, profiles: structuredClone(profiles),
    privateProfileSha256: digest(profileBytes), profileTemplate: template, profileFileManifest: manifest,
    resourceUsage: { decodedBytes: decoded, serializedBytes: profileBytes.length, files: files.length,
      decodedLimitBytes: 44 * 1048576, serializedLimitBytes: 64 * 1048576, perFileLimitBytes: 8 * 1048576 },
    reconstruction: { fixtureCommit: '5e5e621759bd4bb596f1c9903ab77936fe087969',
      gatewaySetup: 'tools/operations/test/runtime/setup-seopress-editorial.py',
      gatewaySeed: 'tools/operations/test/runtime/seopress-editorial-child.php',
      fixtureComposerSha256: '5621be1a086b26be3816c988d784071a14db171a2142cb89c6e4ed67f52eda19',
      nativeImagePatchSha256: 'c00107fdbefaa4cd72e58c0e41de1ac1ecc43635d674c1eb61a51dc2a962a1b2',
      dashboardCommit: 'a3f43bdbd3183ae046f9959bb60a6e7aeeb6e160', childCommit: '68015d3b1fd0ecbbe3122bb076f91ed4590fe56f',
      archives: [{ name: 'wp-seopress.10.3.zip', sha256: '6000bd2e1f1c6092414b2b1d6045c425a9b5fd0ec05c558c8b876e6b2e4d03c8' },
        { name: 'wp-seopress-pro-10-3.zip', sha256: '809e10586aa13de117bdc049fb8e0c7beabe66caab13c69c766b644f3db239e3' }] },
    forwardVectors: [], inverseExpectations: [], actualQaReferences: [] };
  assert.ok(Buffer.byteLength(JSON.stringify(capture)) <= 4 * 1048576);
  assert.ok(!/(?:content|context|source)_base64/.test(JSON.stringify(capture)));
  return capture;
}

export function recordSeopressForward(capture, request, evidence) {
  assert.equal(capture.executionAuthority, false); assert.equal(capture.execute, false); assert.equal(capture.protectedSigning, false);
  assert.equal(request.kind, 'content'); assert.equal(request.site_url, 'https://child.fixture.example.invalid');
  assert.equal(request.rollback_operation_id, '');
  assert.ok(['post_title','post_content'].includes(request.target.field));
  assert.ok(!capture.forwardVectors.some(x => x.target.field === request.target.field));
  const vector = { schema: request.schema, kind: request.kind, target: request.target, site_id: request.site_id,
    site_url: request.site_url, before_snapshot: request.before_snapshot, new_value: request.new_value,
    before_sha256: request.before_sha256, candidate_sha256: request.candidate_sha256,
    profile: request.profile, runtime_url: request.runtime_url, affected_paths: request.affected_paths,
    stable_selector: request.stable_selector, migration_artifact_sha256: request.migration_artifact.sha256 };
  const candidate = { ...structuredClone(request.before_snapshot), [request.target.field]: request.new_value };
  capture.forwardVectors.push(vector);
  capture.inverseExpectations.push({ scope: 'DATA-ONLY-NOT-EXECUTED', requiresFreshProtectedForwardOperation: true,
    target: request.target, expected_before_snapshot: candidate, expected_new_value: request.before_snapshot[request.target.field],
    expected_before_sha256: request.candidate_sha256, expected_candidate_sha256: request.before_sha256,
    profile: request.profile, runtime_url: request.runtime_url, affected_paths: request.affected_paths, stable_selector: request.stable_selector });
  assert.match(evidence.reportSha256, /^[a-f0-9]{64}$/); assert.match(evidence.qualificationSha256, /^[a-f0-9]{64}$/);
  assert.match(evidence.lifecycleSha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(evidence.parentRunId) && evidence.parentRunId > 0);
  capture.actualQaReferences.push({ field: request.target.field, ...evidence });
  assert.ok(!/(?:content|context|source)_base64/.test(JSON.stringify(capture)));
  assert.ok(Buffer.byteLength(JSON.stringify(capture)) <= 4 * 1048576);
}
