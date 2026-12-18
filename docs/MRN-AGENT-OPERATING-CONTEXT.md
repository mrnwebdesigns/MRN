# MRN Agent Operating Context

## Canonical Purpose
This document is the vendor-neutral, version-controlled baseline for MRN-wide agent behavior.

Use this for cross-project guidance before applying project assumptions.

## Scope and resolution order
When entering an MRN project, apply information in this order:

1. Global MRN operating context (this document).
2. `AGENTS.md` in the current project.
3. Project `README.md` and project documentation.
4. Project-specific memory/handoff/changelog artifacts.
5. For Local Hub sites, `<site_root>/.mrn-site.json`.
6. Current local configuration/tool state (for example Codex config, SSH config, MCP config).
7. Conversation memory as supplemental context only.

Current durable configuration and command-line evidence should override stale remembered values.

## 1) MRN LOCAL HUB / THEHUB

- Name: MRN Local Hub (informal: TheHub).
- Canonical repository: `/Users/khofmeyer/Development/MRN-local-hub`.
- Local site roots: `/Users/khofmeyer/Development/MRN-sites/{slug}`.
- Canonical per-site manifest: `<site_root>/.mrn-site.json`.
- Runtime instance name: `mrn-openlitespeed`.
- Friendly URL: `https://thehub.localhost`.
- CLI/wrapper: `mrn local-hub`.

Intent:
- Run and manage local WP sites in a local runtime.
- Provide pull/QA/deploy support for site repos under `MRN-sites`.
- Host metadata and runtime configuration outside site repos.

Non-goal:
- Do not confuse Local Hub with Production Hub.

### Pulled client site layout

- A pulled client site lives at `/Users/khofmeyer/Development/MRN-sites/{site-slug}/`.
- `public/` inside that folder is the WordPress document root. Site metadata, backups, dumps, and logs live beside `public/`, not inside it.
- Do client-site work in the local runtime under `public/`, served by the site's `.localhost` URL.
- Develop site-specific child themes and per-site plugins in their real runtime locations under `public/wp-content/themes/`, `plugins/`, or `mu-plugins/`.
- Keep the shared MRN stack independent from client sites. The base theme and the child-theme template belong to the stack, not to a site repository.
- Do not git-track shared MRN plugins inside a client-site repository. Distribute shared plugins and base-theme updates through MainWP unless the owner explicitly asks for site-local debugging.
- Child themes are site-specific. Do not propagate child-theme changes to other sites unless the owner explicitly requests a cross-site migration.

## 2) PRODUCTION HUB

- Name: Production Hub.
- Role: infrastructure/provider/access discovery and operational coordination system.
- Integration in Codex: configured as a global MCP server named `production-hub`.
- Canonical behavior: resolve authoritative provider infrastructure and runbook data, then perform controlled 1Password-backed credential discovery where supported.
- Scope: separate from runtime/LocalHub site operations.

Use Production Hub when environment-level facts are needed instead of static assumptions.

Locations:
- Repository: `/Users/khofmeyer/LocalSites_production-hub` (symlink to `/Users/khofmeyer/Local Sites/_production-hub`).
- MCP server: `<repo>/mcp-server/server.mjs`, run with `node` and `PRODUCTION_HUB_DIR` set to the repository path. Both Codex and Claude Code use this same implementation; do not create a second one.
- Provider and key aliases: `<repo>/manifests/credential-model.json`.
- 1Password vault/item mapping: `<repo>/manifests/onepassword-map.json` (for example Cloudflare maps to the `Production Hub - Cloudflare` item).
- Useful scripts: `<repo>/scripts/onepassword_sync.py`, `<repo>/scripts/bootstrap-1password-production-hub.sh`, and `/Users/khofmeyer/Development/mrn-runcloud-stack/scripts/phase-1/sync-cloudflare-from-production-hub.sh`.

Available operations include hub overview, provider templates, import reports, missing-key summaries, and secure provider value lookup. Credential-retrieval rules are in section 3; do not restate them here.

If `op` is not authenticated in the MCP server environment, have the caller sign in there or supply `OP_SERVICE_ACCOUNT_TOKEN`. Do not rotate secrets and do not modify the encrypted vault format unless the owner explicitly requests it.

## 3) 1Password policy

