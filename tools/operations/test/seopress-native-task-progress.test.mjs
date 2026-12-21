// Fixture-only contracts; no backups, restores, credentials or external target requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,chmodSync,symlinkSync,linkSync,unlinkSync,rmSync,lstatSync,readdirSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {nativeEditorialRecoveryObserver,nativeSeopressTaskProgressPhp,nativeSeopressTaskProgressWitness,nativeSeopressProviderResult,editorialFailure} from './runtime/native-editorial.mjs';
import {MainwpSession,toolNames,payload} from '../src/mainwp.mjs';
import {ContentWorkflow} from '../src/content-workflow.mjs';
import {seopressFixtureTableNames} from './runtime/native-seopress.mjs';
import {contentSchemas} from '../src/content-contract.mjs';

const helper=fileURLToPath(new URL('./runtime/seopress-native-task-progress.php',import.meta.url));
const sha=value=>createHash('sha256').update(value).digest('hex');
const coreDirectory=process.env.MRN_SEOPRESS_WORDPRESS_SOURCE_DIR;
const corePins={
  'plugin.php':'d70b9e18d34ab3fe46e15548a5e8e089ea5920832f06a4d89a9d64b2f7938b0d',
  'class-wp-hook.php':'b839c0e5672246bca8db1ab781ec8835f7732f253c375a237cbf6ec536e8d12e',
  'class-wp-filter-sentinel.php':'68c9c675d3805a343835728d98a0efedf0df9833cb904bebf909c7e0fda5c61c',
  'class-wp-error.php':'a9e971548bf6a1d93c821f980f530efba985c25d5d0b13d9b63e63b378a81a94',
  'class-wp-http.php':'6497daba5828091fa173de7fa04c7d86e2b59e6998a364c5acad2b448c899e71',
};
const setup=String.raw`
$input=json_decode(stream_get_contents(STDIN),true);
$setup=$input['setup']??[];
define('ABSPATH','/synthetic-fixture/');define('WPINC','wp-includes');
define('DB_NAME',$setup['database']??'wordpress');define('DISABLE_WP_CRON',$setup['cron_disabled']??true);
define('WP_CLI',true);putenv('MRN_DISPOSABLE_API_FIXTURE='.($setup['marker']??'1'));
function wp_get_environment_type(){global $setup;return $setup['environment']??'local';}
function home_url(){global $setup;return $setup['home']??'https://wpcontrol.mrndev.io';}
function site_url(){global $setup;return $setup['site']??'https://wpcontrol.mrndev.io';}
function wp_parse_url($url,$part=-1){return parse_url($url,$part);}
function wp_json_encode($value,$flags=0){return json_encode($value,$flags);}
function get_bloginfo($name){return $name==='version'?'7.1.4':'https://wpcontrol.mrndev.io';}
function wp_parse_args($args,$defaults=[]){return array_merge($defaults,(array)$args);}
function is_wp_error($value){return $value instanceof WP_Error;}
function need($value){if(!$value)throw new RuntimeException('SYNTHETIC_ASSERTION_FAILED');}
function reflect_call($method,$args){$r=new ReflectionMethod('MRN_Seopress_Native_Task_Progress',$method);if(PHP_VERSION_ID<80100)$r->setAccessible(true);return $r->invokeArgs(null,$args);}
`;
function invoke(program,input={},libraries=false){
  // Deliberately omit all transport implementations: the real WP_Http path must
  // preempt before loading Requests or performing any socket operation.
  const include=libraries?"require $argv[2].'/plugin.php';require $argv[2].'/class-wp-error.php';eval('namespace WpOrg\\\\Requests; final class Autoload {}');require $argv[2].'/class-wp-http.php';":'';
  const run=spawnSync('php',['-d','allow_url_fopen=0','-d','disable_functions=curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client',
    '-r',setup+include+"require $argv[1];"+program,helper,coreDirectory??''],
  {input:JSON.stringify(input),encoding:'utf8',timeout:20000,maxBuffer:1048576});
  assert.equal(run.status,0,run.stderr);
  assert.equal(run.stderr,'');
  return JSON.parse(run.stdout);
}
function sample(){
  const binding={site_id:42,site_url:'https://child.fixture.example.invalid',
    operation_id:'11111111-2222-4333-8444-555555555555',digest:'a'.repeat(64),target_id:5,sentinel_id:6,
    oauth_subject_sha256:'b'.repeat(64),google_subject_sha256:'c'.repeat(64)};
  return {
    request:{...binding,nonce:'0123456789ab',snapshot_sha256:'d'.repeat(64)},
    snapshot:{schema:1,binding,captured_at:900,prefix:'wp_',table_names:seopressFixtureTableNames(),data:{},summary:{}},
    config:{url:binding.site_url,task_id:7,fingerprint:'e'.repeat(64)},
    job:{site_id:42,url:binding.site_url,task_id:7,fingerprint:'e'.repeat(64),requested_at:950,baseline_run:899,started_at:951},
    task:{id:'7',type:'db',schedule:'manual',groups:'',template:'',paused:0,run_cancel:0,backup_errors:'',last_run:'951'},now:1000,ttl:7200,
  };
}
test('fixture helper loading requires the exact Dashboard markers, origin and cron-off config',()=>{
  const probe="echo json_encode(['loaded'=>class_exists('MRN_Seopress_Native_Task_Progress',false)]);";
  assert.equal(invoke(probe).loaded,true);
  for(const change of [{marker:'0'},{environment:'production'},{home:'https://other.example.invalid'},
    {site:'https://other.example.invalid'},{database:'WordPress'},{cron_disabled:false}]){
    assert.equal(invoke(probe,{setup:change}).loaded,false);
  }
  const shadow=spawnSync('php',['-r',setup+"class MRN_Seopress_Native_Task_Progress {}try{require $argv[1];echo json_encode(['shadowRefused'=>false]);}catch(RuntimeException $e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_ALREADY_DEFINED');echo json_encode(['shadowRefused'=>true]);}",helper],
    {input:'{}',encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(shadow.status,0,shadow.stderr);assert.equal(shadow.stderr,'');
  assert.deepEqual(JSON.parse(shadow.stdout),{shadowRefused:true});
});
test('operation, actor, snapshot, native task and exact run are validated before any driver work',()=>{
  const program=String.raw`
try{
 $v=reflect_call('state',[$input['request'],$input['snapshot'],$input['config'],$input['job'],(object)$input['task'],$input['now'],$input['ttl']]);
 echo json_encode(['accepted'=>true,'state'=>$v]);
}catch(Throwable $e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED');echo json_encode(['accepted'=>false]);}
`;
  assert.deepEqual(invoke(program,sample()),{accepted:true,state:{task_id:7,started_at:951}});
  // Pinned MainWP raw wpdb fields: numeric columns are strings, errors/groups
  // are empty strings and a cleared run_cancel may be SQL NULL or ''.
  for(const cancel of [null,'']){
    const raw=sample();raw.task.paused='0';raw.task.template='0';raw.task.run_cancel=cancel;
    assert.deepEqual(invoke(program,raw),{accepted:true,state:{task_id:7,started_at:951}});
  }
  const negatives=[
    x=>{x.request.site_id=43;},x=>{x.request.site_url='https://platform.mrndev.io';},
    x=>{x.request.nonce='wrong';},x=>{x.request.extra=true;},
    x=>{x.snapshot.binding.operation_id='11111111-2222-4333-8444-666666666666';},
    x=>{x.snapshot.binding.digest='f'.repeat(64);},x=>{x.snapshot.binding.oauth_subject_sha256='f'.repeat(64);},
    x=>{x.snapshot.binding.google_subject_sha256='f'.repeat(64);},x=>{x.snapshot.captured_at=1001;},
    x=>{x.snapshot.captured_at=1;x.now=10000;},
    x=>{x.config.task_id=8;},x=>{x.config.url='https://other.example.invalid';},
    x=>{x.job.site_id=43;},x=>{x.job.task_id=8;},x=>{x.job.url+='wrong';},
    x=>{x.job.fingerprint='f'.repeat(64);},x=>{x.job.requested_at=899;},
    x=>{x.job.requested_at=1001;},x=>{x.job.started_at=899;},
    x=>{x.job.started_at=1001;},x=>{x.job.baseline_run=-1;},
    x=>{x.task.id='8';},x=>{x.task.id='7unknown';},x=>{x.task.id=true;},
    x=>{x.task.last_run='952';},x=>{x.task.last_run='951unknown';},
    x=>{x.task.type='full';},x=>{x.task.schedule='daily';},
    x=>{x.task.groups='unknown';},x=>{x.task.template=1;},x=>{x.task.paused=1;},
    x=>{x.task.run_cancel=1;},x=>{x.task.backup_errors='synthetic error';},
    x=>{x.ttl=7201;},x=>{x.ttl=0;},
  ];
  for(const change of negatives){const x=structuredClone(sample());change(x);assert.deepEqual(invoke(program,x),{accepted:false});}
});
test('private capture custody refuses links, loose modes, oversize and changed hashes without returning data',t=>{
  const directory=mkdtempSync(join(tmpdir(),'mrn-task-preimage-'));chmodSync(directory,0o700);
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const name='seopress-preimage-11111111-2222-4333-8444-555555555555.json',path=join(directory,name);
  const bytes=Buffer.from(JSON.stringify(sample().snapshot));writeFileSync(path,bytes,{mode:0o600});
  const program=String.raw`
try{$s=reflect_call('private_snapshot',[$input['directory'],$input['name'],$input['sha256']]);echo json_encode(['accepted'=>true,'schema'=>$s['schema']]);}
catch(Throwable $e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED');echo json_encode(['accepted'=>false]);}
`;
  const input={directory,name,sha256:sha(bytes)};
  assert.deepEqual(invoke(program,input),{accepted:true,schema:1});
  assert.deepEqual(invoke(program,{...input,sha256:'f'.repeat(64)}),{accepted:false});
  chmodSync(path,0o644);assert.deepEqual(invoke(program,input),{accepted:false});chmodSync(path,0o600);
  const alias=join(directory,'hardlink');linkSync(path,alias);assert.deepEqual(invoke(program,input),{accepted:false});unlinkSync(alias);
  unlinkSync(path);const foreign=join(directory,'foreign');writeFileSync(foreign,bytes,{mode:0o600});symlinkSync(foreign,path);
  assert.deepEqual(invoke(program,input),{accepted:false});assert.equal(readFileSync(foreign).length,bytes.length);
  unlinkSync(path);writeFileSync(path,Buffer.alloc(8388609),{mode:0o600});assert.deepEqual(invoke(program,input),{accepted:false});
});
test('unqualified implementation substitutes cannot reach the task driver',()=>{
  const program=String.raw`
class MRN_MainWP_Native_DB_Recovery{public static function configuration(){throw new RuntimeException('UNEXPECTED_DRIVER_CALL');}}
try{reflect_call('sources',[]);echo json_encode(['rejected'=>false]);}
catch(Throwable $e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED');echo json_encode(['rejected'=>true]);}
`;
  assert.deepEqual(invoke(program),{rejected:true});
});
test('hosted WordPress HTTP guard rejects a missing source prerequisite instead of skipping',()=>{
  const run=spawnSync(process.execPath,['--test','--test-name-pattern=^real pinned WordPress HTTP preemption',fileURLToPath(import.meta.url)],{
    encoding:'utf8',timeout:30000,maxBuffer:1048576,
    env:{PATH:process.env.PATH,GITHUB_ACTIONS:'true',MRN_SEOPRESS_WORDPRESS_SOURCE_DIR:''}});
  assert.equal(run.status,1);
  assert.match(run.stdout,/PINNED_WORDPRESS_HTTP_SOURCE_REQUIRED/);
});
test('hosted WordPress library extraction rejects changed bytes before publishing its source directory',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
  const job=workflow.split('  controlled-contracts:\n')[1].split('\n  provider-transport:')[0];
  const stage='      - name: Stage pinned WordPress libraries for the existing HTTP preemption guard\n        run: |\n';
  const following='      - name: Operations authorization, protocol and failure contracts';
  assert.ok(job.indexOf(stage)>0&&job.indexOf(stage)<job.indexOf(following));
  const script=job.split(stage)[1].split(following)[0].replace(/^ {10}/gm,'');
  for(const [name,digest]of Object.entries(corePins))assert.ok(script.includes(digest+'  '+name));
  const directory=mkdtempSync(join(tmpdir(),'mrn-wordpress-http-prerequisite-'));
  try{
    const bin=join(directory,'bin'),source=join(directory,'source');mkdirSync(bin);mkdirSync(source);
    for(const name of Object.keys(corePins))writeFileSync(join(source,name),'synthetic changed public library\n');
    const archive=join(directory,'public-files.tar'),log=join(directory,'docker.jsonl'),output=join(directory,'environment');
    const tar=spawnSync('tar',['-cf',archive,'-C',source,...Object.keys(corePins)],{encoding:'utf8'});
    assert.equal(tar.status,0,tar.stderr);
    writeFileSync(output,'',{mode:0o600});
    writeFileSync(join(bin,'docker'),`#!/usr/bin/env python3
import json,os,sys
with open(os.environ['MRN_TEST_DOCKER_LOG'],'a') as log:
    log.write(json.dumps(sys.argv[1:])+'\\n')
if sys.argv[1]=='run':
    with open(os.environ['MRN_TEST_DOCKER_TAR'],'rb') as archive:
        sys.stdout.buffer.write(archive.read())
elif sys.argv[1]!='pull':
    raise SystemExit(91)
`,{mode:0o700});
    const run=spawnSync('bash',['-c',script],{encoding:'utf8',timeout:30000,maxBuffer:1048576,
      env:{PATH:bin+':'+process.env.PATH,RUNNER_TEMP:directory,GITHUB_ENV:output,MRN_TEST_DOCKER_LOG:log,MRN_TEST_DOCKER_TAR:archive}});
    assert.equal(run.status,1);
    assert.match(run.stdout,/plugin\.php: FAILED/);
    assert.equal(readFileSync(output,'utf8'),'');
    const image='wordpress:7.1.4-php8.2-apache@sha256:3aa5b96774a7791d3d2bbd0e213ce56165f47d6011433ff3e78223800a545fb6';
    const calls=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));
    assert.deepEqual(calls,[['pull',image],['run','--rm','--pull','never','--network','none','--read-only','--user','10001:10001',
      '--cap-drop','ALL','--security-opt','no-new-privileges','--entrypoint','tar',image,'-C','/usr/src/wordpress/wp-includes','-cf','-',...Object.keys(corePins)]]);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
test('real pinned WordPress HTTP preemption returns WP_Error with transport implementations unavailable',
  {skip:!coreDirectory&&process.env.GITHUB_ACTIONS!=='true'},()=>{
    assert.ok(coreDirectory,'PINNED_WORDPRESS_HTTP_SOURCE_REQUIRED');
    for(const [name,digest]of Object.entries(corePins))assert.equal(sha(readFileSync(join(coreDirectory,name))),digest);
    const program=String.raw`
need(MRN_Seopress_Native_Task_Progress::install()===true);
$http=new WP_Http();$count=0;
foreach(['https://wpcontrol.mrndev.io/wp-cron.php','https://wpcontrol.mrndev.io/wp-cron.php?doing_wp_cron=2000000000.123456','https://wpcontrol.mrndev.io:443/wp-cron.php','https://WPCONTROL.MRNDEV.IO/wp-cron.php','https://wpcontrol.mrndev.io/wp-cron.php#synthetic','https://synthetic@wpcontrol.mrndev.io/wp-cron.php']as$url){
 $reply=$http->request($url,['method'=>'POST']);need($reply instanceof WP_Error);need($reply->get_error_code()==='mrn_fixture_generic_cron_blocked');++$count;
}
$sentinel=['body'=>'SYNTHETIC_UNRELATED','response'=>['code'=>200]];
foreach(['https://child.fixture.example.invalid/wp-cron.php','https://wpcontrol.mrndev.io/wp-admin/admin-ajax.php','https://unrelated.example.invalid/wp-cron.php']as$url){
 need(apply_filters('pre_http_request',$sentinel,[],$url)===$sentinel);
}
$fake=static function(){return ['response'=>['code'=>200]];};add_filter('pre_http_request',$fake,10,3);
need($http->request('https://wpcontrol.mrndev.io/wp-cron.php',['method'=>'POST']) instanceof WP_Error);
remove_filter('pre_http_request',$fake,10);add_filter('pre_http_request',$fake,PHP_INT_MAX,3);
try{$http->request('https://wpcontrol.mrndev.io/wp-cron.php',['method'=>'POST']);throw new RuntimeException('Late override accepted');}
catch(RuntimeException $e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED');}
remove_filter('pre_http_request',$fake,PHP_INT_MAX);
echo json_encode(['realWordPressHttpRequestsPreempted'=>$count,'unrelatedPreemptIdentityPreserved'=>true,'fake200Denied'=>true,'lateOverrideRefused'=>true,'backupOrRestoreCalls'=>0,'executionAuthority'=>false]);
`;
    assert.deepEqual(invoke(program,{},true),{realWordPressHttpRequestsPreempted:6,unrelatedPreemptIdentityPreserved:true,
      fake200Denied:true,lateOverrideRefused:true,backupOrRestoreCalls:0,executionAuthority:false});
  });


test('protected setup composes pinned Dashboard bootstrap only, before the backup harness can start',()=>{
  const file=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const script=String.raw`
import ast,contextlib,hashlib,importlib.util,io,json,pathlib,sys,tempfile
p=pathlib.Path(sys.argv[1]);spec=importlib.util.spec_from_file_location('setup',p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
source=p.with_name('seopress-native-task-progress.php');sha=hashlib.sha256(source.read_bytes()).hexdigest()
with tempfile.TemporaryDirectory() as d:
 private=pathlib.Path(d);calls=[];boot=[];stages=[]
 initialized={'result':'PASS','before':{'dev':1,'ino':2,'mode':0o40755,'nlink':3,'uid':0,'gid':0},'after':{'dev':1,'ino':2,'mode':0o40700,'nlink':3,'uid':0,'gid':0},'entries_count':1,'entries_sha256':'a'*64,'mode_only_changed':True}
 def command(args,timeout=120,public_probe=False):
  assert public_probe==(m.STAGE=='protected-http-helper-readability')
  calls.append(args);stages.append(m.STAGE)
  if args[:4]==['docker','exec','--user','0:0'] and args[-1]==m.task_progress_private_root():
   assert args[4]=='mrn-api-1-1-cli'
   return json.dumps(initialized).encode()
  if m.STAGE.endswith('-owner-initialize'):
   assert args[:4]==['docker','exec','--user','0:0'] and args[5:7]==['php','-r']
   assert "$root_uid=0;$root_gid=0;"in args[7]and"lchown($p,$root_uid)"in args[7]and"lchgrp($p,$root_gid)"in args[7]
   assert "posix_geteuid()!==0"in args[7]and"posix_getegid()!==0"in args[7]
   kind='bootstrap' if m.STAGE=='protected-shared-bootstrap-owner-initialize' else 'helper'
   expected=hashlib.sha256(boot[0].encode()).hexdigest() if kind=='bootstrap' else sha
   before={'dev':1,'ino':2,'mode':0o100644,'nlink':1,'uid':m.os.getuid(),'gid':m.os.getgid()}
   after={**before,'uid':0,'gid':0}
   return json.dumps({'result':'PASS','file':kind,'before':before,'after':after,'source_sha256':expected,'actor_uid':0,'actor_gid':0,'ownership_only_changed':True}).encode()
  if args[:2]==['docker','cp'] and args[2].endswith('task-progress-bootstrap.php'):
   boot.append(pathlib.Path(args[2]).read_text())
  if args[:2]==['docker','exec'] and args[3]=='sha256sum':
   value=hashlib.sha256(boot[0].encode()).hexdigest() if args[4].startswith('/var/') else sha
   return (value+'  fixed\n').encode()
  if args[:4]==['docker','exec','--user','www-data'] or args[:4]==['docker','exec','--user','0:0']:
   assert args[4]in['mrn-api-1-1-wp','mrn-api-1-1-cli']
   assert "is_readable($p)"in args[7]and"$s['uid']!==0"in args[7]and"$s['nlink']!==1"in args[7]
   if args[3]=='0:0':assert "lstat('/fixture-private')"in args[7]and"!==0700"in args[7]
   return b'PASS'
  return b''
 m.command=command
 captured=io.StringIO()
 with contextlib.redirect_stdout(captured):
  m.stage_task_progress(p.parent,private,'mrn-api-1-1-wp','mrn-api-1-1-cli')
 frames=[json.loads(line)for line in captured.getvalue().splitlines()]
 assert frames[0]=={'seopress_private_root_initialized':initialized}and len(frames)==4
 assert [frame['seopress_public_copy_initialized']['role']for frame in frames[1:]]==['http-helper','cli-helper','shared-bootstrap']
 assert len(calls)==17 and stages==[
  'protected-private-root-initialize','protected-http-helper-copy','protected-http-helper-mode','protected-http-helper-hash','protected-http-helper-owner-initialize',
  'protected-cli-helper-copy','protected-cli-helper-mode','protected-cli-helper-hash','protected-cli-helper-owner-initialize',
  'protected-http-bootstrap-copy','protected-http-bootstrap-mode','protected-http-bootstrap-hash','protected-cli-bootstrap-mode','protected-cli-bootstrap-hash',
  'protected-shared-bootstrap-owner-initialize','protected-http-helper-readability','protected-cli-private-readability']
 assert stages[0]=='protected-private-root-initialize' and stages[-1]=='protected-cli-private-readability'
 assert all(stage.startswith('protected-') for stage in stages)
 assert all(('mrn-api-1-1-wp:' in x[3] or 'mrn-api-1-1-cli:' in x[3])for x in calls if x[1]=='cp')
 assert sum(x[1]=='cp' and x[2]==str(source) for x in calls)==2
 assert len(boot)==1 and "add_action('plugins_loaded'" in boot[0] and '},PHP_INT_MAX);' in boot[0]
 assert "$s['uid']!==0"in boot[0]and"$s['nlink']!==1"in boot[0]and"($s['mode']&0777)!==0644"in boot[0]
 assert boot[0].count(sha)==1 and boot[0].count('require_once $p;')==1
 assert boot[0].index("hash_file('sha256',$p)")<boot[0].index('require_once $p;')<boot[0].index('::install()')
 try:m.task_progress_bootstrap('untrusted');raise AssertionError('unhashed helper admitted')
 except ValueError:pass
 original=command
 def wrong_hash(args,timeout=120,public_probe=False):
  return b'wrong  fixed\n' if args[:2]==['docker','exec'] and args[3]=='sha256sum' else original(args,timeout,public_probe)
 m.command=wrong_hash
 with contextlib.redirect_stdout(io.StringIO()):
  try:m.stage_task_progress(p.parent,private,'mrn-api-1-1-wp','mrn-api-1-1-cli');raise AssertionError('copy hash ignored')
  except ValueError:assert m.STAGE=='protected-http-helper-hash'
 expected_stages=stages[:17]
 for failed_at,expected in enumerate(expected_stages):
  index=[0]
  def refused(args,timeout=120,public_probe=False):
   index[0]+=1
   if index[0]==failed_at+1:raise ValueError('SYNTHETIC_STAGE_REFUSAL')
   return original(args,timeout,public_probe)
  m.command=refused
  with contextlib.redirect_stdout(io.StringIO()):
   try:m.stage_task_progress(p.parent,private,'mrn-api-1-1-wp','mrn-api-1-1-cli');raise AssertionError('stage failure ignored')
   except ValueError:assert m.STAGE==expected
 text=p.read_text();anchor="if env.get('MRN_EDITORIAL_PREVIEW_ONLY') != '1':"
 assert text.count(anchor)==1
 assert text.index(anchor)<text.index('            stage_task_progress(base, private, dashboard_http, dashboard_cli)')
 assert 'child_http' not in ast.get_source_segment(text,next(n for n in ast.walk(ast.parse(text))if isinstance(n,ast.FunctionDef)and n.name=='stage_task_progress'))
 print(json.dumps({'bootstrap':boot[0],'dashboardOnly':True,'copyHashesEnforced':True,'previewIndependent':True}))
`;
  const run=spawnSync('python3',['-c',script,file],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(run.status,0,run.stderr);assert.equal(run.stderr,'');
  const value=JSON.parse(run.stdout);assert.equal(value.dashboardOnly,true);assert.equal(value.copyHashesEnforced,true);assert.equal(value.previewIndependent,true);
  // Actual generated PHP, with only its fixed file path relocated to an owned
  // temporary test directory; production or Docker processes are not invoked.
  const directory=mkdtempSync(join(tmpdir(),'mrn-task-bootstrap-'));chmodSync(directory,0o700);
  try{
    const copy=join(directory,'helper.php');writeFileSync(copy,readFileSync(helper),{mode:0o644});
    const boot=join(directory,'bootstrap.php');
    // Only the owned test identity is remapped: hosted Docker copies remain
    // literally root-owned in the generated bootstrap and staging probes.
    assert.equal(value.bootstrap.split("$s['uid']!==0").length,2);
    writeFileSync(boot,value.bootstrap.replaceAll('/tmp/mrn-seopress-native-task-progress.php',copy).replace("$s['uid']!==0","$s['uid']!=="+process.getuid()),{mode:0o600});
    const program=setup+String.raw`
require $argv[2].'/plugin.php';require $argv[2].'/class-wp-error.php';
require $argv[1];need(!class_exists('MRN_Seopress_Native_Task_Progress',false));
try{do_action('plugins_loaded');echo json_encode(['installed'=>has_filter('pre_http_request',['MRN_Seopress_Native_Task_Progress','refuse_cron_loopback'])===PHP_INT_MAX]);}
catch(RuntimeException $e){need(in_array($e->getMessage(),['SEOPRESS_NATIVE_TASK_PROGRESS_SOURCE_REFUSED','SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED'],true));echo json_encode(['installed'=>false]);}
`;
    if(coreDirectory){
      for(const input of [{},{setup:{marker:'0'}},{setup:{cron_disabled:false}},{setup:{home:'https://other.example.invalid'}}]){
        const result=spawnSync('php',['-r',program,boot,coreDirectory],{input:JSON.stringify(input),encoding:'utf8',timeout:10000,maxBuffer:65536});
        assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
        assert.equal(JSON.parse(result.stdout).installed,Object.keys(input).length===0);
      }
      const runBootstrap=()=>{
        const result=spawnSync('php',['-r',program,boot,coreDirectory],{input:'{}',encoding:'utf8',timeout:10000,maxBuffer:65536});
        assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');return JSON.parse(result.stdout);
      };
      chmodSync(copy,0o666);assert.deepEqual(runBootstrap(),{installed:false});chmodSync(copy,0o644);
      const hard=join(directory,'hard');linkSync(copy,hard);assert.deepEqual(runBootstrap(),{installed:false});unlinkSync(hard);
      const foreign=join(directory,'foreign');writeFileSync(foreign,readFileSync(helper),{mode:0o644});
      unlinkSync(copy);symlinkSync(foreign,copy);assert.deepEqual(runBootstrap(),{installed:false});unlinkSync(copy);
      writeFileSync(copy,readFileSync(helper),{mode:0o644});
      writeFileSync(boot,readFileSync(boot,'utf8').replace("$s['uid']!=="+process.getuid(),"$s['uid']!=="+(process.getuid()+1)));
      assert.deepEqual(runBootstrap(),{installed:false});
      writeFileSync(boot,readFileSync(boot,'utf8').replace("$s['uid']!=="+(process.getuid()+1),"$s['uid']!=="+process.getuid()));
      writeFileSync(copy,Buffer.from('SYNTHETIC_CHANGED_SOURCE'),{mode:0o644});
      assert.deepEqual(runBootstrap(),{installed:false});
      assert.equal(sha(readFileSync(foreign)),sha(readFileSync(helper)));
    }
  }finally{rmSync(directory,{recursive:true,force:true});}
});

function wiredRecovery({captureSha='d'.repeat(64),failProgress=false,failBootstrap=false}={}){
  const actor={subject:'google-oauth2|111111',googleSubject:'111111'},stats={backups:0,claims:0},events=[];
  const operation={operation_id:'12345678-1234-4123-8123-123456789abc',digest:'a'.repeat(64)};
  const json=value=>({content:[{type:'text',text:JSON.stringify(value)}]});
  const client={async readResource(){return {contents:[{text:JSON.stringify({connected:true,dashboardHost:'wpcontrol.mrndev.io',abilitiesCount:4})}]};},async callTool(request){
    events.push(request.name);
    if(request.name===toolNames.backup)return json({provider:'mainwp-native',site_id:42,nonce:'0123456789ab'});
    if(request.name===toolNames.backupStatus)return json({site_id:42,nonce:request.arguments.nonce,status:'running'});
    throw Error('UNEXPECTED_SYNTHETIC_TOOL');
  }};
  const observe=nativeEditorialRecoveryObserver({site:{site_id:42,site_url:'https://child.fixture.example.invalid'},acf:false,stats,
    cli(){throw Error('BROAD_CRON_FORBIDDEN');},
    seopress:{capture(op,who){events.push({capture:{op:{...op},who:{...who}}});return {snapshotSha256:captureSha};}},
    seopressBeforeBackup(){events.push('pinned-bootstrap-verified');if(failBootstrap)throw Error('SYNTHETIC_BOOTSTRAP_REFUSED');},
    seopressProgress(op,who,nonce,sha){
      events.push({progress:{op:{...op},who:{...who},nonce,sha}});
      if(failProgress)throw Error('SYNTHETIC_DRIVER_REFUSED');
    }});
  const session=()=>{
    const s=new MainwpSession(client,{current(){}},{audit(){}},actor,{url:'https://child.fixture.example.invalid'},{action:'content'});
    s.siteId=42;s.names=new Set([toolNames.backup,toolNames.backupStatus]);
    ContentWorkflow.prototype.bind.call(null,s,operation);return observe(s);
  };
  return {events,stats,session};
}

test('SEOPress status drives only the captured nonce after real guarded actor/operation/digest checks',async()=>{
  const f=wiredRecovery(),s=f.session();
  const backup=await s.call(toolNames.backup,{site_id:42});
  assert.equal(f.events.length,3);assert.equal(f.events[0],'pinned-bootstrap-verified');assert.equal(f.events[2],toolNames.backup);
  await s.call(toolNames.backupStatus,{site_id:42,nonce:backup.nonce});
  assert.deepEqual(f.events[3],{progress:{op:{id:'12345678-1234-4123-8123-123456789abc',digest:'a'.repeat(64)},
    who:{subject:'google-oauth2|111111',googleSubject:'111111'},nonce:'0123456789ab',sha:'d'.repeat(64)}});
  assert.equal(f.events[4],toolNames.backupStatus);assert.equal(f.stats.backups,1);
  for(const wrong of ['actor','operation','digest','nonce','site']){
    const g=wiredRecovery(),session=g.session();const b=await session.call(toolNames.backup,{site_id:42});
    if(wrong==='actor')session.actor={...session.actor,subject:'google-oauth2|222222'};
    if(wrong==='operation')session.contentOperation.id='87654321-1234-4123-8123-123456789abc';
    if(wrong==='digest')session.contentOperation.digest='f'.repeat(64);
    await assert.rejects(session.call(toolNames.backupStatus,{site_id:wrong==='site'?43:42,nonce:wrong==='nonce'?'ffffffffffff':b.nonce}));
    assert.equal(g.events.length,3,'No driver or status call occurs after binding refusal');
  }
  const wrongSite=wiredRecovery(),wrongSiteSession=wrongSite.session();
  await assert.rejects(wrongSiteSession.call(toolNames.backup,{site_id:43}),/SEOPRESS_BACKUP_SITE_MISMATCH/);
  assert.deepEqual(wrongSite.events,[]);
  const bad=wiredRecovery({captureSha:'unqualified'}),badSession=bad.session();
  await assert.rejects(badSession.call(toolNames.backup,{site_id:42}),/SEOPRESS_PRIVATE_PREIMAGE_REQUIRED/);
  assert.equal(bad.events.length,2);assert.equal(bad.stats.backups,0);
  const stopped=wiredRecovery({failProgress:true}),stoppedSession=stopped.session();
  await stoppedSession.call(toolNames.backup,{site_id:42});
  await assert.rejects(stoppedSession.call(toolNames.backupStatus,{site_id:42,nonce:'0123456789ab'}),/SYNTHETIC_DRIVER_REFUSED/);
  assert.equal(stopped.events.length,4);
  const absent=wiredRecovery({failBootstrap:true}),absentSession=absent.session();
  await assert.rejects(absentSession.call(toolNames.backup,{site_id:42}),/SYNTHETIC_BOOTSTRAP_REFUSED/);
  assert.deepEqual(absent.events,['pinned-bootstrap-verified']);assert.equal(absent.stats.backups,0);
  assert.throws(()=>nativeEditorialRecoveryObserver({seopress:{}}),/SEOPRESS_EXACT_TASK_DRIVER_REQUIRED/);
  assert.throws(()=>nativeEditorialRecoveryObserver({seopress:{},seopressProgress(){}}),/SEOPRESS_EXACT_TASK_DRIVER_REQUIRED/);
});

test('generated driver invocation has exact bounded data and helper pin, never a generic cron hook',()=>{
  const input=sample().request,php=nativeSeopressTaskProgressPhp(input);
  assert.ok(php.includes(sha(readFileSync(helper))));assert.ok(php.includes('require_once $p;'));
  const encoded=/base64_decode\('([A-Za-z0-9+/=]+)'/.exec(php);assert.ok(encoded);
  assert.deepEqual(JSON.parse(Buffer.from(encoded[1],'base64')),input);
  assert.ok(!php.includes('mainwp_cronbackups_continue_action'));
  for(const change of [x=>{x.site_id='42';},x=>{x.site_url='https://unrelated.example.invalid';},
    x=>{x.target_id=x.sentinel_id;},x=>{x.extra=true;},x=>{x.nonce='wrong';},x=>{x.snapshot_sha256='wrong';},x=>{x.operation_id='wrong';}]){
    const copy=structuredClone(input);change(copy);assert.throws(()=>nativeSeopressTaskProgressPhp(copy));
  }
});


test('private mount initialization preserves entries and identity and the unchanged actual probe rejects 0755 until initialization',()=>{
  const file=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const script=[
    'import ast,importlib.util,json,pathlib,sys',
    'p=pathlib.Path(sys.argv[1]);spec=importlib.util.spec_from_file_location("setup",p)',
    'm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)',
    'tree=ast.parse(p.read_text());func=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=="stage_task_progress")',
    'probe=next(ast.literal_eval(n.value) for n in ast.walk(func) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="private_probe" for t in n.targets))',
    'print(json.dumps({"initialize":m.task_progress_private_root(),"probe":probe}))',
  ].join('\n');
  const capture=spawnSync('python3',['-c',script,file],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(capture.status,0,capture.stderr);assert.equal(capture.stderr,'');
  const source=JSON.parse(capture.stdout),directory=mkdtempSync(join(tmpdir(),'mrn-private-root-'));
  chmodSync(directory,0o700);
  const root=join(directory,'private'),uid=process.getuid(),gid=process.getgid();
  mkdirSync(root,{mode:0o755});chmodSync(root,0o755);
  const item=join(root,'synthetic-private-canary');writeFileSync(item,'SYNTHETIC_PRIVATE_CONTENT',{mode:0o600});
  const child=join(root,'nested-private');mkdirSync(child,{mode:0o700});
  // Only the owned temporary path/test identity is remapped. Hosted source is
  // still literally /fixture-private, UID0/GID0, root CLI and marker1.
  function located(program){
    for(const literal of ["posix_geteuid()!==0","$s['uid']!==0"])assert.equal(program.split(literal).length,2);
    return program.replaceAll('/fixture-private',root).replace('posix_geteuid()!==0','posix_geteuid()!=='+uid)
      .replace("$s['uid']!==0","$s['uid']!=="+uid).replace("$s['gid']!==0","$s['gid']!=="+gid);
  }
  const initialize=located(source.initialize),probe=located(source.probe);
  function run(program,marker='1'){
    return spawnSync('php',['-d','display_errors=0','-r',program],{env:{...process.env,MRN_DISPOSABLE_API_FIXTURE:marker},encoding:'utf8',timeout:10000,maxBuffer:65536});
  }
  try{
    assert.notEqual(run(probe).status,0,'Original strict probe must reject a fresh0755 mount');
    const before=lstatSync(root),entries=readdirSync(root),itemBefore=lstatSync(item),childBefore=lstatSync(child);
    const actual=run(initialize);assert.equal(actual.status,0,actual.stderr);assert.equal(actual.stderr,'');
    const receipt=JSON.parse(actual.stdout),after=lstatSync(root);
    assert.equal(receipt.result,'PASS');assert.equal(receipt.before.mode,0o40755);assert.equal(receipt.after.mode,0o40700);
    assert.equal(receipt.mode_only_changed,true);assert.equal(receipt.entries_count,2);assert.match(receipt.entries_sha256,/^[a-f0-9]{64}$/);
    for(const key of ['dev','ino','nlink','uid','gid'])assert.equal(after[key],before[key],key);
    assert.deepEqual(readdirSync(root),entries);assert.equal(readFileSync(item,'utf8'),'SYNTHETIC_PRIVATE_CONTENT');
    for(const [path,previous] of [[item,itemBefore],[child,childBefore]])for(const key of ['dev','ino','mode','nlink','uid','gid','size','mtimeMs','ctimeMs'])assert.equal(lstatSync(path)[key],previous[key],key);
    assert.equal(after.mode&0o7777,0o700);assert.equal(run(probe).status,0,'Unchanged strict probe must accept initialized0700');
    assert.equal(run(initialize).status,0,'Already0700 initialization is idempotent');
    assert.doesNotMatch(actual.stdout,/synthetic-private-canary|SYNTHETIC_PRIVATE_CONTENT|nested-private|mrn-private-root-/);
    for(const mode of [0o777,0o750,0o1755]){
      chmodSync(root,mode);assert.notEqual(run(initialize).status,0);assert.equal(lstatSync(root).mode&0o7777,mode);
    }
    chmodSync(root,0o755);
    for(const program of [initialize.replace("$s['uid']!=="+uid,"$s['uid']!=="+(uid+1)),initialize.replace("$s['gid']!=="+gid,"$s['gid']!=="+(gid+1))]){
      assert.notEqual(run(program).status,0);assert.equal(lstatSync(root).mode&0o7777,0o755);
    }
    assert.notEqual(run(initialize,'0').status,0);assert.equal(lstatSync(root).mode&0o7777,0o755);
    const alias=join(directory,'alias');symlinkSync(root,alias);
    assert.notEqual(run(initialize.replaceAll(root,alias)).status,0);assert.equal(lstatSync(root).mode&0o7777,0o755);
    const notDirectory=join(directory,'regular');writeFileSync(notDirectory,'SYNTHETIC_OTHER',{mode:0o755});
    assert.notEqual(run(initialize.replaceAll(root,notDirectory)).status,0);assert.equal(readFileSync(notDirectory,'utf8'),'SYNTHETIC_OTHER');
    assert.deepEqual(readdirSync(root),entries);
  }finally{rmSync(directory,{recursive:true,force:true});}
});


test('same-process public helper refusal retains the original probe and exposes only exact operand metadata',()=>{
  const file=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const py=[
    'import ast,importlib.util,json,pathlib,sys',
    'p=pathlib.Path(sys.argv[1]);spec=importlib.util.spec_from_file_location("setup",p)',
    'm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)',
    'func=next(n for n in ast.parse(p.read_text()).body if isinstance(n,ast.FunctionDef) and n.name=="stage_task_progress")',
    'probe=next(ast.literal_eval(n.value) for n in ast.walk(func) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="probe" for t in n.targets))',
    'wrapped=m.task_progress_public_probe(probe);assert wrapped.count(probe)==1',
    'print(json.dumps({"original":probe,"wrapped":wrapped}))',
  ].join('\n');
  const captured=spawnSync('python3',['-c',py,file],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(captured.status,0,captured.stderr);assert.equal(captured.stderr,'');
  const source=JSON.parse(captured.stdout),directory=mkdtempSync(join(tmpdir(),'mrn-public-probe-'));chmodSync(directory,0o700);
  const helperCopy=join(directory,'helper.php'),bootstrap=join(directory,'bootstrap.php'),uid=process.getuid();
  const values=['SYNTHETIC_HELPER_PUBLIC','SYNTHETIC_BOOTSTRAP_PUBLIC'];
  for(const [i,path]of[helperCopy,bootstrap].entries()){writeFileSync(path,values[i],{mode:0o644});chmodSync(path,0o644);}
  // Remap only these two owned test files and their test identity, never hosted
  // source expectations or PHP configuration.
  const located=program=>program.replaceAll('/tmp/mrn-seopress-native-task-progress.php',helperCopy)
    .replaceAll('/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php',bootstrap)
    .replaceAll("$s['uid']!==0","$s['uid']!=="+uid).replaceAll("$s['uid']===0","$s['uid'] ==="+uid);
  const original=located(source.original),wrapped=located(source.wrapped),hashes=values.map(sha);
  const run=(program,args=hashes,ini=['-d','register_argc_argv=1'])=>spawnSync('php',[...ini,'-r',program,...args],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  const reference=(args,ini)=>{
    const code="echo json_encode(array('argc'=>isset($argv)&&is_array($argv)?count($argv):null,'argument_present'=>isset($argv)&&is_array($argv)&&array_key_exists(1,$argv),'enabled'=>in_array(strtolower(trim((string)ini_get('register_argc_argv'))),array('1','on','yes','true'),true)));";
    const result=run(code,args,ini);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');return JSON.parse(result.stdout);
  };
  const witness=result=>{
    assert.notEqual(result.status,0);assert.match(result.stderr,/SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED/);
    const rows=result.stdout.split('\n').filter(x=>x.startsWith('MRN_SEOPRESS_PUBLIC_PROBE_DIAGNOSTIC='));
    assert.equal(rows.length,1);return JSON.parse(rows[0].split('=',2)[1]);
  };
  try{
    for(const program of[original,wrapped]){const result=run(program);assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'PASS');assert.equal(result.stderr,'');}
    chmodSync(helperCopy,0o600);const mode=witness(run(wrapped));assert.equal(mode.file,'helper');assert.equal(mode.failed_operand,'mode');
    assert.equal(mode.mode&0o777,0o600);assert.equal(mode.hash_matches,null);assert.equal(mode.euid,uid);assert.equal(mode.argc,3);
    assert.equal(mode.argument_present,true);assert.equal(mode.argument_sha256_shape,true);assert.equal(mode.register_argc_argv_enabled,true);
    assert.notEqual(run(original).status,0);
    // The current interpreter's default flag and actual argv availability are
    // separate observations; neither is assumed from the other.
    const defaults=witness(run(wrapped,hashes,[])),defaultReference=reference(hashes,[]);
    assert.equal(defaults.failed_operand,'mode');assert.equal(defaults.argc,defaultReference.argc);
    assert.equal(defaults.argument_present,defaultReference.argument_present);
    assert.equal(defaults.register_argc_argv_enabled,defaultReference.enabled);
    chmodSync(helperCopy,0o644);
    const hash=witness(run(wrapped,['a'.repeat(64),hashes[1]]));assert.equal(hash.failed_operand,'source-hash');assert.equal(hash.hash_matches,false);
    const missing=witness(run(wrapped,[]));assert.equal(missing.failed_operand,'argument-missing');assert.equal(missing.argc,1);
    const off=['-d','register_argc_argv=0'],offProvided=reference(hashes,off);
    assert.equal(offProvided.enabled,false);
    const offOriginal=run(original,hashes,off),offWrapped=run(wrapped,hashes,off);
    if(offProvided.argument_present){
      assert.equal(offProvided.argc,3);
      for(const result of[offOriginal,offWrapped]){assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'PASS');assert.equal(result.stderr,'');}
    }else{
      assert.notEqual(offOriginal.status,0);
      const absent=witness(offWrapped);assert.equal(absent.failed_operand,'argument-missing');
      assert.equal(absent.argc,offProvided.argc);assert.equal(absent.argument_present,false);assert.equal(absent.register_argc_argv_enabled,false);
    }
    const disabled=witness(run(wrapped,[],off)),offReference=reference([],off);
    assert.equal(disabled.failed_operand,'argument-missing');assert.equal(disabled.argc,offReference.argc);
    assert.equal(disabled.argument_present,false);assert.equal(offReference.argument_present,false);
    assert.equal(disabled.register_argc_argv_enabled,false);assert.equal(offReference.enabled,false);
    const shape=witness(run(wrapped,['SYNTHETIC_ARGUMENT_SECRET',hashes[1]]));assert.equal(shape.failed_operand,'argument-shape');
    assert.doesNotMatch(JSON.stringify(shape),/SYNTHETIC_ARGUMENT_SECRET|mrn-public-probe-/);
    const hard=join(directory,'hard');linkSync(helperCopy,hard);const links=witness(run(wrapped));assert.equal(links.failed_operand,'link-count');assert.equal(links.nlink,2);unlinkSync(hard);
    const saved=join(directory,'saved');writeFileSync(saved,values[0],{mode:0o644});chmodSync(saved,0o644);
    unlinkSync(helperCopy);symlinkSync(saved,helperCopy);const alias=witness(run(wrapped));assert.equal(alias.failed_operand,'symlink');assert.equal(alias.hash_matches,null);unlinkSync(helperCopy);
    writeFileSync(helperCopy,values[0],{mode:0o644});chmodSync(helperCopy,0o644);
    writeFileSync(bootstrap,'SYNTHETIC_CHANGED_SOURCE');const changed=witness(run(wrapped));assert.equal(changed.file,'bootstrap');assert.equal(changed.failed_operand,'source-hash');
    for(const key of Object.keys(changed))assert.doesNotMatch(key,/stdout|stderr|path|content|arguments|environment/);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('only the exact protected web probe emits validated closed subprocess diagnostics and preserves original results/refusals',()=>{
  const file=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const py=[
    'import contextlib,hashlib,importlib.util,io,json,pathlib,subprocess,sys',
    'p=pathlib.Path(sys.argv[1]);spec=importlib.util.spec_from_file_location("setup",p)',
    'm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);m.STAGE="protected-http-helper-readability"',
    'args=["docker","exec","--user","www-data","mrn-api-1-1-wp","php","-r","FIXED_PROBE","a"*64,"b"*64]',
    'w={"file":"helper","failed_operand":"mode","exception_class":"RuntimeException","euid":33,"stat_available":True,"regular_file":True,"symlink":False,"readable":True,"uid":0,"gid":0,"mode":0o100600,"nlink":1,"hash_matches":None,"argc":3,"argument_present":True,"argument_sha256_shape":True,"register_argc_argv_enabled":True}',
    'marker=b"MRN_SEOPRESS_PUBLIC_PROBE_DIAGNOSTIC="',
    'calls=[];result=None',
    'def fake(given,**kwargs):',
    ' assert given is args and kwargs=={"capture_output":True,"timeout":120};calls.append(given);return result',
    'm.subprocess.run=fake',
    'def invoke(code,out,err,enabled=True):',
    ' global result',
    ' result=subprocess.CompletedProcess(args,code,out,err);log=io.StringIO()',
    ' with contextlib.redirect_stderr(log):',
    '  try:',
    '   value=m.command(args,public_probe=enabled);assert value is result.stdout;accepted=True',
    '  except ValueError as error:assert str(error)=="SEOPRESS_FIXTURE_REFUSED";accepted=False',
    ' return accepted,log.getvalue()',
    'ok,log=invoke(0,b"PASS",b"");assert ok and log==""',
    'body=marker+json.dumps(w).encode()+b"\\n";err=b"PHP Fatal error: SYNTHETIC_STDERR_SECRET SEOPRESS_NATIVE_TASK_PROGRESS_CUSTODY_REFUSED"',
    'ok,log=invoke(255,body,err);assert not ok;value=json.loads(log)["seopress_task_progress_probe_refused"]',
    'assert value["witness"]==w and value["exit_code"]==255 and value["stdout_sha256"]==hashlib.sha256(body).hexdigest()',
    'assert value["classifications"]==["php-fatal-error","custody-refusal"] and "SYNTHETIC_STDERR_SECRET" not in log',
    'for invalid in [dict(w,unexpected="SYNTHETIC_EXTRA_SECRET"),dict(w,file="SYNTHETIC_PATH_SECRET"),dict(w,failed_operand="unknown-secret"),dict(w,argc=True),dict(w,mode="600"),dict(w,hash_matches="true")]:',
    ' ok,log=invoke(255,marker+json.dumps(invalid).encode(),err);assert not ok and json.loads(log)["seopress_task_progress_probe_refused"]["witness"]is None and "SYNTHETIC_"not in log',
    'ok,log=invoke(255,body+body,err);assert not ok and json.loads(log)["seopress_task_progress_probe_refused"]["witness"]is None',
    'ok,log=invoke(255,b"",b"PHP Parse error: SYNTHETIC_SOURCE_SECRET");assert not ok and json.loads(log)["seopress_task_progress_probe_refused"]["classifications"]==["php-parse-error"] and "SYNTHETIC_SOURCE_SECRET"not in log',
    'ok,log=invoke(0,b"SYNTHETIC_STDOUT_SECRET",b"");assert ok and json.loads(log)["seopress_task_progress_probe_refused"]["witness"]is None and "SYNTHETIC_STDOUT_SECRET"not in log',
    'ok,log=invoke(255,b"SYNTHETIC_STDOUT_SECRET",err,False);assert not ok and log==""',
    'm.STAGE="private-free-integrity";before=len(calls)',
    'try:m.command(args,public_probe=True);raise AssertionError("Wrong stage admitted")',
    'except ValueError:assert len(calls)==before',
    'print(json.dumps({"originalDelegation":True,"strictFailure":True,"closedRedaction":True,"noGenericCommandDump":True}))',
  ].join('\n');
  const result=spawnSync('python3',['-c',py,file],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
  assert.deepEqual(JSON.parse(result.stdout),{originalDelegation:true,strictFailure:true,closedRedaction:true,noGenericCommandDump:true});
});


test('only pinned ordinary public copies can be initialized, preserving inode mode links and source bytes',()=>{
  const file=fileURLToPath(new URL('./runtime/setup-seopress-editorial.py',import.meta.url));
  const bytes='SYNTHETIC_PINNED_PUBLIC_COPY',digest=sha(bytes),uid=process.getuid(),gid=process.getgid();
  const py=[
    'import importlib.util,json,pathlib,sys',
    'p=pathlib.Path(sys.argv[1]);spec=importlib.util.spec_from_file_location("setup",p)',
    'm=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)',
    'paths=["/tmp/mrn-seopress-native-task-progress.php","/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php"]',
    'for values in [("/tmp/unknown.php",sys.argv[2],1,1),(paths[0],"wrong",1,1),(paths[0],sys.argv[2],True,1),(paths[0],sys.argv[2],1,-1)]:',
    ' try:m.task_progress_public_copy(*values);raise AssertionError("Unknown copy input accepted")',
    ' except ValueError:pass',
    'def no_call(*args,**kwargs):raise AssertionError("Invalid role reached Docker")',
    'for role,path in [("unknown",paths[0]),("http-helper",paths[1]),("shared-bootstrap",paths[0])]:',
    ' try:m.initialize_task_progress_copy(no_call,"mrn-api-1-1-wp",path,sys.argv[2],role);raise AssertionError("Role/path mismatch accepted")',
    ' except ValueError:pass',
    'programs=[m.task_progress_public_copy(path,sys.argv[2],int(sys.argv[3]),int(sys.argv[4]))for path in paths]',
    'for program in programs:',
    ' assert "lchown($p,$root_uid)"in program and "lchgrp($p,$root_gid)"in program',
    ' assert "chown($p,0)"not in program and "chmod("not in program and "mkdir("not in program',
    'print(json.dumps(programs))',
  ].join('\n');
  const captured=spawnSync('python3',['-c',py,file,digest,String(uid),String(gid)],{encoding:'utf8',timeout:10000,maxBuffer:65536});
  assert.equal(captured.status,0,captured.stderr);assert.equal(captured.stderr,'');
  const programs=JSON.parse(captured.stdout),directory=mkdtempSync(join(tmpdir(),'mrn-public-copy-'));chmodSync(directory,0o700);
  const copy=join(directory,'public.php');writeFileSync(copy,bytes,{mode:0o644});chmodSync(copy,0o644);
  const locate=program=>program.replaceAll('/tmp/mrn-seopress-native-task-progress.php',copy)
    .replaceAll('/var/www/html/wp-content/mu-plugins/mrn-seopress-native-task-progress.php',copy)
    .replace('posix_geteuid()!==0','posix_geteuid()!=='+uid).replace('posix_getegid()!==0','posix_getegid()!=='+gid)
    .replace('$root_uid=0;$root_gid=0;','$root_uid='+uid+';$root_gid='+gid+';');
  const run=(program,marker='1')=>spawnSync('php',['-r',program],{env:{...process.env,MRN_DISPOSABLE_API_FIXTURE:marker},encoding:'utf8',timeout:10000,maxBuffer:65536});
  const assertRefused=program=>{const result=run(program);assert.notEqual(result.status,0);assert.equal(result.stdout,'');assert.match(result.stderr,/SEOPRESS_NATIVE_PUBLIC_COPY_REFUSED/);};
  try{
    // Real filesystem checks use only the current test identity. This proves
    // guards/idempotence, not a cross-UID transfer; hosted1001->root0 remains
    // an explicitly pending native gate.
    const initial=lstatSync(copy);
    for(const[i,source]of programs.entries()){
      const result=run(locate(source));assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
      const proof=JSON.parse(result.stdout);assert.equal(proof.result,'PASS');assert.equal(proof.file,i===0?'helper':'bootstrap');
      assert.equal(proof.actor_uid,uid);assert.equal(proof.actor_gid,gid);assert.equal(proof.source_sha256,digest);assert.equal(proof.ownership_only_changed,true);
      for(const key of['dev','ino','mode','nlink','uid','gid'])assert.equal(proof.before[key],proof.after[key]);
      assert.doesNotMatch(result.stdout,/SYNTHETIC_PINNED_PUBLIC_COPY|mrn-public-copy-/);
    }
    const program=locate(programs[0]);
    assert.equal(readFileSync(copy,'utf8'),bytes);
    for(const key of['dev','ino','mode','nlink','uid','gid','size','mtimeMs'])assert.equal(lstatSync(copy)[key],initial[key]);
    for(const mode of[0o600,0o666,0o4755]){chmodSync(copy,mode);assertRefused(program);assert.equal(lstatSync(copy).mode&0o7777,mode);}
    chmodSync(copy,0o644);
    assertRefused(program.replace('posix_geteuid()!=='+uid,'posix_geteuid()!=='+(uid+1)));
    assertRefused(program.replace('posix_getegid()!=='+gid,'posix_getegid()!=='+(gid+1)));
    const foreignRoot=program.replace('$root_uid='+uid+';$root_gid='+gid+';','$root_uid='+(uid+2)+';$root_gid='+(gid+2)+';');
    assertRefused(foreignRoot.replace('$source_uid='+uid+';','$source_uid='+(uid+1)+';'));
    assertRefused(foreignRoot.replace('$source_gid='+gid+';','$source_gid='+(gid+1)+';'));
    assert.notEqual(run(program,'0').status,0);
    const hard=join(directory,'hard');linkSync(copy,hard);assertRefused(program);assert.equal(lstatSync(copy).nlink,2);unlinkSync(hard);
    const aliasTarget=join(directory,'target');writeFileSync(aliasTarget,bytes,{mode:0o644});chmodSync(aliasTarget,0o644);
    const targetBefore=lstatSync(aliasTarget);unlinkSync(copy);symlinkSync(aliasTarget,copy);assertRefused(program);assert.deepEqual(lstatSync(aliasTarget),targetBefore);unlinkSync(copy);
    writeFileSync(copy,'SYNTHETIC_CHANGED_PUBLIC_COPY',{mode:0o644});chmodSync(copy,0o644);assertRefused(program);assert.equal(readFileSync(copy,'utf8'),'SYNTHETIC_CHANGED_PUBLIC_COPY');
    unlinkSync(copy);mkdirSync(copy,{mode:0o755});const sentinel=join(copy,'sentinel');writeFileSync(sentinel,'SYNTHETIC_UNRELATED',{mode:0o600});
    const dirBefore=lstatSync(copy);assertRefused(program);assert.equal(readFileSync(sentinel,'utf8'),'SYNTHETIC_UNRELATED');
    for(const key of['dev','ino','mode','nlink','uid','gid'])assert.equal(lstatSync(copy)[key],dirBefore[key]);
  }finally{rmSync(directory,{recursive:true,force:true});}
});

test('only the exact progress stage returns closed exception and refusal metadata without private text',()=>{
  const codes=['SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED','SEOPRESS_NATIVE_TASK_PROGRESS_SOURCE_REFUSED',
    'SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED','SEOPRESS_NATIVE_TASK_PROGRESS_ALREADY_DEFINED'];
  const keys=['editorialStage','exitCode','knownExceptionClass','processCode','taskProgressCode'].sort();
  for(const code of codes){
    const error={status:1,code:'ETIMEDOUT',message:'PRIVATE_MESSAGE_CANARY',stdout:'PRIVATE_STDOUT_CANARY',
      command:'PRIVATE_COMMAND_CANARY',env:{KEY:'PRIVATE_ENV_CANARY'},
      stderr:Buffer.from('PHP Fatal error: Uncaught RuntimeException: '+code+' in /PRIVATE_PATH_CANARY.php:42\nStack trace:\nPRIVATE_STACK_CANARY\n')};
    const value=editorialFailure(error,'seopress-task-progress');
    assert.deepEqual(Object.keys(value).sort(),keys);
    assert.deepEqual(value,{editorialStage:'seopress-task-progress',exitCode:1,processCode:'ETIMEDOUT',
      knownExceptionClass:'RuntimeException',taskProgressCode:code});
    assert.doesNotMatch(JSON.stringify(value),/CANARY|stderr|stdout|stack|command|env|undefinedFunction|reason/);
  }
  const plain=editorialFailure({status:1,stderr:'Error: SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED'},'seopress-task-progress');
  assert.equal(plain.taskProgressCode,codes[0]);assert.equal(plain.knownExceptionClass,'withheld','WP-CLI Error label does not prove PHP Error class');
  const missing=editorialFailure({stderr:'PHP Fatal error: Uncaught Error: Call to undefined function PRIVATE_FUNCTION_CANARY() in /PRIVATE_PATH_CANARY.php:9'},'seopress-task-progress');
  assert.equal(missing.knownExceptionClass,'Error');assert.equal(missing.taskProgressCode,'withheld');assert.doesNotMatch(JSON.stringify(missing),/CANARY/);
});
test('progress diagnostic refuses unknown code/class and never returns raw fields or forged exception suffixes',()=>{
  const cases=[
    ['PHP Fatal error: Uncaught PRIVATE_CLASS_CANARY: SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED in /PRIVATE_PATH_CANARY.php:9','withheld'],
    ['RuntimeException: SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED_PRIVATE_CODE_CANARY','RuntimeException'],
    ['RuntimeException: PRIVATE_MESSAGE_CANARY SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED','RuntimeException'],
    ['PRIVATE_PREFIX_CANARY RuntimeException: SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED','withheld'],
    ['Error: PRIVATE_CLASS_CANARY: SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED','withheld'],
    ['PRIVATE_STDERR_CANARY','withheld'],
  ];
  for(const [stderr,knownExceptionClass]of cases){
    const value=editorialFailure({status:'1',code:'PRIVATE_PROCESS_CANARY',stdout:'PRIVATE_STDOUT_CANARY',stderr},'seopress-task-progress');
    assert.equal(value.knownExceptionClass,knownExceptionClass);assert.equal(value.taskProgressCode,'withheld');
    assert.equal(value.exitCode,null);assert.equal(value.processCode,null);assert.doesNotMatch(JSON.stringify(value),/CANARY/);
  }
  for(const code of ['ENOBUFS','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'])
    assert.equal(editorialFailure({code,stderr:''},'seopress-task-progress').processCode,code);
});
test('actual CLI arrow delegates identical arguments and settings with only the optional fixed stage',()=>{
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  const match=/^  const cli = (.*);$/m.exec(source);assert.ok(match);
  const calls=[],sentinel=Object.freeze({unchanged:true});
  const cli=runInNewContext('('+match[1]+')',{runtimeCli:'synthetic-cli',guard:'fixed-guard;',privateExec:(...args)=>{calls.push(args);return sentinel;}});
  assert.equal(cli('fixed-php'),sentinel);assert.equal(cli('fixed-php','seopress-task-progress'),sentinel);
  const observed=JSON.parse(JSON.stringify(calls));
  const base=['synthetic-cli',['eval','fixed-guard;fixed-php'],{encoding:'utf8',maxBuffer:1048576,timeout:60000,stdio:['ignore','pipe','pipe']}];
  assert.deepEqual(observed,[[...base,'dashboard-cli'],[...base,'seopress-task-progress']]);
  const failure=Error('SYNTHETIC_PROPAGATION');
  const denied=runInNewContext('('+match[1]+')',{runtimeCli:'synthetic-cli',guard:'fixed-guard;',privateExec:()=>{throw failure;}});
  assert.throws(()=>denied('fixed-php','seopress-task-progress'),error=>error===failure);
  assert.ok(source.includes("nativeSeopressTaskProgressWitness({"));
  assert.ok(source.includes("bind: () => ({ ...seopressRecoveryBinding(site, seopressRecoveryBaseline, operation, actor), nonce, snapshot_sha256: snapshotSha256 })"));
  assert.ok(source.includes("cli, operationId: operation.id, nonce,"));
});
test('legacy diagnostics and tested helper integrity retain the unchanged frozen driver source',()=>{
  const value=editorialFailure({status:1,stderr:'RuntimeException: Owned Child only\nCall to undefined function legacy_safe_marker()'},'dashboard-cli');
  assert.equal(value.editorialStage,'dashboard-cli');assert.equal(value.reason,'Owned Child only');assert.equal(value.undefinedFunction,'legacy_safe_marker');
  assert.equal(Object.hasOwn(value,'knownExceptionClass'),false);assert.equal(Object.hasOwn(value,'taskProgressCode'),false);
  assert.equal(editorialFailure({stderr:''},'capture-profile').editorialStage,'capture-profile');
  assert.equal(editorialFailure({stderr:''},'seopress-task-progress-extra').editorialStage,'private-command');
  assert.equal(sha(readFileSync(helper)),'133100f8206abad7e46624afe017c762f7cf5b58bd2c764e3b640bef7d35915b');
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  const start=source.indexOf('export function nativeSeopressTaskProgressPhp(input) {'),end=source.indexOf('\n// Observe only the fixed fixture driver boundary');
  assert.ok(start>0&&end>start);assert.equal(sha(source.slice(start,end)),'6f1c35cb5cc8b8d88de8fd63e11ad51d1508d17b5912c04fc245cca854c8c438');
});

const witnessKeys=['schema','phase','result','stdoutBytes','stdoutSha256','jsonType','predicates','exceptionClass','exceptionCode','sourceFile','sourceLine'].sort();
const predicateKeys=['backupReceiptIssued','protectedEditQualified','operationSha256','nonceSha256'].sort();
function witnessFixture(overrides={}){
  const input=sample().request,frames=[];
  const proof={backup_receipt_issued:false,protected_edit_qualified:false,
    operation_sha256:sha(input.operation_id),nonce_sha256:sha(input.nonce)};
  return {input,proof,frames,options:{bind:()=>input,cli:()=>JSON.stringify(proof),
    operationId:input.operation_id,nonce:input.nonce,emit:record=>frames.push(record),...overrides}};
}
function closedWitness(frame){
  assert.deepEqual(Object.keys(frame).sort(),witnessKeys);
  assert.deepEqual(Object.keys(frame.predicates).sort(),predicateKeys);
  for(const value of Object.values(frame.predicates)){
    assert.deepEqual(Object.keys(value).sort(),['matches','type']);
    assert.equal(typeof value.type,'string');assert.equal(typeof value.matches,'boolean');
  }
  assert.ok(frame.sourceFile===null||frame.sourceFile==='native-editorial.mjs');
  assert.ok(frame.sourceLine===null||(Number.isSafeInteger(frame.sourceLine)&&frame.sourceLine>=1&&frame.sourceLine<=9999));
  assert.equal(frame.sourceFile===null,frame.sourceLine===null);
}
test('progress witness delegates the unchanged driver once and emits only a closed terminal success',()=>{
  const value=witnessFixture(),calls=[];
  value.proof.extra='PRIVATE_PROOF_VALUE_CANARY';
  const raw=JSON.stringify(value.proof);
  value.options.bind=()=>{calls.push('bind');return value.input;};
  value.options.cli=(...args)=>{calls.push(args);return raw;};
  assert.equal(nativeSeopressTaskProgressWitness(value.options),undefined);
  assert.deepEqual(calls,['bind',[nativeSeopressTaskProgressPhp(value.input),'seopress-task-progress']]);
  assert.equal(value.frames.length,1);const frame=value.frames[0];closedWitness(frame);
  assert.deepEqual(frame,{schema:1,phase:'proof-check',result:'PASS',stdoutBytes:Buffer.byteLength(raw),
    stdoutSha256:sha(raw),jsonType:'object',predicates:{
      backupReceiptIssued:{type:'boolean',matches:true},protectedEditQualified:{type:'boolean',matches:true},
      operationSha256:{type:'string',matches:true},nonceSha256:{type:'string',matches:true},
    },exceptionClass:null,exceptionCode:null,sourceFile:null,sourceLine:null});
  assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_|operation_id|nonce_sha256|backup_receipt_issued/);
});
test('progress witness retains binding failures including null and undefined without calling the driver',()=>{
  for(const original of [Object.assign(Error('PRIVATE_BINDING_MESSAGE_CANARY'),{code:'PRIVATE_CODE_CANARY'}),null,undefined]){
    const value=witnessFixture();let called=0,caught=false;
    value.options.bind=()=>{throw original;};value.options.cli=()=>{called++;return '';};
    try{nativeSeopressTaskProgressWitness(value.options);}catch(error){caught=true;assert.equal(error,original);}
    assert.equal(caught,true);assert.equal(called,0);assert.equal(value.frames.length,1);
    const frame=value.frames[0];closedWitness(frame);assert.equal(frame.phase,'binding');assert.equal(frame.result,'FAIL');
    assert.equal(frame.stdoutBytes,null);assert.equal(frame.stdoutSha256,null);assert.equal(frame.jsonType,'unparsed');
    assert.equal(frame.exceptionClass,original===null||original===undefined?'withheld':'Error');
    assert.equal(frame.exceptionCode,'withheld');assert.equal(frame.sourceFile,null);
    for(const predicate of Object.values(frame.predicates))assert.deepEqual(predicate,{type:'undefined',matches:false});
    assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_|stack|message/);
  }
});
test('progress witness identifies rejected driver construction before any CLI call without changing validation',()=>{
  const value=witnessFixture();value.input.nonce='not-a-valid-nonce';let called=0;
  value.options.cli=()=>{called++;return '';};
  let direct;try{nativeSeopressTaskProgressPhp(value.input);}catch(error){direct=error;}
  assert.equal(direct?.code,'ERR_ASSERTION');
  assert.throws(()=>nativeSeopressTaskProgressWitness(value.options),error=>{
    assert.equal(error.code,direct.code);assert.equal(error.operator,direct.operator);assert.equal(error.message,direct.message);return true;
  });
  assert.equal(called,0);assert.equal(value.frames.length,1);const frame=value.frames[0];closedWitness(frame);
  assert.equal(frame.phase,'driver-build');assert.equal(frame.result,'FAIL');assert.equal(frame.exceptionClass,'AssertionError');
  assert.equal(frame.exceptionCode,'ERR_ASSERTION');assert.equal(frame.stdoutBytes,null);assert.equal(frame.jsonType,'unparsed');
  assert.equal(frame.sourceFile,'native-editorial.mjs');assert.equal(typeof frame.sourceLine,'number');
  assert.doesNotMatch(JSON.stringify(frame),/not-a-valid-nonce/);
});
test('progress witness rethrows exact subprocess errors with fixed class/code metadata and no raw output',()=>{
  const cases=[
    Object.assign(Error('EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED'),{stdout:'PRIVATE_STDOUT_CANARY',stderr:'PRIVATE_STDERR_CANARY'}),
    ...['ENOENT','EACCES','ETIMEDOUT','ENOBUFS','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'].map(code=>Object.assign(TypeError('PRIVATE_MESSAGE_CANARY'),{code})),
    {name:'PRIVATE_CLASS_CANARY',code:'PRIVATE_CODE_CANARY',message:'PRIVATE_MESSAGE_CANARY',
      stack:'PRIVATE_STACK_CANARY\n    at x (file:///PRIVATE_PATH_CANARY/native-editorial.mjs:27:9)'},
    {name:'Error',message:'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED_PRIVATE_SUFFIX_CANARY'},
  ];
  for(const original of cases){
    const value=witnessFixture();value.options.cli=()=>{throw original;};
    assert.throws(()=>nativeSeopressTaskProgressWitness(value.options),error=>error===original);
    assert.equal(value.frames.length,1);const frame=value.frames[0];closedWitness(frame);
    assert.equal(frame.phase,'driver-call');assert.equal(frame.result,'FAIL');
    assert.equal(frame.stdoutBytes,null);assert.equal(frame.stdoutSha256,null);assert.equal(frame.jsonType,'unparsed');
    assert.equal(frame.exceptionClass,original.name==='PRIVATE_CLASS_CANARY'?'withheld':original.name);
    assert.equal(frame.exceptionCode,original.code&&original.code!=='PRIVATE_CODE_CANARY'?original.code:
      original.message==='EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED'?'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED':'withheld');
    assert.equal(frame.sourceFile,null);assert.equal(frame.sourceLine,null);assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_(?:STDOUT|STDERR|MESSAGE|CLASS|CODE|PATH|STACK|SUFFIX)_CANARY|stack|stderr|stdout":/);
  }
});
test('progress witness identifies malformed JSON at the parse boundary without disclosing the private response',()=>{
  const value=witnessFixture(),raw='{"PRIVATE_JSON_CANARY":';
  value.options.cli=()=>raw;
  let caught;try{nativeSeopressTaskProgressWitness(value.options);}catch(error){caught=error;}
  assert.ok(caught instanceof SyntaxError);assert.equal(value.frames.length,1);
  const frame=value.frames[0];closedWitness(frame);assert.equal(frame.phase,'json-parse');assert.equal(frame.result,'FAIL');
  assert.equal(frame.stdoutBytes,Buffer.byteLength(raw));assert.equal(frame.stdoutSha256,sha(raw));
  assert.equal(frame.jsonType,'unparsed');assert.equal(frame.exceptionClass,'SyntaxError');assert.equal(frame.exceptionCode,'withheld');
  assert.equal(frame.sourceFile,'native-editorial.mjs');assert.equal(typeof frame.sourceLine,'number');
  assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_JSON_CANARY|Unexpected|message|stack/);
});
test('progress witness preserves each proof assertion and reports only typed match booleans',()=>{
  const fields=['backup_receipt_issued','protected_edit_qualified','operation_sha256','nonce_sha256'];
  const expectedKeys=['backupReceiptIssued','protectedEditQualified','operationSha256','nonceSha256'];
  for(const [index,field]of fields.entries()){
    const value=witnessFixture();value.proof[field]=index<2?true:'PRIVATE_PROOF_CANARY';
    assert.throws(()=>nativeSeopressTaskProgressWitness(value.options),error=>error.code==='ERR_ASSERTION');
    assert.equal(value.frames.length,1);const frame=value.frames[0];closedWitness(frame);
    assert.equal(frame.phase,'proof-check');assert.equal(frame.result,'FAIL');assert.equal(frame.jsonType,'object');
    assert.equal(frame.exceptionClass,'AssertionError');assert.equal(frame.exceptionCode,'ERR_ASSERTION');
    assert.equal(frame.sourceFile,'native-editorial.mjs');assert.equal(typeof frame.sourceLine,'number');
    for(const key of expectedKeys)assert.equal(frame.predicates[key].matches,key!==expectedKeys[index]);
    assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_PROOF_CANARY|message|stack/);
  }
  for(const [body,jsonType]of [[null,'null'],[[],'array'],['PRIVATE_SCALAR_CANARY','string'],[42,'number'],[false,'boolean']]){
    const value=witnessFixture(),raw=JSON.stringify(body);value.options.cli=()=>raw;
    assert.throws(()=>nativeSeopressTaskProgressWitness(value.options));
    const frame=value.frames[0];closedWitness(frame);assert.equal(frame.phase,'proof-check');assert.equal(frame.jsonType,jsonType);
    assert.equal(frame.stdoutSha256,sha(raw));assert.equal(frame.result,'FAIL');
    assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_SCALAR_CANARY/);
  }
});
test('progress witness never lets observer failures replace success or the original refusal',()=>{
  const observer=Error('PRIVATE_OBSERVER_CANARY');
  for(const failed of [false,true]){
    const value=witnessFixture(),original=Error('PRIVATE_ORIGINAL_CANARY');let emitted=0;
    value.options.emit=()=>{emitted++;throw observer;};
    if(failed)value.options.cli=()=>{throw original;};
    if(failed)assert.throws(()=>nativeSeopressTaskProgressWitness(value.options),error=>error===original);
    else assert.equal(nativeSeopressTaskProgressWitness(value.options),undefined);
    assert.equal(emitted,1);
  }
});
test('progress witness uses only exact bounded local source frames and withholds foreign or oversized stacks',()=>{
  const local=new URL('./runtime/native-editorial.mjs',import.meta.url).href;
  const cases=[
    ['Error: PRIVATE_MESSAGE_CANARY\n    at x ('+local+':432:8)','native-editorial.mjs',432],
    ['Error: PRIVATE_MESSAGE_CANARY\n    at x (file:///PRIVATE_FOREIGN_PATH_CANARY/native-editorial.mjs:432:8)',null,null],
    ['Error: PRIVATE_MESSAGE_CANARY\n    at x ('+local+':10000:8)',null,null],
    ['Error: PRIVATE_MESSAGE_CANARY\n    at x ('+local+':0:8)',null,null],
    ['x'.repeat(65537)+'\n    at x ('+local+':432:8)',null,null],
  ];
  for(const [stack,sourceFile,sourceLine]of cases){
    const original={name:'Error',message:'PRIVATE_MESSAGE_CANARY',stack},value=witnessFixture();
    value.options.cli=()=>{throw original;};
    assert.throws(()=>nativeSeopressTaskProgressWitness(value.options),error=>error===original);
    const frame=value.frames[0];closedWitness(frame);assert.equal(frame.sourceFile,sourceFile);assert.equal(frame.sourceLine,sourceLine);
    assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_|file:|stack|432:8/);
  }
});


const boundaryKeys=['schema','requestKind','phase','operationPresent','operationIdValid','operationDigestValid','requestSiteMatches',
  'trackedBindingPresent','trackedSubjectMatches','trackedOperationMatches','trackedDigestMatches','sessionSiteMatches','sessionTargetMatches',
  'requestOperationMatches','requestDigestMatches','backupReceiptMatches','exceptionClass','exceptionCode'].sort();
function boundaryFixture({seopress=true,seopressQueryDiagnostic=false}={}){
  const op={id:'12345678-1234-4123-8123-123456789abc',digest:'a'.repeat(64)};
  const actor={subject:'PRIVATE_SUBJECT_CANARY',googleSubject:'PRIVATE_GOOGLE_CANARY'},events=[],stats={backups:0,claims:0};
  const nonce='0123456789ab',receipt='PRIVATE_RECEIPT_CANARY',result=body=>({content:[{type:'text',text:JSON.stringify(body)}]});
  const response={
    [toolNames.backup]:()=>result({provider:'mainwp-native',site_id:42,nonce}),
    [toolNames.backupStatus]:()=>result({site_id:42,nonce,status:'complete',receipt}),
    [toolNames.contentExecute]:()=>result({state:'completed'}),
  };
  const audit={actor:actor.subject,google_sub:actor.googleSubject,digest:op.digest,state:'completed',
    recovery:{provider:'mainwp-native',evidence_sha256:'b'.repeat(64),object_reference:'c'.repeat(64),restore_reference:'d'.repeat(64)}};
  const behavior={authorize(){},capture(){return {snapshotSha256:'e'.repeat(64)};},progress(){},
    before(){},restore(){return {synthetic:true};},cli(){return JSON.stringify(audit);}};
  const session={actor,contentOperation:op,siteId:42,target:{url:'https://child.fixture.example.invalid'},authorize(){return behavior.authorize();},
    async callTool(...args){events.push({receiver:this,args});return (response[args[0].name]??(()=>result({synthetic:true})))();}};
  nativeEditorialRecoveryObserver({site:{site_id:42,site_url:'https://child.fixture.example.invalid'},acf:false,stats,cli:(...args)=>behavior.cli(...args),seopressQueryDiagnostic,
    ...(seopress?{seopress:{capture:(...args)=>behavior.capture(...args),restore:(...args)=>behavior.restore(...args)},
      seopressBeforeBackup:()=>behavior.before(),seopressProgress:(...args)=>behavior.progress(...args)}:{})})(session);
  const request=(name,args={})=>({name,arguments:name===toolNames.contentExecute?
    {operation_id:op.id,reviewed_digest:op.digest,confirm:true,backup_receipt:{site_id:42,nonce,receipt},...args}:
    {site_id:42,...args}});
  return {session,events,stats,response,behavior,audit,op,actor,nonce,receipt,result,request};
}
async function captureBoundary(run,{observerThrows=false}={}){
  const frames=[],resultFrames=[],envelopes=[],original=process.stderr.write;let value,error,failed=false;
  process.stderr.write=chunk=>{
    if(observerThrows)throw Error('PRIVATE_LOG_SINK_CANARY');
    const frame=JSON.parse(String(chunk)),keys=Object.keys(frame);
    assert.equal(keys.length,1);assert.ok(['seopressRecoveryBoundaryWitness','seopressProviderExecuteResult'].includes(keys[0]));
    envelopes.push(keys[0]);
    if(keys[0]==='seopressRecoveryBoundaryWitness')frames.push(frame.seopressRecoveryBoundaryWitness);
    else resultFrames.push(frame.seopressProviderExecuteResult);
    return true;
  };
  try{value=await run();}catch(caught){failed=true;error=caught;}
  finally{process.stderr.write=original;}
  return {value,error,failed,frames,resultFrames,envelopes};
}
function closedBoundary(frame){
  assert.deepEqual(Object.keys(frame).sort(),boundaryKeys);assert.equal(frame.schema,1);
  assert.ok(['backup-start','backup-status','content-execute','other'].includes(frame.requestKind));
  assert.ok(['operation-bind','tracked-subject','tracked-operation','tracked-digest','progress','backup-capture','original-call',
    'backup-payload','status-payload','apply-payload','claim-readback','archive-restore'].includes(frame.phase));
  for(const name of boundaryKeys.filter(key=>!['schema','requestKind','phase','exceptionClass','exceptionCode'].includes(key)))
    assert.equal(typeof frame[name],'boolean');
  assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_(?:SUBJECT|GOOGLE|MESSAGE|STDOUT|STDERR|PATH|STACK|CODE|CLASS|NONCE|DIGEST|RECEIPT|OPERATION)_CANARY|operation_id|site_id|stdout|stderr|stack/);
}
test('outer recovery witness preserves original arguments, receiver, results and successful backup/status/apply paths',async()=>{
  const f=boundaryFixture(),schema={syntheticSchema:true},settings={syntheticSettings:true},requests=[];
  let restorations=0;f.behavior.restore=()=>{restorations++;return {synthetic:true};};
  const observed=await captureBoundary(async()=>{
    for(const [name,args]of [[toolNames.backup,{}],[toolNames.backupStatus,{nonce:f.nonce}],
      [toolNames.contentExecute,{operation_id:f.op.id}],['synthetic-other',{}]]){
      const request=f.request(name,args),expected=f.response[name]?.()??f.result({synthetic:true});
      f.response[name]=()=>expected;requests.push(request);
      assert.equal(await f.session.callTool(request,schema,settings),expected);
    }
  });
  assert.equal(observed.failed,false);assert.deepEqual(observed.frames,[]);
  assert.equal(f.events.length,4);
  for(const [index,event]of f.events.entries()){
    assert.equal(event.receiver,f.session);assert.equal(event.args[0],requests[index]);
    assert.equal(event.args[1],schema);assert.equal(event.args[2],settings);
  }
  assert.equal(restorations,1);assert.equal(f.stats.backups,1);assert.equal(f.stats.claims,1);
});
test('outer recovery witness locates every existing guarded boundary without exposing private values',async()=>{
  const cases=[
    ['operation-bind','backup-start',f=>{f.session.contentOperation=null;},toolNames.backup,{}],
    ['operation-bind','backup-start',f=>{f.session.contentOperation={...f.op,id:'PRIVATE_OPERATION_CANARY'};},toolNames.backup,{}],
    ['operation-bind','backup-start',f=>{f.session.contentOperation={...f.op,digest:'PRIVATE_DIGEST_CANARY'};},toolNames.backup,{}],
    ['operation-bind','backup-start',()=>{},toolNames.backup,{site_id:43}],
    ['backup-capture','backup-start',f=>{f.behavior.capture=()=>({snapshotSha256:'PRIVATE_DIGEST_CANARY'});},toolNames.backup,{}],
    ['backup-payload','backup-start',f=>{f.response[toolNames.backup]=()=>f.result({provider:'PRIVATE_PROVIDER_CANARY',site_id:42,nonce:f.nonce});},toolNames.backup,{}],
    ['tracked-subject','backup-status',()=>{},toolNames.backupStatus,{nonce:'PRIVATE_NONCE_CANARY'}],
    ['tracked-subject','backup-status',f=>{f.session.actor={...f.actor,subject:'PRIVATE_OTHER_SUBJECT_CANARY'};},toolNames.backupStatus,{}],
    ['tracked-operation','backup-status',f=>{f.session.contentOperation={...f.op,id:'87654321-1234-4123-8123-123456789abc'};},toolNames.backupStatus,{}],
    ['tracked-digest','backup-status',f=>{f.session.contentOperation={...f.op,digest:'f'.repeat(64)};},toolNames.backupStatus,{}],
    ['status-payload','backup-status',f=>{f.response[toolNames.backupStatus]=()=>f.result({nonce:'PRIVATE_NONCE_CANARY'});},toolNames.backupStatus,{}],
    ['apply-payload','content-execute',f=>{f.response[toolNames.contentExecute]=()=>f.result({state:'PRIVATE_STATE_CANARY'});},toolNames.contentExecute,{}],
    ['claim-readback','content-execute',f=>{f.audit.actor='PRIVATE_OTHER_SUBJECT_CANARY';},toolNames.contentExecute,{}],
  ];
  for(const [phase,kind,change,name,args]of cases){
    const f=boundaryFixture();
    if(name!==toolNames.backup)await f.session.callTool(f.request(toolNames.backup));
    if(name===toolNames.contentExecute)await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
    change(f);
    const callArgs={...(name===toolNames.contentExecute?{operation_id:f.op.id}:{nonce:f.nonce,operation_id:f.op.id}),...args};
    const observed=await captureBoundary(()=>f.session.callTool(f.request(name,callArgs)));
    assert.equal(observed.failed,true);assert.equal(observed.frames.length,1);
    const frame=observed.frames[0];closedBoundary(frame);assert.equal(frame.phase,phase);assert.equal(frame.requestKind,kind);
    assert.equal(frame.exceptionClass,'AssertionError');assert.equal(frame.exceptionCode,'ERR_ASSERTION');
  }
});
test('outer recovery witness rethrows exact original errors at authorization, capture, progress, call, readback and restore',async()=>{
  const cases=[
    ['operation-bind',toolNames.backup,'authorize'],['backup-capture',toolNames.backup,'before'],
    ['backup-capture',toolNames.backup,'capture'],['progress',toolNames.backupStatus,'progress'],
    ['original-call','synthetic-other','call'],['claim-readback',toolNames.contentExecute,'cli'],
    ['archive-restore',toolNames.contentExecute,'restore'],
  ];
  for(const [phase,name,method]of cases){
    const f=boundaryFixture(),original=Object.assign(Error('PRIVATE_MESSAGE_CANARY'),{
      code:'PRIVATE_CODE_CANARY',stdout:'PRIVATE_STDOUT_CANARY',stderr:'PRIVATE_STDERR_CANARY'});
    if(name===toolNames.backupStatus||name===toolNames.contentExecute)await f.session.callTool(f.request(toolNames.backup));
    if(name===toolNames.contentExecute)await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
    if(method==='call')f.response[name]=()=>{throw original;};
    else f.behavior[method]=()=>{throw original;};
    const args=name===toolNames.contentExecute?{operation_id:f.op.id}:{nonce:f.nonce,operation_id:f.op.id};
    const observed=await captureBoundary(()=>f.session.callTool(f.request(name,args)));
    assert.equal(observed.failed,true);assert.equal(observed.error,original);assert.equal(observed.frames.length,1);
    const frame=observed.frames[0];closedBoundary(frame);assert.equal(frame.phase,phase);
    assert.equal(frame.exceptionClass,'Error');assert.equal(frame.exceptionCode,'withheld');
  }
});
test('outer recovery witness retains strict tracked match flags, fixed error enums and failure isolation',async()=>{
  const f=boundaryFixture();await f.session.callTool(f.request(toolNames.backup));
  f.session.contentOperation={...f.op,digest:'f'.repeat(64)};
  const denied=await captureBoundary(()=>f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce})));
  assert.equal(denied.failed,true);const frame=denied.frames[0];closedBoundary(frame);
  assert.equal(frame.trackedBindingPresent,true);assert.equal(frame.trackedSubjectMatches,true);
  assert.equal(frame.trackedOperationMatches,true);assert.equal(frame.trackedDigestMatches,false);
  assert.equal(frame.operationPresent,true);assert.equal(frame.operationIdValid,true);assert.equal(frame.operationDigestValid,true);
  assert.equal(frame.requestSiteMatches,true);
  for(const original of [null,undefined,{name:'PRIVATE_CLASS_CANARY',code:'PRIVATE_CODE_CANARY',message:'PRIVATE_MESSAGE_CANARY'},
    Object.assign(TypeError('EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED'),{code:'ETIMEDOUT'})]){
    const g=boundaryFixture();g.behavior.authorize=()=>{throw original;};
    const observed=await captureBoundary(()=>g.session.callTool(g.request(toolNames.backup)));
    assert.equal(observed.failed,true);assert.equal(observed.error,original);assert.equal(observed.frames.length,1);
    closedBoundary(observed.frames[0]);
    assert.equal(observed.frames[0].exceptionClass,original?.name==='TypeError'?'TypeError':'withheld');
    assert.equal(observed.frames[0].exceptionCode,original?.code==='ETIMEDOUT'?'ETIMEDOUT':'withheld');
    const sink=await captureBoundary(()=>g.session.callTool(g.request(toolNames.backup)),{observerThrows:true});
    assert.equal(sink.failed,true);assert.equal(sink.error,original);
  }
  const legacy=boundaryFixture({seopress:false}),error=Error('PRIVATE_LEGACY_CANARY');
  legacy.behavior.authorize=()=>{throw error;};
  const unchanged=await captureBoundary(()=>legacy.session.callTool(legacy.request(toolNames.backup)));
  assert.equal(unchanged.error,error);assert.deepEqual(unchanged.frames,[]);
});


