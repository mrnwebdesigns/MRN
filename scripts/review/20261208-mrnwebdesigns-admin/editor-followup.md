# Editor appearance and nested outline review — 2026-12-08

Target: `https://mrnwebdesigns.mrndev.io`. Admin UI CSS 3.3.9 and Editor Lockdown 1.0.45. This bounded development review does not qualify the full pilot for Fleet.

Changes:
- Classic and ACF TinyMCE toolbar, writing area, menus/dialogs, code view and status follow the current Light/Dark/System preference. Delayed/recreated editors use the native initialization lifecycle.
- ACF action controls use visible semantic colors, including ACF 6.8 SVG masks and keyboard focus.
- Page structure includes nested repeater rows, flexible layouts and labeled groups. Configured labels and entered names identify items; selecting one reveals and focuses its original fields. Parent names no longer borrow child headings.

Validation before deployment:
- Eight controlled browser cases using the target's actual TinyMCE 4.9.11 and ACF 6.8.10 styles passed across desktop/mobile and Light/Dark/System; editor add/remove/reinitialize, native edit/undo/serialization, unchanged authored HTML/colors/dirty state, menus/dialogs and scoped axe checks passed.
- Nested-outline fixture passed authored labels, row ownership, left/right columns, leaf groups, collapsed navigation, rename, sort, append/remove, conditional visibility, mobile, unchanged form values and scoped axe. The fixture uses the real navigator with ACF API stubs, not a live WordPress save.
- PHP screen/asset/hook eligibility regression passed. Seven isolated deployment transaction tests passed. PHP/JS syntax and diff checks passed.
- Full component MRN QA passed for both release units in standard/site-only mode with the explicit target. REST returned HTTP 200. Public-page CWV measured LCP 2.50–2.84s, CLS below 0.003 and INP 16ms; the slower run was advisory. These public measurements do not close the whole-editor CPU/save blockers.
- PHPStan remains advisory because the worktree lacks the WP-CLI stub file. Semgrep has no configured rules. Browser/axe/page-speed rows were skipped by inherited component policy; the focused browser/axe fixtures supply bounded UI coverage. Release/parity/license/Fleet rows were excluded from this component review.

No new endpoints, content writes, publishing handlers, polling or form-wide observer. ACF/WordPress remain owners of fields, serialization, nonces and capabilities. Native media and embedded SEOPress boundaries remain unchanged.

Authenticated team-site editor navigation and save/reload validation remain pending sign-in. Existing whole-editor CPU, residual save latency and Hub provisioning/restart blockers remain open. A fresh backup and exact-file deployment receipt must be recorded before calling this installed.

## Installed development review

Source `c08b988bc5807de2a4838457abe8c25733fbe688` is installed on the exact team-review host. All 12 installed hashes and all six served CSS/JS asset hashes match. A fresh labeled database-only S3 backup completed and was verified before activation; the private package retains rollback files. See [installed-editor-followup.json](installed-editor-followup.json).

Post-deploy public browser smoke and REST checks passed. Explicit broader MRN QA is **not green**: the public homepage cookie-consent customization panel has four contrast findings, and its response time exceeded the page-speed threshold (TTFB 3.007s). The new editor assets are absent from the public homepage. These out-of-scope site findings remain recorded; no frontend or consent settings were changed. Public CWV reported LCP 2.52s (advisory), CLS 0.00275 and INP 16ms.

Authenticated editor/save checks are still pending normal sign-in. Installation is available for bounded team review, not release/Fleet signoff.
