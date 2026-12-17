# Site Git, deployment, and server transitions

Start with the [MRN deployment front door](MRN-DEPLOYMENT-QUICKSTART.md) for Git,
reviewed non-Git packages, Dev/staging, Live and emergency hotfix routes.


Status: shared automatic Dev workflow available for individually qualified environments.
Use `preflight` until the target has passed the onboarding evidence below and
`DEPLOY_READY=1` has been recorded. A provider connection or an installed workflow
does not qualify a target. Deployment must satisfy the
[CSS/JS release contract](MRN-ASSET-RELEASE-STANDARD.md), including atomic
activation, scoped HTML refresh, and public manifest/checksum verification.
Keep target-specific source, backup, rollback, browser and runtime receipts in
the site repository and operational record; incomplete adapters stay disabled.

For adapter adoption with tracked WordPress content or media, see the
[site release contract v1](../tools/site-deploy/release_v1/README.md) and the
[MRN deployment update](MRN-DEPLOYMENT-UPDATE-V1.md).

## Daily workflow

Use one source repository per site, one task branch/worktree per change, and a
reviewed `main`. Run task-scoped MRN QA before committing. Feature branches may
deploy to Dev for testing before merge. Live and Both require reviewed `main`.
After merging, qualify the exact merged artifact on Dev before promoting that
same artifact to Live. A feature preview cannot qualify a different merge commit.
Keep `main` as the approved production line. A named, temporary phase/release
branch may collect a multi-week next phase and deploy to Dev while Live remains
on the previous phase. Merge task PRs into that phase branch until its launch is
approved; incorporate production fixes into it before final integration. Do not
maintain permanently divergent Dev and Live source branches.

Installing deployment tooling does not authorize a next-phase launch. When
unreleased work has already reached `main`, preserve the complete work and
reconcile the production baseline through a reviewed Git change before enabling
Live. Inspect existing push triggers first: restoring a production baseline
must not automatically replace the phase being tested on Dev. Preserve history
and verify the later phase can still merge completely after the correction.

In GitHub Actions choose **Deploy site**, select **dev**, **live**, or **both**,
and choose **preflight** (the default), **qualify**, or **deploy**. Run the trusted workflow
from `main`; the separate **Source branch** input may select a same-repository
feature branch for Dev. Live and Both reject every source branch except `main`.
The source is resolved once to an immutable SHA before the target jobs run.
`both` runs Dev first and starts Live only after Dev succeeds. Each target has
its own backup, credentials, identity checks, verification, and deployment
record. Failure in Live leaves Dev on the new commit; it is not an atomic
two-server transaction. Inspect the receipts before retrying.

Coordinate the shared Dev site with its current developer before replacing a
preview. Record its owner, branch, SHA, and agreed restore baseline. Serialization
prevents overlapping writes; it does not reserve a testing window. Use separate
preview environments for simultaneous testing.

Participating repositories install two thin workflows. `site-push.yml` emits a
credential-free **MRN source push** signal for the configured Dev branch (`main`
by default). `site-deploy.yml` listens for completion through `workflow_run` and
always executes the trusted wrapper on default `main`. The shared controller
validates the GitHub event, same repository, signal workflow identity, configured
branch and activation cutoff. It uses the signal's immutable `head_sha`, never
the downstream workflow's `github.sha`. Signal artifacts are never consumed.

Blocking source QA of that exact commit -> immutable build -> verified
artifact qualification -> target preflight -> provider-appropriate backup -> atomic Dev activation ->
public/browser/REST verification. Failed, skipped or cancelled source QA cannot
reach the build or deployment. The signal is notification, not QA acceptance.
PRs and arbitrary branch pushes never deploy. Live and Both remain manual.
Manual Dev still resolves a selected same-repository `source_branch` once and
uses that exact commit throughout the run. Read-only preflight remains available.
Existing direct-main-push consumers retain their supported contract until migrated.

Manual selection is the production intent gate; configure additional GitHub
environment reviewers where the account plan supports them. Never assume a
private repository has reviewer protection just because its environment exists.

### Exact SHA qualification and retry

The qualification job retains the source QA report and a verified release tar
with `site-release-qualification.json`. The receipt binds the repository,
workflow run, build attempt, tooling revision, source commit, report checksum
and tar checksum. `MRN/release-qualification` on the selected source SHA links
to that evidence. The target verifies the tar and bundled report against
outputs from its qualifying workflow run before configuring site access.

### Promote the exact artifact to Live

