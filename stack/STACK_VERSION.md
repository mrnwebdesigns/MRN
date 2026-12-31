# Stack Version

## Candidate Release
- Stack release: `2026.12.31-fleet-auto-b9c391be6fa1`
- Release date: `2026-12-31`
- Status: `source snapshot; qualification/publication evidence establishes Fleet readiness; site rollout separate`

## Included MRN-Owned Components

| Component | Version |
| --- | --- |
| `mrn-acf-focal-point` | `1.1.2` |
| `mrn-active-style-guide` | `0.2.5` |
| `mrn-active-style-guide-loader` | `0.2.5` |
| `mrn-admin-data-post-types` | `0.3.0` |
| `mrn-admin-data-post-types-loader` | `0.3.0` |
| `mrn-admin-ui-css` | `3.3.14` |
| `mrn-announcements` | `1.8.2` |
| `mrn-base-stack` | `1.8.2` |
| `mrn-base-stack-child` | `1.1.0` |
| `mrn-comment-management` | `1.3.0` |
| `mrn-config-helper` | `0.1.75` |
| `mrn-dashboard-support` | `1.3.3` |
| `mrn-disable-comments` | `1.2.5` |
| `mrn-editor-lockdown` | `1.0.50` |
| `mrn-editor-lockdown-loader` | `1.0.48` |
| `mrn-environment-runtime` | `0.6.1` |
| `mrn-environment-runtime-loader` | `0.6.1` |
| `mrn-fontawesome-profile-manager` | `0.5.1` |
| `mrn-form-success` | `0.1.2` |
| `mrn-google-fonts` | `1.0.7` |
| `mrn-hierarchical-menu-taxonomies` | `0.1.1` |
| `mrn-layout-import-export` | `0.1.3` |
| `mrn-loader` | `1.6.2` |
| `mrn-mainwp-child-maintenance` | `0.1.0` |
| `mrn-mainwp-child-maintenance-loader` | `0.1.0` |
| `mrn-media-bulk-tools` | `0.13.2` |
| `mrn-mega-menu` | `0.17.3` |
| `mrn-public-security-hardening` | `0.4.4` |
| `mrn-public-security-hardening-loader` | `0.4.4` |
| `mrn-recaptcha-enterprise-manager` | `0.2.5` |
| `mrn-reusable-block-library` | `0.2.3` |
| `mrn-schema-bridge` | `0.7.2` |
| `mrn-schema-bridge-loader` | `0.7.0` |
| `mrn-shared-assets` | `0.2.2` |
| `mrn-shared-assets-loader` | `0.2.2` |
| `mrn-shared-runtime` | `1.0.0` |
| `mrn-site-colors` | `0.1.40` |
| `mrn-site-colors-loader` | `0.1.39` |
| `mrn-stack-deployment-agent` | `0.3.10` |
| `mrn-template-inspector` | `0.2.7` |
| `mrn-tokens` | `0.1.4` |
| `mrn-universal-sticky-bar` | `1.3.0` |
| `mrn-updraft-backup-policy-loader` | `0.6.1` |
| `mrn-updraft-local-retention` | `0.8.18` |

## Stack Manifests
- Plugins manifest: [`manifests/plugins.txt`](/Users/khofmeyer/Development/MRN/stack/manifests/plugins.txt)
- Theme manifest: [`manifests/themes.txt`](/Users/khofmeyer/Development/MRN/stack/manifests/themes.txt)
- License manifest: [`manifests/licenses.txt`](/Users/khofmeyer/Development/MRN/stack/manifests/licenses.txt)
- Importer manifest: [`manifests/importers.txt`](/Users/khofmeyer/Development/MRN/stack/manifests/importers.txt)

## Candidate scope
- October 8 adds the mobile drawer palette cascade fix and complete strict
  PHPStan symbol discovery. New parent 1.5.8 preserves the October 7 changes.
  Trilliant is deferred by owner instruction; its existing report remains visible.
  This promotion qualifies and publishes the release inputs. Existing-site
  updates, production canary acceptance and optional CAPTCHA cutover stay separate.
- October 7 gap successor includes the qualified keyed After Content request guard,
  accepted parent-only Dev adapter and CAPTCHA preparation/recovery dependencies.
  Parent 1.5.7 retains ACF performance and Text Swipe. Deployment Agent 0.3.2 is
  checksum-bound across platform/Fleet prerequisites and the new
  `2026.10.07-stack-gap-bootstrap-r1` inputs. CAPTCHA 0.1.4 remains the default;
  0.2.2 is accepted source with exact Gloves pilot evidence, not a generic rollout.
  Publication and remote adoption require separate authorization. Whole-site
  accessibility, child source and timing findings remain release blockers.
