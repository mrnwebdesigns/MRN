
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { actor as legacyActor, setup } from './helpers.mjs';
import { createHttpServer } from '../src/http.mjs';
import { createMcp } from '../src/mcp.mjs';
import { toolNames } from '../src/mainwp.mjs';
import { response } from './fixtures/mainwp.mjs';
import { delegationDigest } from '../src/delegation.mjs';
import { ContentWorkflow } from '../src/content-workflow.mjs';

const actor={...legacyActor,subject:'google-oauth2|123',googleSubject:'123',identityProvider:'google-oauth2',hostedDomain:'mrnwebdesigns.com',googleConnection:'con_Fixture',verifiedEmail:'fixture@mrnwebdesigns.com'};
const names=['list_websites','read_website_details','search_website_content','read_website_content','inspect_website',
  'get_operation','website_history','inspect_content_record','prepare_content_edit','approve_operation','execute_operation','prepare_rollback'].sort();
function fixture(t) {
 const f=setup({approvedTeam:true});t.after(f.close);f.policy.members[0].subject=actor.subject;
 Object.assign(f.service,{editorialSurface:true,readOnlyCodeInspection:false,verifyStaff:async()=>{}});
 f.service.contentWorkflow=new ContentWorkflow(f.service,{qa:null});
 return f;
}
test('editorial publication refuses missing authority or mixed code workflows',t=>{
 const f=fixture(t);
 for(const mutate of [s=>{s.readOnlySurface=true;},s=>{s.readOnlyCodeInspection=true;},s=>{s.verifyStaff=null;},
   s=>{s.contentWorkflow=null;},s=>{s.codeWorkflow={};}]) {
  const service=Object.assign(Object.create(Object.getPrototypeOf(f.service)),f.service);
  mutate(service);assert.throws(()=>createMcp(service,actor),{code:'AUTH_CONFIG'});
 }
 assert.throws(()=>createHttpServer({service:f.service,authenticate:async()=>actor,
   publicUrl:'https://fixture.invalid/mcp',issuer:'https://identity.invalid',accessVeto:{}}),{code:'AUTH_CONFIG'});
});
test('editorial publication rejects unqualified direct methods and foreign operation kinds before dispatch',async t=>{
 const f=fixture(t);let dispatched=0;f.service.discovery={refresh:async()=>{dispatched++;}};
 for(const [method,args]of [['prepareEditorial',[actor,'draft',{}]],['prepareCode',[actor,{}]],['approveCodeSource',[actor,{}]],
   ['prepare',[actor,{}]],['reconcile',[actor,{operationId:'unused'}]],['inspectCode',[actor,{}]]])
  await assert.rejects(()=>f.service[method](...args),{code:'CAPABILITY_DENIED'});
 const target=f.registry.resolve(actor,'example','development');
 for(const fields of [{workflow:'code'},{workflow:'fleet'},{workflow:'content',editorial:'create'},
   {workflow:'content',plan:{editorial:'status'}}]){
  const op=f.store.create('operation',actor,target,{status:'prepared',...fields});
  for(const method of ['approve','execute','prepareRollback','refreshOperation'])
   await assert.rejects(()=>f.service[method](actor,method==='refreshOperation'?op.id:{operationId:op.id}),{code:'CAPABILITY_DENIED'});
 }
 assert.equal(dispatched,0);assert.equal(f.state.mutations,0);assert.equal(f.state.backups,0);
});
test('actual HTTP MCP publishes exactly qualified editorial tools and rejects hidden tool calls',async t=>{
 const f=fixture(t),reservation=createServer();await new Promise(done=>reservation.listen(0,'127.0.0.1',done));
 const port=reservation.address().port;await new Promise(done=>reservation.close(done));const url='http://127.0.0.1:'+port+'/mcp';
 const server=createHttpServer({service:f.service,authenticate:async()=>actor,publicUrl:url,issuer:'https://identity.invalid'});
 await new Promise(done=>server.listen(port,'127.0.0.1',done));t.after(()=>new Promise(done=>server.close(done)));
 const call=async(method,params={})=>{
  const res=await fetch(url,{method:'POST',headers:{authorization:'Bearer unit-fixture','content-type':'application/json',accept:'application/json, text/event-stream'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});assert.equal(res.status,200);return res.json();
 };
 const tools=(await call('tools/list')).result.tools;assert.deepEqual(tools.map(t=>t.name).sort(),names);
 for(const name of ['inspect_website_code','prepare_code_edit','approve_code_source','prepare_repair','prepare_content_draft',
   'prepare_content_core_edit','prepare_content_status','reconcile_operation','assess_fleet','test_website']){
  const result=await call('tools/call',{name,arguments:{}});
  assert.ok(result.error||result.result?.isError, name+' must not dispatch');
 }
 let called=0;f.service.inspectContent=async()=>{called++;return {fixture:'allowed-dispatch'};};
 const inspected=await call('tools/call',{name:'inspect_content_record',arguments:{website:'example',target:{kind:'post',post_type:'page',post_id:5,field:'post_title'}}});
 assert.equal(inspected.result.isError,undefined);assert.equal(called,1);
 assert.equal(f.state.mutations,0);assert.equal(f.state.backups,0);
});

test('editorial publication preserves separate write consent and global write-disable guards',async t=>{
 const f=fixture(t),target=f.registry.resolve(actor,'example','development');
 const op=f.store.create('operation',actor,target,{workflow:'content',status:'prepared',plan:{kind:'content'}});
 const reader={...actor,scopes:['mrn:operations']};
 await assert.rejects(()=>f.service.prepareContent(reader,{website:'example',target:{kind:'post',post_type:'page',post_id:5,field:'post_title'}}),{code:'INSUFFICIENT_SCOPE'});
 await assert.rejects(()=>f.service.execute(reader,{operationId:op.id}),{code:'INSUFFICIENT_SCOPE'});
 f.service.writesEnabled=false;
 await assert.rejects(()=>f.service.execute(actor,{operationId:op.id}),{code:'WRITES_DISABLED'});
 assert.equal(f.state.mutations,0);assert.equal(f.state.backups,0);
});

test('read consent in editorial publication never syncs or needs recovery, but change sessions retain freshness',async t=>{
 const f=fixture(t),reader={...actor,scopes:['mrn:operations']};
 f.service.writesEnabled=false;f.state.coreContent=true;
 const original=f.client.callTool.bind(f.client);
 f.client.callTool=async request=>{
  if(request.name===toolNames.sync)throw new Error('Read attempted synchronization');
  if(request.name===toolNames.contentCore){
   f.state.calls.push(request.name);
   const snapshot={scope:'wordpress-core-v1',site_id:f.state.id,site_url:f.state.url,post_id:7,post_type:'page',
    core:{post_title:'Fixture',post_content:'<p>Fixture.</p>',post_excerpt:'',post_name:'fixture',post_status:'publish'},
    modified_gmt:'2026-12-15 00:00:00',post_record_sha256:'a'.repeat(64),
    runtime:{wordpress:'7.1.4',php_minor:'8.2',stylesheet:'fixture',template:'fixture',plugins_sha256:'b'.repeat(64)}};
   return response({success:true,snapshot,snapshot_sha256:delegationDigest(snapshot),affected_paths:['/fixture/']});
  }
  return original(request);
 };
 const result=await f.service.readContent(reader,{website:'example',kind:'pages',recordId:7,view:'core'});
 assert.equal(result.fields.post_title,'Fixture');
 await f.service.details(reader,{website:'example',section:'updates'});
 await f.service.inspect(reader,{website:'example'});
 assert.ok(!f.state.calls.includes(toolNames.sync));assert.equal(f.state.backups,0);assert.equal(f.state.mutations,0);
 const target=f.registry.resolve(actor,'example','development');
 const readSession=await f.service.session(reader,target,'read');
 const changeSession=await f.service.session(actor,target,'content');
 try{assert.equal(readSession.allowSync,false);assert.equal(changeSession.allowSync,true);}
 finally{await readSession.close();await changeSession.close();}
});
