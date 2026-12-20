// Offline fixture admission only; never claim signed MainWP or editing acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./runtime/seopress-wordpress.php', import.meta.url));
const run = (mode, extra = {}) => spawnSync('php', [script, mode], {
  encoding: 'utf8', env: { PATH: process.env.PATH, ...extra },
});
test('current SEOPress driver is syntactically valid and refuses unowned execution', () => {
  const lint = spawnSync('php', ['-l', script], { encoding: 'utf8' });
  assert.equal(lint.status, 0);
  for (const [mode, env] of [['observe', {}], ['initialize', {}],
    ['unsupported', { MRN_DISPOSABLE_API_FIXTURE: '1' }]]) {
    const result = run(mode, env);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'SEOPRESS_FIXTURE_ENVIRONMENT_REQUIRED\n');
  }
});
test('current SEOPress driver rejects missing or substituted configuration before WordPress boot', () => {
  for (const hash of ['', 'foreign-private-value', '0'.repeat(64)]) {
    const result = run('observe', { MRN_DISPOSABLE_API_FIXTURE: '1', MRN_SEOPRESS_CONFIG_SHA256: hash });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    const row = JSON.parse(result.stderr);
    assert.deepEqual(Object.keys(row).sort(), ['error_class', 'error_file', 'error_line', 'error_sha256', 'identity_checks', 'result', 'stage']);
    assert.equal(row.result, 'FAIL');
    assert.equal(row.stage, 'configuration');
    assert.equal(row.error_class, 'RuntimeException');
    assert.match(row.error_sha256, /^[a-f0-9]{64}$/);
    assert.ok(!result.stderr.includes('foreign-private-value'));
  }
});

const observerGuard = String.raw`declare(strict_types=1);
$case=$argv[1]??'capture';
define('ABSPATH',__DIR__.'/');
define('ARRAY_A','ARRAY_A');
function wp_json_encode($v,$flags=0){return json_encode($v,$flags);}
function wp_get_environment_type(){global $case;return $case==='wrong-environment'?'production':'local';}
function wp_parse_url($v,$part=-1){return parse_url($v,$part);}
function wp_unslash($v){return stripslashes($v);}
function is_admin(){global $case;return $case!=='frontend';}
function wp_doing_ajax(){global $case;return $case!=='not-ajax';}
function did_action($v){global $case;return $v==='admin_init'?($case==='admin-init'?1:0):($case==='missing-init'&&$v==='init'?0:1);}
function home_url(){global $case;return str_starts_with($case,'restore-')?'https://wpcontrol.mrndev.io':($case==='wrong-home'?'https://other.example.invalid':'https://child.fixture.example.invalid');}
function is_wp_error($v){return false;}
function untrailingslashit($v){return rtrim($v,'/');}
putenv('MRN_DISPOSABLE_API_FIXTURE='.($case==='not-fixture'?'0':'1'));
if(str_starts_with($case,'restore-')){define('WP_CLI',true);}else{
 define('WP_ADMIN',$case!=='admin-false');define('DOING_AJAX',true);
 if($case==='cli-context'){define('WP_CLI',true);}
 if($case==='rest-context'){define('REST_REQUEST',true);}
}
$_SERVER['REQUEST_METHOD']=$case==='wrong-method'?'GET':'POST';
$_SERVER['REQUEST_URI']=$case==='wrong-path'?'/':'/wp-admin/admin-ajax.php';
final class StubFixtureDB {
 public string $prefix='wp_';
 public string $last_error='';
 public array $transactions=[];
 public function get_var($sql){return '0';}
 public function query($sql){$this->transactions[]=$sql;return 0;}
 public function get_results($sql,$mode){
  global $case;
  if($sql==='SHOW TABLES'){
   $names=explode(' ','commentmeta comments links mainwp_child_changes_logs mainwp_child_changes_meta options postmeta posts seopress_ai_conversations seopress_content_analysis seopress_seo_issues seopress_significant_keywords seopress_site_audit_history term_relationships term_taxonomy termmeta terms usermeta users');
   if($case==='missing-table'){array_pop($names);}
   if($case==='extra-table'){$names[]='unexpected';}
   return array_map(fn($x)=>['Tables_in_fixture'=>'wp_'.$x],$names);
  }
  if(str_contains($sql,'seopress_significant_keywords')){if(!str_contains($sql,'tf+0e0 AS tf')||!str_contains($sql,'ORDER BY id LIMIT 50001')){throw new RuntimeException('Full precision bounded index query required');}
   $rows=[['id'=>'1','post_id'=>'1','word'=>'alpha','count'=>'2','tf'=>'0.10000000149011612'],['id'=>'2','post_id'=>'2','word'=>'sentinel','count'=>'3','tf'=>'0.15000000596046448']];
   return $case==='missing-sentinel-keywords'?array_slice($rows,0,1):$rows;
  }
  $id=str_contains($sql,'=1 ')?'1':'2';
  if(str_contains($sql,'SELECT *')){
   return [['ID'=>$id,'post_type'=>'page','post_status'=>$case==='draft-sentinel'&&$id==='2'?'draft':'publish','post_password'=>'','post_content'=>'synthetic body','post_title'=>'synthetic '.$id]];
  }
  return $case==='missing-sentinel-meta'&&$id==='2'?[]:[['meta_id'=>$id,'post_id'=>$id,'meta_key'=>'synthetic','meta_value'=>"\0\xff untouched"]];
 }
}
$wpdb=new StubFixtureDB;
$request=['mode'=>'capture','site_id'=>42,'site_url'=>'https://child.fixture.example.invalid','operation_id'=>'11111111-2222-4333-8444-555555555555','digest'=>str_repeat('a',64),'target_id'=>1,'sentinel_id'=>2,'oauth_subject_sha256'=>str_repeat('b',64),'google_subject_sha256'=>str_repeat('c',64)];
switch($case){
 case 'not-array':$request=null;break;
 case 'extra-key':$request['extra']=true;break;
 case 'missing-key':unset($request['digest']);break;
 case 'wrong-site':$request['site_url']='https://other.example.invalid';break;
 case 'bad-uuid':$request['operation_id']='not-uuid';break;
 case 'bad-hash':$request['digest']=str_repeat('z',64);break;
 case 'string-id':$request['site_id']='42';break;
 case 'same-record':$request['sentinel_id']=1;break;
 case 'negative-id':$request['target_id']=-1;break;
 case 'huge-id':$request['target_id']=9007199254740992;break;
 case 'restore-path':
 case 'restore-nonce':
 case 'restore-hash':
 case 'restore-missing':
  $request['mode']='restore';$request['nonce']='abcdef012345';
  $request['snapshot_path']='/fixture-private/seopress-preimage-'.$request['operation_id'].'.json';
  $request['snapshot_sha256']=str_repeat('d',64);
  if($case==='restore-path'){$request['snapshot_path']='/tmp/unapproved.json';}
  if($case==='restore-nonce'){$request['nonce']='wrong';}
  if($case==='restore-hash'){$request['snapshot_sha256']='wrong';}
}
$observer=require $argv[2];
$out=$observer($request);
if($case==='capture'){
 assert(($out['schema']??0)===1);assert($out['summary']['counts']['keyword_rows']===2);
 assert($out['summary']['counts']['sentinel_keywords']===1);assert($out['summary']['counts']['target_keywords']===1);
 assert(base64_decode($out['data']['target_meta'][0]['meta_value'],true)==="\0\xff untouched");
 assert(count($out['table_names'])===19);assert(end($wpdb->transactions)==='ROLLBACK');
 echo json_encode(['case'=>$case,'result'=>'PASS','assertions'=>6,'scope'=>'offline observer serialization guards only'])."\n";
}else{
 if(($out['result']??null)!=='FAIL'){throw new RuntimeException('Guard did not reject');}
 if(in_array($case,['missing-table','extra-table','missing-sentinel-keywords','draft-sentinel','missing-sentinel-meta'],true)&&end($wpdb->transactions)!=='ROLLBACK'){throw new RuntimeException('Read transaction not cleaned');}
 echo json_encode(['case'=>$case,'result'=>'PASS','rejected_at'=>$out['stage'],'scope'=>'offline observer refusal only'])."\n";
}
`;
const observerCases = [{"case": "capture", "stage": null}, {"case": "not-array", "stage": "input"}, {"case": "extra-key", "stage": "input"}, {"case": "missing-key", "stage": "input"}, {"case": "wrong-site", "stage": "input"}, {"case": "bad-uuid", "stage": "input"}, {"case": "bad-hash", "stage": "input"}, {"case": "string-id", "stage": "input"}, {"case": "same-record", "stage": "input"}, {"case": "negative-id", "stage": "input"}, {"case": "huge-id", "stage": "input"}, {"case": "wrong-environment", "stage": "environment"}, {"case": "not-fixture", "stage": "environment"}, {"case": "wrong-home", "stage": "environment"}, {"case": "frontend", "stage": "environment"}, {"case": "not-ajax", "stage": "environment"}, {"case": "admin-false", "stage": "environment"}, {"case": "cli-context", "stage": "environment"}, {"case": "rest-context", "stage": "environment"}, {"case": "admin-init", "stage": "environment"}, {"case": "missing-init", "stage": "environment"}, {"case": "wrong-method", "stage": "environment"}, {"case": "wrong-path", "stage": "environment"}, {"case": "missing-table", "stage": "capture"}, {"case": "extra-table", "stage": "capture"}, {"case": "missing-sentinel-keywords", "stage": "capture"}, {"case": "draft-sentinel", "stage": "capture"}, {"case": "missing-sentinel-meta", "stage": "capture"}, {"case": "restore-path", "stage": "snapshot"}, {"case": "restore-nonce", "stage": "snapshot"}, {"case": "restore-hash", "stage": "snapshot"}, {"case": "restore-missing", "stage": "snapshot"}];

