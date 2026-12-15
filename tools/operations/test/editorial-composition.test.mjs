import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const workflow=readFileSync(new URL('../../../.github/workflows/operations-ci.yml',import.meta.url),'utf8');
const script=workflow.split('  native-editorial:')[1].split("node --input-type=module <<'JS'\n")[1].split('\n          JS\n')[0];
const fixture={repository:'mrnwebdesigns/mrn-mainwp-operations-api',commit:'5e5e621759bd4bb596f1c9903ab77936fe087969'};
const files=Object.fromEntries(['sources.json','editorial-sources.json','protected-editorial-sources.json'].map(name=>
 [name,JSON.parse(readFileSync(new URL('./runtime/'+name,import.meta.url)))]));
function run({combined=false,protectedQa=true,mutate=()=>{}}={}){
 const root=mkdtempSync(join(tmpdir(),'mrn-editorial-inputs-')),folder=join(root,'tools/operations/test/runtime');
 try{
  mkdirSync(folder,{recursive:true});
  const data=structuredClone(files),selected=protectedQa?'protected-editorial-sources.json':'editorial-sources.json';
  delete data[selected].providerFixture;
  if(combined){data[selected].providerFixture=structuredClone(fixture);data[selected].provider.commit='a'.repeat(40);}
  mutate(data[selected]);
  for(const[name,value]of Object.entries(data))writeFileSync(join(folder,name),JSON.stringify(value));
  const output=join(root,'outputs');writeFileSync(output,'',{mode:0o600});
  const result=spawnSync(process.execPath,['--input-type=module','--eval',script],{cwd:root,encoding:'utf8',
   env:{...process.env,GITHUB_OUTPUT:output,EDITORIAL_PROTECTED_QA:String(protectedQa)}});
  return {status:result.status,lines:readFileSync(output,'utf8').trim().split('\n')};
 }finally{rmSync(root,{recursive:true,force:true});}
}
test('actual workflow input step preserves legacy pins and binds the separate fixture composer',()=>{
 const legacy=run();assert.equal(legacy.status,0);assert.equal(legacy.lines.length,3);
 const combined=run({combined:true});assert.equal(combined.status,0);assert.equal(combined.lines.length,4);
 assert.ok(combined.lines.includes('providerFixture='+fixture.commit));
 const preview=run({protectedQa:false});assert.equal(preview.status,0);assert.equal(preview.lines.length,3);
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
