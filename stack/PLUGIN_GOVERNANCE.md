# MRN WordPress Component Governance

This document defines how MRN-owned WordPress plugins and MU components are classified, supported, packaged, and reviewed.

The authoritative machine-readable inventory is [`manifests/component-catalog.json`](./manifests/component-catalog.json). The human-readable [`PLUGIN_CATALOG.md`](./PLUGIN_CATALOG.md) summarizes it.

## Product Principle

The MRN stack is a curated website platform plus a catalog of independently selectable capabilities. A plugin being owned or supported by MRN does not mean it belongs on every site.

The production baseline should contain only mandatory platform behavior. Shared features and integration adapters are installed only when a site's requirements call for them.

## Classification Layers

### Platform Required

Mandatory, stack-owned behavior installed for production MRN-stack websites. Platform modules may be released as one compatible artifact while remaining separate internal modules.

### Optional Shared

Stack-agnostic or broadly reusable features installed deliberately per site. These components retain independent versions and release boundaries.

### Optional Integration

Adapters for a third-party plugin, vendor, API, or service. They are installed only when that dependency and use case are present.

### Dashboard Only

Operational components intended for the MainWP or management runtime rather than client websites.

### Development Only

Diagnostics, fixture generation, inspection, or local-development behavior. These components are excluded from production defaults.

### Maintenance Only

Tools installed temporarily or deliberately for migration, cleanup, retention, or repair. They are not persistent production defaults unless an approved policy explicitly requires them.

### Review and Archive Candidate

`review` means an ownership, product-boundary, or support decision remains open. `archive-candidate` is a recommendation only; it does not authorize deletion, repository archival, manifest changes, or runtime changes.

## Distribution Is Not Classification

The catalog records both:

- `current_distribution`: what today's bootstrap or MU loader actually does
- `target_tier`: the intended product classification

These values are deliberately separate. Phase 1 documentation does not change installation behavior. Changes to bootstrap profiles, the MU loader, packaging, or deployment require a later approved phase.

## Source and Release Ownership

1. Each runtime slug must have exactly one canonical source.
2. A repository boundary should correspond to an independently releasable component.
3. The MRN repo may use a symlink to a standalone plugin source; it must not maintain a divergent copied implementation under the same slug.
4. A release artifact must be traceable to its canonical source commit and declared version.
5. Duplicate, missing, or ambiguous sources block production release until reconciled.

## Component Catalog Requirements

Each catalog entry records:

- slug, name, version, runtime type, classification, and lifecycle
- current distribution and target tier
- canonical repository/path and source confidence
- hard and soft dependencies
- coordinated-release group when contracts span components
- major persistent data, cron, routes/commands, and external services
- a concise responsibility statement

The catalog is updated in the same change as any component addition, removal, rename, version change, ownership change, or public contract change.

## Release Boundaries

- Platform modules may be packaged together because they are installed and tested as a compatible unit.
- Optional shared features and integration adapters remain independently installable unless consolidation demonstrably reduces duplicate execution, ambiguous data ownership, or mandatory coordinated releases.
- Plugin count alone is never a consolidation reason.
- Development and maintenance tools do not enter a production-default profile.

## Compatibility Contracts

Existing hooks, option names, database tables, post types, metadata, routes, commands, asset handles, theme functions, and rendered markup may be consumed outside the owning component. Before changing them:

1. identify consumers
2. define the replacement contract
3. provide a compatibility shim or migration where required
4. document rollback behavior
5. test the coordinated-release group

## Approval Gates

Cleanup work proceeds one approved phase at a time:

1. catalog and product classification
2. canonical source reconciliation
3. sunset and quarantine decisions
4. installer and package profiles
5. shared infrastructure consolidation
6. Config Helper decomposition
7. production QA and release gates

Classification does not authorize archive, deletion, packaging changes, deployment, activation, deactivation, or migration. Each later phase requires a reviewed change list and explicit approval.

## Current Governance Decisions