- 1Password is an authoritative credential source for MRN providers that use it. Infisical is the primary source for registered SSH identities. The MRN business 1Password account provides SSH recovery when needed.
- When an MRN operation uses 1Password, use only the MRN business account. This includes SSH recovery, AWS, provider APIs, and Production Hub lookups.
- The personal 1Password account `thehofmeyers` is explicitly out of scope for MRN operations and must never be searched or used to satisfy an MRN credential need.
- If multiple 1Password accounts are available, explicitly target the MRN/business account before credential discovery.
- Never fall back to `thehofmeyers`. If an MRN credential is missing from the MRN/business account, stop and report the missing credential as a configuration issue.
- Production Hub and any 1Password-backed MRN credential-resolution tooling must respect this same account boundary.
- Never copy, migrate, synchronize, import, or expose credentials from `thehofmeyers` in order to complete an MRN operation.
- For infrastructure/provider access, Production Hub lookup is preferred where supported.
- When MRN tooling invokes `op`, it must set `OP_ACCOUNT=mrnwebdesigns.1password.com` explicitly, or use an MRN launcher that exports that value, so `op` cannot implicitly select the personal account.
- Production Hub continues to use the MRN account mapping it already owns.
- The SSH Agent is a separate authentication path and follows the same MRN account-boundary policy, but it is not controlled by `OP_ACCOUNT`.
- Never write passwords, API keys, tokens, private keys, recovery codes, or secret values into:
  - This document
  - `AGENTS.md`
  - project docs
  - or agent memory
- Document retrieval methods only:
  - Use `get_provider_values_secure` on `production-hub` with `auth_method` set to `1password` and `reveal_values: false`.
  - Retrieve only aliases/keys/placeholders and request values through the approved secret path.
- Routine reporting and summaries must not reveal secret values.

## 4) Infrastructure conventions

### SSH
- When SSH is required, use alias- and host-aware routing from durable local SSH configuration and check `~/.ssh/config` aliases before inventing a new connection command manually.
- Treat TheHub / `.mrn-site.json` as connection-metadata discovery/failsafe sources for hostname, user, port, provider, environment identity, and deployment method when authoritative details are unclear.
- Prefer documented private/Tailscale SSH paths where configured; do not reopen public SSH merely because a public-IP attempt fails.
- SSH is an escalation / break-glass path, not the default WordPress management path.
- Prefer provider/site-specific hostnames and aliases over hard-coded legacy values.
- Prefer dynamic resolution (Production Hub, Local Hub manifests, and local SSH config) for target-specific routing.

Use the Infisical-backed SSH routes for Codex, Vibe Engine, and Claude:

- For an approved MCP command, use `mrn-operations`. Discover the exact target with `list_ssh_targets`, then use `execute_ssh_command` within its command allowlist.
- For direct SSH on the Mac to any host except SiteGround, choose a registered alias from `/Users/khofmeyer/.local/bin/mrn-ssh-load --list` and run `/Users/khofmeyer/.local/bin/mrn-ssh-load --connect <alias> [command]`. To prepare an approved SFTP, Git, or Local Hub connection that uses the native agent, run the loader with the exact alias first. The loader verifies the public fingerprint and loads the key into the native macOS SSH agent.
- Local Hub's saved Platform, SWCCP, and Trilliant profiles select their registered per-site aliases and prepare the matching Infisical key through OpenSSH. Keep each profile's exact alias and WordPress root together.
- Resolve the registered target with `list_ssh_targets` and the Mac alias from `~/.config/mrn-operations/mac-ssh-identities.json`. Keep the saved host, user, port, key, and host-key checks together. If a route or key is missing, report the exact gap for enrollment.
- Use 1Password SSH only for an explicitly authorized recovery with a configured recovery alias. Verify offline signing on the exact public `IdentityFile` through that agent before attempting a network connection. Apply the MRN account boundary in section 3.
- Some older site or tool instructions name 1Password as the primary SSH agent. Follow this SSH section when choosing the credential source, while applying the project's host and environment checks.
- The shared `mrndev-site-owner` alias is retired. Resolve the exact Infisical-backed `cloudpanel-<site-owner>` alias from the Mac inventory. For example, use `cloudpanel-mrnwebdesigns-stack` for the `mrnwebdesigns-stack` CloudPanel user.

### Tailscale
- Use project/host-specific tailscale aliases where defined in local SSH config and associated inventory.
- Treat tailscale endpoints as environment endpoints, not production credentials.

### RunCloud
- Source for server/provisioning workflows is the MRN RunCloud stack repository and scripts.
- RunCloud changes should follow that repo’s command and gating model.

### DigitalOcean
- Treat as RunCloud-supported infrastructure dependency where stack manifests/scripts require it.
- Resolve account/project-specific live state dynamically before applying host assumptions.

### Cloudflare

- The canonical Stack security baseline is `stack/CLOUDFLARE_SECURITY_POLICY.md`, with validated development and production intent profiles under `stack/configs/cloudflare/`. Use it for new-zone setup, security review, and launch acceptance; it does not itself authorize a live change.
- MRN agents may legitimately have access to multiple Cloudflare accounts. Every
  visible account is part of infrastructure MRN manages; broad visibility is
  intentional and is not a misconfiguration.
- This is deliberately different from the 1Password boundary in section 3. Do not
  apply the 1Password single-account rule to Cloudflare.
