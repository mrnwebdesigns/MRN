// Disposable PREVIEW diagnostics only. Delegation and failures stay unchanged.
'use strict';
const cp=require('node:child_process');
const {createHash}=require('node:crypto');
const {readFileSync,lstatSync}=require('node:fs');
const {resolve}=require('node:path');
const {fileURLToPath}=require('node:url');
const {syncBuiltinESMExports}=require('node:module');
const RUNNER='8123d83fa9c8e0bcdabccac26637aea7e94798c2';
const PROVIDER='db210b66b13bdd708e75258431f2f0dcf22d6441';
const ISOLATE_SHA='735cb6f0853d1aa347a064e3af4e5999298adecfee12bb95f7507cecdd475e8c';
const stages=new Map([[176,'image-pull'],[178,'owner-image-inspect'],[180,'image-version-probe'],[184,'browser-image-build'],[186,'proxy-image-build'],
  [189,'core-container-create'],[190,'core-copy-or-remove'],[239,'source-git'],[249,'internal-network-create'],
  [250,'internal-network-inspect'],[253,'host-input-block'],[254,'database-start'],[256,'wordpress-start'],
  [258,'fixture-seed'],[260,'owner-fixture-init'],[286,'tls-proxy-start'],[287,'tls-network-connect'],
  [288,'hosts-alias-add'],[292,'public-ca-install-or-refresh'],[358,'runtime-home-read'],[359,'isolation-inspect'],
  [378,'isolation-canary'],[420,'runtime-home-reread']]);
const reasons=['withheld','php-fatal','php-parse','php-type-error','undefined-function','missing-class','permission-denied',
  'read-only-filesystem','memory-limit','disk-full','port-in-use','network-pool-overlap','docker-daemon','image-not-found','image-platform-unavailable','timeout',
  'seed-profile-schema','seed-record-create','seed-draft-count','seed-parity-input','seed-parity-options','seed-parity-record',
  'wp-metadata-command-denied','wp-metadata-read-failed'];
