# MRN site release contract v1

`mrn-site-release` coordinates one WordPress target and one immutable release per run. Its adapter uses the existing site-owner transport, verified backup, atomic activation and public QA paths. Adoption is per adapter and environment. Existing workflow callers can keep their current tooling pin until qualification is complete.

## Build from the reviewed commit

Pin the shared tooling commit and Python 3.11 or newer. Install `release_v1/requirements.txt` in the build and deployment runner environments. Build the site's existing immutable code artifact from an exact committed SHA. For enrolled child themes, use [build_release.py](../build_release.py). Pass the resulting code artifact to the v1 packer. The code archive's format and source provenance are enforced by the adapter.

```sh
mrn-site-release pack --repo . --source-sha "$SOURCE_SHA" --code code.tar --output release.tar
mrn-site-release inspect --archive release.tar --sha256 "$ARTIFACT_SHA256" --source-sha "$SOURCE_SHA"
```

Pass the outer SHA-256 from the trusted build result to the deployment runner via its authenticated job or broker. Retain the exact artifact privately for resumed activation and migrations. The v1 tar contains `manifest.json`, `code.tar`, and private `migrations/` members. Only the code payload is passed to the code store. Content scripts and approved inputs stay outside the public tree.

For a repository retaining a previous migration contract, the builder can
reserve `migrations.json`, `media/` and top-level scripts beginning with an
explicit `--migration-prefix v1-...` in `scripts/content/`. Every member of
that scope must still be declared. Other paths stay with the legacy workflow.
This changes build selection only. The output is the same v1 envelope and is
verified by the original v1 runner.

Keep all deployment inputs under `scripts/content/` in the site Git repository. Start with [the sample declaration](examples/migrations.json) and [WordPress migration](examples/hero-v1.php). Every listed script and image must be an exact regular Git blob. Each migration has an immutable ID, a same-named PHP script, an explicit environment allowlist, an image list and the exact public paths its edits affect. Preserve declaration order for dependent migrations. Use a new ID for a correction. A code-only release can omit the directory. Unreferenced files, symlinks, unsafe paths, duplicate members, invalid image content and limit violations block packaging or preflight. All image paths declared by a migration must be used through the supplied import function.

Defaults are 8 MiB per image, 32 MiB total migration files, 4,096 pixels on either edge, and 16 million pixels per image. V1 accepts single-frame JPEG, PNG and WebP with matching extensions. Reports include file and bundle bytes, image dimensions, detected format and SHA-256. The default optimization suggestions are 500,000 bytes or 2,000 pixels on the longest edge. Use a JSON policy with keys such as `file_bytes`, `bundle_bytes`, `width`, `height`, `pixels`, `formats`, `recommend_bytes` and `recommend_edge` with `--limits` for build inspection. Set the receiving target's protected `Limits` independently. Hard ceilings are 32 MiB per image, 128 MiB per migration bundle, 8,192 pixels on either edge, 32 million pixels per image, 256 KiB per script and 512 content files.

## Install and qualify an adapter

Use the [reference host adapter](examples/adapter.py) for an already enrolled atomic child-theme store. Its provider interface identifies the functions every site workflow must supply. Install a protected Python configuration module whose `configure()` returns `adapter`, a `Target`, an absolute owner-only `journal` directory and an optional `policy` dictionary for the shared controller. Put the journal outside all public trees, on a durable filesystem with reliable exclusive locks and atomic file replacement. Give each target a stable journal and provision a persistent 32-byte hex-encoded `MRN_RELEASE_RECEIPT_KEY` from the runner's secret store. Keep the key, receipts, provider credentials, backup artifacts and WP-CLI logs private. Back up the key and journal together. HMAC authenticates receipts to operators who trust this runner and key.