- Before any Cloudflare operation, identify the correct account and zone for the
  specific client/site being worked on. Resolve them from current state —
  Production Hub, site manifests, or a live account/zone lookup — not from memory
  or from a previous task in the same session.
- Verify the resolved zone belongs to the intended account before acting.
- Never mutate an account or zone merely because it is visible. Visibility is not
  authorization, and a near-miss on account selection is a cross-client incident.
- Treat DNS, proxy status, WAF, and certificate changes as production mutations
  subject to the applicable confirmation requirements in section 7.
- Read-only lookups across accounts are acceptable for discovery and verification.
- A Cloudflare-proxied hostname resolves to edge addresses in public DNS. Resolve
  an origin from the zone record, not from `dig`.

### CloudPanel / `mrndev.io`
- Treat `mrndev.io` as review/development/staging infrastructure unless explicitly marked production.
- Keep public `*.mrndev.io` hostnames in the production networking posture; do not hard-code SSH assumptions for these hosts.
- Resolve ssh access details dynamically via current inventory/config, then validate reachability before privileged actions.

SSH access convention for CloudPanel `mrndev.io` sites:

- These sites share the CloudPanel server at origin `167.99.54.77`.
- Public site hostnames such as `{site}.mrndev.io` stay Cloudflare-proxied. Cloudflare does not proxy SSH on port 22, so SSH will not work through a proxied hostname.
- For each site that needs SSH access, create a Cloudflare **DNS-only** A record `ssh.{site}.mrndev.io` pointing at the origin. For `quantumbloom.mrndev.io` the record name is `ssh.quantumbloom`, target `167.99.54.77`, proxy off.
- Prefer `ssh.{site}.mrndev.io` over `{site}-ssh.mrndev.io`. The latter can fall through a proxied wildcard and resolve to Cloudflare edge addresses.
- Verify with `dig +short @1.1.1.1 ssh.{site}.mrndev.io A` and `nc -vz ssh.{site}.mrndev.io 22` before handing the host to anyone.
- Connect as `ssh <cloudpanel-ssh-user>@ssh.{site}.mrndev.io`. Confirm the CloudPanel SSH user exists first; users are per-site, for example `freedomhouse-stack`.

### SiteGround

- Use `mrn-operations` for SiteGround SSH. Its enrolled SiteGround targets connect through MRN's SiteGround runner.
- Do not retry a SiteGround login directly from the Mac or through another alias. Direct logins are expected to be refused, and many attempts close together can lead to a lockout.
- Pick the exact site with `list_ssh_targets`, run a read-only `id -un` first, and space out connections. A failed SSH connection pauses the runner for every site until an operator reviews it.
- The runner handles one short command at a time and passes no files or input. Long or multi-step work runs as an approved runner job. Placing a job, or changing the runner or its allowed sites, needs the owner's approval.
- If a site is missing from the list, report it for enrollment.

### MainWP
- MainWP is MRN's preferred and authoritative operational interface for WordPress site management whenever the required operation can safely be performed through MainWP or approved MRN tooling built around MainWP.
- Use MainWP for as much as reasonably and safely possible, including supported updates, backups, update inventory/discovery, site status/readiness checks, maintenance orchestration, post-update verification, and supported MRN shared plugin/theme/stack component deployments.
- Do not default to SSH simply because SSH access exists.
- MainWP-first does not override backup-before-write, QA, environment-separation, or production-authorization requirements.
- Respect repo-level deployment scope and MRN deployment policies.

#### Canonical agent access routes

MainWP REST API v2 and the globally configured MainWP MCP are MRN's two primary routes for working with managed sites. Choose the narrowest route that exposes the required operation. Prefer an existing MRN API client, QA Engine workflow, or repository helper over constructing ad hoc HTTP requests. Do not substitute a browser, the generic `mainwpcontrol` CLI, or SSH merely because one primary route lacks the needed surface.

##### MCP

1. Use the globally configured MCP server named `mainwp`. Do not create a second MainWP MCP entry.
2. MainWP tools can be deferred by the client. Discover the `mainwp` MCP resources or the available `mcp__mainwp__*` tools before deciding that the server is missing.
3. Read the `mainwp://status` resource before site discovery or any operation. Require all of the following:
   - `connected` is `true`;
   - `dashboardHost` is exactly `wpcontrol.mrndev.io`;
   - `abilitiesCount` is greater than zero.
   A different Dashboard host is a cross-environment safety stop. Do not proceed until the intended Dashboard identity is restored.