Deploy reviewed `main` to **Dev** or, for a qualified provider adapter, **Staging**.
The target publishes `site-promotion-<SHA>` only after it verifies the backup,
the activated artifact, browser checks and strict runtime QA. The receipt
records the original build artifact's ID and SHA-256, and the evidence
includes the passing runtime report. Required runtime QA is blocking in Dev,
Staging and Live. A Dev QA failure leaves its report available for diagnosis,
makes the run red and does not produce promotion evidence. Existing Dev preview
retention and explicit rollback policy remain in effect.

**Live / deploy** selects qualifying evidence for the exact requested main
SHA, or uses the supplied **promotion_evidence_id**. A Live tag uses the
same gate. The evidence must come from the same repository and reviewed
workflow at the same shared tooling pin. Live fetches the original archive
by ID, verifies its bytes and all QA bindings, then proceeds to target
preflight and the Live backup gate. **Both / deploy** requires this run's
passing Dev evidence and checks its artifact ID and digest against the
original build before proceeding. Missing, expired or mismatched evidence
stops before access to the target. A new tooling pin requires fresh
pre-production evidence. Live runtime verification and rollback still run.
**Live / preflight** remains read-only and can run without promotion evidence.

### Emergency Live hotfix

Dispatch the trusted workflow from `main`, select **Live / hotfix**, enter the
full reviewed `main` SHA in **hotfix_sha**, and supply a one-line emergency
reason. The confirmation applies to the complete child-theme artifact from
that commit. The workflow records the dispatch actor, reason, SHA, artifact ID,
and digest. It fails before the backup if the selected commit is superseded.

Hotfix waives Dev or staging acceptance and the full release QA suite. The
workflow still verifies the immutable artifact and target, obtains a verified
backup, activates atomically, and checks public release identity and assets.
It runs a focused Live homepage and WordPress REST smoke after activation and
restores the prior release if either check fails. Live environment restrictions
and ordinary deployment ordering apply to the hotfix.

### Qualification-only runs and recovery

The current wrapper qualifies every main push, including pushes that are too
old or unarmed for automatic Dev. Manual **qualify** selects the immutable
`main` commit from the dispatch and stops after publishing evidence. Use it
to exercise hosted qualification with no site access. Manual Dev and Live
deployments on `main` keep the dispatch commit on retries and recheck that it
is still current before backup and activation.

- Source QA, build, or status publication failures stop before target access.
  Use **Re-run failed jobs** to retry the original SHA. Retained artifacts
  include their attempt number, and a failed-job rerun can reuse a successful
  same-run build by its immutable artifact ID.
- A target attempt with **No remote write** can be retried on the same run.
  If a backup or activation was requested, check the target's
  `site-write-state.json`, deployment receipt, current release and rollback
  receipt before starting a new deployment. A missing write outcome after a
  target ran requires reconciliation.
- A new manual request selects a new main snapshot. A superseded Deploy run
  cannot install an old main snapshot. For feature Dev retries, retain the
  selected SHA through **Re-run failed jobs** after source selection succeeded.

Legacy consumers of `MRN/local-release-qa` require strict local runtime
qualification. From the exact theme checkout installed in its Local Hub
runtime, use `tools/site-deploy/qualify_local_release.py` with the repository,
full current main SHA, document root, local URL, stylesheet and a new
evidence directory. Add `--publish` to run the checks and publish their
result to the exact commit with the operator's GitHub status permission.
The receipt and report are retained together locally. Preserve the legacy
artifact, browser proof, backup and migration gates. The hosted
`MRN/release-qualification` context covers source and artifact verification.

See the [short developer guide](MRN-DEPLOYMENT-QUICK-START.md) for daily steps.

## Ownership

Deploy only the site's child theme in this first version. WordPress core,
uploads, database content, provider configuration, parent themes, vendor
plugins, and shared MRN components remain outside that payload. Full and
partial Stack sites use the same site-code deployment method. Shared Stack
updates retain their release-lock/MainWP/Fleet process.

Both shared Stack assets and child-theme assets follow the
[CSS/JS release standard](MRN-ASSET-RELEASE-STANDARD.md): automatic versions
from final build output, synchronized source/minified files, and immutable URLs
that are never reused for changed content. Build once and deploy that exact
artifact; do not rely on manual version bumps or cache purges for correctness.

Content/media changes use tracked idempotent `wp eval-file` migration bundles
and the existing approval/backup gates. A code deployment must never copy the
Dev database onto Live. This is especially important for Gloves orders,
customers, form entries, and other records created after launch.

## Environment configuration

Create GitHub environments named `dev` and `live` in each site repository.
Restrict the workflow execution ref to `main`; Dev feature code is selected
through the separate source input, not by running an unreviewed workflow.
Keep credentials scoped to the target
environment, with distinct deployment identities wherever hosting supports it.
Store the canonical deploy credential in the MRN business 1Password account;
provision GitHub secrets through the approved secret path without displaying or
committing secret values. Do not copy an existing opaque GitHub secret into a
new identity or use personal-account credentials.