async function completeBoundaryBackup(f){
  await f.session.callTool(f.request(toolNames.backup));
  await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
}
test('SEOPress core execute accepts the unchanged four-key application schema and exact completed-status receipt',async()=>{
  const f=boundaryFixture();await completeBoundaryBackup(f);let readbacks=0,restores=0;
  const originalCli=f.behavior.cli;f.behavior.cli=(...args)=>{readbacks++;return originalCli(...args);};
  f.behavior.restore=(...args)=>{
    restores++;assert.equal(args[0],f.op);assert.equal(args[1],f.nonce);assert.equal(args[2],f.actor);
    return {synthetic:true};
  };
  const request=f.request(toolNames.contentExecute),schema={closed:true},settings={unchanged:true};
  // Use the unchanged application contract consumed by contentCall, rather
  // than adding fixture-only keys to make the recovery wrapper pass.
  request.arguments=contentSchemas['execute-content-change-v1'].input.parse(request.arguments);
  assert.throws(()=>contentSchemas['execute-content-change-v1'].input.parse({...request.arguments,site_id:42}));
  assert.deepEqual(Object.keys(request.arguments).sort(),['backup_receipt','confirm','operation_id','reviewed_digest']);
  assert.deepEqual(Object.keys(request.arguments.backup_receipt).sort(),['nonce','receipt','site_id']);
  assert.equal(Object.hasOwn(request.arguments,'site_id'),false);
  assert.equal(request.arguments.backup_receipt.receipt,f.receipt);
  const response=f.result({state:'completed'});f.response[toolNames.contentExecute]=()=>response;
  const observed=await captureBoundary(()=>f.session.callTool(request,schema,settings));
  assert.equal(observed.failed,false);assert.equal(observed.value,response);assert.deepEqual(observed.frames,[]);
  const event=f.events.at(-1);assert.equal(event.receiver,f.session);assert.equal(event.args[0],request);
  assert.equal(event.args[1],schema);assert.equal(event.args[2],settings);
  assert.equal(readbacks,1);assert.equal(restores,1);assert.equal(f.stats.recovery.verifiedClaims,1);
});
test('SEOPress execute rejects target, operation, actor and receipt mismatches before the original application call',async()=>{
  const cases=[
    f=>{f.session.siteId=43;},
    f=>{f.session.target.url='https://other.fixture.example.invalid';},
    f=>{f.session.target={};},
    (f,r)=>{r.arguments.operation_id='87654321-1234-4123-8123-123456789abc';},
    (f,r)=>{r.arguments.reviewed_digest='f'.repeat(64);},
    (f,r)=>{r.arguments.confirm=false;},
    (f,r)=>{r.arguments.confirm='true';},
    f=>{f.session.actor={...f.actor,subject:'PRIVATE_OTHER_SUBJECT_CANARY'};},
    f=>{f.session.contentOperation={...f.op,digest:'f'.repeat(64)};},
    f=>{f.session.contentOperation={...f.op,id:'87654321-1234-4123-8123-123456789abc'};},
    (f,r)=>{r.arguments.site_id=42;},
    (f,r)=>{r.arguments.nonce=f.nonce;},
    (f,r)=>{r.arguments.extra='PRIVATE_EXTRA_CANARY';},
    (f,r)=>{delete r.arguments.confirm;},
    (f,r)=>{r.arguments.backup_receipt.site_id=43;},
    (f,r)=>{r.arguments.backup_receipt.nonce='ffffffffffff';},
    (f,r)=>{r.arguments.backup_receipt.receipt='PRIVATE_OTHER_RECEIPT_CANARY';},
    (f,r)=>{r.arguments.backup_receipt.receipt=Buffer.from(f.receipt);},
    (f,r)=>{r.arguments.backup_receipt.extra='PRIVATE_EXTRA_CANARY';},
    (f,r)=>{delete r.arguments.backup_receipt.site_id;},
    (f,r)=>{r.arguments.backup_receipt=null;},
    (f,r)=>{r.arguments.backup_receipt=[];},
  ];
  for(const change of cases){
    const f=boundaryFixture();await completeBoundaryBackup(f);const before=f.events.length;
    const request=f.request(toolNames.contentExecute);change(f,request);
    const observed=await captureBoundary(()=>f.session.callTool(request));
    assert.equal(observed.failed,true);assert.equal(observed.frames.length,1);
    const frame=observed.frames[0];closedBoundary(frame);assert.equal(frame.phase,'operation-bind');
    assert.equal(frame.requestKind,'content-execute');assert.equal(f.events.length,before);
    assert.equal(f.stats.claims,0);assert.equal(f.stats.recovery.verifiedClaims,0);
    assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_(?:EXTRA|OTHER_RECEIPT)_CANARY/);
  }
});
test('SEOPress execute refuses missing, running or ambiguous backup evidence without weakening status validation',async()=>{
  for(const mode of ['no-backup','no-status','running','duplicate-operation']){
    const f=boundaryFixture();
    if(mode!=='no-backup')await f.session.callTool(f.request(toolNames.backup));
    if(mode==='running'){
      f.response[toolNames.backupStatus]=()=>f.result({site_id:42,nonce:f.nonce,status:'running',receipt:f.receipt});
      await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
    }
    if(mode==='duplicate-operation'){
      await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
      f.response[toolNames.backup]=()=>f.result({provider:'mainwp-native',site_id:42,nonce:'ffffffffffff'});
      await f.session.callTool(f.request(toolNames.backup));
    }
    const before=f.events.length,observed=await captureBoundary(()=>f.session.callTool(f.request(toolNames.contentExecute)));
    assert.equal(observed.failed,true);assert.equal(observed.frames.length,1);closedBoundary(observed.frames[0]);
    assert.equal(observed.frames[0].phase,'operation-bind');assert.equal(f.events.length,before);assert.equal(f.stats.claims,0);
    assert.equal(observed.frames[0].backupReceiptMatches,mode==='duplicate-operation');
  }
  const invalid=[
    {site_id:43,nonce:'0123456789ab',status:'complete',receipt:'PRIVATE_RECEIPT_CANARY'},
    {site_id:42,nonce:'ffffffffffff',status:'complete',receipt:'PRIVATE_RECEIPT_CANARY'},
    {site_id:42,nonce:'0123456789ab',status:'complete'},
    {site_id:42,nonce:'0123456789ab',status:'complete',receipt:''},
    {site_id:42,nonce:'0123456789ab',status:'complete',receipt:'x'.repeat(2049)},
    {site_id:42,nonce:'0123456789ab',status:'complete',receipt:{private:'PRIVATE_RECEIPT_CANARY'}},
  ];
  for(const body of invalid){
    const f=boundaryFixture();await f.session.callTool(f.request(toolNames.backup));
    f.response[toolNames.backupStatus]=()=>f.result(body);
    const status=await captureBoundary(()=>f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce})));
    assert.equal(status.failed,true);assert.equal(status.frames.length,1);closedBoundary(status.frames[0]);
    assert.equal(status.frames[0].phase,'status-payload');
    const before=f.events.length,execution=await captureBoundary(()=>f.session.callTool(f.request(toolNames.contentExecute)));
    assert.equal(execution.failed,true);assert.equal(f.events.length,before);assert.equal(f.stats.claims,0);
    assert.equal(execution.frames[0].backupReceiptMatches,false);closedBoundary(execution.frames[0]);
  }
});
test('SEOPress execute cannot reuse another operation native receipt and never emits receipt bytes',async()=>{
  const first=boundaryFixture(),second=boundaryFixture();await completeBoundaryBackup(first);
  second.response[toolNames.backup]=()=>second.result({provider:'mainwp-native',site_id:42,nonce:'ffffffffffff'});
  second.response[toolNames.backupStatus]=()=>second.result({site_id:42,nonce:'ffffffffffff',status:'complete',receipt:'PRIVATE_OTHER_RECEIPT_CANARY'});
  await second.session.callTool(second.request(toolNames.backup));
  await second.session.callTool(second.request(toolNames.backupStatus,{nonce:'ffffffffffff'}));
  const request=first.request(toolNames.contentExecute);
  request.arguments.backup_receipt={site_id:42,nonce:'ffffffffffff',receipt:'PRIVATE_OTHER_RECEIPT_CANARY'};
  const before=first.events.length,observed=await captureBoundary(()=>first.session.callTool(request));
  assert.equal(observed.failed,true);assert.equal(first.events.length,before);assert.equal(observed.frames.length,1);
  closedBoundary(observed.frames[0]);assert.equal(observed.frames[0].trackedBindingPresent,false);
  assert.equal(observed.frames[0].backupReceiptMatches,false);
  assert.doesNotMatch(JSON.stringify(observed.frames),/PRIVATE_OTHER_RECEIPT_CANARY|PRIVATE_RECEIPT_CANARY/);
});