- October 7 ACF performance promotion includes PR #219: deferred unused editor
  layouts, the 404 editor adapter, conservative empty-public-builder shortcuts,
  and five-row Stack repeater limits enforced in native editing and ACF writes.
  Tighter existing limits and historical oversized values are preserved. Parent
  1.5.6 retains the complete Text Swipe baseline. Platform local is the named
  qualification target; existing client sites remain separately deployed.
  See `docs/releases/2026.10.07-acf-builder-editor.md`.
- October 7 reconciles the forward Text Swipe + Edge Fade implementation and
  shared choice-registry renderer with the current merged Stack baseline. Parent
  1.5.5 retains the October 1 Events links, ACF validator defaults and all current
  parent contracts. Version 1.5.4 remains the separate, unqualified After Content
  draft; that performance change is not included in 1.5.5.
- The checksum-bound local Stack updater is now part of shared deployment
  tooling. The plugin input bundle remains `2026.10.05-stack-bootstrap-r1`.
  Qualification targets Trilliant local only. Existing site QA findings and
  remote rollout remain separate gates; this candidate is not fleet-current.
  See `docs/releases/2026.10.07-stack-fleet-reconciliation.md`.
- The isolated pilot exposed a protected-settings import failure. Revision 2
  passes JSON through operator-opened standard input to the site-owned WP-CLI
  process without changing server-secret permissions or leaking values into
  command arguments. Component and package versions remain unchanged.

- October 6 adds automatic Dev deployment enrollment after successful new-site
  bootstrap: private repository, isolated per-site SSH identity, thin shared
  workflows, exact-source QA, backup, rollback qualification and ordinary-push
  verification. Live/Both remain disabled; existing sites are not enrolled.
  Parent, child, plugin and MU versions are unchanged. The checksum-locked
  plugin input bundle remains `2026.10.05-stack-bootstrap-r1`.

- October 5 bootstrap finalization reconciles all 33 standard plugin inputs,
  pins community plugin versions, refreshes catalog documentation, and seals
  the owner-test bundle. Deployment transport upgrades, CAPTCHA 0.2.0 and
  operations-service hosting are separate workstreams.

- October 5 recovery revision adds Deployment Agent 0.2.6: complete before-state
  snapshots, a shared writer lock, persisted interruption recovery and guarded
  resumable rollback. It preserves the retirement candidate and does not add
  whole-cohort atomic activation or authorize site changes.
- October 4 reconciles native SEOPress 10.3, Post SMTP, retired duplicate editors,
  metadata-preserving migration and development SEO controls. The prior verified
  release remains `2026.10.02-ame-menu-visibility` on its recorded target.
  The candidate does not authorize a site migration. See
  `docs/STACK-SIMPLIFICATION-2026-10.md` and the October 4 release evidence.

## Historical release notes

The entries below describe their dated releases and original target authorizations;
they do not establish deployment or qualification of the October 4 candidate.

- Public Security Hardening `0.4.3` respects Admin Menu Editor's finalized
  visibility, permissions, labels and placement. It no longer restores a
  hidden Advanced/Public Security menu after AME has applied role rules.
  The existing native fallback remains available without AME. Gloves is the
  only authorized target, with its active child theme preserved. See
  `docs/releases/2026.10.02-ame-menu-visibility.md`.
- Parent theme `1.5.2` supplies ACF's normal blank validator defaults to
  late-injected nested text and number fields without replacing explicit
  limits, including zero. The release adds a read-only runtime regression for
  the actual Gloves Hero and Grid field contracts. The exact parent was
  deployed and verified on Gloves Dev and production after separate remote
  database backups. The authorized Gloves rollout is parent-theme-only;
  unrelated plugins, MU components, content and the active child theme are
  excluded. The sites' full-Stack locks were not advanced, so Fleet correctly
  continues to report this bounded parent overlay until a later full release
  reconciles it. See
  `docs/releases/2026.10.01-acf-field-defaults.md`.
- Parent theme `1.5.1` restores saved Event Image Links in Content Only
  Reference Content rows, retaining per-row on/off and new-tab preferences.
  This cumulative candidate also seals the previously merged Config Helper
  `0.1.68` provider release and the existing Updraft `0.6.0` baseline.
  Optional plugins remain separate; no child theme is included. See
  `docs/releases/2026.10.01-event-content-links.md`.
- Config Helper `0.1.66` separates inexpensive settings reads from builder layout
  normalization. Content-type visibility no longer discovers builder layouts;
  actual builder/settings consumers preserve their defaults, migrations and saved
  values. This is the only component change from the preceding candidate. See
  `docs/releases/2026.09.25-config-helper-startup-fleet.md`.
