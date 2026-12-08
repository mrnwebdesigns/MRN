# MRN Admin UI Contract

Contract version: `1.1.0`

MRN admin interfaces use WordPress core markup, language, classes, and interaction patterns first. The MRN theme layer may improve spacing, radii, grouping, and brand-neutral polish, but it must not create a second component vocabulary.

## Core rules

1. Use semantic HTML and WordPress-native classes before adding an MRN class.
2. An interface must remain usable if MRN Admin UI CSS and the MRN stack are absent.
3. Use text labels for actions except the standardized, repeated card-removal control defined below.
4. Use one primary action per region. Secondary actions use `.button`; tertiary actions use `.button-link`.
5. Use WordPress notices, tabs, list tables, row actions, form tables, and screen-reader utilities instead of custom equivalents.

## Standard actions

| Intent | Label | WordPress primitive | Placement |
| --- | --- | --- | --- |
| Create the main record | `Add …` | `.button.button-primary` or `.page-title-action` | Page heading/action group |
| Save the current record | `Save …` or `Update` | `.button.button-primary` | Form or sticky action bar |
| Edit an existing record | `Edit` | Plain link | `.row-actions` |
| Recoverable record deletion | `Move to Trash` | `.button-link-delete` | `.row-actions` |
| Restore a trashed record | `Restore` | Plain link | Trash `.row-actions` |
| Irreversible record deletion | `Delete permanently` | `.button-link-delete` or WordPress delete control | Trash only, with confirmation |
| Remove a card or unsaved nested item | Trash Dashicon with accessible name `Remove {item}` | `.button-link-delete.mrn-admin-card-remove` | Card header or adjacent to the nested item |
| Cancel or navigate | `Cancel`, `Back`, or destination name | Plain link or `.button` | Adjacent to the primary action |

Do not label a recoverable trash operation `Delete`. Whole-record trash actions use the visible text `Move to Trash`; repeated card-removal actions use the standardized trash icon.

## Lists and records

- Use `table.widefat`/WordPress list-table structure for record collections.
- Put `Edit`, `Move to Trash`, `Restore`, and `Delete permanently` in `.row-actions` beneath the record title.
- Do not add a standalone red delete button column when row actions are available.
- POST every state-changing action with an explicit capability check and nonce.
- Trash is preferred over permanent deletion when WordPress supports it.

### Shared native content-list header

Native Posts, Pages and content CPT lists reuse the Careers layout: the shared
sticky heading and original Add action, status views, search, and the bulk/filter/count toolbar.
Keep WordPress's `.wrap > h1`, `.page-title-action`, `.subsubsub`, `.search-box`
and `.tablenav` markup and native forms. `mrn-modern-admin.css` supplies the shared
Light/Dark presentation; do not rebuild or move the header with JavaScript.

`mrn_admin_ui_modern_screen()` resolves eligible lists once per request from
existing editor-shell types, public types with an admin UI, and the existing MRN
admin-data registry. Only registered `show_ui` types qualify. Application types
(ACF, SEOPress, WPForms, WooCommerce and Tutor) remain excluded even if selected
as data. Custom application workspaces and redirected screens keep their owners;
this classification applies only to native `edit` list screens. Taxonomy and
editor eligibility are unchanged. The existing emergency switch restores native
presentation. No additional consumer setting or registration contract is needed.

### Universal page heading and plugin adapters

The appearance pilot renders the static `.mrn-sticky-save-bar` variant in
`in_admin_header` on ordinary admin pages, using WordPress's registered page
title. It shares the existing settings toolbar classes and palette. It adds no
spacer, form observer, cloned action or JavaScript header initializer. Native
page H1 labels remain accessible but are visually suppressed when the bar exists;
actions embedded in the heading remain usable in their original form/context.

Existing MRN settings save bars retain ownership. Their page slugs are declared
in `mrn_admin_page_header_mode()` and can be extended through
`mrn_admin_page_header_owned`. Classic content editors, the Site Editor and the
fullscreen WPForms builder retain their existing editing headers. Media's title,
Site menu and folder-panel offsets account for the same shared header height.

Plugin interiors require exact screen adapters. WPForms Entries is qualified by
both its page slug and screen ID; its overview, tables, panels and controls use
the shared palette and pagination. Its supported branding-header filter removes
the duplicate logo header. WPForms still owns requests, permissions, entry data,
actions, date filters and chart datasets. The chart adapter only colors its axes
and grid, updates on appearance/OS changes, and names its settings button. It
loads only when that screen enqueues the vendor chart library. No polling or
global application restyling is introduced.

### Reusable row-actions component

**Actions** is the shared row-action disclosure for supported MRN administration
tables, owned by `mrn-admin-ui-css`. It is not a Pages-specific control. Reuse the
existing native `row_actions` class mapping; do not introduce a second renderer,
copy its JavaScript/CSS into a consuming plugin, or add a new preference.