Required environment variables:

| Variable | Meaning |
| --- | --- |
| `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER` | Verified site-owner SSH destination |
| `DEPLOY_ROOT` | Absolute WordPress document root on that server |
| `DEPLOY_URL` | Exact WordPress home URL, including canonical host |
| `DEPLOY_TEMPLATE` | Expected active parent template slug |
| `DEPLOY_STATE_DIR` | Existing private writable directory outside the web root for receipts and code rollback archives; WP Engine uses its protected persistent path below |
| `DEPLOY_TRANSPORT` | `rsync`, or `git` for an existing clean deployment repository whose source subtree resolves to the active child theme |
| `DEPLOY_BASELINE_TREE` | Reviewed remote tree digest from preflight for first adoption |
| `DEPLOY_READY` | Set to `1` only after qualification and owner authorization |

Required environment secrets: `DEPLOY_SSH_PRIVATE_KEY` and
`DEPLOY_SSH_KNOWN_HOSTS`. Verify host keys through a trusted provider/operator
channel; a fresh unverified `ssh-keyscan` result is not a trust decision.
The repository also needs `MRN_QA_ENGINE_TOKEN` with read access to the pinned
private QA Engine. Host values are configuration, not workflow source.

The site wrapper pins the shared workflow and tooling to the same reviewed
40-character MRN commit. Its fixed source path and stylesheet slug are reviewed
in the site PR. Do not let dispatch inputs choose arbitrary filesystem paths.

### QA dependency isolation

Both reusable QA jobs install Semgrep 1.179.0 into a private runner-temporary
Python 3.11 virtual environment through `tools/site-deploy/install-qa-python.sh`.
The deployment job and its representative browser qualification job pin
`ubuntu-24.04`, the runner qualified for the pinned Playwright 1.60 toolchain;
they must not use the moving `ubuntu-latest` label.
The QA Engine deliberately changes `HOME` while scanning. A user-site Python
installation becomes invisible after that change and previously failed with
`ModuleNotFoundError: No module named 'semgrep'`. Dependency setup now checks the
scanner under a different `HOME` before exposing it to QA. CI also verifies that
the real scanner rejects an unsafe PHP fixture and accepts a safe fixture there.
Security scanning stays mandatory; a dependency failure blocks source acceptance.

Existing consumers must update **both** their reusable-workflow `uses` revision
and `tooling_ref` to the same reviewed MRN commit containing this fix. A template
change alone does not update a pinned site. Use the adoption procedure below,
preserving the site's URLs, secrets, providers, readiness flags and ordering
history. For an already-qualified site, pause automatic signals during the pin
change, rearm after merging, then test with an ordinary new source push. Verify
source QA, backup, deployed SHA, asset checksums and runtime evidence from that
new run before calling automatic Dev operational. No site theme, content or
shared Stack plugin update is required for this dependency repair.

## Deployment failure emails

Each participating repository installs the separate
`.github/workflows/site-deploy-failure.yml` observer from
`tools/site-deploy/site-deploy-failure.yml.template`. Pin both its reusable
`site-deploy-notify.yml` reference and `tooling_ref` to one reviewed MRN commit.
Existing deployments may retain their qualified deployment pins; notification
adoption does not require changing a provider adapter or releasing site code.

Completed **Deploy site** failures, including source QA, build, startup, and
runtime failures, email **mrn-developer@mrnwebdesigns.com** from
**deployments@mrnwebdesigns.com**. Success, intentional cancellation, and skipped
runs send nothing. The email contains repository/commit metadata, failed job and
step names, and the original run link. It never includes source files, logs,
credentials, or upstream artifact contents. A failure does not establish whether
a runtime write occurred; inspect the deployment and rollback receipts.

The repository-level Actions secret `MRN_DEPLOY_NOTIFY_POSTMARK_TOKEN` uses the
dedicated **MRN Deployment Notifications** Postmark server. Keep its canonical
token only in the MRN business 1Password enrollment vault. New-site enrollment
requires the broker reference `deployment_notification_token`, provisions the
secret at repository scope, and installs the observer. Never use an account API
token or a client's transactional server token in a project workflow.

For existing repositories, record their current main/phase policy and activation
cutoffs, pause armed `MRN_AUTO_DEV_AFTER` and `MRN_RELEASE_REQUESTS_AFTER`, add only
the observer and its scoped secret, and preserve existing wrappers, secrets and
readiness. Wait for the setup source signal to register, then restore only the
previously armed policies with a later current UTC cutoff. Setup must not release
pending site work or enable an unarmed destination. Check installation runs and
retain the before/after policy receipts.

