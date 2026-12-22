import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
const script=workflow.split('  native-editorial:')[1].split("node --input-type=module <<'JS'\n")[1].split('\n          JS\n')[0];
const fixture={repository:'mrnwebdesigns/mrn-mainwp-operations-api',commit:'5e5e621759bd4bb596f1c9903ab77936fe087969'};
const files=Object.fromEntries(['sources.json','editorial-sources.json','protected-editorial-sources.json','seopress-editorial-sources.json'].map(name=>
 [name,JSON.parse(readFileSync(new URL('./runtime/'+name,import.meta.url)))]));
function run({combined=false,protectedQa=true,seo=false,acf=false,execute=false,mutate=()=>{},mutateRuntime=()=>{}}={}){
 const root=mkdtempSync(join(tmpdir(),'mrn-editorial-inputs-')),folder=join(root,'tools/operations/test/runtime');
 try{
  mkdirSync(folder,{recursive:true});
  const data=structuredClone(files),selected=protectedQa?'protected-editorial-sources.json':'editorial-sources.json';
  delete data[selected].providerFixture;
  if(combined){data[selected].providerFixture=structuredClone(fixture);data[selected].provider.commit='a'.repeat(40);}
  mutate(data[selected]);mutateRuntime(data['seopress-editorial-sources.json']);
  for(const[name,value]of Object.entries(data))writeFileSync(join(folder,name),JSON.stringify(value));
  const output=join(root,'outputs');writeFileSync(output,'',{mode:0o600});
  const result=spawnSync(process.execPath,['--input-type=module','--eval',script],{cwd:root,encoding:'utf8',
   env:{...process.env,GITHUB_OUTPUT:output,EDITORIAL_PROTECTED_QA:String(protectedQa),EDITORIAL_SEOPRESS:String(seo),EDITORIAL_ACF:String(acf),EDITORIAL_EXECUTE:String(execute)}});
  return {status:result.status,lines:readFileSync(output,'utf8').trim().split('\n')};
 }finally{rmSync(root,{recursive:true,force:true});}
}
test('actual workflow input step preserves all source outputs and separately pins the qualified runtime',()=>{
 const runtime=files['protected-editorial-sources.json'].transport.commit;
 const output=result=>{
  assert.equal(result.status,0);
  const entries=result.lines.map(line=>line.split('='));
  assert.equal(new Set(entries.map(([key])=>key)).size,entries.length);
  return Object.fromEntries(entries);
 };
 for(const protectedQa of [false,true]){
  const source=files[protectedQa?'protected-editorial-sources.json':'editorial-sources.json'];
  const expected={provider:source.provider.commit,runner:source.runner.commit,transport:source.transport.commit,runtimeTransport:runtime};
  assert.deepEqual(output(run({protectedQa})),expected);
 }
 const combined=output(run({combined:true}));
 const source=files['protected-editorial-sources.json'];
 assert.deepEqual(combined,{provider:'a'.repeat(40),runner:source.runner.commit,transport:source.transport.commit,
  runtimeTransport:runtime,providerFixture:fixture.commit});
});
test('actual workflow rejects foreign, stale, open or preview-only fixture composition before checkout',()=>{
 for(const mutate of [
  data=>{data.providerFixture.repository='other/repository';},
  data=>{data.providerFixture.commit='f'.repeat(40);},
  data=>{data.providerFixture.extra='unreviewed';},
  data=>{delete data.providerFixture.repository;},
  data=>{data.providerFixture=null;},
 ])assert.notEqual(run({combined:true,mutate}).status,0);
 assert.notEqual(run({combined:true,protectedQa:false}).status,0);
});

test('protected ACF rejects provider, fixture and runner substitutions before checkout',()=>{
 const original=files['protected-editorial-sources.json'];
 for(const field of ['provider','providerFixture','runner']) {
  const result=run({combined:true,acf:true,execute:true,mutate:data=>{
   data.provider.commit=original.provider.commit;
   data[field].commit='f'.repeat(40);
  }});
  assert.notEqual(result.status,0);
  assert.equal(result.lines.some(x=>x.startsWith('runtimeProvider=')),false);
 }
 assert.notEqual(run({acf:true,execute:true}).status,0);
});

test('optional SEO runtime keeps every original source value and exact separately reviewed pins',()=>{
 const runtime=files['seopress-editorial-sources.json'];
 for(const protectedQa of [false,true]){
  const result=run({seo:true,protectedQa});assert.equal(result.status,0);
  const entries=result.lines.map(line=>line.split('='));assert.equal(new Set(entries.map(([key])=>key)).size,entries.length);
  const source=files[protectedQa?'protected-editorial-sources.json':'editorial-sources.json'];
  assert.deepEqual(Object.fromEntries(entries),{provider:source.provider.commit,runner:source.runner.commit,
   transport:source.transport.commit,runtimeTransport:files['protected-editorial-sources.json'].transport.commit,
   runtimeProvider:'db210b66b13bdd708e75258431f2f0dcf22d6441',runtimeRunner:protectedQa?'dbe30806debd98468dade6884242d7cb63db737f':runtime.runner.commit,providerFixture:fixture.commit});
 }
 for(const mutateRuntime of [r=>{r.runner.commit='f'.repeat(40);},r=>{r.provider.commit='f'.repeat(40);},
  r=>{r.provider.repository='other/private';},r=>{r.runner.extra=true;},r=>{r.providerFixture.commit='f'.repeat(40);}])
  assert.notEqual(run({seo:true,mutateRuntime}).status,0);
 assert.notEqual(run({seo:'enabled'}).status,0);
 assert.notEqual(run({seo:true,execute:true,protectedQa:false}).status,0);
 assert.equal(run({seo:true,execute:true,protectedQa:true}).status,0);
 assert.match(workflow,/editorial_seopress:\n(?:[^\n]*\n){0,3}        default: false/);
 const artifact=workflow.split('      - name: Retain closed editorial evidence only')[1].split('      - name: Remove owned private renderer profile')[0];
 assert.match(artifact,/native-editorial-report\.json/);assert.match(artifact,/native-editorial-qa\/\*\/qa\.md/);
 assert.match(artifact,/native-editorial-qa\/\*\/qualification\.json/);
 assert.ok(!/profiles|archive|base64|seopress-preimage/.test(artifact));
});
