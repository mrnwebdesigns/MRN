'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert/strict');
const req = require('module').createRequire(path.join(process.env.MRN_QA_ENGINE_ROOT, 'package.json'));
const {chromium} = req('@playwright/test'), AxeBuilder = req('@axe-core/playwright').default;
const vendor = process.env.MRN_WIDGET_VENDOR_ROOT, output = process.env.MRN_WIDGET_QA_OUTPUT;
const source = path.resolve(__dirname, '../..');
if (!vendor || !output) throw new Error('Set vendor fixture and QA output directories');
fs.mkdirSync(output, {recursive:true});
const read = f => fs.readFileSync(f, 'utf8');
const vendorCss = ['wp-admin/css/common.min.css','wp-admin/css/forms.min.css','wp-admin/css/dashboard.min.css','wp-admin/css/list-tables.min.css','wp-includes/css/buttons.min.css',
 'wp-content/plugins/wpforms/assets/css/dashboard-widget.min.css',
 'wp-content/plugins/wp-seopress/assets/css/seopress.min.css',
 'wp-content/plugins/wp-seopress-pro/assets/css/seopress-pro-dashboard.css'];
const fixture = `<!doctype html><html lang="en"><head><title>Dashboard widget theme fixture</title></head>
<body class="wp-admin index-php wp-core-ui mrn-appearance mrn-themed-content mrn-modern-admin mrn-admin-dashboard">
<div id="wpbody-content"><main><h1>Dashboard</h1><div id="dashboard-widgets">
<section id="seopress_ga_dashboard_widget" class="postbox"><div class="postbox-header"><h2>Google Analytics</h2></div><div class="inside">
<div class="seopress-tools-card"><p>You need to login to Google Analytics.</p><p>Enable these APIs in Google Cloud Console:</p><ul><li><strong>Google Analytics API</strong></li><li><strong>Google Analytics Data API</strong></li></ul>
<a href="#authenticate" class="button">Authenticate</a><span class="seopress-bg-icon" aria-hidden="true"></span></div></div></section>
<section id="fluentsmtp_reports_widget" class="postbox"><div class="postbox-header"><h2>Fluent SMTP</h2></div><div class="inside"><div id="fsmtp_dashboard_widget_html" class="fsmtp_dash_wrapper">
<table class="fsmtp_dash_table wp-list-table widefat fixed striped"><thead><tr><th scope="col">Period</th><th scope="col">Sent</th><th scope="col">Failed</th></tr></thead><tbody><tr><td>Today</td><td>0</td><td>0</td></tr><tr><td>Last 7 Days</td><td>0</td><td>0</td></tr><tr><td>All Time</td><td>41</td><td class="fstmp_failed">2</td></tr></tbody></table><p><a href="#logs">View All</a></p></div></div></section>
<section id="wpforms_reports_widget_pro" class="postbox"><div class="postbox-header"><h2>WPForms</h2></div><div class="inside">
<div class="wpforms-dash-widget wpforms-pro"><div class="wpforms-dash-widget-content"><div class="wpforms-dash-widget-chart-block-container"><div class="wpforms-dash-widget-block wpforms-dash-widget-chart-block"><canvas id="wpforms-dash-widget-chart" width="400" height="240" role="img" aria-label="Form entries this week"></canvas></div></div>
<div class="wpforms-dash-widget-block wpforms-dash-widget-block-title"><h3>Total Entries: 4</h3><div class="wpforms-dash-widget-settings"><label class="screen-reader-text" for="wpforms-dash-widget-timespan">Period</label><select id="wpforms-dash-widget-timespan"><option>Last 7 days</option></select><div class="wpforms-dash-widget-settings-container"><button id="wpforms-dash-widget-settings-button" class="wpforms-dash-widget-settings-button">⚙</button><div class="wpforms-dash-widget-settings-menu"><div class="wpforms-dash-widget-settings-menu-wrap"><h4>Graph style</h4><label><input type="radio" name="graph" checked>Line</label></div><button class="button">Save changes</button></div></div></div></div>
<div class="wpforms-dash-widget-block wpforms-dash-widget-forms-list-block"><table><tbody><tr><td><a href="#form">Request a Demo</a></td><td><a href="#entries">4</a></td></tr><tr><td><a href="#contact">Contact Us</a></td><td>0</td></tr></tbody></table><button class="wpforms-dash-widget-forms-more">Show More</button></div></div><div class="wpforms-links"><a href="#docs" class="wpforms-link">Docs</a><a href="#support" class="wpforms-link">Support</a></div></div></div></section>
<section id="unreviewed-widget" class="postbox"><h2>Unadapted application</h2><div class="inside"><p>Native palette stays isolated.</p></div></section>
</div><canvas id="unrelated-chart" width="200" height="80" hidden></canvas></main></div></body></html>`;
(async()=>{
 const browser=await chromium.launch();
 const results=[];
 try {
  for (const [preference,system] of [['light','light'],['dark','light'],['system','dark'],['system','light']]) {
   for (const width of [1440,390]) {
    const context=await browser.newContext({viewport:{width,height:1100},colorScheme:system});
    const page=await context.newPage(), errors=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>requests.push(r.url()));
    await page.setContent(fixture);
    await page.evaluate(p=>document.documentElement.dataset.mrnAppearance=p,preference);
    for(const f of vendorCss) await page.addStyleTag({content:read(path.join(vendor,f))});
    for(const f of ['mrn-admin-tokens.css','mrn-admin-shell.css','dashboard-widgets.css']) await page.addStyleTag({content:read(path.join(source,f))});
    await page.addStyleTag({content:'body{margin:0;padding:16px}#wpbody-content{float:none}#dashboard-widgets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:20px}#dashboard-widgets .postbox{min-width:0}#dashboard-widgets .inside{margin:0;padding:12px}#wpforms_reports_widget_pro .inside{padding:0}h2{padding:12px}.wpforms-dash-widget-chart-block{height:240px!important}'});
    await page.addScriptTag({path:path.join(vendor,'wp-content/plugins/wpforms/assets/lib/chart.min.js')});
    await page.evaluate(()=>{window.mrnEntriesAppearance={chartSettings:'Chart settings'};});
    await page.addScriptTag({path:path.join(source,'wpforms-entries.js')});
    // The vendor may initialize its chart after an asynchronous adapter load.
    await page.evaluate(()=>{
     window.chart=new Chart(document.getElementById('wpforms-dash-widget-chart'),{type:'line',data:{labels:['Mon','Tue','Wed'],datasets:[{label:'Entries',data:[0,4,0],borderColor:'#e27730',pointBackgroundColor:'#fff'}]},options:{animation:false,responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{ticks:{color:'#666'},grid:{color:'#ddd'}},y:{ticks:{color:'#666'},grid:{color:'#ddd'}}}}});
     window.otherChart=new Chart(document.getElementById('unrelated-chart'),{type:'line',data:{labels:['a'],datasets:[{data:[1]}]},options:{animation:false,responsive:false,scales:{x:{ticks:{color:'#666'}}}}});
     window.originalData=JSON.stringify(chart.data);
    });
    const dark=preference==='dark'||preference==='system'&&system==='dark';
    const state=await page.evaluate(()=>{
     const css=s=>{const c=getComputedStyle(document.querySelector(s));return {bg:c.backgroundColor,ink:c.color,scheme:c.colorScheme}};
     return {inside:css('#fluentsmtp_reports_widget .inside'),table:css('.fsmtp_dash_table td'),chartBlock:css('.wpforms-dash-widget-chart-block'),title:css('.wpforms-dash-widget-block-title'),ga:css('.seopress-tools-card'),unknown:css('#unreviewed-widget .inside'),ticks:chart.options.scales.x.ticks.color,other:otherChart.options.scales.x.ticks.color,overflow:document.documentElement.scrollWidth>innerWidth};
    });
    for(const key of ['inside','chartBlock','ga']) assert.equal(state[key].bg,dark?'rgb(27, 40, 57)':'rgb(255, 255, 255)',key);
    assert.equal(state.table.bg,dark?'rgb(34, 50, 71)':'rgb(246, 248, 251)');
    assert.equal(state.unknown.bg,'rgb(255, 255, 255)');
    assert.equal(state.ticks,dark?'#acbed2':'#526477');
    assert.equal(state.other,'#666');
    assert.equal(state.overflow,false);
    assert.equal(await page.locator('#wpforms-dash-widget-settings-button').getAttribute('aria-label'),'Chart settings');
    // Theme switches recolor an existing chart, but preserve its data and identity.
    await page.evaluate(()=>{document.documentElement.dataset.mrnAppearance='dark';});
    await page.waitForFunction(()=>chart.options.scales.x.ticks.color==='#acbed2');
    await page.evaluate(()=>{document.documentElement.dataset.mrnAppearance='light';});
    await page.waitForFunction(()=>chart.options.scales.x.ticks.color==='#526477');
    assert(await page.evaluate(()=>JSON.stringify(chart.data)===originalData&&Chart.getChart('wpforms-dash-widget-chart')===chart));
    await page.evaluate(p=>{document.documentElement.dataset.mrnAppearance=p;document.querySelector('.wpforms-dash-widget-settings-menu').style.display='block';},preference);
    await page.waitForFunction(expected=>chart.options.scales.x.ticks.color===expected,dark?'#acbed2':'#526477');
    const axe=await new AxeBuilder({page}).include('#fluentsmtp_reports_widget').include('#wpforms_reports_widget_pro').include('#seopress_ga_dashboard_widget').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    assert.deepEqual(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);
    await page.locator('#wpforms-dash-widget-settings-button').focus();
    assert.equal(await page.locator('#wpforms-dash-widget-settings-button').evaluate(e=>getComputedStyle(e).outlineStyle),'solid');
    // Styles apply to the next Fluent SMTP AJAX response without an observer.
    await page.evaluate(()=>{document.querySelector('.fsmtp_dash_table tbody').innerHTML='<tr><td>Today</td><td>7</td><td>0</td></tr>';});
    assert.equal(await page.locator('.fsmtp_dash_table td').first().evaluate(e=>getComputedStyle(e).backgroundColor),dark?'rgb(34, 50, 71)':'rgb(246, 248, 251)');
    await page.screenshot({path:path.join(output,preference+'-'+system+'-'+width+'.png'),fullPage:true});
    assert.deepEqual(errors,[]);
    results.push({preference,system,width,axeViolations:0,chartDataPreserved:true,errors});
    await context.close();
   }
  }
  // Existing Entries integration still receives the same shared chart treatment.
  const p=await browser.newPage();
  await p.setContent('<html data-mrn-appearance="dark"><body class="mrn-admin-wpforms-entries"><canvas id="wpforms-entries-overview-canvas"></canvas></body></html>');
  await p.addStyleTag({content:read(path.join(source,'mrn-admin-tokens.css'))});
  await p.addScriptTag({path:path.join(vendor,'wp-content/plugins/wpforms/assets/lib/chart.min.js')});
  await p.evaluate(()=>{window.chart=new Chart(document.querySelector('canvas'),{type:'bar',data:{labels:['One'],datasets:[{data:[1]}]},options:{animation:false}});});
  await p.addScriptTag({path:path.join(source,'wpforms-entries.js')});
  assert.equal(await p.evaluate(()=>chart.options.scales.x.ticks.color),'#acbed2');
  await p.close();
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({results,entriesRegression:'passed'},null,2));
  console.log(JSON.stringify({dashboardCases:results.length,entriesRegression:'passed',axeViolations:0}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
