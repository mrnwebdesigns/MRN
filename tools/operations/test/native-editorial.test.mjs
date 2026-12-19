// Offline composition boundaries only; this is never native acceptance evidence.
import test from 'node:test';
import { generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { nativeEditorialRequester, nativeEditorialPublication, nativeEditorialReadReceipt, nativeEditorialPortfolioAuditPhp } from './runtime/native-editorial.mjs';
import { Store } from '../src/store.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { FleetAdapter } from '../src/fleet.mjs';
import { setup, actor as legacyActor } from './helpers.mjs';
import assert from 'node:assert/strict';
import { checkNativeEditorial, nativeEditorialSshAuditPhp, editorialManagementProfile, editorialFailure, editorialSeedProfile, editorialStaticFailures, editorialSupervisorFailure, editorialParityFailure } from './runtime/native-editorial.mjs';
import { nativeProfileCapturePhp, nativeProfileStatPhp, nativeProfileMetadataPhp, nativeProfilePublicCertificatePhp } from './runtime/native-content.mjs';
import { nativeEditorialParityProjectionPhp, editorialRuntimeDifference, editorialMetadataDifference, nativeEditorialProviderFailure, editorialTransportRevision } from './runtime/native-editorial.mjs';
import { digest } from '../src/contracts.mjs';
import { delegationCanonical } from '../src/delegation.mjs';
import { MainwpSession, toolNames } from '../src/mainwp.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';
import { nativeEditorialRecoveryObserver } from './runtime/native-editorial.mjs';
function fixture({ mutate = false } = {}) {
  const calls = []; let prepared = 0, fingerprints = 0;
  const snapshot = { post_title: 'Owned title', post_content: '<p>Owned body.</p>' };
  return { calls, input: {
    fixture: { runtimeProvider: {}, profiles: ['post_title', 'post_content'].map(field => ({ target: { field } })),
      stats: { qa: 2, backups: 0, claims: 0, evidence: [] },
      fingerprint() { fingerprints++; return mutate && fingerprints % 2 === 0 ? 'changed' : 'original'; }, auditRequests(rows) { return rows.length; } },
    token: async sub => sub,
    async call(person, method, params) {
      calls.push({ person, method, name: params.name });
      if (params.name === 'approve_operation' && person === '222222') return { body: { result: { isError: true } } };
      assert.ok(!['execute_operation', 'approve_operation'].includes(params.name), 'Preview crossed approval/execution boundary');
      const values = { inspect_content_record: { snapshot, snapshot_sha256: 'a'.repeat(64) },
        prepare_content_edit: { id: String(++prepared) }, get_operation: { id: params.arguments.operationId, status: 'prepared', planDigest: 'b'.repeat(64) } };
      return values[params.name];
    }, toolResult: value => value, pass() {}, service: { jobs: { async get() {} } }, store: {}, report: {}, network: () => [] } };
}
async function preview(body) {
  const previous = process.env.MRN_EDITORIAL_PREVIEW_ONLY; process.env.MRN_EDITORIAL_PREVIEW_ONLY = '1';
  try { return await body(); } finally { if (previous === undefined) delete process.env.MRN_EDITORIAL_PREVIEW_ONLY; else process.env.MRN_EDITORIAL_PREVIEW_ONLY = previous; }
}
test('keyless preview composition never approves, executes or starts a backup', async () => preview(async () => {
  const f = fixture(); await checkNativeEditorial(f.input);
  assert.equal(f.input.report.contentWriteVerified, false);
  assert.equal(f.input.report.childPostAndMetadataUnchanged, true);
  assert.ok(f.calls.every(x => x.name !== 'execute_operation' && (x.name !== 'approve_operation' || x.person === '222222')));
}));
test('preview refuses changed target metadata instead of declaring a read-only pass', async () => preview(async () => {
  await assert.rejects(checkNativeEditorial(fixture({ mutate: true }).input), /EDITORIAL_PREVIEW_MUTATED_POST_OR_META/);
}));
test('captured renderer options cannot include credential or authentication surfaces', () => {
  const source = Object.fromEntries(['content-acf.php', 'content-fields.php', 'content-records.php'].map(x => [`child/${x}`, 'a'.repeat(64)]));
  for (const name of ['api_key', 'client_secret', 'cookie', 'cron', 'license_key', 'session', 'password'])
    assert.throws(() => nativeProfileCapturePhp(1, source, [name]));
  assert.ok(nativeProfileCapturePhp(1, source, ['blogname']).includes('Owned Child only'));
});

test('private fixture diagnostics expose only a closed classification', () => {
  const error = { status: 255, stderr: 'RuntimeException: Unrepresentable fixture metadata; password=must-never-appear', stdout: 'private-profile', cmd: 'private-command-arguments' };
  const result = editorialFailure(error, 'capture-profile');
  assert.equal(result.reason, 'Unrepresentable fixture metadata');
  assert.ok(!/must-never-appear|private-profile|private-command-arguments/.test(JSON.stringify(result)));
});

test('actual file reads preserve attestation while changed mode, size and hardlinks refuse', () => {
  const result = execFileSync('php', ['-r', `$same=${nativeProfileStatPhp};
$f=tempnam(sys_get_temp_dir(),'mrn-read-stat-');$link=$f.'.link';
try {file_put_contents($f,'owned fixture');touch($f,2,1);clearstatcache(true,$f);$before=lstat($f);
$bytes=file_get_contents($f);clearstatcache(true,$f);$after=lstat($f);
if(!$same($before,$after)||$bytes!=='owned fixture')throw new RuntimeException('Read-only file refused');
chmod($f,0644);clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Mode change accepted');
$before=lstat($f);file_put_contents($f,'different fixture bytes');clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Size change accepted');
$before=lstat($f);link($f,$link);clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Hardlink change accepted');
echo 'PASS';}finally{if(file_exists($link))unlink($link);unlink($f);}`], { encoding: 'utf8' });
  assert.equal(result, 'PASS');
});

test('pinned core defaults need no seed override and cannot silently drift', () => {
  const options = { WPLANG: false, blog_charset: 'UTF-8', blogname: 'MRN QA', html_type: 'text/html',
    permalink_structure: '/%postname%/', show_on_front: 'posts', blogdescription: '',
    mainwp_child_changes_logs_enabled: '0', mainwp_child_recent_custom_cpt_ids_limit: '100' };
  const source = { fixtures: { options } };
  const result = editorialSeedProfile(source);
  assert.deepEqual(Object.keys(result.fixtures.options).sort(), ['blogdescription', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit']);
  assert.equal(Object.keys(source.fixtures.options).length, 9);
  for (const key of ['WPLANG', 'blog_charset', 'blogname', 'html_type', 'permalink_structure', 'show_on_front'])
    assert.throws(() => editorialSeedProfile({ fixtures: { options: { ...options, [key]: 'drift' } } }), /EDITORIAL_PINNED_DEFAULT/);
});

test('static failure diagnostics retain failed gate counts without raw notes', () => {
  const rows = editorialStaticFailures('| WordPress best practices | Ran | Fail | /private/source.php | A total of 11 errors and 0 warnings; credential=must-never-appear |\n| PHPCS | Ran | Pass | private | private note |');
  assert.deepEqual(rows, [{ tool: 'WordPress best practices', counts: [11, 0] }]);
  assert.ok(!/must-never-appear|private|credential/.test(JSON.stringify(rows)));
});

test('worker supervisor diagnostics reject arbitrary payloads and stage names', () => {
  const row={stage:'docker-seed',exitCode:255,processCode:null,reason:'php-fatal'};
  assert.deepEqual(editorialSupervisorFailure(row),row);
  for(const value of [{...row,stderr:'private'}, {...row,stage:'/private/path'}, {...row,reason:'credential=secret'}, {...row,exitCode:'255'}, {...row,processCode:'private'}, null])
    assert.equal(editorialSupervisorFailure(value),null);
});

test('parity diagnostic reports only changed sections of complete hashed inventories', () => {
  const fields=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',...['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front'].map(key=>'render_options:'+key)];
  const source=Object.fromEntries(fields.map(key=>[key,'a'.repeat(64)]));
  assert.deepEqual(editorialParityFailure(source,{...source,target_meta:'b'.repeat(64)}),{changedSections:['target_meta']});
  for(const value of [{...source,extra:'private'}, {...source,target_meta:'raw private data'}, {}, null]) assert.equal(editorialParityFailure(source,value),null);
});

test('actual PHP parity projection preserves canonical hashes without returning values', () => {
  const manifest={schema:1,php_extensions:[{name:'Core',version:'8.2.0'}],render_options:[{key:'WPLANG',present:true,value:{z:'private-value',a:[]}}],target_meta:[{key:'owned',values:[{type:'object',sha256:'a'.repeat(64)}]}]};
  const input=Buffer.from(JSON.stringify({success:true,sha256:'c'.repeat(64),manifest})).toString('base64');
  const php=`function wp_json_encode($x,$flags=0){return json_encode($x,$flags);}$v=json_decode(base64_decode('${input}'),true);`+nativeEditorialParityProjectionPhp;
  const actual=JSON.parse(execFileSync('php',['-r',php],{encoding:'utf8'}));
  const expected=Object.fromEntries([...Object.entries(manifest),...manifest.render_options.map(v=>['render_options:'+v.key,v])].map(([key,value])=>[key,digest(delegationCanonical(value))]));
  assert.deepEqual(actual,{success:true,sha256:'c'.repeat(64),sections:expected,metadata:Object.fromEntries(manifest.target_meta.map(x=>[digest(delegationCanonical(x.key)),{sha256:digest(delegationCanonical(x)),types:x.values.map(v=>v.type)}])),runtime:{extensions:['Core'],languagePresent:true}});
  assert.ok(!JSON.stringify(actual).includes('private-value'));
});

test('parity failure projection retains the closed stage without dereferencing a missing manifest', () => {
  for (const stage of ['metadata','encoding','credential=must-never-appear']) {
    const input=Buffer.from(JSON.stringify({success:false,stage})).toString('base64');
    const php=`function wp_json_encode($x,$flags=0){return json_encode($x,$flags);}$v=json_decode(base64_decode('${input}'),true);`+nativeEditorialParityProjectionPhp;
    const actual=JSON.parse(execFileSync('php',['-r',php],{encoding:'utf8'}));
    assert.deepEqual(actual,{success:false,stage:stage==='credential=must-never-appear'?'withheld':stage});
  }
});

test('private parity transport diagnostics retain only fixed states, counts and provider codes', () => {
  const row={status:'failed',reference_matches:true,truncated:false,output_bytes:0,provider_error:null};
  assert.deepEqual(editorialFailure({stderr:JSON.stringify({editorialParityTransport:row})}).parityTransport,row);
  for(const bad of [{...row,provider_error:'credential=must-never-appear'},{...row,output_bytes:1048577},{...row,extra:'private'}, {...row,status:'private'}]) {
    const actual=editorialFailure({stderr:JSON.stringify({editorialParityTransport:bad})});
    assert.equal(actual.parityTransport,undefined);assert.ok(!JSON.stringify(actual).includes('must-never-appear'));
  }
});

test('runtime difference diagnostics accept only bounded extension names and presence booleans',()=>{
  const before={extensions:['Core','fixture-handler'],languagePresent:true},after={extensions:['Core'],languagePresent:false};
  assert.deepEqual(editorialRuntimeDifference(before,after),{sourceOnlyExtensions:['fixture-handler'],isolatedOnlyExtensions:[],sourceLanguagePresent:true,isolatedLanguagePresent:false});
  for(const value of [{...after,extra:'private'}, {...after,languagePresent:'private'}, {...after,extensions:['secret=value']}, null]) assert.equal(editorialRuntimeDifference(before,value),null);
});


test('licensed management profile binds the exact six provider sources, version, record, definitions and scalar path', () => {
  const source=Object.fromEntries(['child/content-acf.php','child/content-fields.php','child/content-records.php','includes/class-mrn-mainwp-content-management.php','includes/class-mrn-mainwp-content-source.php','release-source.json'].map(n=>[n,'a'.repeat(64)]));
  const input={site:{site_id:731,site_url:'https://child.fixture.example.invalid'},capture:{post_id:7,qa_path:'wp-content/themes/mrn-qa-fixture/index.php',read:{snapshot:{runtime:{acf:'6.8.7'},acf_definitions:[{key:'field_mrn_native_rows',type:'flexible_content',layouts:[{name:'mrn_native_row',sub_fields:[{key:'field_mrn_native_group',type:'group',sub_fields:[{key:'field_mrn_native_copy',type:'textarea'}]}]}]}],acf_values:{field_mrn_native_rows:[{acf_fc_layout:'mrn_native_row',field_mrn_native_group:{field_mrn_native_copy:'Original'}}]}}}},providerSource:source,
    lock:{wordpress_version:'7.1.3',php_minor:'8.2'},profilePath:'profiles/owned.json',profileBytes:Buffer.from('owned'),parity:'b'.repeat(64)};
  const p=editorialManagementProfile(input);assert.equal(p.target.kind,'wordpress-content');assert.equal(p.target.post_id,7);assert.equal(p.adapter,'content-management-v1');assert.equal(Object.keys(p.provider_source).length,6);
  assert.equal(p.runtime_profile_sha256,digest(input.profileBytes));assert.deepEqual(p.acf_path,['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy']);
  assert.equal(p.descriptor.sha256,digest({adapter:'content-management-v1',runtime:input.capture.read.snapshot.runtime,acf_definitions:input.capture.read.snapshot.acf_definitions,source}));
  const separate=structuredClone(input);separate.providerSource['child/content-write-records.php']='c'.repeat(64);
  const combined=editorialManagementProfile(separate);
  assert.equal(Object.keys(combined.provider_source).length,7);
  assert.equal(combined.provider_source['child/content-records.php'],source['child/content-records.php']);
  assert.equal(combined.provider_source['child/content-write-records.php'],'c'.repeat(64));
  assert.notEqual(combined.descriptor.sha256,p.descriptor.sha256);
  for(const name of Object.keys(source)){const changed=structuredClone(input);delete changed.providerSource[name];assert.throws(()=>editorialManagementProfile(changed));}
  for(const version of [null,'6.8.6','free']){const changed=structuredClone(input);changed.capture.read.snapshot.runtime.acf=version;assert.throws(()=>editorialManagementProfile(changed));}
  const other=structuredClone(input);other.site.site_url='https://deployment-test.mrndev.io';assert.throws(()=>editorialManagementProfile(other));
});

test('private licensed delivery preflights reject foreign authorization and insecure custody using synthetic archives only', () => {
  execFileSync('python3', [fileURLToPath(new URL('./runtime/test-stage-acf-private-fixture.py', import.meta.url))],
    { timeout: 30000, maxBuffer: 65536, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
});

test('licensed ACF preview composition refuses source drift and never approves or mutates', async () => preview(async () => {
  for (const mutate of [false,true]) {
    const f=fixture({mutate}), prior=f.input.call;
    const snapshot={runtime:{acf:'6.8.7'},acf_definitions:[{key:'field_mrn_native_rows',type:'flexible_content',layouts:[{name:'mrn_native_row',sub_fields:[{key:'field_mrn_native_group',type:'group',sub_fields:[{key:'field_mrn_native_copy',type:'textarea'}]}]}]}],
      acf_values:{field_mrn_native_rows:[{acf_fc_layout:'mrn_native_row',field_mrn_native_group:{field_mrn_native_copy:'Original native ACF copy é雪'}},{acf_fc_layout:'mrn_native_row',acf_fc_layout_disabled:true,acf_fc_layout_custom_label:'Hidden native row'}]}};
    Object.assign(f.input.fixture,{acf:true,profiles:[{target:{kind:'wordpress-content',post_type:'page',post_id:7},acf_path:['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy']}],rawState:()=>({fixtureOnly:true})});
    f.input.fixture.stats.qa=1;
    f.input.store={db:{prepare:()=>({all:()=>[{subject:'google-oauth2|111111',identity:JSON.stringify({googleSubject:'111111'})}]})}};
    f.input.call=async(person,method,params)=>params.name==='inspect_content_record'?{snapshot,snapshot_sha256:'a'.repeat(64)}:prior(person,method,params);
    if(mutate)await assert.rejects(checkNativeEditorial(f.input),/ACF_PREVIEW_MUTATED_POST_OR_META/);
    else {await checkNativeEditorial(f.input);assert.equal(f.input.report.actualQaRuns,1);assert.equal(f.input.report.contentWriteVerified,false);}
    assert.ok(f.calls.every(x=>x.name!=='execute_operation'&&(x.name!=='approve_operation'||x.person==='222222')));
  }
}));


test('metadata parity diagnostics reveal only changed key identities, presence and descriptor types',()=>{
 const key=digest(delegationCanonical('_wp_page_template')),safe=digest(delegationCanonical('native_rows'));
 const expected={[safe]:{sha256:'a'.repeat(64),types:['array']}};const actual={...expected,[key]:{sha256:'b'.repeat(64),types:['string']}};
 assert.deepEqual(editorialMetadataDifference(expected,actual),{changedCount:1,changed:[{key:'_wp_page_template',sourcePresent:false,isolatedPresent:true,sourceTypes:[],isolatedTypes:['string']}]});
 for(const bad of [{...actual,extra:'private'},{[key]:{sha256:'private-value',types:['string']}},{[key]:{sha256:'a'.repeat(64),types:['private-value']}}])assert.equal(editorialMetadataDifference(expected,bad),null);
 assert.ok(!JSON.stringify(editorialMetadataDifference(expected,actual,['credential=must-never-appear'])).includes('must-never-appear'));
});


test('captured raw metadata seeds once, preserving nested layouts, labels, Unicode and slash data',()=>{
 // PHP native serialization with WordPress API dependency facades only. The
 // separately signed disposable run uses unchanged real WordPress functions.
 const api=String.raw`function is_serialized($x,$strict=true){return is_string($x)&&preg_match('/^(?:a|s|b|i|d|O|C|E|R|r):[0-9+.-]/',$x);}
 function wp_slash($x){return is_array($x)?array_map('wp_slash',$x):(is_string($x)?addslashes($x):$x);}
 function wp_unslash($x){return is_array($x)?array_map('wp_unslash',$x):(is_string($x)?stripslashes($x):$x);}
 function maybe_serialize($x){return is_array($x)||is_object($x)||is_serialized($x,false)?serialize($x):$x;}`;
 const program=api+`$prepare=${nativeProfileMetadataPhp};
 $rows=array('mrn_native_row','mrn_native_row');$raw=serialize($rows);
 $old=maybe_serialize(wp_unslash($raw));if(unserialize($old,array('allowed_classes'=>false))!==$raw)throw new RuntimeException('Old double serialization not reproduced');
 $layout=array(1=>array('disabled'=>true,'custom_label'=>'Hidden row'));
 $values=array($rows,$layout,array('nested'=>array('path'=>'C:\\owned','quote'=>'a"b','unicode'=>'é雪')));
 foreach($values as$value){$raw=serialize($value);$prepared=$prepare($raw);if(!is_array($prepared)||maybe_serialize(wp_unslash($prepared))!==$raw)throw new RuntimeException('Exact metadata round trip failed');}
 foreach(array('plain','C:\\owned','é雪')as$value)if(maybe_serialize(wp_unslash($prepare($value)))!==$value)throw new RuntimeException('Literal metadata changed');
 $GLOBALS['awoke']=false;class NeverWakeFixture{function __wakeup(){$GLOBALS['awoke']=true;}}
 $ref='same';$references=array(&$ref,&$ref);
 foreach(array(serialize(new NeverWakeFixture()),serialize($references),'E:10:"Fake:Value";',serialize(true),serialize(1.25),'a:1:{}')as$raw){$rejected=false;try{$prepare($raw);}catch(RuntimeException$e){$rejected=true;}if(!$rejected)throw new RuntimeException('Unsafe/unrepresentable metadata accepted');}
 if($GLOBALS['awoke'])throw new RuntimeException('Object wakeup executed');echo 'PASS';`;
 assert.equal(execFileSync('php',['-r',program],{encoding:'utf8'}),'PASS');
});


test('SSH audit collector compiles and refuses unbound target selectors',()=>{
  assert.throws(()=>nativeEditorialSshAuditPhp('9'));
  assert.throws(()=>nativeEditorialSshAuditPhp(0));
  const code=nativeEditorialSshAuditPhp(9);
  assert.match(execFileSync('php',['-l'],{input:'<?php '+code,encoding:'utf8'}),/No syntax errors/);
  assert.ok(code.includes("'mrn_content_ssh_audit_'"));
  assert.ok(code.includes("'google-oauth2|111111'"));
});

test('SSH audit correlation keeps the WordPress executor separate from the Google requester',()=>{
  const run = (user, paired = null) => execFileSync('php',['-d','display_errors=stderr'],{encoding:'utf8',stdio:['pipe','pipe','pipe'],input:`<?php
define('MRN_MAINWP_CONTENT_SSH_SITES',array(9=>array('wordpress_user_id'=>1,'core_profiles'=>array(array('post_id'=>20,'frontend_sha256'=>str_repeat('a',64),'execution_sha256'=>str_repeat('b',64))))));
class WP_Error {}
class MRN_MainWP_Delegation {public static function canonical($v){if(is_array($v)&&$v&&array_keys($v)!==range(0,count($v)-1))return new WP_Error;if($v instanceof stdClass){$a=get_object_vars($v);ksort($a,SORT_STRING);$v=(object)$a;}return json_encode($v);}}
class MRN_MainWP_Content {public static function json($v){return MRN_MainWP_Delegation::canonical(json_decode(json_encode($v)));}}
$actor=array('oauth_subject'=>'google-oauth2|111111','google_sub'=>'111111','email'=>'fixture@example.invalid');
$GLOBALS['fixtureOptions']=array('mrn_delegation_audit_request'=>array('actor'=>$actor,'state'=>'returned'),
  'mrn_content_ssh_audit_fixture'=>array('request_id'=>'request','actor_sha256'=>hash('sha256',MRN_MainWP_Content::json($actor)),
  'wordpress_user_id'=>${user},'site_id'=>9,'site_url'=>'https://child.fixture.example.invalid','state'=>'returned','mode'=>'inspect','slice'=>0));
if(${paired ? 'true' : 'false'})$GLOBALS['fixtureOptions']['mrn_content_ssh_audit_fixture']=array_merge($GLOBALS['fixtureOptions']['mrn_content_ssh_audit_fixture'],array('adapter'=>'core','mode'=>'normalize','post_id'=>20,'frontend_verified_before'=>true,'frontend_verified_after'=>true,'frontend_parity_sha256'=>str_repeat('a',64),'execution_parity_sha256'=>str_repeat('b',64)),json_decode(base64_decode('${Buffer.from(JSON.stringify(paired??{})).toString('base64')}'),true));
function get_option($k){return $GLOBALS['fixtureOptions'][$k]??null;}
function wp_json_encode($v){return json_encode($v);}
$wpdb=new class {public $options='wp_options';public function get_col($q){return array('mrn_content_ssh_audit_fixture');}};
${nativeEditorialSshAuditPhp(9)}
`});
  assert.deepEqual(JSON.parse(run(1)),[{requestId:'request',mode:'inspect',slice:0}]);
  for(const wrong of [0,2])assert.throws(()=>run(wrong),error=>error.status!==0&&error.stdout===''&&/SSH audit correlation refused/.test(error.stderr));
  assert.deepEqual(JSON.parse(run(1,{})),[{requestId:'request',mode:'normalize',slice:0,pairedParityVerified:true}]);
  for(const wrong of [{post_id:21},{frontend_verified_before:false},{frontend_verified_after:false},{frontend_parity_sha256:'c'.repeat(64)},{execution_parity_sha256:'a'.repeat(64)}])assert.throws(()=>run(1,wrong),error=>error.status!==0&&error.stdout===''&&/SSH paired parity audit refused/.test(error.stderr));
});

test('fixture provider diagnostics return only an exact known error code',()=>{
  const packet=error=>({isError:true,content:[{type:'text',text:JSON.stringify({error})}]});
  assert.deepEqual(nativeEditorialProviderFailure(packet({message:'Ability execution failed: mrn_content_ssh_policy - PRIVATE-SENTINEL'})),{providerCode:'mrn_content_ssh_policy'});
  assert.deepEqual(nativeEditorialProviderFailure(packet({data:{upstream_code:'mrn_content_ssh_scope'},message:'PRIVATE-SENTINEL'})),{providerCode:'mrn_content_ssh_scope'});
  assert.deepEqual(nativeEditorialProviderFailure(packet({data:{upstream_code:'mrn_native_db_recovery'},message:'PRIVATE-SENTINEL'})),{providerCode:'mrn_native_db_recovery'});
  for(const value of [null,{isError:true,content:[null]},packet({message:'PRIVATE-SENTINEL mrn_content_ssh_policy'}),packet({data:{upstream_code:'PRIVATE-SENTINEL'}}),packet({message:'x'.repeat(20000)})])assert.equal(nativeEditorialProviderFailure(value),null);
});

// Synthetic transport only. These checks exercise the real session/bind path;
// native backup, restore and execution remain separate hosted acceptance gates.
function recoveryObserverFixture({ acf = false, proof = {}, action = 'content' } = {}) {
  const actor = { subject: 'google-oauth2|111111', googleSubject: '111111' };
  const site = { site_id: 1 }, stats = { backups: 0, claims: 0 }, calls = [], ticks = [];
  let nonce = 0;
  const json = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const client = { actor,
    async readResource() { return { contents: [{ text: JSON.stringify({ connected: true, dashboardHost: 'wpcontrol.mrndev.io', abilitiesCount: 4 }) }] }; },
    async callTool(request) {
      calls.push(request.name);
      if (request.name === toolNames.backup) return json({ provider: 'mainwp-native', site_id: 1, nonce: (++nonce).toString(16).padStart(12, '0'), status: 'started' });
      if (request.name === toolNames.backupStatus) return json({ site_id: 1, nonce: request.arguments.nonce, status: 'complete' });
      if ([toolNames.contentExecute, toolNames.editExecute].includes(request.name)) return json({ state: 'completed' });
      throw Error('Unexpected synthetic request');
    } };
  let active;
  const cli = php => {
    if (php === "do_action('mainwp_cronbackups_continue_action');") { ticks.push(true); return ''; }
    assert.ok(php.includes('mrn_write_recovery_used_'));
    return JSON.stringify({ actor: actor.subject, google_sub: actor.googleSubject, digest: active.contentOperation.digest,
      state: 'completed', recovery: { provider: 'mainwp-native', evidence_sha256: 'b'.repeat(64), object_reference: 'c'.repeat(64), restore_reference: 'd'.repeat(64) }, ...proof });
  };
  const observe = nativeEditorialRecoveryObserver({ site, acf, stats, cli });
  const session = () => {
    active = new MainwpSession(client, { current() {} }, { audit() {} }, actor, { url: 'https://child.fixture.example.invalid' }, { action });
    active.siteId = 1; active.names = new Set([toolNames.backup, toolNames.backupStatus, toolNames.contentExecute, toolNames.editExecute]);
    return observe(active);
  };
  const bind = (s, id = '12345678-1234-4123-8123-123456789abc') => ContentWorkflow.prototype.bind.call(null, s, { operation_id: id, digest: 'a'.repeat(64) });
  return { actor, client, stats, calls, ticks, session, bind, execute: acf ? toolNames.editExecute : toolNames.contentExecute };
}

test('native recovery observer uses the actual guarded session operation, never a transport property', async () => {
  for (const acf of [false, true]) {
    const f = recoveryObserverFixture({ acf });
    for (const id of ['12345678-1234-4123-8123-123456789abc', '87654321-1234-4123-8123-123456789abc']) {
      const s = f.session(); f.bind(s, id);
      assert.equal(f.client.contentOperation, undefined);
      const backup = await s.call(toolNames.backup, { site_id: 1 });
      assert.equal(f.stats.backups, f.stats.claims + 1);
      await s.call(toolNames.backupStatus, { site_id: 1, nonce: backup.nonce });
      await s.call(f.execute, { site_id: 1, site_url: s.target.url, operation_id: id, reviewed_digest: s.contentOperation.digest });
    }
    assert.equal(f.stats.backups, 2); assert.equal(f.stats.claims, 2); assert.equal(f.ticks.length, 2);
  }
});

test('missing or malformed operation binding refuses before starting a backup', async () => {
  for (const binding of [undefined, {}, { id: 'wrong', digest: 'a'.repeat(64) }, { id: '12345678-1234-4123-8123-123456789abc', digest: 'wrong' }]) {
    const f = recoveryObserverFixture(), s = f.session(); s.contentOperation = binding;
    await assert.rejects(s.call(toolNames.backup, { site_id: 1 }), /EDITORIAL_RECOVERY_(?:OPERATION|DIGEST)_REQUIRED/);
    assert.equal(f.calls.length, 0); assert.equal(f.stats.backups, 0);
  }
});

test('polling rejects wrong requester, operation, digest or nonce before native continuation', async () => {
  for (const wrong of ['requester', 'operation', 'digest', 'nonce']) {
    const f = recoveryObserverFixture(), s = f.session(); f.bind(s);
    const backup = await s.call(toolNames.backup, { site_id: 1 });
    if (wrong === 'requester') s.actor = { ...s.actor, subject: 'google-oauth2|222222' };
    if (wrong === 'operation') f.bind(s, '87654321-1234-4123-8123-123456789abc');
    if (wrong === 'digest') s.contentOperation.digest = 'b'.repeat(64);
    await assert.rejects(s.call(toolNames.backupStatus, { site_id: 1, nonce: wrong === 'nonce' ? '000000000099' : backup.nonce }), /EDITORIAL_BACKUP_(?:ACTOR|OPERATION|DIGEST)_MISMATCH/);
    assert.equal(f.ticks.length, 0); assert.deepEqual(f.calls, [toolNames.backup]);
  }
});

test('observer retains actual session permission and target checks', async () => {
  for (const settings of [{ action: 'read', site: 1 }, { action: 'content', site: 2 }]) {
    const f = recoveryObserverFixture(settings), s = f.session(); f.bind(s);
    await assert.rejects(s.call(toolNames.backup, { site_id: settings.site }));
    assert.equal(f.calls.length, 0);
  }
});

test('independent operation-bound recovery audit remains mandatory after execution', async () => {
  for (const proof of [{ actor: 'google-oauth2|222222' }, { google_sub: '222222' }, { digest: 'b'.repeat(64) }, { state: 'pending' }, { recovery: { provider: 'synthetic' } }, { recovery: { provider: 'mainwp-native', evidence_sha256: 'wrong' } }]) {
    const f = recoveryObserverFixture({ proof }), s = f.session(); f.bind(s);
    await s.call(toolNames.backup, { site_id: 1 });
    await assert.rejects(s.call(f.execute, { site_id: 1, operation_id: s.contentOperation.id, reviewed_digest: s.contentOperation.digest }));
    assert.equal(f.stats.claims, 0);
  }
});

test('compatible transport pin preserves the frozen baseline and rejects application or lock substitutions',()=>{
  const original={repository:'mrnwebdesigns/mainwp-mcp',commit:'a'.repeat(40)};
  const candidate={repository:original.repository,baselineCommit:original.commit,commit:'b'.repeat(40),packageLockSha256:'c'.repeat(64)};
  const observed={commit:candidate.commit,parent:original.commit,packageLockSha256:candidate.packageLockSha256,changedFiles:['package-lock.json']};
  assert.deepEqual(editorialTransportRevision(original,candidate,observed),candidate);
  for(const mutation of [{commit:'d'.repeat(40)},{parent:'d'.repeat(40)},{packageLockSha256:'d'.repeat(64)},{changedFiles:['package-lock.json','src/index.ts']}])assert.throws(()=>editorialTransportRevision(original,candidate,{...observed,...mutation}));
  for(const mutation of [{repository:'other/transport'},{baselineCommit:'d'.repeat(40)},{extra:true}])assert.throws(()=>editorialTransportRevision(original,{...candidate,...mutation},observed));
});


test('native requests refresh expired fixture sessions without changing identity, consent or token lifetime', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  let now = 1700000000; const minted = [];
  const token = async (subject, overrides) => {
    minted.push({ subject, overrides });
    return new SignJWT({ scope: 'mrn:operations', ...overrides }).setProtectedHeader({ alg: 'RS256' })
      .setIssuer('https://fixture.invalid/').setAudience('https://fixture.invalid/mcp')
      .setSubject('google-oauth2|' + subject).setIssuedAt(now).setExpirationTime(now + 600).sign(privateKey);
  };
  const verify = bearer => jwtVerify(bearer, publicKey, { issuer: 'https://fixture.invalid/',
    audience: 'https://fixture.invalid/mcp', currentDate: new Date(now * 1000) });
  const call = async (bearer, method, params) => ({ bearer, method, params, payload: (await verify(bearer)).payload });
  const alice = nativeEditorialRequester(token, call, '111111'), bob = nativeEditorialRequester(token, call, '222222');
  const original = await alice('tools/call', { name: 'inspect_content_record' });
  now += 601;
  await assert.rejects(verify(original.bearer), error => error.code === 'ERR_JWT_EXPIRED');
  const fresh = await alice('tools/call', { name: 'get_operation', _meta: { subject: 'google-oauth2|222222' } });
  assert.ok(fresh.bearer !== original.bearer);
  assert.equal(fresh.payload.sub, original.payload.sub);
  assert.equal(fresh.payload.scope, 'mrn:operations mrn:operations:write');
  assert.equal(fresh.payload.exp - fresh.payload.iat, 600);
  const other = await bob('tools/call', { name: 'approve_operation' });
  assert.equal(other.payload.sub, 'google-oauth2|222222');
  assert.equal(other.payload.scope, 'mrn:operations');
  assert.equal(other.payload.exp - other.payload.iat, 600);
  assert.deepEqual(minted.map(x => x.subject), ['111111', '111111', '222222']);
});

test('native requester preserves an authentication rejection without automatic retry or identity fallback', async () => {
  let tokens = 0, calls = 0;
  const request = nativeEditorialRequester(async subject => { tokens++; assert.equal(subject, '111111'); return 'synthetic-token'; },
    async () => { calls++; return { status: 401 }; }, '111111');
  assert.deepEqual(await request('tools/list', {}), { status: 401 });
  assert.equal(tokens, 1); assert.equal(calls, 1);
  assert.throws(() => nativeEditorialRequester(() => {}, () => {}, '999999'), /NATIVE_EDITORIAL_REQUESTER/);
});


test('keyless core previews reuse the restricted editorial publication and cannot enable execution', () => {
  const service = () => ({ registry: { approvedTeam: true }, verifyStaff() {}, contentWorkflow: {},
    readOnlySurface: false, readOnlyCodeInspection: true, writesEnabled: true });
  const preview = service(), originalWorkflow = preview.contentWorkflow;
  nativeEditorialPublication(preview, true);
  assert.equal(preview.editorialSurface, true);
  assert.equal(preview.readOnlyCodeInspection, false);
  assert.equal(preview.writesEnabled, false);
  assert.equal(preview.contentWorkflow, originalWorkflow);
  for (const initial of [false, true]) {
    const execute = service(); execute.writesEnabled = initial;
    nativeEditorialPublication(execute, false);
    assert.equal(execute.writesEnabled, initial, 'Fixture configuration cannot grant execution');
  }
  for (const change of [{ readOnlySurface: true }, { registry: { approvedTeam: false } },
    { verifyStaff: null }, { contentWorkflow: null }, { codeWorkflow: {} }]) {
    const invalid = { ...service(), ...change };
    assert.throws(() => nativeEditorialPublication(invalid, true));
    assert.equal(invalid.editorialSurface, undefined);
    assert.equal(invalid.writesEnabled, true);
  }
  assert.throws(() => nativeEditorialPublication(service(), '1'));
});

function readReceiptFixture(t, { history = false, portfolio = false } = {}) {
  // Offline verifier vectors use real disposable SQLite, not acceptance evidence.
  const store = new Store(':memory:'); t.after(() => store.close());
  const actor = { subject: 'google-oauth2|111111', googleSubject: '111111',
    identityProvider: 'google-oauth2', verifiedEmail: 'alice@mrnwebdesigns.com' };
  const name = history ? 'website_history' : portfolio ? 'list_websites' : 'read_website_content';
  const id = '00000000-0000-4000-8000-000000000001', ids = history ? [] : [id];
  const seq = store.audit(actor, { url: 'https://child.fixture.example.invalid' }, '', 'readonly:' + name, 'returned', ids);
  const receipt = 'mrn-read:' + seq, text = JSON.stringify(history ? [] : { fixture: 'Complete data é雪', auditReceipt: receipt });
  const response = { status: 200, body: { result: { _meta: { 'mrn/auditReceipt': receipt }, content: [{ type: 'text', text }] } } };
  const requests = history ? [] : [{ requestId: id, status: 200, subject: actor.subject,
    ability: portfolio ? 'mainwp/get-sites-basic-v1' : 'mrn-mainwp/read-content-record-v1',
    path: '/wp-json/wp-abilities/v1/abilities/mrn-mainwp/read-delegated-operation-v1/run' }];
  let observed = 0, portfolioObserved = 0;
  return { input: { name, response, store, requests, auditRequests(rows) {
    assert.equal(portfolio, false, 'A portfolio read must not waive the targeted observer');
    assert.deepEqual(rows, requests); observed++; return rows.length;
  }, auditPortfolioRequests(rows) {
    assert.equal(portfolio, true, 'A targeted read cannot use the empty-target portfolio observer');
    assert.deepEqual(rows, requests); portfolioObserved++; return rows.length;
  } }, seq, text, observed: () => observed, portfolioObserved: () => portfolioObserved };
}
test('native read verifier requires the actual SQLite actor and matching independent provider observations', t => {
  const f = readReceiptFixture(t), result = nativeEditorialReadReceipt(f.input);
  assert.equal(result.providerReadCount, 1);
  assert.equal(result.independentProviderAudits, 1);
  assert.equal(f.observed(), 1);
  assert.equal(f.input.response.body.result.content[0].text, f.text);
  const history = readReceiptFixture(t, { history: true }), stored = nativeEditorialReadReceipt(history.input);
  assert.equal(stored.providerReadCount, 0);
  assert.equal(stored.independentProviderAudits, 0);
  assert.equal(history.observed(), 0, 'Never fabricate a provider request for local history');
});
test('native read verifier rejects missing receipts, substituted actors, replayed IDs and unmatched audit evidence', t => {
  for (const mutate of [
    f => { delete f.input.response.body.result._meta['mrn/auditReceipt']; },
    f => { f.input.store.db.prepare('UPDATE audit SET subject=? WHERE seq=?').run('google-oauth2|222222', f.seq); },
    f => { const identity = JSON.parse(f.input.store.db.prepare('SELECT identity FROM audit WHERE seq=?').get(f.seq).identity);
      identity.googleSubject = '222222'; f.input.store.db.prepare('UPDATE audit SET identity=? WHERE seq=?').run(JSON.stringify(identity), f.seq); },
    f => { f.input.requests[0].subject = 'google-oauth2|222222'; },
    f => { f.input.requests.push({ ...f.input.requests[0] }); },
    f => { f.input.auditRequests = () => 0; },
    f => { f.input.response.body.result.content[0].text = JSON.stringify({ auditReceipt: 'mrn-read:999' }); },
  ]) {
    const f = readReceiptFixture(t); mutate(f);
    assert.throws(() => nativeEditorialReadReceipt(f.input));
  }
});


test('native read receipts distinguish exact portfolio scope without relaxing targeted audits', t => {
  const portfolio = readReceiptFixture(t, { portfolio: true });
  const result = nativeEditorialReadReceipt(portfolio.input);
  assert.equal(result.independentProviderAudits, 1);
  assert.equal(portfolio.observed(), 0);
  assert.equal(portfolio.portfolioObserved(), 1);
  for (const mutate of [
    f => { delete f.input.auditPortfolioRequests; },
    f => { f.input.auditPortfolioRequests = () => 0; },
    f => { f.input.requests[0].ability = 'mainwp/get-site-v1'; },
  ]) {
    const f = readReceiptFixture(t, { portfolio: true }); mutate(f);
    assert.throws(() => nativeEditorialReadReceipt(f.input));
  }
  const targeted = readReceiptFixture(t);
  targeted.input.auditRequests = () => { throw new Error('Exact child target mismatch'); };
  assert.throws(() => nativeEditorialReadReceipt(targeted.input), /Exact child target mismatch/);
  assert.equal(targeted.portfolioObserved(), 0);
});

test('native portfolio observer requires the exact stored actor, ability, state and empty target set', () => {
  const request = { requestId: '00000000-0000-4000-8000-000000000001',
    subject: 'google-oauth2|111111', ability: 'mainwp/get-sites-basic-v1' };
  const audit = { actor: { oauth_subject: request.subject }, ability: request.ability,
    state: 'returned', targets: [] };
  const run = value => {
    const encoded = Buffer.from(JSON.stringify(value)).toString('base64');
    const php = `function wp_json_encode($x){return json_encode($x);}function get_option($key){if($key!=='mrn_delegation_audit_${request.requestId}')throw new RuntimeException('Wrong request UUID');return json_decode(base64_decode('${encoded}'),true);}` + nativeEditorialPortfolioAuditPhp([request]);
    return execFileSync('php', ['-d', 'display_errors=stderr', '-r', php],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  };
  assert.deepEqual(JSON.parse(run(audit)), { matched: 1 });
  for (const change of [
    { actor: { oauth_subject: 'google-oauth2|222222' } },
    { ability: 'mainwp/get-site-v1' }, { state: 'pending' },
    { targets: { 1: 'https://child.fixture.example.invalid' } },
    { targets: { 2: 'https://foreign.fixture.example.invalid' } },
    { targets: null },
  ]) assert.throws(() => run({ ...audit, ...change }), /Command failed/);
  const absent = { ...audit }; delete absent.targets;
  assert.throws(() => run(absent), /Command failed/);
  for (const change of [
    { requestId: 'not-a-uuid' }, { ability: 'mainwp/get-site-v1' },
    { subject: 'google-oauth2|222222' },
  ]) assert.throws(() => nativeEditorialPortfolioAuditPhp([{ ...request, ...change }]));
});

test('independent audit failure diagnostics retain only fixed scope classifications', () => {
  for (const reason of ['Independent delegation audit mismatch', 'Independent portfolio delegation audit mismatch']) {
    const result = editorialFailure({ status: 1, stderr: `RuntimeException: ${reason}; credential=must-never-appear` }, 'dashboard-cli');
    assert.equal(result.reason, reason);
    assert.ok(!JSON.stringify(result).includes('must-never-appear'));
  }
});


test('native inspection uses the real production catalog dependency and retains read-only history', async t => {
  // This is an offline constructor regression; signed native acceptance remains separate.
  const f = setup({ approvedTeam: true }); t.after(f.close);
  const actor = { ...legacyActor, subject: 'google-oauth2|123', googleSubject: '123',
    identityProvider: 'google-oauth2', hostedDomain: 'mrnwebdesigns.com',
    googleConnection: 'con_Fixture', verifiedEmail: 'fixture@mrnwebdesigns.com' };
  f.policy.members[0].subject = actor.subject;
  Object.assign(f.service, { editorialSurface: true, readOnlyCodeInspection: false,
    writesEnabled: false, verifyStaff: async () => {} });
  f.service.contentWorkflow = new ContentWorkflow(f.service, { qa: null });
  f.service.fleet = undefined;
  await assert.rejects(f.service.inspect(actor, { website: 'example' }),
    error => error instanceof TypeError && error.message === "Cannot read properties of undefined (reading 'catalog')");
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const fleet = new FleetAdapter({ root });
  const catalog = JSON.parse(readFileSync(new URL('../../../stack/manifests/component-catalog.json', import.meta.url)));
  assert.ok(catalog.components.length > 0);
  assert.deepEqual(fleet.catalog(), catalog, 'Use the checked-in catalog, never an empty substitute');
  f.service.fleet = fleet;
  const inspection = await f.service.inspect(actor, { website: 'example' });
  assert.equal(inspection.type, 'inspection');
  assert.ok(inspection.evidence.some(row => row.source === 'mainwp:dashboard-inventory'));
  assert.ok(inspection.coverage.some(row => row.check === 'updates' && row.status === 'queried'));
  assert.equal(f.service.get(actor, inspection.id).id, inspection.id);
  assert.ok((await f.service.history(actor, 'example')).some(row => row.id === inspection.id));
  assert.ok(!f.state.calls.includes(toolNames.sync), 'Inspection must not synchronize Dashboard or Child');
  assert.equal(f.state.backups, 0); assert.equal(f.state.mutations, 0);
  const source = readFileSync(new URL('./runtime/check-provider.mjs', import.meta.url), 'utf8');
  assert.match(source, /import \{ FleetAdapter \} from '\.\.\/\.\.\/src\/fleet\.mjs'/);
  assert.ok(source.includes("const fleet = new FleetAdapter({ root: fileURLToPath(new URL('../../../../', import.meta.url)) });"));
  assert.ok(source.includes('new Operations({ registry, store, connect, fleet, verifyStaff'));
});


test('only the exact qualified SEO fixture can capture its pinned public CA bundle', () => {
  const source=Object.fromEntries(['content-acf.php','content-fields.php','content-records.php'].map(x=>['child/'+x,'a'.repeat(64)]));
  const helper='f05173692c235ef5543e426c09a5c2c5d9b2c647f113a0079c6834a3745da872';
  for(const [sourceMap,options,enabled]of [[source,[],false],[{...source,'child/content-seopress-compat.php':helper},[],false],
    [{...source,'child/content-seopress-compat.php':'b'.repeat(64)},['seopress_toggle'],false],
    [{...source,'child/content-seopress-compat.php':helper},['seopress_toggle'],true]]){
    const php=nativeProfileCapturePhp(1,sourceMap,options);
    assert.ok(php.includes('$public_ca_enabled='+String(enabled)+';'));
    assert.ok(php.includes('(?:pem|key)'));assert.ok(php.includes('46137344'));assert.ok(php.includes('8388608'));
    assert.ok(php.includes('count($files)>=5000'));assert.ok(php.includes("$s['nlink']!==1"));
  }
});

test('public CA predicate rejects wrong path, size, hash, mixed blocks and every private key', () => {
  const path='wp-content/plugins/wp-seopress-pro/vendor/grpc/grpc/etc/roots.pem';
  const input=[['wp-content/plugins/other/roots.pem','CERTIFICATE'],[path,''],[path,'x'.repeat(264440)],
    [path,'-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----'],
    [path,'-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----'],
    [path,'-----BEGIN CERTIFICATE-----\nsynthetic\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\nsynthetic\n-----END PRIVATE KEY-----'],
    ['wp-content/plugins/wp-seopress-pro/vendor/grpc/grpc/etc/roots.key','x'.repeat(264440)]];
  const output=execFileSync('php',['-r',`$check=${nativeProfilePublicCertificatePhp};$cases=json_decode(file_get_contents('php://stdin'),true);foreach($cases as$case)if($check($case[0],$case[1]))throw new RuntimeException('Unpinned public bundle accepted');echo count($cases);`],{encoding:'utf8',input:JSON.stringify(input)});
  assert.equal(output,String(input.length));
});


test('SEO parity diagnostics require the exact public option section without permitting omission or unknown fields', () => {
  const fields=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',
    ...['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front'].map(key=>'render_options:'+key)];
  const core=Object.fromEntries(fields.map(key=>[key,'a'.repeat(64)]));
  const seo={...core,'render_options:seopress_toggle':'b'.repeat(64)};
  assert.equal(editorialParityFailure(seo,seo),null);
  assert.equal(editorialParityFailure(core,core,true),null);
  assert.deepEqual(editorialParityFailure(seo,seo,true),{changedSections:[]});
  assert.deepEqual(editorialParityFailure(seo,{...seo,'render_options:seopress_toggle':'c'.repeat(64)},true),{changedSections:['render_options:seopress_toggle']});
  for(const changed of [{...seo,extra:'a'.repeat(64)},{...seo,'render_options:private_api_key':'a'.repeat(64)},
    {...seo,'render_options:seopress_toggle':'unhashed-private-data'}])assert.equal(editorialParityFailure(seo,changed,true),null);
  for(const removed of ['schema','render_options:seopress_toggle','render_options:WPLANG']){
    const changed={...seo};delete changed[removed];assert.equal(editorialParityFailure(seo,changed,true),null);
  }
  for(const mode of [undefined,null,'true',[],{},['seopress_toggle']])assert.equal(editorialParityFailure(seo,seo,mode),null);
});