- `mrn-ai-guardrails` is canonical in the independent `mrnwebdesigns/mrn-ai-guardrails` repository. It is catalog-only and installed selectively on sites using SEOPress PRO AI; it is intentionally absent from `manifests/plugins.txt` and holds generated image alt text for human review before publication.
- `mrn-mega-menu` is canonical in the independent `mrnwebdesigns/mrn-mega-menu` repository; the stack consumes its release artifact and keeps only the local checkout symlink.
- `searchwp-editor-performance` was archived on 2026-08-19 alongside the stack-wide removal of SearchWP in favor of Relevanssi. Relevanssi Free indexes synchronously on save with no persistent background indexer/cron, so the editor-save slowdown this plugin protected against does not recur in the same shape. Its source is retained at the independent `mrnwebdesigns/searchwp-editor-performance` repository, marked retired, and it is no longer referenced by `manifests/plugins.txt`.
- `MRN-disable-core-auto-updates` was approved for sunset on 2026-08-14 and is excluded from the target product catalog. This does not authorize changes to existing sites.
- `mrn-contextual-content-editor` is an independent, catalog-only WordPress plugin. Starting with 0.4.14 it can be qualified as optional shared software. No Stack, Fleet or theme runtime is required. This is not a bootstrap selection or a site installation authorization. The original 0.4.13 artifact remains development-only.
- `mrn-google-fonts` now has canonical source in the independent `mrnwebdesigns/mrn-google-fonts` repository; the MRN checkout retains only the local MRN-plugins symlink. This does not change existing sites.
- `mrn-reusable-block-library` now has canonical source in the independent `mrnwebdesigns/mrn-reusable-block-library` repository; the MRN checkout retains only the local MRN-plugins symlink. This does not change existing sites.
- `mrn-media-bulk-tools` has canonical source in the independent `mrnwebdesigns/mrn-media-bulk-tools` repository; the MRN checkout retains only the local MRN-plugins symlink. As of 2026-09-14 it is platform-required: every generated full Stack release locks its exact merged source commit, version, tree hash, and file count. Its legacy slug and update compatibility contracts remain unchanged, and this classification change does not itself update a site.
- `mrn-recaptcha-enterprise-manager` now has canonical source in the independent `mrnwebdesigns/mrn-recaptcha-enterprise-manager` repository; the MRN checkout retains only the local MRN-plugins symlink. Credential, nonce, and WPForms integration contracts remain unchanged.
- `mrn-template-inspector` now has canonical source in the independent `mrnwebdesigns/mrn-template-inspector` repository; the MRN checkout retains only the local MRN-plugins symlink. Its development-only and local-opener scope remains unchanged.
- `mrn-hierarchical-menu-taxonomies` now has canonical source in the independent `mrnwebdesigns/mrn-hierarchical-menu-taxonomies` repository; the MRN checkout retains only the local MRN-plugins symlink. Its admin-only navigation integration and frontend non-effect remain unchanged.
- `mrn-database-retention` has canonical source in the independent `mrnwebdesigns/mrn-database-retention` repository; the MRN checkout consumes the local MRN-plugins symlink. As of 2026-09-14 it is catalog-only and maintenance-only, is excluded from new-site bootstrap and schema-2 platform packages, and may be upgraded only on an exact site where fresh inventory proves it is already installed. Defender handling is retained only as conditional legacy compatibility and does not make Defender a Stack dependency.
- `mrn-layout-import-export` now has canonical source in the independent `mrnwebdesigns/mrn-layout-import-export` repository; the MRN checkout consumes the local MRN-plugins symlink. Its append-only layout transfer and attachment/remapping contracts remain unchanged.
- `mrn-tokens` now has canonical source in the independent `mrnwebdesigns/mrn-tokens` repository; the MRN checkout consumes the local MRN-plugins symlink. Its authenticated token registry and standalone/stack provider contracts remain unchanged.
- `mrn-tokens` is platform-required. Its catalog tier, immutable release lock and full Fleet package must agree with its existing mandatory bootstrap entry. Sites missing it must complete the separately authorized, backup-gated install-and-activate prerequisite before full Stack preflight; optional-plugin upgrade tooling is not its distribution path.
- `mrn-mainwp-operations-api` now has canonical source in the independent `mrnwebdesigns/mrn-mainwp-operations-api` repository. It remains dashboard-only and is intentionally not symlinked into the client-site `plugins/` tree; backup-gated MainWP deployment boundaries remain unchanged.
- `mrn-pre-consent-update-backup` now has canonical source in the independent `mrnwebdesigns/mrn-pre-consent-update-backup` repository. It remains catalog-only and is intentionally not symlinked into the client-site `plugins/` tree; UpdraftPlus backup-protection boundaries remain unchanged.
- `mrn-pre-consent-update-backup` was archived on 2026-08-24 at the owner's request. Its independent repository and local checkout remain retained as historical source, but it is no longer distributed or runtime-wired. No existing site is changed by this decision.
- `mrn-wp-control` now has canonical source in the independent `mrnwebdesigns/mrn-wp-control` repository. It remains dashboard-only and is intentionally not symlinked into the client-site `plugins/` tree; activation provisioning and credential safeguards remain unchanged.
- `mrn-wp-control-table-exporter` now has canonical source in the independent `mrnwebdesigns/mrn-wp-control-table-exporter` repository. It remains dashboard-only and is intentionally not symlinked into the client-site `plugins/` tree; browser-local CSV export and formula-injection safeguards remain unchanged.
- `mrn-dummy-content` now has canonical source in the independent `mrnwebdesigns/mrn-dummy-content` repository. It remains development-only and catalog-only; it is excluded from production bootstrap and is not symlinked into the client-site `plugins/` tree.
- `mrn-hierarchical-menu-taxonomies`, `mrn-database-retention`, `mrn-layout-import-export`, and `mrn-tokens` were added to `manifests/plugins.txt` on 2026-08-19 as required components for all rollouts. On 2026-09-14, `mrn-database-retention` was removed from that manifest to align its distribution with its unchanged maintenance-only tier; no site installation or removal was performed. The other components remain unchanged.
- `mrn-schema-bridge` and `mrn-active-style-guide` were reclassified to `platform-required` on 2026-08-19. Both were already loaded by the MU loader on every site, so this records intent rather than changing installation.
- `mrn-license-vault` and `mrn-unified-exporter` were archived on 2026-08-19. Neither has a canonical source; the only artifacts are packaged zips on the stack manager, which are retained and not deleted. Neither is referenced by `manifests/plugins.txt`.
- All WPMU DEV plugins were removed from `manifests/plugins.txt` on 2026-08-19: Defender Pro and the WPMU DEV Dashboard. SmartCrawl Pro had already been removed. Their packages are retained on the stack manager but unreferenced, and no existing site is changed by this decision. MRN code retains only defensive WPMU DEV handling (REST hardening, admin upsell CSS, and a development-disable list); none of it is a dependency.
- Removing Defender Pro leaves new sites without a dedicated security plugin. `mrn-public-security-hardening` continues to provide MRN's shared REST, author, oEmbed, and disclosure hardening, but it is not a firewall, malware scanner, or login-protection replacement. A replacement decision is open.
- `mrn-google-reviews` is held out of the stack as of 2026-08-17 because the plugin is incomplete. Its independent source is verified at `mrnwebdesigns/mrn-google-reviews` (`9cea85e`), but it stays `catalog-only` and outside `manifests/plugins.txt`. Its target tier remains `review` until secret-management, QA, and release-readiness review are complete.
- `mrn-editor-ui-css` was archived on 2026-08-14 after confirming it was superseded by `mrn-admin-ui-css` and absent from both the MU loader and runtime sync source.
- `mrn-duplicate-enhance` was archived on 2026-08-19. It was briefly added to `manifests/plugins.txt` the same day and removed again before any rollout consumed it. It is not part of the MU platform. Its source is retained at `plugins/mrn-duplicate-enhance` and its packaged zip remains on the stack manager, unreferenced.
- `mrn-universal-sticky-bar` is required on every MRN Stack site but remains an independently released standard plugin. Its off-stack utility is a valid release boundary, while `manifests/plugins.txt` and the rollout-contract gate enforce the Stack requirement. Moving it to MU code would add a coordinated migration and double-load risk without reducing responsibility.
- the Stack copy of `shared/mrn-sticky-settings-toolbar.php` is canonical for Stack runtime behavior. The standalone sticky-bar repository retains a byte-identical bundled fallback for non-Stack installs; parity is a release gate.
- environment selection remains owned by the future hosting platform's existing `stack`/`plain` site profiles and `dev`/`staging`/`production` environment policy. The MRN repository must not introduce a competing environment-profile vocabulary.
- the SearchWP development-policy conflict recorded here (RunCloud disabling SearchWP in development against the MRN development contract keeping it active) is resolved by removing SearchWP from the stack entirely on 2026-08-19, not by reconciling the old contract. Relevanssi replaces it with a simpler active/inactive policy that both stacks are moving to as part of this same migration.
- several optional and maintenance components remain in the standard bootstrap. Removing them requires feature-selection support in the hosting platform so site capabilities can be declared without duplicating environment policy.

## October 2026 native-provider baseline

The standard install uses SEOPress Free + PRO, FluentSMTP, Converter for Media, Wordfence, Classic Editor, Advanced Editor Tools and ACF. SEO Helper, ACF Character Count, AI Assist and Editor Enhancements move to catalog-only reuse; their source/history/packages and existing site data are retained. MRN GTM Injector and Cookie Consent remain historical components. SendGrid Provisioning is retired from active Stack integration, including bootstrap, management-key delivery, Config Helper hooks and its CI checkout dependency. All seven removed custom capabilities have pinned sources and verified recovery artifacts in `manifests/retired-capabilities.json`; see `RESTORING-RETIRED-CAPABILITIES.md`. Existing-site removal follows the guarded migration and provider parity checks in `scripts/migrations/README.md`. Business Information, Schema Bridge, theme presentation and narrow navigation integrations remain supported.
