/* TinyMCE owns content, undo, dirty state and save. Only document presentation changes. */
(function () {
 'use strict';
 if (!window.tinymce || !window.mrnEditorAppearance || !document.body.classList.contains('mrn-editor-appearance')) { return; }
 var editors = new Set();
 var tokens = ['scheme','surface','surface-subtle','ink','muted','accent','line','selected','selected-ink','focus'];
 function palette() {
  var style = getComputedStyle(document.documentElement), values = {};
  tokens.forEach(function (name) { values['--mrn-admin-' + name] = style.getPropertyValue('--mrn-admin-' + name).trim(); });
  return values;
 }
 function apply(editor, values) {
  var doc = editor.getDoc();
  if (!doc || !doc.documentElement) { return; }
  Object.keys(values).forEach(function (key) { doc.documentElement.style.setProperty(key, values[key]); });
 }
 function attach(editor) {
  var input = document.getElementById(editor.id);
  if (!input || !input.closest('#postdivrich, .acf-field-wysiwyg') || input.closest('.media-modal, #seopress_metabox_opener') || editors.has(editor)) { return; }
  editors.add(editor);
  var settings = editor.settings, css = settings.content_css || [];
  if (typeof css === 'string') { css = css.split(',').filter(Boolean); }
  else { css = css.slice(); }
  if (css.indexOf(mrnEditorAppearance.contentCss) === -1) { css.push(mrnEditorAppearance.contentCss); }
  settings.content_css = css;
  // TinyMCE inserts content_style while constructing the iframe, before its body
  // is painted. Resolve the same parent tokens for initial and delayed editors.
  var values = palette(), declarations = Object.keys(values).map(function (key) { return key + ':' + values[key]; }).join(';');
  settings.content_style = (settings.content_style || '').replace(/\/\* MRN editor palette \*\/[\s\S]*?\/\* end MRN editor palette \*\//g, '') +
   '\n/* MRN editor palette */:root{' + declarations + '}/* end MRN editor palette */';
  editor.on('init', function () { apply(editor, palette()); });
  editor.on('remove', function () { editors.delete(editor); });
  if (editor.initialized) { editor.dom.loadCSS(mrnEditorAppearance.contentCss); apply(editor, values); }
 }
 function update() { var values = palette(); editors.forEach(function (editor) { if (editor.initialized) { apply(editor, values); } }); }
 tinymce.on('AddEditor', function (event) { attach(event.editor); });
 tinymce.editors.forEach(attach);
 document.addEventListener('mrn:appearance-change', update);
 var system = window.matchMedia('(prefers-color-scheme: dark)');
 system.addEventListener('change', function () { if (document.documentElement.dataset.mrnAppearance === 'system') { update(); } });
})();
