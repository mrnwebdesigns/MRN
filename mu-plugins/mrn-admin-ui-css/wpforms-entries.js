/* Shared WPForms chart appearance for Entries and Dashboard. No polling, data
   requests or widget rebuilds; the vendor retains its datasets and lifecycle. */
(function () {
 'use strict';
 var dashboard = document.body.classList.contains('mrn-admin-dashboard');
 var entries = document.body.classList.contains('mrn-admin-wpforms-entries');
 if (!window.Chart || !Chart.register || !Chart.getChart || (!dashboard && !entries)) { return; }
 var id = dashboard ? 'wpforms-dash-widget-chart' : 'wpforms-entries-overview-canvas';
 var settings = document.getElementById('wpforms-dash-widget-settings-button');
 if (settings && !settings.hasAttribute('aria-label') && window.mrnEntriesAppearance) {
  settings.setAttribute('aria-label', window.mrnEntriesAppearance.chartSettings);
 }
 Chart.register({
  id: 'mrn-entries-appearance',
  beforeUpdate: function (chart) {
   if (chart.canvas.id !== id) { return; }
   var style = getComputedStyle(document.documentElement);
   var ink = style.getPropertyValue('--mrn-admin-muted').trim();
   var line = style.getPropertyValue('--mrn-admin-line').trim();
   Object.keys(chart.options.scales || {}).forEach(function (key) {
    var scale = chart.options.scales[key];
    if (scale.ticks) { scale.ticks.color = ink; }
    if (scale.grid) { scale.grid.color = line; }
    if (scale.border) { scale.border.color = line; }
   });
  }
 });
 function update() { var chart = Chart.getChart(id); if (chart) { chart.update('none'); } }
 new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mrn-appearance'] });
 window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', update);
 // Also cover a vendor instance initialized before this footer script.
 update();
})();