4. The Codex launch entry is `[mcp_servers.mainwp]` in `/Users/khofmeyer/.codex/config.toml`. The connection settings are stored owner-only in `/Users/khofmeyer/.config/mainwp-mcp/settings.json`. Inspect only file presence, permissions, non-secret keys, and connection status. Never print, copy into chat, or record the username or application password in a repository, task, log, or memory.
5. If status is unavailable or disconnected, use the server's setup/status diagnostic when exposed. Do not overwrite working settings, paste credentials into chat, weaken TLS verification, or create a duplicate connection. Report the exact non-secret failure class. Credential repair must use the MRN/business 1Password boundary in section 3 and the approved local configuration path.

##### REST API v2

1. Use HTTPS on the same authoritative Dashboard origin: `https://wpcontrol.mrndev.io`. Official endpoints are under `/wp-json/mainwp/v2/`; normalize any saved admin-page URL to the origin before appending an API path.
2. Resolve the enabled MainWP REST bearer key at runtime through Production Hub's `mainwp` provider, backed by the MRN/business 1Password item `Production Hub - MainWP`. The canonical alias is `MAINWP_REST_API_KEY` (`MAINWP_API_KEY` is an accepted alias). Require the secure lookup to report that the key was found, and never print the token or persist it in a command, source file, task, log, or memory. If the key is missing, use an already-approved client whose credential remains encrypted at rest, such as the configured QA Engine integration, or report the API route blocked. Do not extract that client's credential or repurpose another secret.
3. Authenticate the REST v2 request with `Authorization: Bearer <token>`. Do not put the MCP/Abilities WordPress Application Password into the REST API key field; the API bearer key and Application Password authenticate different controllers.
4. Begin with a read-only connection/identity check such as the v2 basic site inventory and verify the response is authenticated JSON from the expected host. For writes, also verify that the selected key is enabled and has the exact required permissions. Read inventory needs Read access; onboarding or management writes require Write & Delete access.
5. Use the approved wrapper for the task when one exists. Examples include the QA Engine MainWP integration and `/Users/khofmeyer/Development/WPControl/mainwp_onboard.py` for API-first child-site onboarding. Preserve their validation, idempotency, and fail-closed behavior.

##### Rules shared by both routes

1. Resolve each requested child site from its current exact URL/domain with the selected MainWP route. Confirm the returned ID, URL, name, and connection state. Never reuse a site ID remembered from another task.
2. Before treating MainWP inventory, update counts, plugin/theme state, or health as current, run a fresh sync scoped to the resolved site and read it back. An empty site array means all applicable sites, so never use an empty array for a single-site task.
3. Start read-only and choose the narrowest API endpoint or MCP ability that matches the request. A successful connection is not authorization for a mutation. Apply all backup, environment, owner-authorization, QA, dry-run/confirmation, and post-write verification gates independently.
4. If a primary route is unavailable, points at the wrong host, rejects authentication, or lacks the needed permission/ability, report the non-secret failure and evaluate the other primary route. Do not silently change credentials or drop to SSH.

The SSH alias `mainwp-tailscale` connects to the MainWP Dashboard host for explicitly authorized host administration or break-glass diagnosis. It is not a primary MainWP site-management route and is not a route to a managed child site's filesystem. If both the API and MCP cannot perform an otherwise supported operation, report that blocker before considering a lower-level path.

### Shared deployment tooling
- Use shared tooling and scripts defined in canonical MRN stack/repo workflows and deployment contracts.
- Apply per-project/site-specific edits only to approved scopes.
- For an already released platform-required standard plugin, use
  `mrn fleet update --site <exact-https-url> --component <slug>` as the normal
  one-site Fleet entry point. Its first pass is planning only. Do not execute
  until the exact site, versions, baseline, and precondition hash have been
  reviewed and the owner has explicitly authorized that write; the execution
  pass requires `--execute`, `--approve <precondition-sha256>`, and
  `--confirm-site <exact-url>`. The command does not authorize or perform
  shared Stack development, disable MainWP safe mode, install absent plugins,
  or replace the full-release path for themes, MU components, and shared
  runtime.

### Site deployment standard

- The Git/environment/server-transition contract is
  [`MRN-SITE-DEPLOYMENT-STANDARD.md`](MRN-SITE-DEPLOYMENT-STANDARD.md).
  Participating sites automatically deploy an exact main push to Dev after
  source QA; manual Dev, Live, or Both selection remains available. Live and
  Both are always manual. See `MRN-DEPLOYMENT-QUICK-START.md` for daily use.
  Use one reviewed source commit and environment-specific configuration;
  configure and qualify a new Live destination as part of launch/cutover.
  Existing sites adopt the workflow only after their recorded readiness gates.
- Shared Stack and child-theme CSS/JS releases must satisfy
  [`MRN-ASSET-RELEASE-STANDARD.md`](MRN-ASSET-RELEASE-STANDARD.md): automatic
  content-hashed build outputs, synchronized minified assets, immutable URLs,
  atomic activation, verified backups/rollback, and public URL/checksum proof.
  Its Gloves stale-CSS regression is required adapter qualification.