- Authenticate the deployment principal and bind the exact repository, reviewed source, trusted artifact digest, target and requested action in `authorize`. Derive the owner and deployment ID from the authenticated workflow or operator. Verify push or promotion order, and require an explicit production approval independent of staging. Pin the adapter, provider configuration and shared tooling outside artifact-controlled paths.
- In `identify`, verify the actual WordPress origin and environment, account, site or environment ID, owner path and site-owned code surface via the enrolled provider. `current` reads the installed immutable code ID. The forward ID is the enclosed code SHA-256 and each baseline must have a retained, verifiable rollback ID. Checks and backup evidence must come from the exact environment. `preflight` verifies the code payload and returns `passed`, `source_sha`, `code_sha256`, `target` and an `evidence_id` for the existing source and runtime qualification gates. Local adapters supply `local_health_options()` for an optional service-state function and health thresholds.
- In `backup`, use the qualified database-only remote Updraft path for shared MRN WordPress, or the explicitly approved provider alternative under its stricter rules. Existing [backup.php](../backup.php) can issue and verify an Updraft receipt. Derive its label or provider idempotency key from the deployment challenge. Return exact `target`, `challenge`, `nonce`, `verified_at` as a Unix timestamp, `database_verified: true` and, for shared environments, `remote_verified: true`. Recheck recoverability by exact nonce in `verify_backup`. V1 also requires a verified database snapshot for an adapter adopting this combined workflow locally. The broader Local Hub remote backup exception remains available in other workflows.
- Delegate activation and rollback to an immutable store with compare-and-switch semantics. Every mutating provider call must be synchronous and fenced, or expose durable job identity and reconciliation. Pass the supplied lock descriptor into child processes that can outlive the command. `quiescent` must check that earlier writes are settled before recovery. Retire competing deploy entry points or route them through the same persistent target lease. Recheck the target at the provider boundary for each write.
- Use the site QA plan for browser URLs, selectors, viewports, loaded asset checksums, accessibility and performance. The example [browser proof](examples/header-proof.mjs) shows the release-header check and [pacing helper](browser.mjs) protocol. Include the provider's qualified read-only cache bypass if needed to prove the newly active release before refresh. Approve only required resource origins and block service workers. A proof returns `{passed, release_id, urls}` for the exact requested pages. A provider 429 or a 503 with `Retry-After` is persisted as throttling, with a resume time. The controller permits up to three browser attempts and 30 seconds of provider wait per invocation by default.
- Use exact HTML cache keys/variants for the union of the code paths and selected migration paths. Reuse [cache_policy.py](../cache_policy.py) and the provider's qualified cache adapter where applicable. `refresh` acknowledges the exact list. Final `verify` reads normal public URLs and must verify expected migration data, media delivery, code identity and applicable site QA before returning the same result shape as proof.
- Qualify the target in a disposable or expressly approved environment before switching traffic. Exercise the interrupted activation, stale ownership, backup recovery, throttled browser proof, replay, cache scope and retained-code rollback paths. Test WordPress uploads and generated image sizes under the provider's actual filesystem, image editor, CDN and offload configuration. Authorize and qualify production as a separate target.

Trusted site migration closures resolve a stable WordPress record or fail on ambiguity, use WordPress or ACF APIs, read back the resulting field, and return `true` only when the intended state is verified. Keep reruns safe if a command stops mid-script. Use runtime URLs from WordPress. Retain replaced attachments. The WP-CLI runner verifies committed image bytes and uses a migration-owned attachment that can be found again after a stop. It verifies generated metadata and records a per-target WordPress fingerprint and attachment IDs. Completed replay rechecks its attachments and skips the closure. A different fingerprint for the same migration ID blocks. General-purpose PHP must be reviewed before approval because it executes with the WordPress owner's privileges.

### SiteGround assets and public media proof

The generated `mrn-release-assets.php` excludes only manifest-owned child handles
from native SiteGround minify/combine rewriting. Include it once; provider filters
are shared helper logic, not code to duplicate in each site. Parent/plugin assets
and native HTML-cache refresh keep their existing behavior. Shipped nested assets
such as `css/vendor` are part of the immutable generation. Root dependency and
development directories remain excluded. The code builder verifies its candidate
archive before exclusive publication and never replaces another output.

Final QA Engine requests may include `resources`, keyed by canonical same-origin
URL. Each record supplies `sha256`, `bytes`, and a nonempty `required_on` subset of
the proof page URLs. QA Engine must observe the resource on each required page,
on every device and first/warm sample. Wrong bytes or a missing reference fail;
the verifier never force-fetches an absent image to manufacture a passing page.