The notification run retains `deployment-failure-email.json` with the failed
run/attempt and Postmark MessageID. `provider-accepted` is not recipient-server
delivery or inbox placement. Verify delivery through that exact provider message.
The sender performs one POST, refuses notification reruns, and does not retry an
unknown outcome. Reconcile the provider's original message before any explicit
resend. A missing credential or rejected notification fails visibly in the
notification workflow while preserving the original deployment failure.

## Automatic Dev adoption

Updating this repository or its template does **not** update consumers pinned to
older commits. Migrate each approved site separately:

1. Confirm its current Git source, active Dev preview, qualified target, backup
   route and `DEPLOY_READY=1`. Reconcile server-only changes first. Check pending
   runs and retain all previous receipts, private releases and asset generations.
2. Temporarily remove the repository variable `MRN_AUTO_DEV_AFTER`. New signal
   consumers are unarmed when it is absent. Do not change `DEPLOY_READY`, secrets,
   provider identities or the installed site's ordering record.
3. Select a reviewed shared MRN commit containing this signal integration. Render
   `tools/site-deploy/site-deploy.yml.template` with that same 40-character SHA
   for both `uses` and `tooling_ref`, plus the existing source path/stylesheet.
   Install it at the **existing** `site-deploy.yml` path. Add
   `tools/site-deploy/site-push.yml.template` as `.github/workflows/site-push.yml`.
   Grant `statuses: write` in the calling workflow permissions for the isolated
   status publication job. Preserve explicit secret-name mappings and separate PR source checks. Remove
   duplicate deployment triggers; never reinstate the retired rsync uploader.
4. For an active Phase 2 preview, use `branches: [main, <phase-branch>]` in
   the signal and the exact phase branch in the wrapper's `auto_dev_branch`.
   Set `dev_main_enabled: false` and install the signal file on that branch too.
   Main pushes qualify with no target access. Manual Dev-from-main and Both
   remain blocked. Manual feature Dev and approved
   main Live remain available. Do not merge or publish the phase as part of setup.
5. Review/test/merge the configuration changes while unarmed. Verify setup
   runs qualify main and skip the target jobs. After setup is merged on every
   applicable branch and the installation source signal is registered, set
   `MRN_AUTO_DEV_AFTER` to a later current UTC timestamp in
   `YYYY-MM-DDTHH:MM:SSZ` format. Only signals originally created **after** that
   time qualify. Delayed setup callbacks and reruns keep their original creation
   time and cannot release the installation snapshot. Removing the variable
   pauses future automatic requests; it does not cancel an already-started job.
   Coordinate pending jobs before maintenance. Set this only for qualified Dev.
6. A future source push is the first automatic deployment. When authorized,
   verify exact QA/source/artifact identity, verified backup, public CSS/JS URLs
   and checksums, browser rendering and REST health. Setup-only work must report
   that runtime verification is deferred; never claim installation is a new
   end-to-end deployment test. Unqualified sites may have wrappers prepared with
   the variable unset and `DEPLOY_READY=0`; they still need onboarding.

The repository default branch must remain `main`. Both workflows retain fixed
names/paths. A Phase 2 branch supplies code, not privileged deployment logic.
Use ordinary Git pushes for Dev and explicit release tags for Dev/Live/Both;
see the short guide and release-tag adoption below. Developers can use their
existing Git GUI and push credentials. GitHub CLI and Actions dispatch access
are not required. Operator dispatch remains available as a fallback. Do not
distribute shared administrator tokens.

Production fixes belong on reviewed main and must also be merged/cherry-picked
into an active phase branch. Automation does not resolve those source conflicts
or copy a database between environments. Both is blocked during a protected
phase preview so a Phase 1 release cannot overwrite Phase 2 Dev.

Dev and Live use independent `DEPLOY_URL`, host/root, site-owner credentials,
backup adapter and readiness settings. WordPress generates URLs for the target
environment; this workflow does not copy a database or replace Dev URLs in data.

### Ordering and recovery

Target jobs serialize on `site-code-<repository>-<environment>` without cancelling
an active write. Automatic runs recheck the configured source branch before backup/transfer and
before invoking the host controller. An obsolete push cannot silently substitute
a newer commit or deploy its older artifact.

Under the private host lock, `deployment-order.json` records the trusted caller
workflow, GitHub run number/attempt, run ID and source SHA. It is written only
after verified backup, before staging or activation. An older queued run or old
rerun cannot replace a newer attempted release, even after that newer run failed
and recovered. A retry of the same run must retain its SHA/run ID and increase
the attempt. An intentional new manual dispatch may select an older feature
branch on Dev; it is a new operator request, not an old queued run.