- GitHub Actions is the preferred deployment path for site-owned code wherever a site repository and deploy SSH exist. Examples: Morgan Development deploys by Actions plus rsync to SiteGround; Freedom House updates server-side deploy repositories by Actions.
- Deploy only site-owned surfaces — a child or active theme, a site-owned standalone theme, or a site-specific plugin.
- Never deploy WordPress core, uploads/media, Local Hub metadata, logs, dumps, backups, cache output, shared MRN plugins, or vendor/pro plugin runtime copies unless the owner asks for that exact target.
- The backup gate in section 7 applies to shared development/review, staging,
  and production WordPress runtimes. LOCAL runtimes follow the Local
  Development Exception in `stack/BACKUP_POLICY.md` and do not require a
  remote backup before code writes.
- For covered WordPress runtimes, the concrete mechanism is a remote UpdraftPlus database-only backup, preferably by WP-CLI:
  `wp updraftplus backup --include-files= --send-to-cloud=true --label="<pre-deploy label>"`.
- If WP-CLI, UpdraftPlus, or that backup command is unavailable for a covered
  runtime, stop and report the blocker. Do not deploy without the database
  backup.
- Refresh only cached HTML affected by the release, using exact URLs/tags and
  applicable cache variants. Preserve unrelated page, object/Redis, transient,
  media, and static-asset caches. Blanket WordPress/transient/CDN flushing is
  not the deployment default; an adapter without scoped refresh support is
  blocked for asset release until that support is qualified.
- Non-WordPress MRN services have their own documented release procedures and backup mechanisms; follow the runbook in the service's own repository.

## 5) MRN WordPress Stack model

Use this model to avoid conflating hosting architecture with stack release and component versions.

### 1) PLATFORM GENERATION

- LEGACY STACK = CloudPanel
- FUTURE STACK = RunCloud

Platform generation describes the hosting/runtime/deployment architecture and migration status.

Never infer platform generation from a stack release label or an individual plugin/component version.

### 2) STACK RELEASE / BASELINE SNAPSHOT

- Source of truth: `stack/STACK_VERSION.md`
- Current verified release: read the value from `stack/STACK_VERSION.md`. This document deliberately does not duplicate it, because a copied release label drifts silently.
- In stack language, this is a stack release/baseline snapshot label, not a platform-generation name.
- A release label may reflect a significant change included in that baseline and is not itself a statement about platform architecture.
- For rollout decisions, treat component catalog records as the durable source of plugin-model reality.

### 3) INDIVIDUAL STACK COMPONENTS

Components within the stack are independently identified/versioned where applicable.

- Example:
  - MRN Universal Sticky Bar
    - Slug: `mrn-universal-sticky-bar`
    - Current version in current baseline: read it from `stack/manifests/component-catalog.json` (illustrative example only; versions are never duplicated here).
    - Classification: platform-required standard plugin
    - Its inclusion/version is part of the stack baseline, but it is not a stack generation.

### Discovery rule (before changes)

When working on an MRN-managed WordPress site, always distinguish:

1. Which PLATFORM GENERATION is it on? (CloudPanel or RunCloud)
2. Which STACK RELEASE/BASELINE is it aligned with? (compare against `stack/STACK_VERSION.md` and applicable manifests)
3. Which COMPONENT VERSIONS are installed? (verify against the applicable stack baseline/catalog)

Do not treat these three concepts as interchangeable.

The Future/RunCloud stack is still under active development. Do not assume a stack release label means a completed Future/RunCloud architecture.

Before stack-level deployment or migration:

- determine platform generation
- determine applicable stack baseline
- verify component compatibility
- follow backup/preflight/QA requirements

## 6) Environment terminology

- LOCAL
  - Runtime and tools managed in Local Hub/TheHub (`thehub.localhost`) and local site runtimes.
- DEVELOPMENT / REVIEW
  - Includes client-review environments such as `mrndev.io`.
  - Not production, even when externally reachable.
- PRODUCTION
  - Live customer environments.
  - Must be explicitly identified before any write/deploy and follow all deployment safety gates.

Never treat LOCAL, `mrndev.io` review, and production environments as interchangeable.

## 7) Deployment safety (global standards)

Start every deployment task with [MRN deployment front door](MRN-DEPLOYMENT-QUICKSTART.md).
Resolve the site's actual Git or reviewed-file route and exact Dev/staging/Live
target. New provider enrollment supports WP Engine, SiteGround, Kinsta and
CloudPanel Dev on exact first-level `mrndev.io` sites.
Use QA Engine for device proof, the shared release controller for orchestration,
and a separately verified backup before writes. A PR is not required to request
a release. An explicit emergency Live hotfix may bypass Dev/staging acceptance
while preserving artifact, identity, backup, public proof and rollback gates.
Shared source publication does not establish per-site enrollment.