const providerResultKeys=['schema','scope','resultType','stateType','state','changedType','changed','rollbackType','rollbackAvailable',
  'errorCodeType','errorCode','errorCodeSource','outerIsErrorPresent','outerIsErrorType','outerIsError',
  'envelopeSuccessPresent','envelopeSuccessType','envelopeSuccess','envelopeErrorPresent','envelopeErrorType',
  'nestedErrorCodePresent','nestedErrorCodeType','rootCodePresent','rootCodeType','rootCodeKnownUnionMatch',
  'operationIdMatches','siteIdMatches','siteUrlMatches','beforeHashValid','candidateHashValid',
  'currentHashValid','currentMatchesBefore','currentMatchesCandidate'].sort();
function closedProviderResult(frame){
  assert.deepEqual(Object.keys(frame).sort(),providerResultKeys);
  assert.equal(frame.schema,1);assert.equal(frame.scope,'owned-core-provider-execution-result');
  for(const key of ['operationIdMatches','siteIdMatches','siteUrlMatches','beforeHashValid','candidateHashValid','currentHashValid',
    'currentMatchesBefore','currentMatchesCandidate','outerIsErrorPresent','envelopeSuccessPresent','envelopeErrorPresent',
    'nestedErrorCodePresent','rootCodePresent','rootCodeKnownUnionMatch'])assert.equal(typeof frame[key],'boolean');
  assert.ok(['typed-error-code','transport-error-string','transport-error-object','unrecognized','none'].includes(frame.errorCodeSource));
  assert.doesNotMatch(JSON.stringify(frame),/PRIVATE_[A-Z_]+_CANARY|stdout|stderr|receipt|nonce|actor|message|stack|post_content/);
}
test('provider result projection admits only source-defined state and error enums without mutating the returned data',()=>{
  const states=['prepared','approved','dispatching','completed','failed','uncertain'];
  const codes=['',null,'mrn_content_target','mrn_content_size','mrn_content_ownership','mrn_content_unsupported',
    'mrn_content_profile','mrn_content_precondition','mrn_content_uncertain','mrn_native_db_recovery','mrn_write_recovery'];
  const operation={id:'PRIVATE_OPERATION_CANARY'},site={site_id:42,site_url:'https://child.fixture.example.invalid'};
  for(const state of states)for(const error_code of codes)for(const changed of [true,false,null]){
    const value=Object.freeze({state,error_code,changed,rollback_available:true,operation_id:operation.id,site_id:42,site_url:site.site_url,
      before_sha256:'a'.repeat(64),candidate_sha256:'b'.repeat(64),current_sha256:'b'.repeat(64),extra:'PRIVATE_EXTRA_CANARY'});
    const original=JSON.stringify(value),frame=nativeSeopressProviderResult(value,operation,site);closedProviderResult(frame);
    assert.equal(frame.state,state);assert.equal(frame.errorCode,error_code);assert.equal(frame.changed,changed);
    assert.equal(frame.changedType,changed===null?'null':'boolean');assert.equal(frame.rollbackAvailable,true);
    assert.equal(frame.operationIdMatches,true);assert.equal(frame.siteIdMatches,true);assert.equal(frame.siteUrlMatches,true);
    assert.equal(frame.beforeHashValid,true);assert.equal(frame.candidateHashValid,true);assert.equal(frame.currentHashValid,true);
    assert.equal(frame.currentMatchesBefore,false);assert.equal(frame.currentMatchesCandidate,true);
    assert.equal(JSON.stringify(value),original);
  }
});
test('provider result projection withholds unknown values and projects malformed shapes as types and booleans only',()=>{
  const operation={id:'PRIVATE_OPERATION_CANARY'},site={site_id:42,site_url:'https://child.fixture.example.invalid'};
  const value={state:'completed_PRIVATE_STATE_CANARY',error_code:'mrn_content_target_PRIVATE_CODE_CANARY',
    changed:'PRIVATE_CHANGED_CANARY',rollback_available:null,operation_id:'PRIVATE_OTHER_OPERATION_CANARY',
    site_id:'42',site_url:'https://other.fixture.example.invalid',before_sha256:'PRIVATE_HASH_CANARY',
    candidate_sha256:'A'.repeat(64),current_sha256:'PRIVATE_HASH_CANARY',
    nonce:'PRIVATE_NONCE_CANARY',receipt:'PRIVATE_RECEIPT_CANARY',actor:'PRIVATE_ACTOR_CANARY',post_content:'PRIVATE_CONTENT_CANARY'};
  const frame=nativeSeopressProviderResult(value,operation,site);closedProviderResult(frame);
  assert.equal(frame.state,'withheld');assert.equal(frame.errorCode,'withheld');assert.equal(frame.changed,'withheld');
  assert.equal(frame.rollbackAvailable,'withheld');assert.equal(frame.changedType,'string');assert.equal(frame.rollbackType,'null');
  for(const key of ['operationIdMatches','siteIdMatches','siteUrlMatches','beforeHashValid','candidateHashValid','currentHashValid',
    'currentMatchesBefore','currentMatchesCandidate'])assert.equal(frame[key],false);
  for(const [body,type]of [[undefined,'undefined'],[null,'null'],[[],'array'],['PRIVATE_RAW_CANARY','string'],[1,'number'],[true,'boolean']]){
    const observed=nativeSeopressProviderResult(body,null,null);closedProviderResult(observed);
    assert.equal(observed.resultType,type);assert.equal(observed.stateType,'undefined');assert.equal(observed.state,'withheld');
    assert.equal(observed.changed,'withheld');assert.equal(observed.errorCode,'withheld');
  }
  for(const changed of [[],{},0,'false',undefined]){
    const observed=nativeSeopressProviderResult({changed,rollback_available:changed,error_code:changed,state:changed},operation,site);
    closedProviderResult(observed);assert.equal(observed.changed,'withheld');assert.equal(observed.rollbackAvailable,'withheld');
    assert.equal(observed.state,'withheld');assert.equal(observed.errorCode,'withheld');
  }
  const falseRollback=nativeSeopressProviderResult({rollback_available:false},operation,site);
  assert.equal(falseRollback.rollbackAvailable,false);assert.equal(falseRollback.rollbackType,'boolean');
});
test('provider result projection reports only strict hash shape and equality booleans',()=>{
  const a='a'.repeat(64),b='b'.repeat(64);
  for(const [current,before,candidate,valid,beforeMatch,candidateMatch]of [
    [a,a,b,true,true,false],[b,a,b,true,false,true],[a,a,a,true,true,true],
    ['c'.repeat(64),a,b,true,false,false],['A'.repeat(64),a,b,false,false,false],
    ['x'.repeat(63),a,b,false,false,false],[a,'PRIVATE_HASH_CANARY',a,true,false,true],
  ]){
    const frame=nativeSeopressProviderResult({current_sha256:current,before_sha256:before,candidate_sha256:candidate},{},{});
    closedProviderResult(frame);assert.equal(frame.currentHashValid,valid);
    assert.equal(frame.currentMatchesBefore,beforeMatch);assert.equal(frame.currentMatchesCandidate,candidateMatch);
    assert.doesNotMatch(JSON.stringify(frame),new RegExp(a+'|'+b));
  }
});
test('provider result observation precedes the unchanged completion assertion and cannot alter results or refusals',async()=>{
  for(const state of ['prepared','approved','dispatching','completed','failed','uncertain','PRIVATE_STATE_CANARY']){
    const f=boundaryFixture();await completeBoundaryBackup(f);
    const body={state,error_code:'mrn_content_uncertain',changed:null,rollback_available:false,operation_id:f.op.id,site_id:42,
      site_url:f.session.target.url,before_sha256:'a'.repeat(64),candidate_sha256:'b'.repeat(64),current_sha256:'a'.repeat(64),
      secret:'PRIVATE_CONTENT_CANARY'};
    const response=f.result(body);f.response[toolNames.contentExecute]=()=>response;
    const observed=await captureBoundary(()=>f.session.callTool(f.request(toolNames.contentExecute)));
    assert.equal(observed.resultFrames.length,1);closedProviderResult(observed.resultFrames[0]);
    assert.equal(observed.envelopes[0],'seopressProviderExecuteResult');
    if(state==='completed'){
      assert.equal(observed.failed,false);assert.equal(observed.value,response);assert.deepEqual(observed.frames,[]);
      assert.equal(f.stats.claims,1);
    }else{
      assert.equal(observed.failed,true);assert.equal(observed.error.code,'ERR_ASSERTION');
      assert.equal(observed.error.actual,state);assert.equal(observed.error.expected,'completed');
      assert.equal(observed.frames.length,1);closedBoundary(observed.frames[0]);assert.equal(observed.frames[0].phase,'apply-payload');
      assert.deepEqual(observed.envelopes,['seopressProviderExecuteResult','seopressRecoveryBoundaryWitness']);
      assert.equal(f.stats.claims,0);
    }
    const again=boundaryFixture();await completeBoundaryBackup(again);again.response[toolNames.contentExecute]=()=>response;
    const sink=await captureBoundary(()=>again.session.callTool(again.request(toolNames.contentExecute)),{observerThrows:true});
    assert.equal(sink.failed,state!=='completed');
    if(state==='completed')assert.equal(sink.value,response);
    else{assert.equal(sink.error.code,'ERR_ASSERTION');assert.equal(sink.error.actual,state);assert.equal(sink.error.expected,'completed');}
  }
  const legacy=boundaryFixture({seopress:false});await completeBoundaryBackup(legacy);
  const original=legacy.result({state:'failed'});legacy.response[toolNames.contentExecute]=()=>original;
  const denied=await captureBoundary(()=>legacy.session.callTool(legacy.request(toolNames.contentExecute)));
  assert.equal(denied.failed,true);assert.equal(denied.error.code,'ERR_ASSERTION');
  assert.deepEqual(denied.resultFrames,[]);assert.deepEqual(denied.frames,[]);
});


