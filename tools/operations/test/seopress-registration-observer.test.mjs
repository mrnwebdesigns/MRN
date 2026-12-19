// Offline metadata/custody tests only; no native peer, key, database or registration request.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,chmodSync,rmSync,mkdirSync,symlinkSync,unlinkSync,linkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const original=fileURLToPath(new URL('./runtime/seopress-registration-observer.php',import.meta.url));
const record={event:'register-reg-error-3',sourceSha256:'b5f011fd4fbf367dda72ad793a8885475551112248b7494d93667a7bba9e8656',sourceLine:154};
const bootstrap=String.raw`
define('DB_NAME','wordpress');define('WP_HOME','https://wpcontrol.mrndev.io');define('WP_CLI',true);
function wp_get_environment_type(){return 'local';}putenv('MRN_DISPOSABLE_API_FIXTURE=1');
require $argv[1];
try{__COMMAND__}catch(Throwable $e){echo json_encode(['refused'=>$e->getMessage()==='SEOPRESS_REGISTRATION_OBSERVER_REFUSED']);}
`;
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'mrn-registration-observer-'));chmodSync(root,0o700);t.after(()=>rmSync(root,{recursive:true,force:true}));
  const directory=join(root,'journal');mkdirSync(directory,{mode:0o700});chmodSync(directory,0o700);
  const phase=join(directory,'phase'),journal=join(directory,'journal.jsonl');writeFileSync(phase,'registration\n',{mode:0o600});writeFileSync(journal,'',{mode:0o600});
  const source=readFileSync(original,'utf8'),needle="'/fixture-control/mrn-seopress-registration'";
  assert.equal(source.split(needle).length,2);
  const helper=join(root,'observer.php');writeFileSync(helper,source.replace(needle,JSON.stringify(directory)),{mode:0o600});
  const invoke=command=>spawnSync('php',['-r',bootstrap.replace('__COMMAND__',command),helper],{encoding:'utf8',timeout:10000,maxBuffer:65536,env:{PATH:process.env.PATH}});
  return {root,directory,phase,journal,helper,invoke};
}
test('observer compiles and an unknown caller preserves the exact translation without creating evidence',()=>{
  assert.equal(spawnSync('php',['-l',original],{encoding:'utf8'}).status,0);
  const script=String.raw`
define('DB_NAME','wordpress_child');define('WP_HOME','https://child.fixture.example.invalid');define('WP_PLUGIN_DIR','/unregistered');
function wp_get_environment_type(){return 'local';}putenv('MRN_DISPOSABLE_API_FIXTURE=1');
$_SERVER['REQUEST_METHOD']='POST';$_POST=['function'=>'register'];require $argv[1];
$sentinel=(object)['canary'=>'PRIVATE_TRANSLATION_CREDENTIAL_CANARY'];
foreach(['mainwp-child','foreign']as$domain){if(MRN_Seopress_Registration_Observer::observe($sentinel,'PRIVATE_SOURCE_CANARY',$domain)!==$sentinel)throw new RuntimeException('Translation changed');}
if(MRN_Seopress_Registration_Observer::observe_escaped($sentinel,'PRIVATE_ESCAPED_CANARY')!==$sentinel)throw new RuntimeException('Escaped translation changed');
$_POST['function']='write';if(MRN_Seopress_Registration_Observer::observe($sentinel,'private','mainwp-child')!==$sentinel)throw new RuntimeException('Translation changed');
echo 'PASS';
`;
  const result=spawnSync('php',['-r',script,original],{encoding:'utf8',env:{PATH:process.env.PATH}});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stdout,'PASS');assert.ok(!result.stderr.includes('CANARY'));
});
test('private append preserves the initial probe, validates closed metadata and closes atomically',t=>{
  const x=fixture(t),json=JSON.stringify(record);
  assert.deepEqual(JSON.parse(x.invoke('echo json_encode(MRN_Seopress_Registration_Observer::close());').stdout),{refused:true});
  assert.equal(readFileSync(x.phase,'utf8'),'registration\n');
  const command="$method=new ReflectionMethod('MRN_Seopress_Registration_Observer','append');$method->setAccessible(true);$r=json_decode("+JSON.stringify(json)+",true);$method->invoke(null,$r);$before=MRN_Seopress_Registration_Observer::read();$closed=MRN_Seopress_Registration_Observer::close();$late=$method->invoke(null,$r);$after=MRN_Seopress_Registration_Observer::snapshot();echo json_encode([$before,$closed,$late,$after]);";
  const result=x.invoke(command);assert.equal(result.status,0,result.stderr);
  const [before,closed,late,after]=JSON.parse(result.stdout);
  assert.deepEqual(before,{schema:1,phase:'registration',events:[record],eventCount:1});
  assert.deepEqual(closed,{...before,phase:'closed'});assert.equal(late,false);assert.deepEqual(after,closed);
  assert.equal(readFileSync(x.phase,'utf8'),'closed\n');
});
test('reader refuses unknown records, malformed phases and journal bounds without exposing raw bytes',t=>{
  const x=fixture(t),read=()=>x.invoke('echo json_encode(MRN_Seopress_Registration_Observer::snapshot());');
  for(const raw of [
    JSON.stringify({...record,raw:'PRIVATE_JOURNAL_CANARY'})+'\n',
    JSON.stringify({...record,event:'PRIVATE_JOURNAL_CANARY'})+'\n',
    JSON.stringify({...record,sourceLine:108})+'\n',
    JSON.stringify({...record,sourceSha256:'0'.repeat(64)})+'\n',
    JSON.stringify(record),Array.from({length:33},()=>JSON.stringify(record)).join('\n')+'\n','X'.repeat(16385)
  ]){
    writeFileSync(x.journal,raw);const result=read();assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{refused:true});assert.ok(!result.stdout.includes('CANARY'));assert.ok(!result.stderr.includes('CANARY'));
  }
  writeFileSync(x.journal,'');writeFileSync(x.phase,'PRIVATE_PHASE_CANARY');
  assert.deepEqual(JSON.parse(read().stdout),{refused:true});
  writeFileSync(x.phase,'registration\n');writeFileSync(x.journal,Array.from({length:32},()=>JSON.stringify(record)).join('\n')+'\n');
  const command="$m=new ReflectionMethod('MRN_Seopress_Registration_Observer','append');$m->setAccessible(true);$m->invoke(null,json_decode("+JSON.stringify(JSON.stringify(record))+",true));";
  assert.deepEqual(JSON.parse(x.invoke(command).stdout),{refused:true});
  assert.equal(JSON.parse(read().stdout).eventCount,32);
});
test('custody checks refuse links, broad modes and unexpected files without modifying foreign data',t=>{
  const x=fixture(t),read=()=>x.invoke('echo json_encode(MRN_Seopress_Registration_Observer::snapshot());');
  chmodSync(x.journal,0o644);assert.deepEqual(JSON.parse(read().stdout),{refused:true});chmodSync(x.journal,0o600);
  chmodSync(x.directory,0o755);assert.deepEqual(JSON.parse(read().stdout),{refused:true});chmodSync(x.directory,0o700);
  const extra=join(x.root,'linked');linkSync(x.journal,extra);assert.deepEqual(JSON.parse(read().stdout),{refused:true});unlinkSync(extra);
  unlinkSync(x.journal);symlinkSync(x.phase,x.journal);assert.deepEqual(JSON.parse(read().stdout),{refused:true});
  assert.equal(readFileSync(x.phase,'utf8'),'registration\n');
});
test('Helper admission is exact-source and exact-line with closed journal records only',t=>{
  const x=fixture(t);
  const records=[
    {event:'backup-directory-create-refusal',sourceSha256:'721bf8ff12a105ba13a3891a1d2984d58a9aaecd520f8088e242db808d1af026',sourceLine:461},
    {event:'directory-create-refusal',sourceSha256:'721bf8ff12a105ba13a3891a1d2984d58a9aaecd520f8088e242db808d1af026',sourceLine:465},
  ];
  for(const entry of records){
    const command="$m=new ReflectionMethod('MRN_Seopress_Registration_Observer','append');$m->setAccessible(true);$m->invoke(null,json_decode("+JSON.stringify(JSON.stringify(entry))+",true));echo json_encode(MRN_Seopress_Registration_Observer::read());";
    assert.equal(x.invoke(command).status,0);
  }
  const unchanged=readFileSync(x.journal,'utf8');
  for(const entry of [
    {...records[0],sourceLine:462},{...records[1],sourceLine:466},
    {...records[0],sourceSha256:'0'.repeat(64)},
    {...records[0],event:'directory-create-refusal'},
    {...records[0],path:'PRIVATE_DIRECTORY_CANARY'},
  ]){
    const command="$m=new ReflectionMethod('MRN_Seopress_Registration_Observer','append');$m->setAccessible(true);$m->invoke(null,json_decode("+JSON.stringify(JSON.stringify(entry))+",true));";
    const result=x.invoke(command);assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{refused:true});
    assert.ok(!result.stdout.includes('CANARY'));assert.equal(readFileSync(x.journal,'utf8'),unchanged);
  }
  assert.deepEqual(JSON.parse(x.invoke('echo json_encode(MRN_Seopress_Registration_Observer::snapshot());').stdout).events,records);
});
test('fixture source admits only pinned branch metadata and never stores translation or request values',()=>{
  const source=readFileSync(original,'utf8');
  for(const forbidden of ['unserialize(', 'openssl_', 'wp_remote_', 'add_option(', 'update_option(', 'delete_option(', 'print_r(', 'var_dump('])
    assert.ok(!source.includes(forbidden),forbidden);
  assert.ok(source.includes('DEBUG_BACKTRACE_IGNORE_ARGS'));
  assert.ok(source.includes("array( 'register', 'stats' )"));
  assert.ok(source.includes("const DIRECTORY = '/fixture-control/mrn-seopress-registration'"));
  assert.ok(!source.includes("'text' =>"));assert.ok(!source.includes("'translation' =>"));assert.ok(!source.includes("'function' => $_POST"));
});