- Backup-before-mutation:
  - For MRN-managed shared development/review, staging, and production WordPress sites, no mutation that can affect the site's WordPress runtime, database, code, files, configuration, plugins, themes, MU plugins, WordPress core, or customer-visible state should begin until the applicable MRN backup gate has successfully passed.
  - LOCAL runtimes are explicitly exempt from the remote-backup gate. They use Git for code rollback and may use an explicitly requested, temporary local database snapshot for destructive data work.
  - For covered runtimes, this applies regardless of execution path: QA Engine, MainWP / MRN MainWP tooling, approved deployment tooling, provider tooling, or SSH.
  - For covered runtimes, using SSH or another lower-level access path does not bypass the backup requirement.
  - Read-only inspection does not require creating a new backup merely to inspect the system.
  - Before an actual mutation:
    1. Determine the applicable backup policy for that operation.
    2. Use the highest-level supported MRN workflow to create and verify the backup.
    3. Do not merely start a backup and assume success.
    4. Verify successful completion according to the applicable policy before the first mutation.
  - Preserve the existing backup-scope distinctions in `stack/BACKUP_POLICY.md`:
    - General shared-runtime deployment writes: follow `stack/BACKUP_POLICY.md` and the documented verified database-only remote Updraft backup immediately before the write. LOCAL writes follow the local exception in that policy.
    - QA Engine protected update / campaign workflows: follow the stricter QA Engine evidence requirements, including fresh provider-complete backup and applicable restore-readiness / restore-drill evidence.
    - Dry-run / read-only exceptions remain read-only.
  - Do not weaken a stricter workflow merely because the global minimum is less strict.
  - If the required backup cannot be created or verified for a covered runtime, stop and do not perform the mutation.
  - Do not use SSH, direct database access, file manipulation, or provider tooling as a workaround for a failed backup gate on a covered runtime.
- Deployment scoping:
  - Deploy only approved site-owned paths unless explicitly requested otherwise.
  - Preserve existing live/site behavior and compatibility unless user explicitly requests a migration or behavior change.
- Manual change path:
  - If a site has both a local copy and a development/review copy, do not copy files or database state into dev by ad hoc sync, export/import, or direct mutation. Local-to-dev changes must go through committed git changes and the approved deployment or migration workflow.
  - Prefer scripted database updates. A manual database push is allowed only with explicit owner approval and only after the applicable backup and verification gates pass.
  - Manual code changes to a site or deployment target are allowed only with explicit owner approval. This includes plugin work.
  - Plugin work follows the git-hygiene gate: do not install, update, or deploy a plugin from a dirty or uncommitted worktree.
- Production confirmation boundaries:
  - Confirm target is production and explicit before executing production writes.
- Operations hierarchy relationship:
  - QA Engine first when supported -> MainWP / MRN tooling -> approved lower-level tooling -> SSH last resort.
  - The backup gate applies before the mutation regardless of which execution layer is used.

## 8) Staleness model

| Policy/Convention | Authoritative source | Last validated in this pass | Validation method |
| --- | --- | --- | --- |
| Global Codex configuration and MCP/tool wiring | `/Users/khofmeyer/.codex/config.toml` | 2026-08-16 | file timestamp + key inspection |
| Codex global instructions and MRN-specific operating rules | `/Users/khofmeyer/.codex/AGENTS.md` | 2026-07-08 | file timestamp + direct inspection |
| Claude Code global bootstrap into shared MRN policy | `/Users/khofmeyer/.claude/CLAUDE.md` | 2026-08-17 | file created + direct inspection |
| Repo-level MRN safety and conventions | `/Users/khofmeyer/Development/MRN/AGENTS.md` | 2026-08-13 | file timestamp + direct inspection |
| Backup/deploy contract | `/Users/khofmeyer/Development/MRN/stack/BACKUP_POLICY.md` | 2026-08-13 | file timestamp + direct inspection |
| TheHub runtime conventions and docs | `/Users/khofmeyer/Development/MRN-local-hub/README.md` and `~/.mrn-local-hub/settings.json` | 2026-07-20 | file timestamp + config read |
| Production Hub MCP contract + 1Password retrieval methods | `/Users/khofmeyer/LocalSites_production-hub/mcp-server/server.mjs` and `/Users/khofmeyer/.codex/config.toml` | 2026-08-16 | file timestamp + key inspection |
| SSH/Tailscale host conventions | `~/.ssh/config` | 2026-08-06 | file timestamp + direct inspection |

Dynamic state policy:
- Treat host routes, token presence, and live access as dynamic. Validate against current runtime/tool state during task execution before assuming connectivity or scope.

## 9) MRN QA routing

Use the repo-level QA instructions in `AGENTS.md` as the detailed QA rule set; this section establishes the global routing distinction.

### A. MRN QA execution