const processCodes=['ENOENT','EACCES','ETIMEDOUT','ENOBUFS','ENOMEM','E2BIG','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'];
const signals=['SIGKILL','SIGTERM','SIGABRT','SIGSEGV','SIGBUS','SIGPIPE','SIGXCPU','SIGXFSZ'];
const MAX=8*1048576;
function insist(value){if(!value)throw new Error('SEOPRESS_SUPERVISOR_OBSERVER_REFUSED');}
function stream(value){
  if(typeof value!=='string'&&!Buffer.isBuffer(value))return{bytes:0,sha256:null,overLimit:false,sample:''};
  const bytes=typeof value==='string'?Buffer.byteLength(value):value.length;
  const sample=typeof value==='string'?value.slice(0,65536):value.subarray(0,65536).toString('utf8');
  return{bytes:bytes<=MAX?bytes:null,sha256:bytes<=MAX?createHash('sha256').update(value).digest('hex'):null,overLimit:bytes>MAX,sample};
}
function reason(stage,status,code,sample){
  if(stage==='fixture-seed'&&status>=70&&status<=75)return ['seed-profile-schema','seed-record-create','seed-draft-count','seed-parity-input','seed-parity-options','seed-parity-record'][status-70];
  if(['runtime-home-read','runtime-home-reread'].includes(stage)){
    if(sample.includes('WP_METADATA_COMMAND_DENIED'))return'wp-metadata-command-denied';
    if(sample.includes('WP_METADATA_READ_FAILED'))return'wp-metadata-read-failed';
  }
  if(code==='ETIMEDOUT')return'timeout';
  for(const [pattern,value]of [[/Allowed memory size|out of memory|memory exhausted/i,'memory-limit'],
    [/No space left on device|disk quota exceeded/i,'disk-full'],[/read-only file system/i,'read-only-filesystem'],
    [/permission denied|operation not permitted/i,'permission-denied'],[/address already in use|port is already allocated/i,'port-in-use'],
    [/non-overlapping IPv4 address pool|pool overlaps with other one on this address space/i,'network-pool-overlap'],
    [/cannot connect to the docker daemon/i,'docker-daemon'],[/no matching manifest|does not match.*platform|no match for platform/i,'image-platform-unavailable'],[/no such image|manifest unknown/i,'image-not-found'],
    [/call to undefined function/i,'undefined-function'],[/class .{0,160} not found/i,'missing-class'],
    [/PHP Parse error|ParseError/i,'php-parse'],[/Uncaught TypeError/i,'php-type-error'],[/PHP Fatal error|Uncaught Error/i,'php-fatal']])if(pattern.test(sample))return value;
  return'withheld';
}
function record(line,result,error){
  const stage=stages.get(line);if(!stage)return null;
  const out=stream(result?.stdout),err=stream(result?.stderr);
  const code=processCodes.includes((result?.error??error)?.code)?(result?.error??error).code:null;
  const status=Number.isInteger(result?.status)&&result.status>=0&&result.status<=255?result.status:null;
  return{stage,callsiteLine:line,exitCode:status,signal:signals.includes(result?.signal)?result.signal:null,processCode:code,
    reason:reason(stage,status,code,err.sample+'\n'+out.sample),stdoutBytes:out.bytes,stdoutSha256:out.sha256,
    stdoutOverLimit:out.overLimit,stderrBytes:err.bytes,stderrSha256:err.sha256,stderrOverLimit:err.overLimit};
}
function sanitizeDiagnostic(value){
  const keys=['stage','callsiteLine','exitCode','signal','processCode','reason','stdoutBytes','stdoutSha256','stdoutOverLimit','stderrBytes','stderrSha256','stderrOverLimit'].sort();
  if(!value||Object.keys(value).sort().join(',')!==keys.join(',')||stages.get(value.callsiteLine)!==value.stage
    ||!(value.exitCode===null||Number.isInteger(value.exitCode)&&value.exitCode>=0&&value.exitCode<=255)
    ||!(value.signal===null||signals.includes(value.signal))||!(value.processCode===null||processCodes.includes(value.processCode))||!reasons.includes(value.reason))return null;
  for(const prefix of ['stdout','stderr'])if(typeof value[prefix+'OverLimit']!=='boolean'
    ||!(value[prefix+'Bytes']===null&&value[prefix+'OverLimit']||Number.isSafeInteger(value[prefix+'Bytes'])&&value[prefix+'Bytes']>=0&&value[prefix+'Bytes']<=MAX&&!value[prefix+'OverLimit'])
    ||!(value[prefix+'Sha256']===null||/^[a-f0-9]{64}$/.test(value[prefix+'Sha256'])))return null;
  return Object.fromEntries(keys.map(key=>[key,value[key]]));
}
// Testable delegation primitive; install() always uses the actual original builtin.
function observeSpawn(original,locate){
  let first=null;
  const observe=function(...args){
    let line=null;try{line=locate();}catch{ /* Diagnostics cannot alter the call. */ }
    let result;
    try{result=Reflect.apply(original,this,args);}
    catch(error){try{if(!first)first=record(line,null,error);}catch{ /* Preserve the original thrown failure. */ }throw error;}
    try{if(!first&&(result?.error||result?.status!==0))first=record(line,result,null);}catch{ /* Observation cannot alter a result. */ }
    return result;
  };
  return{spawnSync:observe,diagnostic:()=>sanitizeDiagnostic(first)};
}
function nativeSite(file){
  const descriptor=Object.getOwnPropertyDescriptor(Error,'prepareStackTrace');
  let frames;
  try{Error.prepareStackTrace=(_error,stack)=>stack;frames=new Error().stack;}
  finally{if(descriptor)Object.defineProperty(Error,'prepareStackTrace',descriptor);else delete Error.prepareStackTrace;}
  if(!Array.isArray(frames))return null;
  const same=frame=>{try{const path=frame.getFileName();return path&&(path.startsWith('file:')?fileURLToPath(path):path)===file;}catch{return false;}};
  const index=frames.findIndex(frame=>same(frame)&&frame.getFunctionName()==='command'&&frame.getLineNumber()===36);
  if(index<0)return null;
  const caller=frames.slice(index+1).find(frame=>same(frame)&&frame.getLineNumber()!==40);
  return caller?.getLineNumber()??null;
}
function install(authority){
  insist(authority&&Object.keys(authority).sort().join(',')==='mode,providerCommit,runnerCommit,runnerRoot,scenario'
    &&authority.mode==='preview-only'&&authority.scenario==='seopress-10.3-no-external-indexing'
    &&authority.runnerCommit===RUNNER&&authority.providerCommit===PROVIDER&&typeof authority.runnerRoot==='string');
  const file=resolve(authority.runnerRoot,'src/isolate.mjs'),stat=lstatSync(file);
  insist(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&createHash('sha256').update(readFileSync(file)).digest('hex')===ISOLATE_SHA);
  const original=cp.spawnSync,observer=observeSpawn(original,()=>nativeSite(file));
  cp.spawnSync=observer.spawnSync;syncBuiltinESMExports();
  let restored=false;
  return{diagnostic:observer.diagnostic,restore(){if(!restored){cp.spawnSync=original;syncBuiltinESMExports();restored=true;}}};
}
module.exports={install,observeSpawn,sanitizeDiagnostic};