- Render a native `.wp-list-table` with its own `tbody`, record title and original
  `.row-actions` container inside the row. A `WP_List_Table` consumer should
  continue using its native `row_actions( $actions )` output. Keep capability checks,
  action URLs/nonces, confirmation and save handlers with the action's owner.
- On an eligible screen, `modern-admin.js` and shared `row-actions.css` enhance that
  markup automatically. Original actions stay in their original row and form.
  Native AJAX row replacement is enhanced once without a consumer callback.
- Eligible Posts, Pages and CPT lists render a working native Actions disclosure
  through the existing post/page row-action filters. Its initial geometry matches
  the enhanced control, avoiding an inline-links-to-button change during loading.
  The shared enhancer adopts the original nodes and preserves an already-open menu
  and its focus. Existing owner disclosures are left alone.
- Use the existing native destructive wrappers (`trash`, `delete`,
  `delete_permanent`, `delete_permanently`) where applicable. The shared component
  places these actions last, behind a divider, with the semantic danger color.
- The record title supplies the accessible `Actions for {record}` name. Keep
  the native `.row-title`, `.plugin-title strong`, `.username strong` or
  `.column-name strong`/Media `.column-title strong` title markup. Do not render the generated toggle/popover
  classes yourself; they are implementation details, not consumer markup.
- Light/Dark styling, viewport placement over clipped tables, keyboard opening,
  Escape/focus return and Quick Edit replacement behavior have one owner here.
  Do not add per-screen positioning, a document-body portal, or a polling loop.
- Without the enabled appearance pilot, original native actions remain unchanged.
  Without JavaScript or native Popover support, Posts/Pages/CPT and Media retain
  working native disclosures; other eligible tables retain their original inline
  actions. Consumers must not hide them themselves.

Eligibility is bounded by `mrn_admin_ui_modern_screen()` plus the exact Media
Library **list** screen while appearance is enabled. The Media integration adopts
only MRN Media Tools’ known `mrn_media_actions` disclosure, preserving its original
action nodes, handlers, nonces and row/form ancestry. Media Tools still owns its
actions and native fallback. Grid, Add Media, Dashboard widget tables, other
custom disclosures and vendor applications are not enhanced. Media loads only
the shared component styles, not the broader modern-admin stylesheet.

Native content lists follow the registry-based eligibility above. Other new MRN
screens must first be qualified and added to the existing screen allowlist; do
not broaden it through prefix matching or force the component onto vendor
applications.