- When the owner asks to `QA this`, `run QA`, `QA the plugin`, `QA the theme`, `QA this code`, `run MRN QA`, or gives an equivalent instruction to perform MRN code QA, use the MRN QA Engine / established MRN QA workflow.
- Do not substitute an ad-hoc collection of local checks and call that `MRN QA`.
- The agent may run the smallest relevant local checks during development, but a request specifically for MRN QA should use the established QA Engine/workflow when available.
- Follow the applicable project/repository QA instructions and scopes.
- The QA Engine may cover, where applicable, PHP lint, WordPress coding/security checks, PHPStan/static analysis, WordPress API/security surface review, capability/nonce/sanitization/escaping checks, REST/admin-ajax/admin-post coverage, accessibility, performance, release readiness, and other configured MRN QA suites.
- Do not assume every QA suite applies to every project.
- Use the smallest applicable MRN QA scope.
- Preferred command: `mrn-qa run`. If it is not on `PATH`, use `/Users/khofmeyer/Development/MRN-qa-engine/bin/mrn-qa run`.
- Pass the repository actually being worked on as `--project-root`. Do not pass the stack root `/Users/khofmeyer/Development/MRN` for client-site QA unless the owner is explicitly asking for stack or plugin-stack QA. For a pulled site, that means the site folder, for example `--project-root /Users/khofmeyer/Development/MRN-sites/{slug}`, letting the runtime target auto-detect the site's `.localhost` URL.
- Use auto gates by default, and report which static, API, accessibility, performance, and runtime checks ran or were skipped.
- WordPress API QA is required coverage where applicable: REST routes, admin-ajax, admin-post, permission callbacks, nonces, capabilities and auth, sanitization, escaping, and `/wp-json/` runtime health.
- Accessibility QA is required coverage where applicable: axe-core WCAG A/AA scans when a runtime is available, semantic markup, headings, labels and control names, image alt text, keyboard and focus risk, visible text and link names, and a WCAG 2.1 AA baseline wherever MRN controls the output.
- After changing an MRN plugin, theme, MU-plugin, Stack runtime component, or QA Engine component, run the smallest relevant MRN QA suite required by the existing repository/project policy before declaring the work complete.
- Do not interpret `tests passed` or `git diff is clean` as equivalent to MRN QA when MRN QA is required.
- Do not deploy merely because QA passes; deployment authorization and backup gates remain separate requirements.

### Concurrent development boundary

- MRN assumes concurrent work. Follow
  `docs/MRN-CONCURRENT-DEVELOPMENT-POLICY.md`: one task, one branch, one dedicated
  worktree.
- Do not use a dirty canonical checkout as a shared feature workspace and do not
  modify another task's worktree.
- Task acceptance QA is scoped to the staged/changed task source plus applicable
  task-specific runtime checks. Unrelated monorepo findings and another task's
  unstaged files do not block that task's commit.
- Explicit component, repository, release, parity, and fleet QA may be broader.
  Failures block the broader operation requested, not unrelated task acceptance.
- Merged Stack/plugin source must continue into qualification and publication
  without a separate routine action from the owner. Follow
  `docs/MRN-FLEET-READINESS-AUTOMATION.md`. Fleet ready means clean merged source
  is qualified, immutably locked, packaged, published, and distribution-verified.
  Site backup, deployment, and installed verification remain separately
  initiated and authorized; only that evidence establishes a site as current.

### B. WordPress operations orchestration

- For supported WordPress site maintenance/update operations, use this routing order when the verified workflow exists and is available: QA Engine first -> MainWP / MRN MainWP tooling -> approved lower-level tooling -> SSH last resort.
- This is an operational-routing rule, not merely a code-QA rule.
- Running QA itself is normally read-only and does not require creating a site backup.
- A backup is required when the workflow is about to perform a covered shared-runtime mutation. LOCAL runtime mutations are not covered by the remote-backup gate.
- Code QA does not itself trigger an Updraft backup.
- Covered site mutation requires the applicable backup gate to pass first; LOCAL mutation follows the local exception in `stack/BACKUP_POLICY.md`.
- Protected update / campaign workflows use the stricter QA Engine backup + restore-evidence requirements.

## 10) MRN commit gate

- For MRN code repositories, a commit must not be created until the smallest applicable MRN QA suite has been run and passed for the change being committed.
- This applies, where applicable, to WordPress plugins, themes, MU plugins, MRN Stack runtime/components, QA Engine code, shared MRN tooling, deployment/runtime code, and other production-affecting MRN code repositories.
- Normal order: code change -> smallest applicable local/development validation -> MRN QA -> fix failures if any -> rerun MRN QA -> commit only after QA passes.
- Do not commit first and plan to QA afterward unless the owner explicitly authorizes an emergency/checkpoint exception.
- A clean `git diff`, syntax check, unit test, or ad-hoc local validation is not automatically equivalent to MRN QA when the repository requires MRN QA.
- Use the smallest relevant QA scope rather than automatically running the largest possible suite.
- The mechanical gate runs against the staged index snapshot with a fixed
  changed-file static-analysis scope. It must not inherit settings that broaden
  the proof to unrelated repository source or shared runtime routes.