test('provider result code selection follows only declared channels and never promotes bare root codes or success flags',()=>{
  const op={id:'PRIVATE_OPERATION_CANARY'},site={site_id:42,site_url:'https://child.fixture.example.invalid'};
  const cases=[
    [{error_code:'mrn_content_profile',error:{code:'mrn_content_target'}},{isError:true},'typed-error-code','mrn_content_profile'],
    [{error_code:'PRIVATE_CODE_CANARY',error:{code:'mrn_content_target'}},{isError:true},'typed-error-code','withheld'],
    [{error:'mrn_content_target'},{isError:false},'transport-error-string','mrn_content_target'],
    [{error:{code:'mrn_write_recovery',message:'PRIVATE_MESSAGE_CANARY'}},{isError:false},'transport-error-object','mrn_write_recovery'],
    [{error:{code:'PRIVATE_CODE_CANARY'}},{isError:true},'transport-error-object','withheld'],
    [{error:'PRIVATE_ERROR_CANARY'},{isError:true},'transport-error-string','withheld'],
    [{error:''},{isError:false},'none','withheld'],
    [{error:''},{isError:true},'transport-error-string',''],
    [{code:'mrn_content_target',success:false},{isError:false},'unrecognized','withheld'],
    [{code:'PRIVATE_ROOT_CODE_CANARY',success:false},{isError:true},'unrecognized','withheld'],
    [{error:false,success:false},{isError:false},'none','withheld'],
    [{error:null,success:false},{isError:false},'none','withheld'],
  ];
  for(const [value,rpc,source,code]of cases){
    const originalValue=JSON.stringify(value),originalRpc=JSON.stringify(rpc);
    const frame=nativeSeopressProviderResult(value,op,site,rpc);closedProviderResult(frame);
    assert.equal(frame.errorCodeSource,source);assert.equal(frame.errorCode,code);
    assert.equal(frame.outerIsErrorPresent,true);assert.equal(frame.outerIsErrorType,'boolean');assert.equal(frame.outerIsError,rpc.isError);
    assert.equal(frame.envelopeSuccessPresent,Object.hasOwn(value,'success'));
    assert.equal(frame.envelopeSuccessType,typeof value.success);
    assert.equal(frame.envelopeSuccess,typeof value.success==='boolean'?value.success:'withheld');
    assert.equal(frame.envelopeErrorPresent,Object.hasOwn(value,'error'));
    assert.equal(frame.rootCodePresent,Object.hasOwn(value,'code'));
    assert.equal(frame.rootCodeKnownUnionMatch,value.code==='mrn_content_target');
    assert.equal(JSON.stringify(value),originalValue);assert.equal(JSON.stringify(rpc),originalRpc);
  }
  for(const isError of [null,'PRIVATE_RPC_CANARY',0,[],{}]){
    const frame=nativeSeopressProviderResult({success:'PRIVATE_SUCCESS_CANARY',error:{secret:'PRIVATE_ERROR_CANARY'}},op,site,{isError});
    closedProviderResult(frame);assert.equal(frame.outerIsErrorPresent,true);assert.equal(frame.outerIsError,'withheld');
    assert.equal(frame.envelopeSuccess,'withheld');assert.equal(frame.nestedErrorCodePresent,false);
    assert.equal(frame.nestedErrorCodeType,'undefined');assert.equal(frame.errorCode,'withheld');
  }
  const absent=nativeSeopressProviderResult({},op,site,{});
  assert.equal(absent.outerIsErrorPresent,false);assert.equal(absent.outerIsErrorType,'undefined');assert.equal(absent.outerIsError,'withheld');
});
test('result observation keeps missing-state refusal and the original parser error channels unchanged',async()=>{
  const f=boundaryFixture();await completeBoundaryBackup(f);
  const response=f.result({success:false,error:false,code:'mrn_content_precondition',message:'PRIVATE_MESSAGE_CANARY'});
  f.response[toolNames.contentExecute]=()=>response;
  const observed=await captureBoundary(()=>f.session.callTool(f.request(toolNames.contentExecute)));
  assert.equal(observed.failed,true);assert.equal(observed.error.code,'ERR_ASSERTION');assert.equal(observed.error.actual,undefined);
  assert.equal(observed.error.expected,'completed');assert.equal(observed.resultFrames.length,1);
  const frame=observed.resultFrames[0];closedProviderResult(frame);
  assert.equal(frame.stateType,'undefined');assert.equal(frame.state,'withheld');assert.equal(frame.envelopeSuccess,false);
  assert.equal(frame.envelopeErrorType,'boolean');assert.equal(frame.rootCodeKnownUnionMatch,true);
  assert.equal(frame.errorCodeSource,'unrecognized');assert.equal(frame.errorCode,'withheld');
  for(const [body,isError]of [[{error:'mrn_content_target'},false],[{error:{code:'mrn_content_target',message:'PRIVATE_MESSAGE_CANARY'}},false],[{code:'mrn_content_target'},true]]){
    const g=boundaryFixture();await completeBoundaryBackup(g);const reply={...g.result(body),isError};
    g.response[toolNames.contentExecute]=()=>reply;
    let direct;try{payload(reply);}catch(error){direct=error;}
    assert.ok(direct,'The unchanged parser must refuse its declared error channel');
    const denial=await captureBoundary(()=>g.session.callTool(g.request(toolNames.contentExecute)));
    assert.equal(denial.failed,true);assert.equal(denial.error.name,direct.name);assert.equal(denial.error.code,direct.code);
    assert.equal(denial.error.message,direct.message);assert.deepEqual(denial.resultFrames,[]);
    assert.equal(denial.frames.length,1);assert.equal(denial.frames[0].phase,'apply-payload');closedBoundary(denial.frames[0]);
  }
});


