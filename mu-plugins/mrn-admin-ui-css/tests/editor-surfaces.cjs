'use strict';
/* Read-only component audit using QA Engine's browser/axe dependencies and the
 * installed WordPress/ACF assets. No login, site mutation or production script. */
const fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert/strict');
const required = name => { assert(process.env[name], 'Set ' + name); return path.resolve(process.env[name]); };
const qa = require('module').createRequire(path.join(required('MRN_QA_ENGINE_ROOT'), 'package.json'));
const {chromium} = qa('@playwright/test'), Axe = qa('@axe-core/playwright').default;
const source = path.resolve(__dirname, '..'), stack = path.resolve(source, '../..');
const roots = {source, theme:path.join(stack,'stack/themes/mrn-base-stack'), vendor:required('MRN_QA_VENDOR_ROOT'), core:required('MRN_QA_CORE_ROOT')};
const out = required('MRN_QA_ARTIFACT_DIR'); fs.mkdirSync(out,{recursive:true});
const styles = [
 '/core/wp-admin/css/common.min.css','/core/wp-admin/css/forms.min.css','/core/wp-includes/css/buttons.min.css','/vendor/wp-includes/css/dashicons.min.css',
 ...['acf-global.min.css','acf-input.min.css','pro/acf-pro-input.min.css'].map(p=>'/vendor/wp-content/plugins/advanced-custom-fields-pro/assets/build/css/'+p),
 ...['admin-header-footer-layout.css','admin-repeater-controls.css','admin-icon-choosers.css','acf-layout-picker.css'].map(p=>'/theme/css/'+p),
 '/source/mrn-admin-tokens.css','/source/mrn-admin-shell.css'
];
const admin = fs.readFileSync(path.join(roots.theme,'inc/builder/admin.php'),'utf8');
const inline = [...admin.matchAll(/<style id="(?:mrn-base-stack-builder-actions|mrn-base-stack-blog-edit-screen)">([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
assert(inline.includes('.mrn-row-flex-panel'), 'Real theme panel styles must be present');
const presentation = `body{margin:0;padding:16px;background:var(--mrn-admin-canvas);color:var(--mrn-admin-ink);font:14px/1.5 sans-serif}
#wpbody-content{float:none;padding:0} [data-case]{margin:0 0 24px;min-width:0} [data-case] h2{margin-top:0}
.mrn-icon-modal,.mrn-acf-layout-picker,.acf-fc-popup{position:static;inset:auto;max-height:none;max-width:100%;width:auto;margin:0 0 24px;z-index:auto}
.mrn-icon-modal{background:transparent}.mrn-icon-modal__inner{margin:0;width:auto;max-height:none}
#excerpt{width:100%;box-sizing:border-box}.acf-gallery-side{max-width:45%}
.acf-gallery-attachment .filename{position:static}#surface-controls>section{padding:12px;border:1px solid var(--mrn-admin-line)}
`;
const html = fs.readFileSync(path.join(__dirname,'fixtures/editor-surfaces.html'),'utf8').replace('</head>',
 styles.map(p=>'<link rel="stylesheet" href="'+p+'">').join('')+'<style>'+inline+'</style><style>'+presentation+'</style></head>');
const server = http.createServer((request,response)=>{
 const url = new URL(request.url,'http://audit');
 if(url.pathname==='/'){response.setHeader('Content-Type','text/html');return response.end(html);}
 const [kind,...parts]=url.pathname.slice(1).split('/'), root=roots[kind];
 const file = root && path.resolve(root,parts.join('/'));
 if(!file || !file.startsWith(root+path.sep) || !fs.existsSync(file)){response.statusCode=404;return response.end();}
 const actual = process.env.MRN_QA_BASELINE_SHELL && url.pathname==='/source/mrn-admin-shell.css' ? process.env.MRN_QA_BASELINE_SHELL : file;
 response.setHeader('Content-Type',({'.css':'text/css','.woff':'font/woff','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'})[path.extname(actual)]||'application/octet-stream');
 response.end(fs.readFileSync(actual));
});
/* This scanner checks painted UI surfaces, not screenshots/content/media pixels.
 * Keep any intentional light preview islands explicit instead of ignoring whole
 * controls. It can also be evaluated on authenticated read-only QA pages. */
function lightSurfaces() {
 const ignored = 'img,video,canvas,iframe,.mrn-icon-grid__item:has(img),.mrn-icon-chooser-preview:has(img),.mrn-shared-icon-grid__item:has(img),.wp-color-result,.iris-picker';
 return [...document.querySelectorAll('[data-case], [data-case] *')].filter(n=>{
  if(n.closest(ignored) || !n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
  const r=n.getBoundingClientRect(),s=getComputedStyle(n),v=s.backgroundColor.match(/[\d.]+/g)?.map(Number);
  return r.width>=40 && r.height>=16 && v?.length>=3 && (v[3]??1)>=.85 && Math.min(...v.slice(0,3))>=205 && Math.max(...v.slice(0,3))-Math.min(...v.slice(0,3))<30;
 }).map(n=>({family:n.closest('[data-case]').dataset.case,selector:n.tagName.toLowerCase()+(n.classList.length?'.'+[...n.classList].join('.'):''),background:getComputedStyle(n).backgroundColor}));
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(),context=await browser.newContext(),page=await context.newPage(),errors=[],results=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))errors.push('HTTP '+r.status()+' '+r.url());});
 try {
  for(const width of [1440,768,390]){
   await page.setViewportSize({width,height:1000});await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForLoadState('networkidle');
   const values=await page.locator('form').evaluate(n=>JSON.stringify([...new FormData(n)]));
   for(const [mode,os] of [['light','light'],['dark','light'],['system','dark'],['system','light']]){
    await page.emulateMedia({colorScheme:os});await page.evaluate(v=>document.documentElement.dataset.mrnAppearance=v,mode);
    await page.waitForTimeout(350); // Let native color transitions settle.
    const dark=mode==='dark'||(mode==='system'&&os==='dark'),key=width+'-'+mode+'-'+os;
    const bright=dark?await page.evaluate(lightSurfaces):[];
    const accessibility=await new Axe({page}).include('[data-case]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    const result={key,bright,violations:accessibility.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))};
    results.push(result);
    await page.screenshot({path:path.join(out,key+'.png'),fullPage:true});
    assert.equal(await page.locator('form').evaluate(n=>JSON.stringify([...new FormData(n)])),values,'Appearance must not change content');
    // Native fixed-width gallery is a separate layout owner; audit its colors,
    // while the updated Flexbox component must still fit a narrow canvas.
    assert(await page.locator('.mrn-row-flex-panel').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'Flexbox overflow');
   }
  }
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  // Exercise hover/focus/selection states without replacing the owning scripts.
  await page.evaluate(()=>document.documentElement.dataset.mrnAppearance='dark');
  await page.waitForTimeout(350);
  for(const selector of ['.mrn-theme-hf-layout-grid-editor__cell','.mrn-fa-grid__item','.acf-rel-item:not(.disabled)','.acf-button-group label:not(.selected)','.acf-fc-popup a:not(.disabled)']){
   await page.locator(selector).first().hover();
   const bright=await page.evaluate(lightSurfaces);
   assert.deepEqual(bright,[],'Bright surface on hover '+selector+' '+JSON.stringify(bright));
  }
  for(const selector of ['.mrn-theme-hf-layout-grid-editor__cell','.mrn-fa-grid__item','.acf-icon-picker-list-icon','.mrn-acf-layout-picker__search']){
   await page.locator(selector).first().focus();
   assert(await page.locator(selector).first().evaluate(n=>{const s=getComputedStyle(n);return s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>0||s.boxShadow!=='none';}),'Missing focus '+selector);
  }
  // A synthetic regression proves that the brightness check actually fails.
  await page.locator('.mrn-row-flex-panel').evaluate(n=>n.style.background='#fff');
  assert((await page.evaluate(lightSurfaces)).some(n=>n.family==='flex'),'Scanner missed white panel');
  await page.locator('.mrn-row-flex-panel').evaluate(n=>n.style.removeProperty('background'));
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({results,errors},null,2));
  assert.deepEqual(errors,[]);
  const failed=results.filter(r=>r.bright.length||r.violations.length);
  assert.deepEqual(failed,[],'Surface/contrast failures; see results.json');
  console.log(JSON.stringify({status:'passed',cases:await page.locator('[data-case]').count(),modes:results.length,artifacts:out}));
 } finally {await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