- The mechanical proof does not replace applicable task-scoped runtime,
  accessibility, API, performance, or integration QA.
- If MRN QA cannot run because of infrastructure/tooling failure, stop before committing and report the blocker unless the owner explicitly authorizes a checkpoint/exception.

### Checkpoint / recovery exception

- A preservation/recovery checkpoint commit may be allowed without full release QA only when the owner explicitly approves it as a recovery/checkpoint commit.
- The purpose must be preserving otherwise at-risk work.
- The commit must be clearly not being treated as release-ready.
- The missing QA/validation must be explicitly documented.
- This exception must not silently become the normal development workflow.

### Relationship to deployment

- QA passing authorizes neither deployment nor production mutation.
- The sequence remains: QA pass -> commit may proceed -> deployment remains separately gated by owner/production authorization, applicable backup policy, environment safety, MainWP/QA Engine routing, and deployment-specific validation.
- This includes plugin work: it still requires explicit approval and a clean, committed worktree before any site deployment.

## 11) Git hygiene gate

- At the start of any MRN work in a plugin, theme, MU-plugin, stack, site, or other MRN repository, check the repository/component being touched for hanging branches and uncommitted work: `git -C <path> status --short` and `git -C <path> branch -a`.
- A hanging branch is any local (or unmerged remote-tracking) branch other than the branch currently in use for this work, with no active task tied to it. Treat a branch as hanging if its purpose cannot be confirmed as current, intentional work in progress; do not assume it is safe to ignore.
- Uncommitted work includes unstaged changes, staged-but-uncommitted changes, and untracked files relevant to the component.
- This check is routine, not just a pre-release step: run it whenever starting work on any MRN-owned component, not only immediately before deployment or rollout.
- If hanging branches or uncommitted work are found:
  - Warn the owner immediately, naming the specific branch(es) and/or files, before doing anything else with that component.
  - Treat this as a hard stop on adding that component to a rollout, deploy, release, stack manifest, or component catalog, the same weight as a failed QA or backup gate. Do not proceed with that inclusion until it is resolved.
  - Resume only after the owner explicitly resolves it (merges/deletes the branch, or commits/stashes/discards the changes) or explicitly authorizes a documented exception.
- Applies across all MRN repositories, not only the primary stack repo, including Local Hub, QA Engine, Production Hub, the RunCloud stack repo, and pulled `MRN-sites/{slug}` site repos.

## 12) Vendor bootstrap portability

- This file is vendor-neutral and repo-native. It is the canonical MRN operating context for every agent.
- Each agent has a small vendor-specific bootstrap that points here and duplicates nothing:
  - Codex: `/Users/khofmeyer/.codex/AGENTS.md`
  - Claude Code: `/Users/khofmeyer/.claude/CLAUDE.md`
- A vendor bootstrap may contain only detection rules, read order, fail-closed behavior, and vendor-specific mechanics. Policy belongs here or in the applicable `AGENTS.md`.
- Claude Code does not discover `AGENTS.md` automatically; its bootstrap must state the discovery step explicitly. Codex discovers `AGENTS.md` natively.
- Keep project and tool-specific behavior where it is authored.

## 13) Shared Website Operations service

- The shared conversational operations service is implemented under
  `tools/operations`; its operating policy is
  [MRN-WEBSITE-OPERATIONS.md](MRN-WEBSITE-OPERATIONS.md).
- It reuses the approved MainWP MCP, Fleet and QA workflows. Service credentials
  do not replace individual site/environment/operation permissions.
- Discover managed websites from MainWP and enrich exact URLs from existing MRN
  records. Do not require a second per-site enrollment to inspect a website.
  Unknown facts and conflicting environment mappings remain explicit; write
  permission and operation qualification are separate from directory discovery.
- Service enrollment, hosted identity acceptance and coordinated site-writer
  locks are separate gates. The initial implementation is not an activated or
  team-ready deployment. No existing production route is implicitly enrolled.
- Recorded findings, exact source/artifact plans, verified backups and public
  runtime evidence remain required. Unknown mutation outcomes retain their lock
  and must not be retried automatically.
- Interrupted Fleet work can use `reconcile_operation` only after operator-owned
  evidence establishes worker/downstream quiescence. Fresh exact-code and public
  verification precede atomic lock release. Follow
  [the recovery runbook](../tools/operations/RECOVERY.md); `reconciled` does not
  retroactively verify the original backup, execution, database or media state.