test('permanent exact recovery observer guards retain private bytes, nineteen tables and fail-closed boundaries', () => {
  const observer = fileURLToPath(new URL('./runtime/seopress-recovery-observer.php', import.meta.url));
  for (const item of observerCases) {
    const result = spawnSync('php', ['-d', 'zend.assertions=1', '-d', 'assert.exception=1', '-r', observerGuard, item.case, observer],
      { encoding: 'utf8', timeout: 10000, maxBuffer: 1048576, env: { PATH: process.env.PATH } });
    assert.equal(result.status, 0, item.case + ':' + result.stderr);
    const report = JSON.parse(result.stdout); assert.equal(report.result, 'PASS'); assert.equal(report.case, item.case);
    if (item.stage) assert.equal(report.rejected_at, item.stage); else assert.equal(report.assertions, 6);
    assert.ok(!Object.hasOwn(report, 'data')); assert.match(report.scope, /^offline observer /);
  }
});


test('package byte-proof preserves the actual packager metadata redirect before the strict archive consumer', () => {
  const composer = fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py', import.meta.url));
  const result = spawnSync('python3', ['-c', String.raw`
import importlib.util,json,pathlib,subprocess,sys,tempfile
spec=importlib.util.spec_from_file_location('fixture_composer',sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
# Exact metadata shape emitted by the committed 32cd685 provider packager.
metadata={'version':'0.17.1','source_commit':'32cd685e1d50ae7edce98d553446499e9138e08c',
 'plugin_main_file':'mrn-mainwp-operations-api/mrn-mainwp-operations-api.php',
 'package':'mrn-mainwp-operations-api-0.17.1-32cd685e1d50.zip',
 'sha256':'d5e62b44fdf0388ff115d10a461df162182af58d991ff38fdb4b06558c2246c1'}
proof={'seopress_package_bytes':{'result':'PASS','runtime_files':73}}
with tempfile.TemporaryDirectory() as private:
 root=pathlib.Path(private)
 for name,value in [('packager',metadata),('proof',proof)]:
  (root/(name+'.py')).write_text('import json\nprint('+repr(json.dumps(value))+')\n')
 build='python3 "'+str(root/'packager.py')+'"'
 proof_command='\npython3 "'+str(root/'proof.py')+'"'
 original=build+' > "$fixture_dir/provider-package.json"\n'
 consumer='python3 -c \'import json,sys; print(json.load(open(sys.argv[1]))["package"])\' "$fixture_dir/provider-package.json"\n'
 # Demonstrate the exact former insertion failure rather than relaxing its consumer.
 broken=original.replace(build,build+proof_command)+consumer
 failed=subprocess.run(['bash','-ec','fixture_dir="'+private+'"\n'+broken],capture_output=True,text=True)
 assert failed.returncode!=0 and "KeyError: 'package'" in failed.stderr
 patched=m.append_package_proof(original,build,proof_command)
 successful=subprocess.run(['bash','-ec','fixture_dir="'+private+'"\n'+patched+consumer],capture_output=True,text=True)
 assert successful.returncode==0,successful.stderr
 lines=successful.stdout.splitlines()
 assert json.loads(lines[0])==proof and lines[1]==metadata['package'] and len(lines)==2
 assert json.loads((root/'provider-package.json').read_text())==metadata
 for rejected in ['',original+original,build+'\n',build+' > "$fixture_dir/other.json"\n']:
  try:m.append_package_proof(rejected,build,proof_command)
  except ValueError:pass
  else:raise AssertionError('Unreviewed package command was accepted')
print(json.dumps({'result':'PASS','prior_failure_reproduced':True,'metadata_preserved':True,'strict_consumer_unchanged':True}))
`, composer], { encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { result: 'PASS', prior_failure_reproduced: true,
    metadata_preserved: true, strict_consumer_unchanged: true });
});


test('optional SEO composition disables both fixture cron spawners before first web configuration only',()=>{
  const composer=fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py',import.meta.url));
  const result=spawnSync('python3',['-c',String.raw`
import importlib.util,json,subprocess,sys
spec=importlib.util.spec_from_file_location('seopress_fixture',sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
# Execute only fixed literal assignment snippets, never the harness/container commands.
anchors=m.CRON_CONFIG_ANCHORS
assert [x[0] for x in anchors]==['fixture','child']
source='\n'.join(assignment+'\n'+launch+' --fixed-fixture-arguments\n' for role,assignment,launch in anchors)
source+='unchanged_scheduled_database_rows=true\n'
before=source
patched=m.disable_fixture_cron(source)
assert source==before
assert patched.count("define('DISABLE_WP_CRON',true);")==2
assert 'unchanged_scheduled_database_rows=true\n'in patched
values=[]
for role,assignment,launch in anchors:
 new=assignment[:-1]+"define('DISABLE_WP_CRON',true);"+'"'
 assert patched.splitlines().count(new)==1
 assert patched.index(new)<patched.index(launch)
 config=subprocess.run(['bash','-ec',new+'\nprintf "%s" "$'+role+'_extra"'],capture_output=True,text=True)
 assert config.returncode==0
 check=subprocess.run(['php','-r',config.stdout+"echo json_encode(['disabled'=>defined('DISABLE_WP_CRON')&&DISABLE_WP_CRON===true,'environment'=>WP_ENVIRONMENT_TYPE]);"],capture_output=True,text=True)
 assert check.returncode==0
 assert json.loads(check.stdout)=={'disabled':True,'environment':'local'}
 values.append(role)
for role,assignment,launch in anchors:
 changed=[
  source.replace(assignment+'\n',''),
  source.replace(assignment,assignment+'\n'+assignment),
  source.replace(assignment,assignment.replace('WP_ENVIRONMENT_TYPE','UNREVIEWED_ENVIRONMENT')),
  source.replace(launch,launch+'\n'+launch),
  source.replace(assignment+'\n','').replace(launch+' --fixed-fixture-arguments\n',launch+' --fixed-fixture-arguments\n'+assignment+'\n'),
 ]
 for rejected in changed:
  try:m.disable_fixture_cron(rejected)
  except ValueError:pass
  else:raise AssertionError('Altered/moved/duplicate fixture startup was accepted')
for rejected in [patched,source+"define('DISABLE_WP_CRON',false);\n",source.replace(anchors[1][1],anchors[1][1][2:])]:
 try:m.disable_fixture_cron(rejected)
 except ValueError:pass
 else:raise AssertionError('Preexisting constant or non-exact assignment was accepted')
print(json.dumps({'result':'PASS','roles':values,'before_first_boot':True,'scheduled_rows_untouched':True}))
`,composer],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{result:'PASS',roles:['fixture','child'],before_first_boot:true,scheduled_rows_untouched:true});
});


test('registration diagnostics retain the original refusal and emit only closed classifications and hashes',()=>{
  const composer=fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py',import.meta.url));
  const result=spawnSync('python3',['-B','-c',String.raw`
import importlib.util,json,subprocess,sys,hashlib
spec=importlib.util.spec_from_file_location('seopress_fixture',sys.argv[1])
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
canary='PRIVATE_AUTH_PASSWORD_KEY_RAW_SITE_ID_URL_https://secret.invalid/'
prefix="<?php function wp_json_encode($x){return json_encode($x);}$i=json_decode(stream_get_contents(STDIN),true);$result=$i['result'];$output=$i['output'];try{if(!is_array($result)||!empty($result['error'])||empty($result['siteid'])){\n"
suffix="}echo json_encode(['registered'=>true]).\"\\n\";}catch(RuntimeException $e){if($e->getMessage()!=='Native registration failed; body and error details withheld')throw $e;echo json_encode(['refusal_unchanged'=>true]).\"\\n\";}"
script=prefix+m.REGISTRATION_DIAGNOSTIC+m.REGISTRATION_REFUSAL+suffix
with __import__('tempfile').TemporaryDirectory() as private:
 path=__import__('pathlib').Path(private)/'diagnostic.php';path.write_text(script)
 lint=subprocess.run(['php','-l',str(path)],capture_output=True,text=True);assert lint.returncode==0
 def run(value):
  observed=subprocess.run(['php',str(path)],input=json.dumps(value),capture_output=True,text=True)
  assert observed.returncode==0
  assert canary not in observed.stdout and canary not in observed.stderr
  assert 'PRIVATE_AUTH_PASSWORD_KEY_RAW_SITE_ID_URL_' not in observed.stdout and 'PRIVATE_AUTH_PASSWORD_KEY_RAW_SITE_ID_URL_' not in observed.stderr
  return [json.loads(x) for x in observed.stdout.splitlines()]
 body='Warning: '+canary+' <html><mainwp>'+canary
 observed=run({'result':{'error':canary,'unreviewed_credential':canary},'output':{'http_status':200,'child_error_code':'REG_ERROR3','response_body':body,'response_readable':'a:1:{s:3:"key";s:7:"private";}','fetch_data':json.dumps({'private':canary}),'unknown':canary}})
 metadata=observed[0]
 assert observed[1]=={'refusal_unchanged':True}
 assert metadata['native_response_http']==200 and metadata['native_child_error_code']=='REG_ERROR3'
 assert metadata['native_result_type']=='array' and metadata['native_result_has_error'] is True
 assert metadata['native_result_has_response'] is False and metadata['native_result_has_siteid'] is False
 assert metadata['native_failure']=='withheld'
 assert metadata['native_error_sha256']==hashlib.sha256(canary.encode()).hexdigest()
 assert metadata['native_response_shapes']['response_body']['php_warning'] is True
 assert metadata['native_response_shapes']['response_body']['html'] is True
 assert metadata['native_response_shapes']['response_body']['mainwp'] is True
 assert metadata['native_response_shapes']['response_readable']['serialized_prefix'] is True
 assert metadata['native_response_shapes']['fetch_data']['valid_json'] is True
 assert set(metadata)=={'native_response_http','native_child_error_code','native_result_type','native_result_has_error','native_result_has_response','native_result_has_siteid','native_result_error_type','native_failure','native_error_bounded','native_error_bytes','native_error_sha256','native_output_type','native_response_shapes','native_response_shapes_evidence','native_response_diagnostic','native_transport_fields'}
 assert set(metadata['native_response_shapes'])=={'response_body','response_readable','fetch_data'}
 assert metadata['native_response_shapes_evidence']=='redacted-output-not-wire'
 assert metadata['native_response_diagnostic']['classification']=='missing'
 assert metadata['native_response_diagnostic']['classifier_source_sha256']=='0fdd6c437eda07281712846c554cb12b071d89b30d9a5d81815fedf352208596'
 assert set(metadata['native_transport_fields'])=={'error_category','error_code','connection_step'}

 for row in metadata['native_response_shapes'].values():
  assert set(row)=={'present','type','bounded','bytes','sha256','php_warning','html','mainwp','serialized_prefix','valid_json'}
 known={
  'The site could not be saved to the Dashboard. Please try again.':'save_failed',
  'Undefined error occurred. Please try again. For additional help, contact the MainWP Support.':'undefined_error',
  'The site is already connected to your MainWP Dashboard':'already_connected',
 }
 for error,code in known.items():
  assert run({'result':{'error':error},'output':{}})[0]['native_failure']==code
  assert run({'result':{'error':error+canary},'output':{}})[0]['native_failure']=='withheld'
 for invalid in [None,False,0,canary,{'error':[canary]},{'response':canary}]:
  item=run({'result':invalid,'output':canary})
  assert item[-1]=={'refusal_unchanged':True}
  assert item[0]['native_response_http']==0 and item[0]['native_child_error_code']=='none'
 item=run({'result':{'error':'X'*8193},'output':{'http_status':canary,'child_error_code':'REG_ERROR777','response_body':'X'*1048577}})
 assert item[0]['native_error_bounded'] is False and item[0]['native_error_sha256'] is None
 assert item[0]['native_response_http']==0 and item[0]['native_child_error_code']=='withheld'
 assert item[0]['native_response_shapes']['response_body']['bounded'] is False
 assert item[0]['native_response_shapes']['response_body']['sha256'] is None
 assert run({'result':{'response':canary,'siteid':7},'output':{}})==[{'registered':True}]

 diagnostics={'Body: the site returned an empty response. Ask the host to check the registration request to wp-admin/admin-ajax.php.': 'empty', 'Body: a MainWP response was found but could not be read. Ask the host to check whether a plugin or proxy altered the response.': 'unreadable-mainwp', 'Body: the site returned binary data, possibly encoded or compressed by the host. Ask the host to check response encoding for wp-admin/admin-ajax.php.': 'binary', 'Body: the site returned a login or challenge page instead of the MainWP response. Check the site firewall, security and caching plugins.': 'login-challenge', 'Body: the site returned an HTML page instead of the MainWP response. A firewall, security or caching plugin may have replaced it. Check those rules for wp-admin/admin-ajax.php.': 'html', 'Body: the site returned text instead of the MainWP response. Ask the host to check the registration request to wp-admin/admin-ajax.php.': 'text', 'Body: the site returned a MainWP error response. Follow the specific error message to complete the connection.': 'mainwp-error', 'Body: received but not shown, because it may contain sensitive data.': 'withheld', 'Body: no readable child response was returned.': 'no-readable-response'}

 for description,classification in diagnostics.items():
  projected=run({'result':{'error':canary},'output':{'response_diagnostic':description,'response_body':''}})[0]
  assert projected['native_response_diagnostic']['classification']==classification
  assert projected['native_response_shapes']['response_body']['bytes']==0
  assert projected['native_response_shapes_evidence']=='redacted-output-not-wire'
  for foreign in [description+canary,canary+description,description.replace('Body:','body:'),{'raw':description}]:
   projected=run({'result':{'error':canary},'output':{'response_diagnostic':foreign}})[0]
   assert projected['native_response_diagnostic']['classification']=='withheld'
  # A matching description anywhere else must not be treated as wire evidence.
  projected=run({'result':{'error':description},'output':{'response_body':description}})[0]
  assert projected['native_response_diagnostic']['classification']=='missing'
 projected=run({'result':{'error':canary},'output':{'response_diagnostic':canary,'error_category':canary,'error_code':canary,'connection_step':canary}})[0]
 assert projected['native_response_diagnostic']['classification']=='withheld'
 for row in projected['native_transport_fields'].values():
  assert row['present'] is True and row['classification']=='withheld'
  assert row['sha256']==hashlib.sha256(canary.encode()).hexdigest()
 step=run({'result':{'error':canary},'output':{'connection_step':'verify_credentials'}})[0]['native_transport_fields']['connection_step']
 assert step['classification']=='mainwp-wrapper-matched' and step['meaning']=='transport-stage-not-credential-validation'
 assert step['classifier_source_sha256']=='1b6e5765a162899526e289c8f5cb46e94a4b31bab7ea13c92633c02a9a6e72d1'
 for foreign in ['handshake','save_site','post_add_sync','VERIFY_CREDENTIALS','verify_credentials'+canary,{'value':'verify_credentials'},None]:
  step=run({'result':{'error':canary},'output':{'connection_step':foreign}})[0]['native_transport_fields']['connection_step']
  assert step['classification']=='withheld' and step['meaning']=='transport-stage-not-credential-validation'
 step=run({'result':{'error':canary},'output':{}})[0]['native_transport_fields']['connection_step']
 assert step['classification']=='missing'
 assert 'unserialize(' not in m.REGISTRATION_DIAGNOSTIC
 # Exact source identity and seams must fail before an altered register script is accepted.
 source=prefix+m.REGISTRATION_FAILURE_ECHO+m.REGISTRATION_REFUSAL+suffix
 for rejected in ['',source,source.replace(m.REGISTRATION_FAILURE_ECHO,''),source+m.REGISTRATION_FAILURE_ECHO,
                  source.replace(m.REGISTRATION_FAILURE_ECHO,m.REGISTRATION_FAILURE_ECHO.replace('native_response_http','changed')),
                  source.replace(m.REGISTRATION_REFUSAL,'')]:
  try:m.registration_diagnostics(rejected)
  except ValueError:pass
  else:raise AssertionError('Unreviewed registration source was accepted')
 assert 'rest_api_add_site' not in m.REGISTRATION_DIAGNOSTIC
 assert 'unserialize(' not in m.REGISTRATION_DIAGNOSTIC
print(json.dumps({'result':'PASS','closed_metadata':True,'canaries_withheld':True,'original_refusal':True,'no_registration_replay':True}))
`,composer],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{result:'PASS',closed_metadata:true,canaries_withheld:true,original_refusal:true,no_registration_replay:true});
});

test('registration observer composition preserves exact native source and stages before the first Child listener',()=>{
 const composer=fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py',import.meta.url));
 const helper=fileURLToPath(new URL('./runtime/seopress-registration-observer.php',import.meta.url));
 const setup=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
 const result=spawnSync('python3',['-B','-c',String.raw`
import importlib.util,hashlib,pathlib,subprocess,tempfile,sys,os,json
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=module('composer',sys.argv[1]);setup=module('setup',sys.argv[3])
original='<?php\n/** Use normal MainWP registration and actual signing; never hand-set peer keys. */\nif(getenv(\'MRN_DISPOSABLE_API_FIXTURE\')!==\'1\'||!defined(\'WP_CLI\')||!WP_CLI||!is_dir(\'/fixture-private\'))throw new RuntimeException(\'Disposable fixture only\');\nif(!function_exists(\'posix_geteuid\')||!ctype_digit((string)getenv(\'MRN_DISPOSABLE_NATIVE_WEB_UID\'))||(int)getenv(\'MRN_DISPOSABLE_NATIVE_WEB_UID\')<1||posix_geteuid()!==(int)getenv(\'MRN_DISPOSABLE_NATIVE_WEB_UID\'))throw new RuntimeException(\'Native fixture keys must be created by the actual HTTP user\');\n// The native saver relies on process umask for newly generated private files.\numask(0077);\nwp_set_current_user(1);\n$child=json_decode(file_get_contents(\'/fixture-private/child-info.json\'),true);\nif(($child[\'url\']??\'\')!==\'https://child.fixture.example.invalid\')throw new RuntimeException(\'Unexpected disposable child\');\n// Bounded unauthenticated probe classifies the endpoint without logging any body.\n$probe=wp_remote_post($child[\'url\'].\'/\',array(\'timeout\'=>15,\'redirection\'=>0,\'sslverify\'=>true,\'body\'=>array(\'function\'=>\'register\',\'user\'=>\'fixture_child\',\'pubkey\'=>\'invalid-probe-key\')));\n$body=is_wp_error($probe)?\'\':wp_remote_retrieve_body($probe);\n$probe_code=\'none\';\nif(preg_match(\'#<mainwp>([A-Za-z0-9+/=]+)</mainwp>#\',$body,$match)) {\n    $decoded=json_decode(base64_decode($match[1],true),true);\n    if(preg_match(\'/^REG_ERROR[0-9]+$/D\',$decoded[\'error_code\']??\'\'))$probe_code=$decoded[\'error_code\'];\n}\necho wp_json_encode(array(\'child_probe_http\'=>is_wp_error($probe)?0:wp_remote_retrieve_response_code($probe),\'child_probe_kind\'=>strpos($body,\'<html\')!==false?\'html\':(strpos($body,\'<mainwp>\')!==false?\'mainwp\':\'other\'),\'child_probe_bytes\'=>strlen($body),\'child_probe_code\'=>$probe_code,\'child_probe_correct_site\'=>strpos($body,\'Disposable actual Child\')!==false,\'child_probe_dashboard_html\'=>strpos($body,\'Disposable API fixture\')!==false))."\\n";\nif($probe_code!==\'REG_ERROR3\')throw new RuntimeException(\'Native child did not reject credential-free registration probe at the unique-ID gate\');\n$output=array();\n$result=\\MainWP\\Dashboard\\MainWP_Manage_Sites_Handler::rest_api_add_site(array(\'url\'=>$child[\'url\'],\'name\'=>\'Disposable native Child\',\'admin\'=>$child[\'admin\'],\'adminpassword\'=>$child[\'adminpassword\'],\'uniqueid\'=>$child[\'uniqueid\'],\'ssl_verify\'=>1),$output);\nif(!is_array($result)||!empty($result[\'error\'])||empty($result[\'siteid\'])) {\n    echo wp_json_encode(array(\'native_response_http\'=>$output[\'http_status\']??0,\'native_child_error_code\'=>preg_match(\'/^REG_ERROR[0-9]+$/D\',$output[\'child_error_code\']??\'\')?$output[\'child_error_code\']:\'none\'))."\\n";\n    throw new RuntimeException(\'Native registration failed; body and error details withheld\');\n}\n$site=MRN_MainWP_Operations_API::get_website((int)$result[\'siteid\']);if(is_wp_error($site)||untrailingslashit($site->url)!==$child[\'url\'])throw new RuntimeException(\'Registered site identity mismatch\');\nfile_put_contents(\'/fixture-private/native-site.json\',wp_json_encode(array(\'site_id\'=>(int)$site->id,\'site_url\'=>untrailingslashit($site->url))));chmod(\'/fixture-private/native-site.json\',0600);\necho wp_json_encode(array(\'native_registration\'=>\'PASS\',\'child_plugin\'=>$child[\'child_plugin_version\'],\'production_credentials\'=>false))."\\n";\n'
router=b"<?php\n/** Fixed router for the expressly opted-in owned editorial fixture. */\nif ( PHP_SAPI !== 'cli-server' || getenv( 'MRN_DISPOSABLE_API_FIXTURE' ) !== '1' || ( $_SERVER['HTTP_HOST'] ?? '' ) !== 'child.fixture.example.invalid' ) {\n\thttp_response_code( 403 );\n\texit;\n}\n$root = realpath( $_SERVER['DOCUMENT_ROOT'] ?? '' );\n$path = parse_url( $_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH );\nif ( ! is_string( $root ) || ! is_file( $root . '/index.php' ) || ! is_string( $path ) || ! preg_match( '#^/[A-Za-z0-9_./-]*$#D', $path ) || strpos( $path, '..' ) !== false ) {\n\thttp_response_code( 400 );\n\texit;\n}\n$file = realpath( $root . $path );\nif ( is_string( $file ) && $file !== $root && strpos( $file, $root . '/' ) !== 0 ) {\n\thttp_response_code( 403 );\n\texit;\n}\nif ( $path !== '/' && is_string( $file ) && strpos( $file, $root . '/' ) === 0 && is_file( $file ) ) {\n\treturn false;\n}\nrequire $root . '/index.php';\n"
assert hashlib.sha256(original.encode()).hexdigest()==m.NATIVE_REGISTER_SHA256
before=m.registration_diagnostics(original);assert hashlib.sha256(before.encode()).hexdigest()==m.DIAGNOSTIC_REGISTER_SHA256
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp);runtime=root/'tests/runtime';runtime.mkdir(parents=True)
 (runtime/'native-register.php').write_text(before);(runtime/'native-editorial-router.php').write_bytes(router)
 launch='    docker exec --detach --user "$child_web_uid:$child_web_gid" --env PHP_CLI_SERVER_WORKERS=2 "$fixture_child_wp" php -S 0.0.0.0:8081 -t /var/www/html /tmp/mrn-editorial-router.php\n'
 failure_child='    docker exec "$fixture_child_cli" wp --allow-root eval \'echo wp_json_encode(array("native_child_key_registered"=>(bool)get_option("mainwp_child_pubkey")))."\\n";\'\n'
 amended,proof=m.stage_registration_observer('before\n'+launch+'after\n'+m.REGISTRATION_UPLOADS_SEAM+failure_child,root,pathlib.Path(sys.argv[2]))
 assert amended.count(launch)==1 and amended.index('Registration observer directory')<amended.index(launch)
 hash_commands=[__import__('shlex').split(line) for line in amended.splitlines() if "hash_file(" in line]
 assert len(hash_commands)==1 and hash_commands[0][-2]=="if(hash_file('sha256','/tmp/mrn-seopress-registration.php')!==$argv[1])exit(64);" and hash_commands[0][-1]==proof['observer_sha256'] and proof['profile_files_modified'] is False
 assert amended.count(failure_child)==1 and amended.index('native_registration_filesystem')<amended.index(failure_child)
 assert amended.count('docker exec --user "$child_web_uid:$child_web_gid" "$fixture_child_wp" php -r ')==2
 assert amended.index('native_registration_uploads_initialized')<amended.index(m.REGISTRATION_UPLOADS_SEAM)
 assert amended.index('native_registration_uploads_web_preflight')<amended.index(m.REGISTRATION_UPLOADS_SEAM)
 consumed=(runtime/'native-register.php').read_text()
 assert consumed.count('::rest_api_add_site(')==original.count('::rest_api_add_site(')==1
 assert consumed.count(m.REGISTRATION_REFUSAL)==original.count(m.REGISTRATION_REFUSAL)==1
 assert consumed.index('::snapshot()')<consumed.index(m.REGISTRATION_REFUSAL)
 assert consumed.index('registration_existing_reader_preflight')<consumed.index('::rest_api_add_site(')
 assert 'MRN_SEOPRESS_REGISTRATION_WRITER_UID' not in consumed
 assert "'reader_uid'=>posix_geteuid()" in consumed
 assert consumed.index('::close();')>consumed.index(m.REGISTRATION_REFUSAL)
 assert consumed.index('::close();')<consumed.index('$site=MRN_MainWP_Operations_API')
 assert original.split('$output=array();')[0] in consumed
 assert proof['consumed_registration_sha256']==hashlib.sha256(consumed.encode()).hexdigest()
 assert proof['observer_sha256']==hashlib.sha256(pathlib.Path(sys.argv[2]).read_bytes()).hexdigest()
 changed=(runtime/'native-editorial-router.php').read_bytes()
 assert hashlib.sha256(changed).hexdigest()==m.REGISTRATION_ROUTER_SHA256
 combined=setup.operational_router(changed)
 assert combined.count(b"require '/tmp/mrn-seopress-registration.php';\n")==1
 assert combined.count(b"require '/tmp/mrn-seopress-operational.php';\n")==1
 assert combined.replace(b"require '/tmp/mrn-seopress-registration.php';\n",b'').replace(b"require '/tmp/mrn-seopress-operational.php';\n",b'')==router
 try:setup.operational_router(router);raise AssertionError('Old router accepted after early observer composition')
 except ValueError:pass
 for value in [b'',router+router,changed]:
  try:m.registration_observer_router(value);raise AssertionError('Unreviewed router accepted')
  except ValueError:pass
 for value,key in [('', 'a'*64),(before+'x','a'*64),(before,'bad'),(before,'A'*64)]:
  try:m.registration_observer_consumer(value,key);raise AssertionError('Unreviewed registration source accepted')
  except ValueError:pass
 control=root/'registration-private';unrelated=root/'unrelated';unrelated.write_bytes(b'unchanged')
 bootstrap=m.REGISTRATION_BOOTSTRAP.replace(m.REGISTRATION_CONTROL,str(control))
 actual=subprocess.run(['php','-r',bootstrap,str(os.getuid()),str(os.getgid())],capture_output=True)
 assert actual.returncode==0,actual.stderr
 assert control.stat().st_mode&0o777==0o700
 for name in ['phase','journal.jsonl']:
  item=control/name;assert item.stat().st_mode&0o777==0o600 and item.stat().st_nlink==1
 assert (control/'phase').read_bytes()==b'registration\n' and (control/'journal.jsonl').read_bytes()==b''
 repeated=subprocess.run(['php','-r',bootstrap,str(os.getuid()),str(os.getgid())],capture_output=True)
 assert repeated.returncode!=0 and (control/'phase').read_bytes()==b'registration\n'
 assert unrelated.read_bytes()==b'unchanged'
print(json.dumps({'result':'PASS','original_registration_and_refusal':True,'early_private_custody':True,'exact_router_chain':True,'native_requests':0}))
`,composer,helper,setup],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
 assert.equal(result.status,0,result.stderr);
 assert.deepEqual(JSON.parse(result.stdout),{result:'PASS',original_registration_and_refusal:true,early_private_custody:true,exact_router_chain:true,native_requests:0});
});


test('registration filesystem metadata is read-only, fixed-path and same-web-identity bound',()=>{
  const composer=fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py',import.meta.url));
  const result=spawnSync('python3',['-B','-c',String.raw`
import importlib.util,json,subprocess,sys,os,tempfile,pathlib,hashlib,stat
spec=importlib.util.spec_from_file_location('composer',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
raw=m.REGISTRATION_FILESYSTEM_DIAGNOSTIC
assert raw.count("'/var/www/html/wp-content'")==1
for forbidden in ['mkdir(', 'touch(', 'fopen(', 'file_put_contents(', 'chmod(', 'chown(', 'wp-load', 'wp_upload_dir(', 'get_mainwp_dir(', 'get_option(', 'realpath(', 'glob(', 'scandir(']:
 assert forbidden not in raw,forbidden
assert 'mainwp/cache' not in raw and 'wp-content/cache' not in raw
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp);content=root/'content';content.mkdir();uploads=content/'uploads';uploads.mkdir();foreign=root/'foreign';foreign.mkdir();secret=foreign/'PRIVATE_DIRECTORY_CANARY';secret.write_bytes(b'PRIVATE_VALUE_CANARY')
 script=raw.replace("'/var/www/html/wp-content'",json.dumps(str(content)))
 env={'PATH':os.environ['PATH'],'MRN_DISPOSABLE_API_FIXTURE':'1'}
 def run(uid=None,gid=None,environment=None):
  return subprocess.run(['php','-r',script,str(os.getuid() if uid is None else uid),str(os.getgid() if gid is None else gid)],env=env if environment is None else environment,capture_output=True,text=True)
 def unchanged():
  return secret.read_bytes()==b'PRIVATE_VALUE_CANARY' and not (uploads/'mainwp').exists()
 first=run();assert first.returncode==0 and 'CANARY' not in first.stdout and 'CANARY' not in first.stderr
 frame=json.loads(first.stdout)['native_registration_filesystem'];assert set(frame)=={'schema','stage','identity','uid','gid','source_sha256','paths'}
 assert frame['uid']==os.getuid() and frame['gid']==os.getgid() and frame['identity']=='actual-child-web-user'
 assert frame['source_sha256']=='721bf8ff12a105ba13a3891a1d2984d58a9aaecd520f8088e242db808d1af026'
 assert set(frame['paths'])=={'content_root','uploads_parent','mainwp_base'}
 for row in frame['paths'].values():
  assert set(row)=={'inspection','present','isdir','islink','uid','gid','mode','is_writable','is_executable'}
 assert frame['paths']['uploads_parent']['inspection']=='observed' and frame['paths']['uploads_parent']['isdir'] is True
 assert frame['paths']['mainwp_base']['inspection']=='unavailable' and frame['paths']['mainwp_base']['present'] is None
 assert unchanged()
 uploads.rmdir();uploads.symlink_to(foreign,target_is_directory=True)
 linked=json.loads(run().stdout)['native_registration_filesystem']['paths']
 assert linked['uploads_parent']['islink'] is True and linked['uploads_parent']['is_writable'] is None
 assert linked['mainwp_base']['inspection']=='skipped-parent' and linked['mainwp_base']['uid'] is None
 assert secret.read_bytes()==b'PRIVATE_VALUE_CANARY'
 uploads.unlink();content.rmdir();content.symlink_to(foreign,target_is_directory=True)
 linked=json.loads(run().stdout)['native_registration_filesystem']['paths']
 assert linked['content_root']['islink'] is True and linked['uploads_parent']['inspection']=='skipped-parent' and linked['mainwp_base']['inspection']=='skipped-parent'
 assert secret.read_bytes()==b'PRIVATE_VALUE_CANARY'
 for rejected in [run(os.getuid()+1),run(gid=os.getgid()+1),run(environment={'PATH':os.environ['PATH']})]:
  assert rejected.returncode!=0 and rejected.stdout=='' and 'CANARY' not in rejected.stderr
 anchor='    docker exec "$fixture_child_cli" wp --allow-root eval \'echo wp_json_encode(array("native_child_key_registered"=>(bool)get_option("mainwp_child_pubkey")))."\\n";\'\n'
 for source in ['',anchor+anchor,anchor.replace('native_child_key_registered','foreign')]:
  try:m.registration_filesystem_failure_metadata(source);raise AssertionError('Altered failure seam admitted')
  except ValueError:pass
 actual=m.registration_filesystem_failure_metadata(anchor)
 assert actual.count(anchor)==1 and actual.index('native_registration_filesystem')<actual.index(anchor)
 assert 'docker exec --user "$child_web_uid:$child_web_gid" "$fixture_child_wp" php -r ' in actual
print(json.dumps({'result':'PASS','readOnly':True,'sameWebIdentity':True,'symlinkAncestorsStopped':True,'nativeRequests':0}))
`,composer],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{result:'PASS',readOnly:true,sameWebIdentity:true,symlinkAncestorsStopped:true,nativeRequests:0});
});


test('uploads custody corrects only the verified parent before original native registration',()=>{
  const composer=fileURLToPath(new URL('./runtime/prepare-seopress-editorial.py',import.meta.url));
  const result=spawnSync('python3',['-B','-c',String.raw`
import importlib.util,json,subprocess,sys,os,tempfile,pathlib
spec=importlib.util.spec_from_file_location('composer',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
init=m.REGISTRATION_UPLOADS_INITIALIZATION;web=m.REGISTRATION_UPLOADS_WEB_PREFLIGHT
for forbidden in ['mkdir(', 'chmod(', 'file_put_contents(', 'touch(', 'unlink(', 'rename(', 'scandir(', 'glob(', 'wp-load', 'get_option(', 'get_mainwp_dir(', 'recursive']:
 assert forbidden not in init,forbidden
assert init.count('chown(')==1 and init.count('chgrp(')==1 and "posix_geteuid()!==0" in init
assert "array('dev','ino','mode','nlink')" in init and "($before['mode']&0777)!==0755" in init
assert "$path=$root.'/uploads'" in init and "'/var/www/html/wp-content'" in init
for script in [init,web]:
 check=subprocess.run(['php','-l'],input='<?php '+script,capture_output=True,text=True);assert check.returncode==0
assert os.getuid()!=0,'This offline refusal proof requires the actual unprivileged Engine test user'
rejected=subprocess.run(['php','-r',init,str(os.getuid()),str(os.getgid())],env={'PATH':os.environ['PATH'],'MRN_DISPOSABLE_API_FIXTURE':'1'},capture_output=True,text=True)
assert rejected.returncode!=0 and rejected.stdout==''
with tempfile.TemporaryDirectory() as tmp:
 root=pathlib.Path(tmp);uploads=root/'uploads';uploads.mkdir();uploads.chmod(0o755);sentinel=uploads/'unrelated';sentinel.write_bytes(b'fixture sentinel')
 script=web.replace("'/var/www/html/wp-content/uploads'",json.dumps(str(uploads)));env={'PATH':os.environ['PATH'],'MRN_DISPOSABLE_API_FIXTURE':'1'}
 def run(uid=None):return subprocess.run(['php','-r',script,str(os.getuid() if uid is None else uid),str(os.getgid())],env=env,capture_output=True,text=True)
 before=uploads.stat();a=run();assert a.returncode==0
 assert json.loads(a.stdout)=={'native_registration_uploads_web_preflight':'PASS','uid':os.getuid(),'gid':os.getgid(),'writable':True,'searchable':True}
 assert (uploads.stat().st_dev,uploads.stat().st_ino,uploads.stat().st_mode,uploads.stat().st_nlink,uploads.stat().st_uid,uploads.stat().st_gid)==(before.st_dev,before.st_ino,before.st_mode,before.st_nlink,before.st_uid,before.st_gid)
 assert sentinel.read_bytes()==b'fixture sentinel'
 assert run(os.getuid()+1).returncode!=0
 uploads.chmod(0o777);assert run().returncode!=0;uploads.chmod(0o755)
 sentinel.unlink();uploads.rmdir();uploads.symlink_to(root,target_is_directory=True);assert run().returncode!=0
for invalid in ['',m.REGISTRATION_UPLOADS_SEAM*2,m.REGISTRATION_UPLOADS_SEAM.replace('normal','different')]:
 try:m.registration_uploads_custody(invalid);raise AssertionError('Unknown registration seam admitted')
 except ValueError:pass
source='seed completed\n'+m.REGISTRATION_UPLOADS_SEAM+'original-registration\n';patched=m.registration_uploads_custody(source)
assert patched.count(m.REGISTRATION_UPLOADS_SEAM)==1 and patched.count('original-registration')==1
assert patched.index('native_registration_uploads_initialized')<patched.index(m.REGISTRATION_UPLOADS_SEAM)
assert patched.index('native_registration_uploads_web_preflight')<patched.index(m.REGISTRATION_UPLOADS_SEAM)
assert patched.count('docker exec --user 0:0 "$fixture_child_wp" php -r ')==1
print(json.dumps({'result':'PASS','narrowOwnerCorrection':True,'webAccessProof':True,'nativeRequests':0,'rootInitializationAcceptance':'pending-native'}))
`,composer],{encoding:'utf8',timeout:10000,maxBuffer:1048576});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),{result:'PASS',narrowOwnerCorrection:true,webAccessProof:true,nativeRequests:0,rootInitializationAcceptance:'pending-native'});
});