Derive expected originals from the immutable migration manifest and verified
attachment receipt. When the provider negotiates native WebP or another generated
representation, retain the original and verify its checksum separately. Bind the
derivative's format, dimensions, byte count and checksum to that exact original,
attachment and migration using trusted native evidence. Keep this mapping in a
protected signed receipt. A checksum copied only from a public response is not
provenance and cannot make an unknown or stale representation acceptable.

## MainWP deployment snapshots

Use this path only with an explicitly qualified MainWP enrollment. The
Dashboard command runs the reviewed
[mainwp_snapshot.php](mainwp_snapshot.php) below the native MainWP backup
operations layer via WP-CLI. Install the script outside the web root. A
Dashboard-side forced command for the exact site supplies
`MRN_MAINWP_DEPLOY_SITE_ID`, `MRN_MAINWP_DEPLOY_ORIGIN`,
`MRN_MAINWP_DEPLOY_ENCRYPTED_ROOT`, and `MRN_MAINWP_DEPLOY_HUMMINGBIRD=0`
from protected configuration. Confirm the exact site is outside the
Hummingbird cohort and the physical private backup root is on encrypted
storage before enrolling the connector. Select a WordPress identity with
backup permissions for only that site. The command accepts one request on stdin and returns one JSON response
on stdout. The runner gets no general Dashboard shell or WordPress credentials.

Compose the site's already qualified v1 release adapter in protected runner
configuration. This example uses an installed, exact-target connector with
strict SSH host-key verification and a Dashboard-side forced command.

```python
from release_v1.mainwp_backup import MainWPDeploymentBackups

adapter = MainWPDeploymentBackups(
    qualified_site_adapter, target, mainwp_site_id,
    ("/path/to/protected/mainwp-deployment-backup-connector",),
    hummingbird=False,  # Verified from protected enrollment.
)
```

The controller binds the snapshot to the exact MainWP site and origin,
deployment ID, challenge, purpose, and SHA-256 of the approved deployment
plan. It independently reads the snapshot before writes and enforces the
provider's immutable 15-minute lease before the first activation or
rollback write. Readback after expiry can still verify recovery evidence
without renewing the lease. A failed or interrupted deploy keeps its
snapshot. The controller records cleanup in the signed deployment journal. Successful final
verification, verified rollback and an explicit pre-activation abort trigger
local cleanup. A cleanup failure is retried with `mrn-site-release cleanup`
using the original adapter and request. Activation and verification are not
repeated by that command. Scheduled tasks and their remote copies are outside the cleanup scope.
Qualify the helper and connector together and reconcile any in-flight
legacy snapshot requests before upgrading their protocol. Keep other
providers and site cohorts on their existing approved gates.

Qualify on a dedicated staging enrollment. Verify that the provider can
produce a readable database snapshot with no upload jobs, that a failed
backup blocks activation, that a failed public proof preserves the archive,
and that successful final proof or verified rollback removes only the
deployment snapshots. On a MainWP upgrade, repeat staging qualification
before adopting its backup internals.

### Guarded maintenance envelope

A guarded maintenance operation may use the same helper only through its own
exact enrollment. The protected command sets `MRN_MAINWP_MAINTENANCE_SITE_ID`,
`MRN_MAINWP_MAINTENANCE_ORIGIN`, `MRN_MAINWP_MAINTENANCE_ENCRYPTED_ROOT`,
and `MRN_MAINWP_MAINTENANCE_HUMMINGBIRD=0`. Set
`MRN_MAINWP_MAINTENANCE_ACCESS=inspect` for the read-only observer and
`MRN_MAINWP_MAINTENANCE_ACCESS=manage` for the authorized Dashboard writer.
The writer sends `purpose: maintenance`, with its approved operation UUID
as `deployment_id`, and binds the mechanical maintenance plan digest before
creating the checkpoint. Dashboard and Child both verify the helper's exact
readback before writes. Use the independently qualified observer in the
Child's protected site enrollment. The 15-minute lease and Dashboard-local
recovery proof apply throughout guarded maintenance. Keep ambiguous or failed
archives for operator reconciliation. Release-v1 enrollment does not
authorize guarded maintenance.

## Kinsta backup rotation