Automatic recovery uses its original run identity and exact current pointer.
Explicit local receipt-bound rollback remains available and preserves the
ordering record. Do not delete the record to unblock a stale run. Keep the caller
workflow path stable; changing its name/path or resetting its run sequence
requires explicit reconciliation of the stored workflow identity. Never rerun
pre-migration workflows: their old pins do not contain the new ordering guards.

## Gates and evidence

1. Resolve exact site/repository/environment; preserve unrelated Git work.
   Reconcile uncommitted site code and unmerged release branches before first
   activation. A prepared workflow does not resolve those branches.
2. Run read-only preflight. Verify SSH host key, WordPress home, active child
   stylesheet and parent template, physical theme path, write permissions,
   private rollback directory, and Updraft backup API/remote configuration.
3. Compare the full deployable tree with the reviewed adoption digest or last
   successful receipt. Unexpected server changes block overwrite. Review the
   diff, preserve necessary changes in Git, and approve a new baseline only
   after reconciliation.
4. Run MRN source QA for the exact commit. Complete task-relevant browser,
   accessibility, API, performance, and integration acceptance on that site's
   runtime; static source QA and HTTP smoke do not replace that evidence.
5. Immediately before a runtime write, create and verify a fresh labeled
   database-only Updraft backup sent to the configured remote storage, under
   normal retention. Keep labels within Updraft's 40-character limit. Do not
   accept merely queued/running output. Kinsta and other provider-specific
   exceptions require their separately approved adapter; this initial adapter
   fails closed when Updraft cannot satisfy the policy.
6. Preserve the current code/manifest and rollback pointer in private storage,
   stage and verify the immutable payload, then activate it atomically under
   the asset release contract. Refresh only affected cached HTML; preserve
   unrelated page/object/transient/static-asset caches. Verify installed hashes,
   exact public home/REST responses, and the normal public pages' released asset
   URLs and decoded file checksums. A redirect, challenge, or 401/403 is not
   success. Origin-only verification does not prove a public asset release.
7. Retain a receipt containing repository/commit, environment, target identity,
   backup nonce, old/new tree and manifest digests, rollback location, affected
   HTML/invalidation evidence, and public asset URL/checksum verification.
   Report partial/failing runs; never label transport alone as verified.

GitHub serializes each site's deployments with cancellation disabled. Disable
the old deployment workflow when adopting the new one so two paths cannot
write the same destination. Preserve old workflow code in Git history.

Prefer Git metadata outside the public document root. An existing theme-root
Git checkout may remain in place when it owns only the child theme and exact
public `.git/HEAD` and `.git/config` requests return 403/404 without redirects.
The helper verifies that protection before backup or deployment; it never reads
or displays those files' contents. A whole WordPress checkout is not a valid
site-code deployment target.