function progressNativeSchemaProof(){
  return {schema:1,source_sha256:'99387fd7710c670dae9472529da732933ea1db24ee871952df1122a266f6b8a3',
    table:'wp_mainwp_child_backup_task',version:'1.2.0',initial_state:'absent',rows:0,column_count:14,index_count:4,
    engine:'InnoDB',columns_verified:true,indexes_verified:true,version_nonautoload:true,schema_sha256:'f'.repeat(64)};
}
test('progress accepts exact20 tables only from the private bound native schema proof without changing input',()=>{
  const program=String.raw`
try{$v=reflect_call('state',[$input['request'],$input['snapshot'],$input['config'],$input['job'],(object)$input['task'],$input['now'],$input['ttl']]);echo json_encode(['accepted'=>true,'state'=>$v]);}
catch(Throwable$e){need($e->getMessage()==='SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED');echo json_encode(['accepted'=>false]);}
`;
  const legacy=sample();assert.deepEqual(invoke(program,legacy),{accepted:true,state:{task_id:7,started_at:951}});
  const native=sample();native.snapshot.native_backup_schema=progressNativeSchemaProof();native.snapshot.table_names=seopressFixtureTableNames(true);
  assert.deepEqual(Object.keys(native.request).sort(),Object.keys(legacy.request).sort());
  assert.deepEqual(invoke(program,native),{accepted:true,state:{task_id:7,started_at:951}});
  for(const change of [
    x=>{delete x.snapshot.native_backup_schema;},
    x=>{x.snapshot.native_backup_schema=null;},
    x=>{x.snapshot.native_backup_schema.source_sha256='0'.repeat(64);},
    x=>{x.snapshot.native_backup_schema.rows=1;},
    x=>{x.snapshot.native_backup_schema.column_count=13;},
    x=>{x.snapshot.native_backup_schema.index_count=5;},
    x=>{x.snapshot.native_backup_schema.version='1.2.1';},
    x=>{x.snapshot.native_backup_schema.engine='MyISAM';},
    x=>{x.snapshot.native_backup_schema.schema_sha256='PRIVATE_HASH_CANARY';},
    x=>{x.snapshot.native_backup_schema.extra=true;},
    x=>{x.snapshot.prefix='other_';},
    x=>{x.snapshot.table_names.pop();},
    x=>{x.snapshot.table_names.push('wp_unknown_table');},
    x=>{x.snapshot.table_names[0]='wp_unknown_table';},
    x=>{x.snapshot.table_names.reverse();},
    x=>{x.snapshot.extra='PRIVATE_CONTENT_CANARY';},
    x=>{x.snapshot.binding.oauth_subject_sha256='0'.repeat(64);},
    x=>{x.request.native_backup_schema=progressNativeSchemaProof();},
  ]){
    const bad=structuredClone(native);change(bad);assert.deepEqual(invoke(program,bad),{accepted:false});
  }
  const arbitrary=sample();arbitrary.snapshot.table_names=Array.from({length:19},(_,i)=>'wp_table_'+i);
  assert.deepEqual(invoke(program,arbitrary),{accepted:false});
});