- Parent theme `1.5.0` adds category constraints alongside existing tag filters,
  renders registered MRN tokens in heading fields, and explains Content Only
  sources and per-row item links. Config Helper `0.1.65` adds matching accessible
  guidance. The guarded one-site Fleet plugin command is included in this
  release's operator tooling. See `docs/releases/2026.09.25-content-filters-fleet.md`.
- SendGrid Provisioning `0.1.0` remains supported as a catalog-only optional
  integration, but is no longer a platform requirement or bootstrap/Fleet
  payload component. Bootstrap no longer reads or delivers its management key
  or provisions SendGrid unless explicitly opted in. Existing installations
  remain untouched, and absent sites are not changed. See
  `docs/releases/2026.09.24-sendgrid-optional-fleet.md`.
- Deployment Agent `0.2.5` keeps production managed-credential readiness
  fail-closed while exempting recognized non-production WordPress environments
  and canonical `*.mrndev.io` development hosts from that production-only
  requirement. The readiness response still distinguishes policy requirement
  from actual configuration. See
  `docs/releases/2026.09.24-dev-credential-readiness-fleet.md`.
- Parent theme `1.4.3`, Shared Assets `0.2.1`, Config Helper `0.1.64`, and
  Character Count `1.1.9` scope ACF-related admin assets to screens and fields
  that can consume them. Dynamic ACF rows, layout selection, icon selection,
  configured counters, and save/reload behavior remain intact. The exact
  Config Helper and Character Count artifacts are registered for guarded
  one-site Fleet use; Character Count remains upgrade-only and is never
  installed implicitly. See `docs/releases/2026.09.24-admin-field-assets-fleet.md`.
- Fleet plans now bind one exact active child stylesheet over the canonical
  `mrn-base-stack` parent. The stock child remains the default; an upgraded
  agent may attest a site-specific child such as Doster's. The selected child
  must match preflight and runtime readback and is never packaged or mutated.
  Renamed-parent and clone-style sites remain outside this contract. See
  `docs/releases/2026.09.24-derived-child-fleet.md`.
- Parent theme `1.4.3` retains the `1.4.2` configured mobile-navigation mode
  selection while the header is parsed, preventing the expanded no-JavaScript
  fallback from moving page content before the drawer controller initializes.
  The small controller
  is attached to its existing WordPress handle as inline critical JavaScript,
  drawer transitions begin only after the visitor first interacts, and the
  no-JavaScript, breakpoint, submenu, keyboard/focus and resize contracts are
  preserved. Focused Playwright coverage passes at phone, tablet and desktop
  boundaries. See `docs/MRN-MOBILE-NAVIGATION-FIRST-PAINT.md`.
- Cookie Consent `1.1.46` source and immutable 1.1.43/1.1.45/1.1.46 artifacts
  are reconciled on the standalone plugin's `main`. It remains an independent,
  upgrade-only optional release and is not added to this full-Stack payload or
  promoted to Fleet until the separately confirmed Tharrington Smith canary
  passes. The superseded 1.1.45 metadata branch was closed without changing the
  current 1.1.43 optional Fleet record.
- MRN Tokens `0.1.4` is a required Stack component. The immutable lock and full
  Fleet payload include its exact standalone source. The release adds metadata
  and package exclusions without changing token behavior or saved settings.
  Missing sites require the approved install-and-activate prerequisite before
  full preflight; see `docs/releases/2026.09.23-tokens-required-fleet.md`.
- Parent theme `1.4.1` restores the registered Reference Content taxonomy map and
  shared editor/renderer destination support. Resources retain Content Only
  behavior and link to valid files only when item links are enabled; missing
  files remain unlinked. Existing ACF keys, clones and styling hooks are retained.
- Source/task checks pass. Required exact-candidate release QA and canary
  qualification are separate gates; local full-site contrast/timing findings and
  MainWP sync timeouts observed during task QA require resolution or verified
  requalification before rollout. See `docs/releases/2026.09.23-reference-content-fleet.md`.
- Public Security Hardening `0.4.2` canonicalizes relative WordPress redirects
  while serving the configured custom login route, including subdirectory and
  split home/siteurl installs. Default endpoint protection and encoded query
  arguments are preserved. The existing login container gains a main landmark
  without altering its structure. Component release QA and real HTTP flows pass.
