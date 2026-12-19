// Fixture-only contracts; no backups, restores, credentials or external target requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,chmodSync,symlinkSync,linkSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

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
    snapshot:{schema:1,binding,captured_at:900,prefix:'wp_',table_names:Array.from({length:19},(_,i)=>'wp_table_'+i),data:{},summary:{}},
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
test('real pinned WordPress HTTP preemption returns WP_Error with transport implementations unavailable',
  {skip:!coreDirectory},()=>{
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