Protected Kinsta adapters can compose `KinstaBackups` and `KinstaBackupAdapter`
with their existing qualified activation, cache and QA adapter. The native
snapshot covers files and database; this does not use Updraft or MainWP's
independent Built-In Backups. Example wiring inside the protected `configure()`:

```python
from kinsta import Kinsta
from release_v1.journal import Journal
from release_v1.kinsta_backup import KinstaBackups, KinstaBackupAdapter

# All values below come from protected enrollment and the runner secret store.
# The controller must use this same journal directory and persistent signing key.
native = Kinsta(api_token, site_id, environment_id)
backups = KinstaBackups(native, target, native_target_config,
    Journal(journal_path, receipt_key_bytes), rotate=True,
    protected_ids=milestone_backup_ids)
adapter = KinstaBackupAdapter(qualified_site_adapter, backups)
```

`target.site_id` is the exact Kinsta site UUID. The target's `production` maps
only to native Live; Dev/staging maps only to native staging. Supply the exact
origin, public root, SSH host/user/port and environment in `native_target_config`.
Return `adapter`, `target`, the same `journal_path` and normal controller policy
from the existing protected configuration. Never put `rotate`, protected IDs,
credentials or the signing key in a release artifact. Rotation defaults off.

At five manual snapshots, the helper selects the oldest eligible snapshot by
Kinsta creation time. Eligibility requires both a signed backup ledger record
and its authenticated terminal v1 deployment receipt. Untracked/customer
snapshots, explicit milestone IDs, active/stale/failed/unresolved runs, daily
and system backups are preserved. An MRN-looking tag is insufficient. If all
slots predate enrollment, inspect them read-only and resolve one legacy slot
with the owner; this helper never silently adopts them for deletion.

The controller writer lease serializes rotation and deployment. Intent and
provider job IDs live in the signed `kinsta-backups.json` journal. Deletion must
complete and the selected ID must disappear before creation starts. Each backup
transaction (deployment or explicitly requested rollback) can retire only one
snapshot. Known pending jobs resume by ID after the normal
controller `recover` flow; no repeated DELETE or POST is sent. An interrupted
write with no recorded job ID requires provider reconciliation. A replacement
failure prevents activation, while other recovery points are retained. Completed
backup replay verifies and reuses its snapshot; proof-only retry creates none.

`status` adds `backup_provider_status`, including manual count, capacity,
oldest eligible ID, pending operations and the next action. Preflight checks the
same readiness without creating/deleting a snapshot. Existing signing keys and
both controller history and backup ledger must persist together.

MainWP or GitHub requests can use this policy through the same protected v1
controller. Installing the helper does not change MainWP's standalone Kinsta
backup button, enroll a client environment, or enable deletion on older atomic
workflows. The older exact Doster owner-managed exception is unchanged.