- Site qualification, prerequisites, fresh remote backup and post-deployment verification remain required.
- Third-party packages in `manifests/plugins.txt` keep their own upstream versions and package filenames.
- Current baseline keeps the canonical AME export payloads, importer/manifests, bootstrap helper, shared shim, and stack MU wrapper loaders tracked in the main repo so release/deploy flows can verify and sync them consistently.
- Current baseline includes bounded recovery inventory and guarded reconciliation for exact, unchanged incomplete rollout markers that are physically empty or contain only recognized empty apply scaffolding, without introducing recursive deletion.
- `mrn-database-retention` is not part of the platform baseline. Its independently released `1.1.1` package is catalog-only and available solely through the one-site, upgrade-only optional-plugin plan.
- This baseline includes `mrn-media-bulk-tools` `0.13.1` as a platform-required standard plugin and binds its exact standalone `main` commit and tree hash.
- Current candidate explicitly locks every tracked MU wrapper at its real deployed filename, including the Updraft backup-policy wrapper at `mrn-updraft-local-retention.php`.
- The Dashboard-only `mrn-mainwp-operations-api` release advances to `0.9.8`.
  It retains the production credential and optional-plugin contracts, records
  exact site-scoped overlays after verified selective Stack-plugin writes,
  distinguishes approved overlays from unknown drift, and clears superseded
  records only after a baseline-restoring rollback or verified full release.
  It remains a MainWP control-plane component and is never installed on child
  sites.
- No site deployment is performed by this release preparation; backup, approval, canary, and runtime readback remain separate gates.
- `mrn-config-helper` is locked to standalone `0.1.66`, preserves an existing
  UptimeRobot credential when its field is absent from a settings submission,
  exposes the capability- and nonce-gated Content Types extension hook used by
  Stack-owned admin integrations, and avoids loading its layout-picker assets
  on unrelated admin screens.
- `mrn-stack-deployment-agent` is locked to standalone `0.2.5`; its authenticated
  status reports only presence/readiness booleans for managed credentials and
  never exposes their values. Production requires complete managed credentials;
  recognized development/staging environments report configuration honestly
  without failing that production-only gate. It also distinguishes the stock
  canonical child from an exact derived child that remains safe for full Stack
  Fleet plans.
- `mrn-recaptcha-enterprise-manager` `0.1.4` (qualified default retained; 0.2.2 pilot source accepted; native Dashboard route and broader adoption remain gated) provides idempotent, fail-closed
  WPForms reCAPTCHA provisioning for Stack bootstrap and is available only as
  an upgrade of an existing installation through its checksum-locked Fleet
  record.
- The selective Stack-plugin registry retains exact Config Helper `0.1.59` and
  `0.1.60` rollback packages so an eligible site on a prior reviewed baseline
  can update only Config Helper and restore its precise prior tree if rollback
  is authorized.
- Universal Sticky Bar `1.1.10` adds complete WordPress release metadata and
  deterministic package exclusions without changing runtime behavior. Its exact
  `1.1.8` and `1.1.9` trees remain checksum-bound rollback material for eligible
  sites.
- SEO Helper `0.5.0` adds an administrator-managed post-type allow-list under
  Site Configurations while preserving existing behavior until the setting is
  first saved. WooCommerce internal order and coupon types remain
  hard-excluded. Its Fleet record remains upgrade-only and never installs the
  plugin when it is absent.
- Reusable Block Library `0.2.0` is retained as a Stack-profile bootstrap
  component and is also registered as an exact one-site, upgrade-only Fleet
  release. Missing installations remain a hard stop rather than an implicit
  install request.
- Parent theme `1.4.1` retains the shared Layout Class field and outer-element
  rendering contract on top of the Events and cloned-ACF-AJAX baseline.
- Selective Stack planning retains the exact signed locks reported by currently
  qualified Fleet sites, plus the subsequent reviewed baselines, and
  automatically selects the matching immutable lock by release ID and byte
  checksum. Missing or altered historical locks fail closed.
- Cookie Consent and GTM Injector are catalog-only optional integrations rather
  than required baseline components. Existing installations are unchanged and
  may move only through their checksum-locked optional-plugin plans.
- `mrn-loader` `1.6.1` aligns runtime-report hashing with that same release-generator walk order, retains loaded-component state in global scope, and reports each legacy MU wrapper from its exact locked path.
- Use [`CHANGELOG.md`](/Users/khofmeyer/Development/MRN/stack/CHANGELOG.md) for release notes.

- Backup Policy `0.6.0` implements 7 daily / 4 weekly / 12 thirty-day retention,
  a 395-day routine expiry guard, 23/100 numerical caps, full-hostname active
  S3 isolation, explicit staging cadence, and stable cutover identity. This
  candidate preserves every other locked component. SWCCP receives only the
  qualified backup MU implementation and bootstrap through its owner SSH route.
