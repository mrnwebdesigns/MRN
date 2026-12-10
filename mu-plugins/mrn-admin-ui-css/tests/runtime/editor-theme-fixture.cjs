'use strict';
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const req=require('module').createRequire(path.join(process.env.MRN_QA_ENGINE_ROOT,'package.json'));
const {chromium}=req('@playwright/test'),AxeBuilder=req('@axe-core/playwright').default;
const vendor=process.env.MRN_EDITOR_VENDOR_ROOT, output=process.env.MRN_EDITOR_QA_OUTPUT,source=path.resolve(__dirname,'../..');
if(!vendor||!output)throw Error('Set vendor and output directories');
fs.mkdirSync(output,{recursive:true});
const acf='/vendor/wp-content/plugins/advanced-custom-fields-pro/assets/build/css/';
const html=pref=>`<!doctype html><html lang="en" data-mrn-appearance="${pref}"><head><title>Editor appearance qualification</title>
<link rel="stylesheet" href="/vendor/wp-includes/css/editor.min.css"><link rel="stylesheet" href="/vendor/wp-includes/css/dashicons.min.css"><link rel="stylesheet" href="${acf}acf-global.min.css"><link rel="stylesheet" href="${acf}acf-input.min.css"><link rel="stylesheet" href="${acf}pro/acf-pro-input.min.css">
<link rel="stylesheet" href="/source/mrn-admin-tokens.css"><link rel="stylesheet" href="/source/mrn-admin-shell.css"><link rel="stylesheet" href="/source/editor-appearance.css">
<style>body{margin:0;padding:20px;background:var(--mrn-admin-canvas);color:var(--mrn-admin-ink);font:14px sans-serif}#wpbody-content{float:none}#postdivrich{width:100%}.acf-fc-layout-controls{display:flex;gap:18px;padding:20px;background:var(--mrn-admin-surface);margin-bottom:20px}.acf-fc-layout-controls a{display:inline-block;width:32px;height:32px}.acf-fc-layout-controls i{display:block;width:24px;height:24px;mask-size:contain;mask-repeat:no-repeat;background:#101828}.mce-panel{max-width:100%}</style></head>
<body class="wp-admin mrn-appearance mrn-themed-content mrn-editor-appearance"><main id="wpbody-content"><h1>Editor appearance</h1>
<div class="acf-flexible-content"><div class="layout"><div class="acf-fc-layout-actions-wrap"><div class="acf-fc-layout-controls">
<a href="#add" data-name="add-layout" aria-label="Add section"><i class="acf-icon -plus-alt" aria-hidden="true"></i></a>
<a href="#duplicate" aria-label="Duplicate section"><i class="acf-icon -duplicate-alt" aria-hidden="true"></i></a>
<a href="#remove" data-name="remove-layout" aria-label="Remove section"><i class="acf-icon -trash-alt" aria-hidden="true"></i></a>
<a href="#more" aria-label="More actions"><i class="acf-icon -more-actions" aria-hidden="true"></i></a></div></div></div></div>
<div id="postdivrich"><div class="wp-editor-wrap tmce-active"><div class="wp-editor-tools"><div class="wp-media-buttons"><button type="button" class="button">Add Media</button></div><div class="wp-editor-tabs"><button type="button" class="wp-switch-editor switch-tmce">Visual</button><button type="button" class="wp-switch-editor switch-html">Code</button></div></div><div class="wp-editor-container"><textarea id="content" aria-label="Content">&lt;p&gt;Editable content &lt;span style="color: #c00000;"&gt;authored red&lt;/span&gt;&lt;/p&gt;</textarea></div><table id="post-status-info"><tbody><tr><td>Word count: 4</td></tr></tbody></table></div></div>
<div id="dynamic" class="acf-field acf-field-wysiwyg"><label for="acf-editor">Card text</label><textarea id="acf-editor" aria-label="Card text"></textarea></div>
<textarea id="vendor-editor" aria-label="Unrelated plugin editor"></textarea></main>
<script src="/vendor/wp-includes/js/tinymce/tinymce.min.js"></script>
<script>window.mrnEditorAppearance={contentCss:'/source/editor-content.css'};</script>
<script src="/source/editor-appearance.js"></script>
<script>
window.initEditor=function(id){return tinymce.init({selector:'#'+id,base_url:'/vendor/wp-includes/js/tinymce',suffix:'.min',skin_url:'/vendor/wp-includes/js/tinymce/skins/lightgray',theme:'modern',height:260,menubar:'file edit view insert format tools',plugins:'lists paste textcolor colorpicker',toolbar:'formatselect bold italic bullist numlist forecolor undo redo',branding:false});};
window.ready=initEditor('content');</script></body></html>`;
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,'http://fixture');
 if(url.pathname==='/'){response.setHeader('Content-Type','text/html');return response.end(html(url.searchParams.get('appearance')||'light'));}
 const base=url.pathname.startsWith('/source/')?source:vendor;
 const rel=url.pathname.replace(/^\/(source|vendor)\//,'');
 const file=path.resolve(base,rel);
 if(!file.startsWith(path.resolve(base)+path.sep)||!fs.existsSync(file)){response.statusCode=404;return response.end();}
 const ext=path.extname(file);response.setHeader('Content-Type',({'.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2'})[ext]||'application/octet-stream');response.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch();const results=[];
 try {
  for(const [preference,system] of [['light','light'],['dark','light'],['system','dark'],['system','light']]){
   for(const width of [1440,390]){
    const context=await browser.newContext({viewport:{width,height:1000},colorScheme:system});const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/?appearance='+preference);await page.evaluate(()=>window.ready);
    const dark=preference==='dark'||preference==='system'&&system==='dark';
    const surface=dark?'rgb(27, 40, 57)':'rgb(255, 255, 255)',ink=dark?'rgb(229, 237, 247)':'rgb(28, 46, 66)';
    assert.equal(await page.locator('.mce-menubar .mce-menubtn button span').first().evaluate(e=>getComputedStyle(e).color),ink);
    assert.equal(await page.locator('.-plus-alt').evaluate(e=>getComputedStyle(e).visibility),'visible');
    const state=await page.evaluate(()=>{
     const e=tinymce.get('content');return {bg:getComputedStyle(e.getBody()).backgroundColor,ink:getComputedStyle(e.getBody()).color,chrome:getComputedStyle(document.querySelector('.mce-toolbar-grp')).backgroundColor,icon:getComputedStyle(document.querySelector('.-plus-alt')).backgroundColor,content:e.getContent(),dirty:e.isDirty(),undo:e.undoManager.data.length};
    });
    assert.equal(state.bg,surface);assert.equal(state.ink,ink);assert.equal(state.chrome,surface);assert.equal(state.icon,dark?'rgb(172, 190, 210)':'rgb(82, 100, 119)');
    assert.equal(await page.locator('#post-status-info td').evaluate(e=>getComputedStyle(e).color),ink);
    // Swapping the appearance never rewrites authored HTML, dirty state or undo.
    await page.evaluate(()=>{document.documentElement.dataset.mrnAppearance='dark';document.dispatchEvent(new CustomEvent('mrn:appearance-change'));});
    assert.equal(await page.evaluate(()=>getComputedStyle(tinymce.get('content').getBody()).backgroundColor),'rgb(27, 40, 57)');
    assert.deepEqual(await page.evaluate(()=>{const e=tinymce.get('content');return {content:e.getContent(),dirty:e.isDirty(),undo:e.undoManager.data.length}}),{content:state.content,dirty:state.dirty,undo:state.undo});
    assert.equal(await page.evaluate(()=>getComputedStyle(tinymce.get('content').getBody().querySelector('span')).color),'rgb(192, 0, 0)');
    await page.evaluate(()=>initEditor('acf-editor'));assert.equal(await page.evaluate(()=>getComputedStyle(tinymce.get('acf-editor').getBody()).backgroundColor),'rgb(27, 40, 57)');
    // Native editing, Undo, hide/show and serialization remain intact.
    await page.evaluate(()=>{const e=tinymce.get('content');e.undoManager.transact(()=>e.insertContent('<p>QA insertion</p>'));e.undoManager.undo();e.hide();e.show();});
    assert.equal(await page.evaluate(()=>tinymce.get('content').getContent()),state.content);
    await page.evaluate(()=>{tinymce.get('content').save();});assert.equal(await page.locator('#content').inputValue(),state.content);
    await page.evaluate(()=>{tinymce.get('acf-editor').remove();});await page.evaluate(()=>initEditor('acf-editor'));
    await page.evaluate(()=>initEditor('vendor-editor'));assert.notEqual(await page.evaluate(()=>getComputedStyle(tinymce.get('vendor-editor').getBody()).backgroundColor),'rgb(27, 40, 57)');
    await page.evaluate(p=>{document.documentElement.dataset.mrnAppearance=p;document.dispatchEvent(new CustomEvent('mrn:appearance-change'));},preference);
    if(preference==='system'){await page.emulateMedia({colorScheme:system==='dark'?'light':'dark'});await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>getComputedStyle(tinymce.get('content').getBody()).backgroundColor),system==='dark'?'rgb(255, 255, 255)':'rgb(27, 40, 57)');await page.emulateMedia({colorScheme:system});}
    await page.locator('.acf-fc-layout-controls a').first().focus();assert.equal(await page.locator('.acf-fc-layout-controls a').first().evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
    // Remove unrelated fixture editors before accessibility/screenshot checks.
    await page.evaluate(()=>{tinymce.get('vendor-editor').remove();document.getElementById('vendor-editor').remove();});
    const axe=await new AxeBuilder({page}).include('.acf-fc-layout-controls').include('.wp-editor-tools').include('#post-status-info').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();assert.deepEqual(axe.violations,[]);
    await page.locator('.mce-menubar .mce-menubtn').first().click();
    assert.equal(await page.locator('.mce-menu').last().evaluate(e=>getComputedStyle(e).backgroundColor),surface);
    await page.keyboard.press('Escape');
    await page.evaluate(()=>tinymce.get('content').windowManager.open({title:'Native dialog',body:[{type:'textbox',name:'value',label:'Value'}],onsubmit:function(){}}));
    assert.equal(await page.locator('.mce-window .mce-textbox').evaluate(e=>getComputedStyle(e).color),ink);
    await page.evaluate(()=>tinymce.get('content').windowManager.close());
    await page.screenshot({path:path.join(output,preference+'-'+system+'-'+width+'.png'),fullPage:true});
    assert.deepEqual(errors,[]);results.push({preference,system,width,contentPreserved:true,dynamicEditors:true,axeViolations:0});
    await context.close();
   }
  }
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results},null,2));console.log(JSON.stringify({cases:results.length,result:'passed'}));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
