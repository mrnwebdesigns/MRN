'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const req=require('module').createRequire(path.join(process.env.MRN_QA_ENGINE_ROOT,'package.json'));
const {chromium}=req('@playwright/test'),Axe=req('@axe-core/playwright').default;
const source=path.resolve(__dirname,'../..'),ui=path.resolve(source,'../mrn-admin-ui-css'),vendor=process.env.MRN_EDITOR_VENDOR_ROOT,out=process.env.MRN_EDITOR_QA_OUTPUT;
fs.mkdirSync(out,{recursive:true});
const field=(name,value,id)=>`<div class="acf-field acf-field-text" data-type="text" data-name="${name}"><div class="acf-label"><label for="${id}">${name}</label></div><div class="acf-input"><input type="text" id="${id}" name="${id}" value="${value}"></div></div>`;
const row=(id,name,more='',clone=false)=>`<tr class="acf-row${clone?' acf-clone':''}" id="${id}"><td class="acf-fields">${field('card_name',name,id+'-name')}${more}</td></tr>`;
const repeater=(id,rows)=>`<div id="${id}" class="acf-field acf-field-repeater" data-type="repeater" data-name="cards"><div class="acf-label"><label>Cards</label></div><div class="acf-input"><div class="acf-repeater"><table><tbody>${rows}</tbody></table><div class="acf-actions"><a href="#add" class="acf-button">Add Card</a></div></div></div></div>`;
const layout=(id,label,fields)=>`<div class="layout -collapsed" id="${id}" data-layout="${label.toLowerCase().replaceAll(' ','_')}" data-label="${label}"><div class="acf-fc-layout-actions-wrap"><div class="acf-fc-layout-handle"><span class="acf-fc-layout-title">${label}</span></div></div><div class="acf-fields">${fields}</div></div>`;
const flex=(id,label,layouts,key)=>`<div id="${id}" class="acf-field acf-field-flexible-content" data-type="flexible_content" data-key="${key||id}" data-name="${id}"><div class="acf-label"><label>${label}</label></div><div class="acf-input"><div class="acf-flexible-content"><div class="values">${layouts}</div><div class="acf-actions"><a href="#add" data-name="add-layout">Add section</a></div></div></div></div>`;
const cards=layout('cards','Card',repeater('card-list',row('card-one','Introduction')+row('card-two','Services')+row('clone','Never show clone','',true)));
const columns=layout('columns','Two Column Split',flex('left','Left Column',layout('left-basic','Basic',field('heading','Our approach','left-heading')))+flex('right','Right Column',layout('right-basic','Basic',field('heading','Our work','right-heading'))));
const leafGroup='<div class="acf-field" data-type="group" id="column-settings"><div class="acf-label"><label>Column Details</label></div><div class="acf-input">'+field('title','Supporting copy','group-title')+'</div></div>';
const html=`<!doctype html><html lang="en" data-mrn-appearance="dark"><head><title>Nested outline fixture</title></head><body class="wp-admin mrn-appearance mrn-themed-content"><div id="wpbody-content"><div class="wrap"><h1>Edit page</h1><form id="post"><input id="post_ID" type="hidden" value="fixture"><div id="poststuff"><div id="post-body-content"><div id="titlediv"><input id="title" value="Page"></div><div class="postbox acf-postbox" id="content-box">${flex('root','Content',cards+columns+layout('group-section','Grouped Content',leafGroup),'field_mrn_content')}</div></div></div></form></div></div></body></html>`;
(async()=>{
 const browser=await chromium.launch();const context=await browser.newContext({viewport:{width:1440,height:1000}});const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 try{
 await p.setContent(html);await p.addScriptTag({path:path.join(vendor,'wp-includes/js/jquery/jquery.min.js')});
 for(const f of ['mrn-admin-tokens.css','mrn-admin-shell.css','mrn-editor-workspace.css'])await p.addStyleTag({path:path.join(ui,f)});
 await p.addStyleTag({content:'body{font:14px sans-serif}#wpbody-content{min-height:800px}.mrn-section-outline{position:absolute;left:0;top:60px;width:270px}.acf-row.-collapsed>td>.acf-field{display:none}.layout.-collapsed>.acf-fields{display:none}.acf-fc-layout-handle{padding:18px}.acf-fields{padding:10px}.acf-field{margin:12px 0}input{padding:8px}table{width:100%}.acf-postbox{min-width:0}'});
 await p.evaluate(()=>{
  const actions={};window.nativeCalls=[];window.models=new WeakMap();
  function model(node){if(!node)return null;if(models.has(node))return models.get(node);const m={
   $el:jQuery(node),get:k=>node.dataset[k],$layoutsWrap:()=>jQuery(node.querySelector(':scope > .acf-input > .acf-flexible-content > .values')),
   $rows:()=>jQuery(node.querySelectorAll(':scope > .acf-input > .acf-repeater > table > tbody > .acf-row:not(.acf-clone)')),
   openLayout:r=>{r.removeClass('-collapsed');nativeCalls.push(['open',r[0].id]);},closeLayout:r=>r.addClass('-collapsed'),
   collapse:r=>r.addClass('-collapsed'),expand:r=>{r.removeClass('-collapsed');nativeCalls.push(['expand',r[0].id]);},
   render:()=>{},$input:()=>jQuery(node).find('input').first()
  };models.set(node,m);return m;}
  window.acf={getField:el=>model(el[0]),getFields:()=>Array.from(document.querySelectorAll('.acf-field[data-type="flexible_content"]')).map(model),
   addAction:(name,fn)=>{(actions[name]||(actions[name]=[])).push(fn);},doAction:(name,...args)=>(actions[name]||[]).forEach(fn=>fn(...args))};
  window.mrnSectionNavigator={panels:{core:['titlediv'],acfSettings:[]},title:'Page structure',search:'Search sections',subsections:'Subsections',component:'Item',collapseRows:'Collapse items',expandRows:'Expand items',untitled:'Untitled',content:'Content',settings:'Page settings',add:'Add section',menu:'Site menu',back:'Back to list',backUrl:'#',return:'Return to sections',errors:'Needs attention',all:'All sections',empty:'No matches',start:'Add a section',startHint:'Add your first section',contentFields:'Content fields',bodyContent:'Body content',close:'Close',focus:'Edit one section',overview:'Arrange sections',previous:'Previous',next:'Next',moveUp:'Move up',moveDown:'Move down',editSelected:'Edit selected',pageName:'Page title',hint:'Choose a section',settingsHint:'Settings',arrangeHint:'Arrange',alerts:'Alerts'};
 });
 const values=()=>p.locator('#post').evaluate(f=>JSON.stringify(Array.from(f.querySelectorAll('input')).map(n=>[n.name,n.value])));
 const original=await values();
 await p.addScriptTag({path:path.join(source,'assets/section-navigator.js')});await p.evaluate(()=>acf.doAction('ready'));await p.waitForSelector('.mrn-outline-child');
 const child=p.locator('.mrn-outline-child');
 assert(await child.filter({hasText:'Card 1 · Introduction'}).count());assert(await child.filter({hasText:'Card 2 · Services'}).count());
 assert.equal(await p.locator('.mrn-section-name').first().textContent(),'Card');assert.equal(await p.getByText('Never show clone',{exact:true}).count(),0);
 assert(await p.locator('#card-two').evaluate(n=>n.classList.contains('-collapsed')));
 await child.filter({hasText:'Card 2 · Services'}).click();assert(!(await p.locator('#card-two').evaluate(n=>n.classList.contains('-collapsed'))));
 assert((await p.evaluate(()=>nativeCalls)).some(x=>x[0]==='expand'&&x[1]==='card-two'));
 await p.locator('#card-two-name').fill('Named Services');await p.waitForFunction(()=>Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent.includes('Named Services')));
 // Title updates reuse the existing button, preserving its focusability and ownership.
 await p.locator('#card-two-name').fill('Services');
 await p.locator('.mrn-section-link').filter({hasText:'Two Column Split'}).click();
 await p.locator('.mrn-outline-child').filter({hasText:'Right Column'}).click();
 await p.locator('.mrn-outline-child').filter({hasText:'Basic 1 · Our work'}).click();
 assert((await p.evaluate(()=>nativeCalls)).some(x=>x[0]==='open'&&x[1]==='right-basic'));
 assert.equal(await values(),original);
 await p.locator('.mrn-section-link').filter({hasText:'Grouped Content'}).click();
 await p.locator('.mrn-outline-child').filter({hasText:'Column Details'}).click();
 assert.equal(await p.locator('#column-settings > .acf-label label').evaluate(n=>document.activeElement===n),true);
 // ACF lifecycle changes reconcile names/order and remove stale links.
 await p.evaluate(()=>{const row=document.getElementById('card-two');document.getElementById('card-one').before(row);acf.doAction('sortstop',jQuery(row));});
 await p.locator('.mrn-section-link').filter({hasText:'1 · Card'}).click();
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent==='Card 1 · Services'));
 await p.evaluate(()=>{const row=document.getElementById('card-one').cloneNode(true);row.id='card-three';row.querySelector('input').id='card-three-name';row.querySelector('input').name='card-three-name';row.querySelector('input').value='Third card';row.querySelector('label').htmlFor='card-three-name';row.querySelector('.mrn-nested-header')?.remove();document.getElementById('card-one').after(row);acf.doAction('append',jQuery(row));});
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent.includes('Third card')));
 await p.evaluate(()=>{document.getElementById('card-three').remove();acf.doAction('remove',jQuery());});
 await p.waitForFunction(()=>!Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent.includes('Third card')));
 // Conditional visibility stays authoritative; tab-hidden content remains navigable.
 await p.evaluate(()=>{document.getElementById('card-list').classList.add('acf-hidden-by-conditional-logic');acf.doAction('hide_field',models.get(document.getElementById('card-list')));});
 await p.waitForFunction(()=>!Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent.includes('Services')));
 await p.evaluate(()=>{document.getElementById('card-list').classList.remove('acf-hidden-by-conditional-logic');acf.doAction('show_field',models.get(document.getElementById('card-list')));});
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('.mrn-outline-child')).some(n=>n.textContent.includes('Services')));
 const axe=(await new Axe({page:p}).include('#mrn-section-outline').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;assert.deepEqual(axe,[]);
 await p.screenshot({path:path.join(out,'nested-outline-desktop.png'),fullPage:true});
 await p.setViewportSize({width:390,height:844});await p.locator('.mrn-outline-toggle').click();await p.locator('.mrn-outline-child').filter({hasText:'Services'}).click();assert(!(await p.locator('body').evaluate(n=>n.classList.contains('mrn-outline-open'))));
 assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(out,'nested-results.json'),JSON.stringify({result:'passed',checks:['authored titles','row ownership','column labels','leaf groups','collapsed navigation','rename','sort','append','remove','conditional visibility','mobile','no form mutations','axe'],axeViolations:0},null,2));
 console.log('PASS nested outline labels, native reveal, lifecycle, content preservation and accessibility');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