test('query attempt diagnostics stay opt-in and preserve default failure CLI and stderr behavior',async()=>{
  const f=boundaryFixture(),original=Error('PRIVATE_ORIGINAL_CANARY');let reads=0;
  await f.session.callTool(f.request(toolNames.backup));
  await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
  f.response[toolNames.contentExecute]=()=>{throw original;};
  f.behavior.cli=()=>{reads++;throw Error('Default diagnostic CLI must not run');};
  const observed=await captureBoundary(()=>f.session.callTool(f.request(toolNames.contentExecute)));
  assert.equal(observed.error,original);assert.equal(reads,0);
  assert.deepEqual(observed.envelopes,['seopressRecoveryBoundaryWitness']);
  const source=readFileSync(new URL('./runtime/native-editorial.mjs',import.meta.url),'utf8');
  assert.ok(source.includes('seopressQueryDiagnostic = false'));
  assert.ok(source.includes('seopressQueryDiagnostic: Boolean(seopressRecovery && protectedQa)'));
});
test('explicit fixture query diagnostic reads only closed attempt metadata and cannot replace the original error',async()=>{
  const event={schema:1,kind:'content-query-attempt',requestRefSha256:'a'.repeat(64),sequence:1,
    sqlClass:'parity-meta',targetMatches:true,locking:false,saveStack:false};
  for(const mode of ['closed','invalid','read-failure','sink-failure']){
    const f=boundaryFixture({seopressQueryDiagnostic:true}),original=Error('PRIVATE_ORIGINAL_CANARY'),records=[],calls=[];
    await f.session.callTool(f.request(toolNames.backup));
    await f.session.callTool(f.request(toolNames.backupStatus,{nonce:f.nonce}));
    f.response[toolNames.contentExecute]=()=>{throw original;};
    f.behavior.cli=(code)=>{calls.push(code);if(mode==='read-failure')throw Error('PRIVATE_READ_CANARY');
      return JSON.stringify(mode==='invalid'?[{...event,rawSQL:'PRIVATE_SQL_CANARY'}]:[event]);};
    const before=process.stderr.write;let caught;
    process.stderr.write=chunk=>{if(mode==='sink-failure')throw Error('PRIVATE_SINK_CANARY');records.push(JSON.parse(String(chunk)));return true;};
    try{await f.session.callTool(f.request(toolNames.contentExecute));}catch(error){caught=error;}
    finally{process.stderr.write=before;}
    assert.equal(caught,original);assert.equal(calls.length,1);assert.ok(calls[0].includes('::query_snapshot()'));
    if(mode==='sink-failure'){assert.deepEqual(records,[]);continue;}
    assert.equal(records.length,2);assert.deepEqual(Object.keys(records[1]),['seopressRecoveryBoundaryWitness']);
    const witness=records[0].seopressContentQueryAttempts;
    assert.equal(witness.attemptsOnly,true);assert.equal(witness.executionProof,false);
    if(mode==='closed')assert.deepEqual(witness.events,[event]);else assert.equal(witness.readback,'refused');
    assert.doesNotMatch(JSON.stringify(records),/PRIVATE_(?:ORIGINAL|READ|SINK|SQL)_CANARY/);
  }
});
