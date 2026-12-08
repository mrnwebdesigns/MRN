# Shared editor surface audit — 2026-12-08

Admin UI CSS 3.3.12 extends the existing theme adapters to the shared builder and ACF input controls. The Flexbox panel's fixed white background inherited the dark palette's pale text; the same source-level pattern existed in other control families.

The change pairs backgrounds, text, borders and interaction colors with the existing semantic tokens for Flexbox, Gallery Excerpt, relationship filters/lists, file/embed fields, gallery chrome, deferred rich text, choice controls, ACF icons, Header/Footer grid/order controls, legacy MRN icon pickers and native ACF row menus. Repeater tokens and the existing section picker remain covered. Imported images and explicit image-icon preview backings retain their pixels. Selectors require the existing approved themed-content scope; vendor applications and frontend output are unchanged. No production JavaScript, endpoint, save handler or field value changed.

Evidence:
- Read-only source inventory covered the base theme's builder admin styles, editor CSS, installed ACF input/global/Pro CSS and existing Admin UI adapters. The five theme stylesheet/admin source hashes used by the fixture matched the installed team review files.
- The same controlled audit against the prior shell found 27 bright UI surfaces across 11 of the 14 fixture families, plus 17 contrast findings at desktop Dark. It failed as expected.
- Candidate passed 14 families across 12 combinations: 1440/768/390px and Light/Dark/System-Dark/System-Light. No unintended bright surfaces or axe A/AA violations remained in those fixtures. Hover, focus and field-value preservation checks passed; an injected white panel was detected. Native color transitions settle before measurements.
- Desktop and phone Dark screenshots were inspected. The tracked read-only audit is `mu-plugins/mrn-admin-ui-css/tests/editor-surfaces.cjs`; usage and its asset requirements are in `ADMIN_UI_CONTRACT.md`. Generated screenshots/results remain private outside source.
- Full component MRN QA passed standard/site-only against `https://mrnwebdesigns.mrndev.io`: 9 PHP files linted; security sniffs, API surface, live REST HTTP 200 and diff checks passed. Public CWV: LCP 2424ms, CLS 0.00742, INP 16ms.
- PHPStan is advisory due to the existing missing WP-CLI stub; Semgrep has no configuration. Generic browser/axe/page-speed rows remain excluded by inherited component policy; the explicit browser/axe component audit supplies targeted UI proof. Release/parity/Fleet rows are outside this review.
- Authenticated site editor and native database save verification remain pending normal sign-in. This is a shared-control audit, not proof that every third-party plugin interior is themed. Prior CPU/save/Hub and separately recorded public consent/timing blockers remain open.

Only the three changed Admin UI runtime files are intended for the authorized team review deployment, after a fresh verified remote database backup. Main/Fleet promotion remains separate.
