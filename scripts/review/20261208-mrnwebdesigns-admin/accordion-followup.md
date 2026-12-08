# ACF accordion appearance review — 2026-12-08

Admin UI CSS 3.3.10 corrects the native ACF accordion background in shared themed admin screens. ACF's `background: #fff` survived on rows without the workspace's alternate band class, leaving light text on white in Dark mode. Accordion containers, titles, carets, expanded content, hover and keyboard focus now use shared palette tokens. Existing alternate bands remain distinct.

This is a CSS-only behavior change plus version metadata; ACF retains expansion, field values and save behavior. No new JavaScript, endpoint, polling or content mutation.

Verification:
- Eight controlled Chromium checks using the installed ACF CSS passed: Light, Dark and both System preferences at 1440px and 390px. Collapsed, expanded, alternate bands, hover, keyboard focus and scoped axe A/AA checks passed with zero violations. Screenshots were inspected; private generated files remain outside source.
- Full component MRN QA passed in standard/site-only mode against `https://mrnwebdesigns.mrndev.io`; PHP, security sniffs, API surface, live REST and diff checks passed. Public CWV: LCP 2.504s advisory, CLS 0.00275, INP 16ms.
- PHPStan remains advisory due to the missing WP-CLI stub. Semgrep has no configuration. General browser/axe/page-speed rows are excluded by inherited component policy; focused component browser/axe checks above provide bounded appearance coverage. No full release/parity qualification is claimed.

The authenticated Codex browser remains at sign-in, so actual page-level editor verification is pending. Previously recorded public cookie-panel contrast, homepage latency and broader pilot release blockers remain open. The exact-host package and a fresh verified remote database backup are required before installing this review update.