Reuse acceptance checks: native links/nonces and form ancestry, Quick Edit where
present, keyboard/focus, Light/Dark hover and destructive states, narrow viewports,
wide/clipped tables and native fallback. See the
[verified review implementation](https://github.com/mrnwebdesigns/MRN/blob/archive/admin-editor-pilot-20261208/docs/admin-editor-pilot/appearance/review/row-actions-20261104/REVIEW.md).
The [first-paint qualification](https://github.com/mrnwebdesigns/MRN/blob/archive/admin-editor-pilot-20261208/docs/admin-editor-pilot/appearance/review/actions-first-paint-20261104/REVIEW.md)
also covers delayed initialization, early interaction and native fallbacks.
This documents the existing native-markup contract; it adds no runtime dependency
or contract-version requirement. The candidate remains review-only until the
separate Stack release gates are satisfied.

### Reusable pagination component

Use WordPress's native `.tablenav-pages` output for pagination on supported
MRN lists and the Media Library list. The shared appearance shell owns its
alignment and Light/Dark states; do not copy the styles into consumers or
replace the controls with a JavaScript renderer.

- Keep `.displaying-num`, `.pagination-links`, `.paging-input`, `.current-page`,
  native accessible labels and disabled `.tablenav-pages-navspan` elements.
  WordPress owns URLs, query/filter preservation, page bounds and form submission.
- Count, arrows, page input and total share one horizontal centerline. Controls
  are 36px tall on desktop and 44px on narrow screens. The toolbar keeps its
  native placement; the group centers on narrow screens and wraps as needed.
- Top and bottom pagination use the same rules, including the read-only bottom
  page count. Preserve core `.one-page`/`.no-pages` behavior and hidden controls.
- Media's unboxed count text follows its native light canvas; controls keep their
  own theme surfaces. Do not apply dark text tokens over a vendor-owned canvas.
- Styling is available at first paint with no extra request, script or observer.
  Only the existing audited list-screen scope and native Media screen opt in;
  vendor-owned tables are not a reason to broaden this selector.

## Icons

Native list drag indicators sit left of the selection checkbox on the same
horizontal centerline. The shared shell reserves this gutter before initialization
when Post Types Order is enqueued on a supported list, or HappyFiles is enqueued
on Media. Their original handles, glyphs and drag/save behavior remain authoritative.
Header/footer checkboxes align with the row checkboxes; do not add per-list copies.

- Visible text is the default for actions.
- A Dashicon may precede visible text with `.mrn-admin-action-with-icon`; mark the icon `aria-hidden="true"`.
- Icon-only controls are reserved for spatially constrained, repeated utilities such as reorder arrows. They require an accessible name and consistent icon usage.
- Card and nested-item removal uses the WordPress `dashicons-trash` icon in `.button-link-delete.mrn-admin-card-remove`. The button must have a specific `aria-label` and matching `title`; the icon is `aria-hidden="true"`.
- Record-level `Move to Trash` and `Delete permanently` actions remain visible text.

## Navigation and feedback

- Use `.nav-tab-wrapper`, `.nav-tab`, and `.nav-tab-active` for page-level fallback navigation.
- `mrn-admin-shell.css` owns the shared tab presentation on approved MRN screens:
  ACF field tabs, native `.nav-tab` navigation, `.mrn-settings-tabs`,
  `.mrn-workspace-modes`, and Classic Editor Visual/Text controls. All use 44px
  minimum targets, 14px labels, semantic theme colors, a single active underline,
  a neutral hover surface and an inset keyboard focus ring. Do not add per-screen
  pill backgrounds, competing borders, typography or control padding overrides.
- Keep each tab family's native markup and behavior. Navigation links stay links;
  ACF owns conditional visibility and field order; Classic Editor owns mode
  switching. Vertical ACF tabs retain their layout. Save buttons are actions, not
  tabs. Application-owned interfaces remain outside this component's scope.
- The Universal Sticky Bar may enhance navigation and primary actions when available, but the native controls remain the standalone contract.
- Use `.notice.notice-success.is-dismissible`, `.notice.notice-error`, `.notice-warning`, or `.notice-info` for feedback.
- Keep the action label stable between the control, confirmation, and resulting notice.

## Theme layer

`mrn-admin-foundations.css` may style elements inside `[data-mrn-admin-ui-contract]` using additive layout helpers:

- `.mrn-admin-action-group`
- `.mrn-admin-inline-action`
- `.mrn-admin-action-with-icon`
- `.mrn-admin-card-remove`

These helpers only arrange WordPress-native components. They do not redefine core button, destructive-action, notice, row-action, or tab semantics.

## PHP feature detection

```php
if ( function_exists( 'mrn_admin_ui_contract_version' ) ) {
	$version = mrn_admin_ui_contract_version();
}

$contract = function_exists( 'mrn_admin_ui_contract_get' )
	? mrn_admin_ui_contract_get()
	: array();
```

Plugins must not require these functions to render or operate.


### Stable startup on settings screens

The themed shared settings bar uses in-flow sticky positioning, with no measured
spacer contributing layout height. Keep original form/save ownership. Config
Helper's existing nested wrapper retains its content gutters through scoped CSS.
Known forms do not enqueue list Actions assets; unknown MRN table consumers do.
ACF settings panels may wait for the native `ready` action, retaining measurement
geometry and an eight-second fail-open path. Do not manually trigger ACF lifecycle
actions, hide the whole admin, or add a second initialization system. No-JavaScript
content remains visible. Render supplemental help with its native description
before paint whenever a server-side render hook is available.

### Editor surface audit

MRN-owned builder panels and supported ACF input controls use the existing
`--mrn-admin-surface`, `--mrn-admin-surface-subtle`, `--mrn-admin-ink` and
`--mrn-admin-muted` tokens as paired backgrounds/foregrounds. The shared shell
owns the adapters; consumers do not need separate Light/Dark settings. Add new
controls to this contract and the audit fixture when introducing them.

The repeatable read-only `tests/editor-surfaces.cjs` audit loads the actual
WordPress, ACF and base-theme styles, scans painted control surfaces for unintended
near-white backgrounds in Dark/System-Dark, and runs axe A/AA contrast/control
checks in Light/Dark/System at desktop, tablet and phone widths. It also exercises
hover/focus, checks appearance changes preserve form data, and proves its bright
surface detector with an injected regression. It makes no WordPress requests or
content writes. Images, color swatches and third-party preview documents keep
their actual pixels; intentional icon-image preview backings are explicit.

Run with QA Engine's installed browser/axe dependencies and a read-only asset
snapshot from the target site, without copying vendor code into this repository:

```sh
MRN_QA_ENGINE_ROOT=/path/to/MRN-qa-engine \
MRN_QA_VENDOR_ROOT=/private/target-assets \
MRN_QA_CORE_ROOT=/private/core-assets \
MRN_QA_ARTIFACT_DIR=/private/surface-audit \
node mu-plugins/mrn-admin-ui-css/tests/editor-surfaces.cjs
```

Asset roots preserve WordPress-relative paths: the vendor root supplies
`wp-content/plugins/advanced-custom-fields-pro/assets/` and
`wp-includes/css/dashicons.min.css` plus its fonts; the core root supplies
`wp-admin/css/common.min.css`, `forms.min.css` and
`wp-includes/css/buttons.min.css`. Theme styles are read from the task checkout;
verify their hashes match the target versions before using this as installed-asset
evidence. Screenshots and JSON findings go outside source. This fixture covers
shared control families, not every plugin admin page or a database save workflow.