WP Engine's SSH Gateway discards files outside `/sites/<environment>` when a
session ends. For that provider only, use
`/sites/<environment>/_wpeprivate/mrn-site-deploy/<target>` for persistent private
rollback storage. The helper requires the matching WP Engine SSH host/account,
the physical protected path, private filesystem permissions, and a 403/404
without redirect for an existing provider-private file before a deployment.
It never reads that file's contents. This is the provider's documented
HTTP-blocked storage, not an arbitrary exception for folders under WordPress.
See [WP Engine SSH storage](https://wpengine.com/support/ssh-gateway/) and
[protected directories](https://wpengine.com/support/wp-engines-security-environment/).

## First setup and server changes

New CloudPanel sites can use the [post-bootstrap Dev enrollment controller](MRN-DEV-DEPLOYMENT-ONBOARDING.md).
It creates the private site repository, installs these thin wrappers, qualifies
Dev through the same shared pipeline, and proves an ordinary push before handing
the repository to developers. Host installation and service credentials are
required; this source capability does not enroll existing sites automatically.
Live remains a separate, authorized qualification step.

For an existing CloudPanel Dev site, use the
[explicit adoption procedure](MRN-DEV-DEPLOYMENT-ONBOARDING.md#enroll-an-existing-cloudpanel-dev-site)
with its existing private GitHub repository and reviewed main SHA. The
controller compares the installed child to that commit and installs Dev-only
wrappers in a descendant commit. The operator arms automatic Dev only after
the shared qualification and rollback exercise pass.

Deployment readiness belongs **before launch**, alongside DNS/TLS, backup,
forms/mail, cron, indexability, cache, and runtime acceptance. For already-live sites, complete it as post-launch onboarding.

When a site changes servers:

1. Pause deployment dispatches; record the old connection, last deployed SHA,
   runtime tree, database/content cutover plan, and rollback window.
2. Provision the new server's WordPress runtime, provider configuration,
   database/media, backup policy, least-privilege deploy account, and private
   rollback directory through the authorized migration process. This source
   deploy does not provision or migrate a whole site.
3. Update the existing `live` environment with the new verified origin, port,
   account, root, host keys, template, and canonical URL. Set `DEPLOY_READY=0`.
   Retire the old adoption digest/receipt only after preserving its evidence.
4. Test origin/preview access before DNS changes and reconcile the migrated
   theme with the source commit. Run preflight and the verified backup gate;
   perform a controlled code deployment through the approved launch workflow.
5. Cut over DNS and verify canonical URL/TLS/redirects, REST, critical journeys,
   indexability, forms/mail, and commerce behavior. Then authorize and record
   the new deployment baseline and set `DEPLOY_READY=1`.
6. Update Local Hub's separate Live and Dev metadata, Production Hub/runbooks,
   and MainWP exact-domain connection; fresh-sync and read back. A stale local
   `liveUrl` pointing to `mrndev.io` must never decide a production destination.
7. Revoke the retired server's deploy access after the rollback window. Keep
   only the agreed backup/code recovery evidence under the retention policy.

Routine rollback deploys a reviewed previous immutable commit through the same
backup gates. Restore its matching manifest and code atomically, retain both
asset generations, refresh only affected HTML, and verify public URLs/hashes
again. If a legacy partial transfer left drift, use the recorded private code
archive under an explicit recovery operation and verify hashes. Do not restore
a live commerce database merely to undo code.

## Activation record

Keep client-specific source reconciliation, target inventory, connection
readiness, and verification receipts in the site's private repository and
operational records. The standard itself does not authorize source merges or
site writes. Activation is complete only after the configured workflow has
passed preflight and an authorized verified deployment for that environment.

References: [GitHub deployments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments),
[environment protection availability](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments),
[MRN concurrent development](MRN-CONCURRENT-DEVELOPMENT-POLICY.md),
[backup policy](../stack/BACKUP_POLICY.md).

## Formal MRN policy and pilot

The [MRN Git, Environment Deployment, and Asset Release Policy](https://docs.google.com/document/d/1xAnhiuhPxNvMItxaARB_sZxi1phByUBPS4rvKDumH0Q/edit)
is filed in the MRN Policies folder. Trilliant was the first Dev pilot. Its
Live environment remains disabled; Phase 2 must not be published by deployment
infrastructure work. The next authorized v1 targets are Gloves, Freedom House,
and SWC Care Partners, preserving their launched child-theme code.

The builder, asset URL adapter, and public HTTP checksum verifier are candidate
components. The CloudPanel Dev controller can activate only a previously
adopted, explicitly enabled child theme. Live writes require an explicit qualified provider adapter and an enabled
environment readiness switch.
Kinsta preflight uses its native API to verify environment identity and backup
access; production never falls back to Updraft.

The candidate caller now requires a successful build before either target job.
The build returns its immutable GitHub artifact ID and tar SHA-256; both target
jobs download that same artifact from the same run and independently verify it
before configuring site access. The expected digest comes from the build output,
not a sidecar downloaded beside the tar. Verification covers the source identity,
complete file inventory, asset manifest, content-addressed generation, URL maps,
and synchronized theme/static bytes. Unsafe paths, links, duplicate archive/JSON
entries, missing files, and checksum mismatches stop the run without extraction.
Read-only target preflight records this verified artifact and compares its built
theme inventory with the target; it does not rebuild source. Source-only CLI
preflight remains available for initial adoption inventory and cannot deploy.

A theme can declare exact-path stylesheet alternatives in `mrn-asset-routes.json`:
`{"schema":1,"stylesheet_routes":{"/":["style-home.css","style.css"]}}`.
The builder validates CSS sources and copies the declaration into the immutable
asset manifest. Undeclared paths still require `style.css`. HTML and browser
checks require an applied stylesheet from the declared alternatives and verify
its normal public URL and exact bytes; a preload alone does not qualify.
The browser adapter sends each declared route as QA Engine
`mrn.release-proof/v1` `stylesheet_alternatives[url]`, with built filenames
from that route only. At least one approved sheet must be DOM-applied and
observed with matching manifest bytes and checksum. Undeclared paths retain
the required `stylesheets[url]` full-sheet contract. Existing required-all
consumers keep that meaning; supplying both maps requires both contracts.

Optional `stylesheet_contexts`, `stylesheet_subsets`, and `stylesheet_bundles`
extend that existing route declaration. A context names required and absent
WordPress body classes. A subset removes only selectors proven impossible by
a positive, absent body class in the leftmost compound; descendant classes,
negations, interactive states, uncertain syntax, declarations and retained rule
order stay intact. Sites must establish that the declared classes are body-owned,
not arbitrary component/state classes. Unknown contexts keep their full sheet.
`mrn_site_release_stylesheet_matches_body()` checks the immutable context against
the current `get_body_class()` result; it does not select a route automatically.

Bundles concatenate declared CSS sources in order, within the same directory,
so relative dependency URLs keep their meaning. Imports, charset directives,
missing sources, existing-file collisions and unsafe paths fail the build.
Generated editable-form derivatives, minified counterparts, checksums and the
context declaration travel in one immutable artifact. The original full CSS
remains available. A site adopting a bundle must preserve native dependency and
inline-style ordering, qualify fallback behavior, and compare full-page and
interactive rendering at phone, tablet and desktop widths. This contract does
not permit purging CSS from initial-load coverage or asynchronous overlay styles.

The Dev adapter snapshots the original child theme and changes only its public
`functions.php` to a stable loader. Original public assets remain byte-for-byte
unchanged. New code is stored privately; new static assets use immutable public
generation paths. Each PHP request captures one physical code directory and
matching asset manifest. Atomic `current.json` replacement selects the next
release; rollback selects the retained prior release through the same verified
backup gate. First-adoption compatibility failures restore the original public
bootstrap. No database restoration is part of code rollback.

The current cache adapter requires fresh proof that WordPress and CloudPanel
page caching are off and canonical first/warm Cloudflare responses are DYNAMIC
or BYPASS. In that configuration HTML needs no purge. Enabled/unknown HTML
caching blocks activation until a scoped provider adapter is qualified. Object
caches, transients, unrelated HTML, and old static generations are preserved.

The GitHub target checks browser-loaded dependency checksums at three viewport
sizes and runs site layout contracts. A failed browser/layout acceptance rolls
back with a new verified backup. Dev runs API, functional browser and accessibility
checks, with performance and Core Web Vitals probes explicitly disabled. Speed
testing runs only on Live. Unresolved Dev functional findings prevent release
approval, even when the Dev testing deployment itself succeeds. Live runtime QA is blocking, with automatic
code rollback on failure. Cross-run reuse of a Dev-qualified artifact remains
future work; v1 builds once per dispatch and Both uses the same artifact.

Update site wrappers from the complete reviewed template, not only the tooling
SHA. Trilliant's legacy uploader must remain disabled after first adoption,
because its rsync overwrite would destroy the stable loader. Preserve its
current Phase 2 branches and do not publish current main to Live.

Artifact transfer follows GitHub's documented
[reusable workflow outputs](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-outputs-from-a-reusable-workflow)
and [download by artifact ID](https://github.com/actions/download-artifact/tree/v4#download-artifacts-by-id).

## Live host adapters (v1)

`DEPLOY_HOST_PROVIDER` selects `nexcess`, `wpengine`, or `siteground` explicitly.
The default `cloudpanel` adapter remains restricted to Dev. Unknown providers,
identity mismatches, unverified storage, missing backups, or unqualified cache
configuration stop activation. `DEPLOY_READY=1` is set only after adoption,
public asset checks, a rollback exercise, and required runtime QA pass.

Private release paths are resolved on the destination. The stable bootstrap
resolves storage relative to WordPress so SSH/FPM chroot aliases do not select
different releases. WP Engine uses its account-bound `_wpeprivate` storage and
requires a public HTTP denial probe; other adapters keep storage outside the
WordPress root. State must belong to the site owner, have mode 0700, and share
the theme filesystem. Existing public asset files are never overwritten.

Globally loaded child assets affect the site's public HTML routes. The controller
records public WordPress permalinks, archives, taxonomy URLs, explicitly verified
pages, and (on Nexcess) existing cached pagination routes before activation.
Nexcess uses Cache Enabler's exact-page operation; WP Engine uses anchored host
and path Varnish purges; SiteGround uses its dynamic-cache URL API with child-path
purging disabled. SiteGround file caching requires separate qualification and
blocks this v1 adapter. No object-cache flush, transient deletion, static-asset
purge, or cache operation against another hostname is permitted.

An edge that retains affected HTML must serve the released asset references
within the bounded public verification window. Public HTTP checks pace requests
to each origin at one per second, retaining separate first/warm reads and exact
manifest checksums. HTTP 429 alone receives up to four attempts and 120 seconds
of total backoff: a valid numeric or HTTP-date `Retry-After` is honored in full,
otherwise waits are 15, 30 and 60 seconds. A delay beyond the remaining budget
fails closed rather than retrying early. Exhaustion is not restarted by the
cache-propagation loop. Failure/recovery receipts retain safe URL, status and
Cloudflare identifiers without response bodies, cookies or query secrets.
The controller retries ordinary
public requests for up to 120 seconds; it never treats cache-busting queries or a
CAPTCHA/challenge response as release proof. A failed verification restores the
previous code selection and refreshes the same HTML scope. Prior immutable asset
generations stay available for cached pages and rollback.

This file describes the implementation contract, not a completed site rollout.
Record each environment's evidence separately. Unsupported cached routes or
additional HTML cache layers must be qualified before enabling that environment.

## Release-tag adoption

The standard team interface is ordinary Git, including a Git GUI. Do not require
GitHub CLI installation or access to the Actions dispatch screen. Routine pushes
to the configured branch remain automatic Dev only. A newly created and pushed
`deploy-dev-<unique-id>`, `deploy-live-<unique-id>` or `deploy-both-<unique-id>` tag
is an explicit release request. Live/Both never follow an ordinary branch push.
The suffix contains 1–64 ASCII letters, digits, dots, underscores or hyphens,
starting with a letter/digit. Push one release tag at a time. GitHub does not
emit tag push events for bulk pushes of more than three tags.

The no-secret `site-push.yml` signal now declares a GitHub-generated run name
containing the full ref, source SHA and push creation/deletion flags. The trusted
receiver on `main` verifies the source signal file byte-for-byte against its
pinned shared template before trusting this metadata. It never executes source
code or consumes an upstream artifact to choose a destination. Commit-message
commands and modified signal workflows cannot authorize a release.

The receiver resolves annotated or lightweight tags and binds the original tag
object, source commit and requested destinations. Live/Both require current
`main`. Dev tags may select feature work only when it includes current main.
Tags are rechecked before backup/transfer and activation; moved tags and stale
main releases fail closed. Per-environment serialization and durable deployment
ordering remain in place, with the source signal sequence also recorded so an
older signal completing late cannot replace a newer release. Both uses one
artifact, Dev before Live. Existing backup, readiness, retained asset, scoped
HTML cache, atomic activation, runtime verification and rollback gates remain.

Upgrade each consumer explicitly:

1. Record current repository SHA, wrappers, auto-Dev cutoff, environment values,
   secret names and successful deployment receipts. Preserve work in progress.
2. Unset `MRN_AUTO_DEV_AFTER` during installation; leave
   `MRN_RELEASE_REQUESTS_AFTER` unset. This prevents installation pushes from
   releasing pending site work. Existing runtime code remains in place.
3. Install the exact `tools/site-deploy/site-push.yml.template` at
   `.github/workflows/site-push.yml`. Only substitute the configured automatic
   Dev branch in `branches: [main]`; do not customize steps or run-name. Sites
   with a phase branch need the matching signal on that source branch too.
4. Update the existing thin `.github/workflows/site-deploy.yml` wrapper to the
   reviewed immutable shared SHA in **both** `uses` and `tooling_ref`. Add
   `release_requests_after: ${{ vars.MRN_RELEASE_REQUESTS_AFTER }}` and set
   `live_enabled: false` for Dev-only sites. Preserve identities, provider
   configuration, source paths, secret mappings and preview protection.
5. Run source acceptance and read-only preflight for each intended environment.
   A missing `DEPLOY_STATE_DIR`, QA engine credential, verified remote backup,
   or qualified atomic baseline is a blocker. Qualification must reconcile
   server-only source first, then verify backup/activation/rollback behavior.
6. After merging, wait until the installation **MRN source push** run is
   registered and its original `created_at` is known. Then set both cutoffs to
   a later current UTC timestamp
   (`YYYY-MM-DDTHH:MM:SSZ`). Selection uses the original signal creation time,
   so delayed installation callbacks and reruns remain ineligible. Do not arm
   immediately after the merge API returns: GitHub may create the source-signal
   run a few seconds later. For an intentional ordinary-push pilot, explicitly
   record that the reviewed setup merge is the authorized deployment source.
7. Prove a future ordinary push reaches Dev and a deliberate tag request chooses
   its intended destination. Check exact deployed SHA, verified backup, public
   hashed CSS/JS checksums, browser rendering and REST health. A green signal
   alone is not deployment evidence. Enable only destinations actually qualified.
8. Update the site's `DEPLOYMENT.md` with URLs, branch, available targets, shared
   pin, simple GUI steps and evidence links. Existing older workflow pins retain
   their old behavior until updated; no fleet adoption is implied.

GitHub dispatch remains available for operators and manual same-repository
`source_branch` selection on Dev. The tag interface does not bypass environment
protection rules or make a Dev-only site Live-ready. No database/content migration
is part of a code release. See the [team quick start](MRN-DEPLOYMENT-QUICK-START.md).