Provider contracts: [manual snapshots and capacity](https://kinsta.com/docs/wordpress-hosting/wordpress-backups-and-disaster-recovery/wordpress-backups/),
[create/delete API workflow](https://kinsta.com/blog/shell-scripts-kinsta-api/).

## Run and recover

The protected configuration and CI authorization govern each command. Example request:

```json
{
  "deployment_id": "run-123",
  "owner": "oidc:approved-release-runner",
  "target": {
    "repository": "example/site",
    "environment": "staging",
    "site_id": "qualified-provider-site",
    "origin": "https://staging.example.com"
  },
  "source_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "artifact_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "paths": ["/"]
}
```

```sh
mrn-site-release status --adapter /private/config/site_adapter.py
mrn-site-release preflight --adapter /private/config/site_adapter.py --request request.json --archive release.tar
```

Follow `next_command` in status, substituting the original trusted request and artifact where shown. The phase order is **preflight → backup → activate → proof → migrate → refresh → verify**. Deploy and recovery commands return a nonzero exit when blocked. The journal retains authenticated attempt and completion receipts with the target, SHA pair, owner and lock, backup nonce, proof results, migration records, verification URLs and rollback state. The status command reads the actual target and journal without acquiring a write lock. Production commands require `--confirm-target` with the configured origin in addition to authorization.

| State | Action |
| --- | --- |
| Proof failed or throttled | Fix the proof condition or wait until the recorded `retry_not_before` Unix timestamp, then rerun `proof` with the same request. It needs no artifact. |
| Stale lock or interrupted phase | The original run owner runs `recover --confirm-target <origin>` after checking provider jobs. Recovery keeps the lock ID. An already switched release proceeds to proof. |
| Backup expired or disappeared before activation | Run `backup` for the same request before activating. After an interrupted activation, `recover` checks that the provider has settled and reads the active release again. The baseline can proceed with a new verified backup. An already switched release still requires its original restore point. |
| Target drift or identity unavailable | Reconcile provider identity and the pointer against the retained receipts. The journal stays locked. |
| Cancel before activation | Run `abort --confirm-target <origin>` once status shows no interrupted work. |
| Rollback before any selected content attempt | Run `rollback --confirm-target <origin>`. It takes a fresh rollback backup, compare-and-switches to the retained release, refreshes scoped paths and verifies the previous release. |
| Rollback after a content attempt | Keep the evidence and use the site's approved compensation or provider restore runbook. A shared whole-database restore could overwrite unrelated WordPress writes. Record the external recovery and reconcile the target before re-enrollment. |

Treat a stopped local web server, upstream 502, host saturation or unstable performance samples as a failed preflight. Stabilize Local Hub and rerun preflight before continuing.

## Simple execution and reviewed non-Git sources

See [the shared deployment front door](../../../docs/MRN-DEPLOYMENT-QUICKSTART.md).
`mrn-site-release deploy --adapter ... --request ... --archive ...` runs only
remaining authorized phases. Repeating it after proof failure resumes proof;
repeating a completed run performs no writes. Recovery remains explicit.
`mrn-site-release snapshot` imports an explicit reviewed file list into a private
source snapshot without changing or Git-enrolling the client site. Its real
commit and file hashes feed the same QA/build/pack gates.

New adapters call `qa_engine_proof` with a protected pinned QA Engine installation
and manifest-bound request. Provider adapters own the cache-layer inventory and
purge transport, not Playwright or device tests. The reference HostAdapter now
requires `qa_engine_root`, a Path `proof_output`, and a provider
`release_proof_request(request, release, urls)` method. Existing installed adapters
are not replaced automatically. Legacy header-only proof examples remain for
protocol compatibility; they do not qualify the new device/asset contract.

### SiteGround code-only runner

`SiteGroundCodeAdapter` composes the existing SiteGround job route and the
MainWP deployment snapshot helper for one explicitly enrolled target. Configure
the provider, its runner and the controller's same private Journal in the
protected adapter, outside the repository's
site code. The provider still owns target identity, source QA, scoped cache
refresh and ordinary public readback. Legacy SiteGround jobs retain their
approved remote backup gate. A manifest with any content migration is refused
before backup or activation on this adapter.

The runner integration prepares a protected immutable job from the supplied
intent and archive. Its preparation descriptor is exactly `id`,
`manifest_sha256` and `intent_sha256`. The digest is the SHA-256 of canonical
v1 JSON. Pin the actual runner manifest and verified payload with the existing
sealed job approval. Preparing the job cannot activate a release.

Use the existing runner's exact job execution, status, approval and exclusive
writer lease. Under that lease, the approved job must execute the shared
`at_write` guard around its atomic code activation or rollback. Its protected
`holds_job` method independently confirms the approved manifest and intent,
current execution ownership and writer lease. The guard reads the MainWP
snapshot from its protected provider again and enforces its original expiry
after that I/O. Bind the worker's exact target and checksum-verified archive or
retained rollback generation. The write function must atomically compare the
active release against the intent under the same lease. Return the guard's
closed result. Observer or rollout audit receipts cannot substitute for the
write receipt.

The controller signs and records the exact manifest and intent receipt before
starting the runner. An uncertain job cannot be restarted on the strength of a new approval or a
later snapshot. The runner's `quiescent` method must reconcile existing job
state against those signed attempt records before the v1 controller can
recover the recorded intent. Proof failure
preserves the deployment checkpoint and rollback takes a fresh snapshot.
Verified completion and rollback use the existing scoped snapshot cleanup.

A site's runner wiring, approval manifests, protected verifier, cache routes
and actual recovery remain site-owned qualification. The shared integration
does not enroll a site and has no implicit fallback to direct SSH or remote
Updraft. The old route stays active until the exact replacement is qualified.
