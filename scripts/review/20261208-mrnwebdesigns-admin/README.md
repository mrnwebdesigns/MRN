# MRN Web Designs admin pilot review tooling

**Deployment is paused.** This branch is a draft source review, not an installed
release. Claude owns the existing review-package rollbacks on
`mrnwebdesigns.mrndev.io` and installation of Fleet/base theme 1.6.21.
Do not reuse, modify, roll back, or reinstall those private packages from this
task. A future installation requires a new owner go-ahead.

The ongoing source is `codex/admin-theme-20261209`. Keep later feedback on the
same branch and PR. See the [consolidation record](../../../docs/admin-theme-consolidation.md)
for archived receipts, QA, blockers and preservation details.

## Future reinstall on Fleet 1.6.21

Only after the owner authorizes reinstallation:

1. Follow `docs/MRN-DEPLOYMENT-QUICKSTART.md`. Confirm Claude's rollback is
   finished, Fleet 1.6.21 is installed, the pilot is disabled, and the exact
   development host/owner are `mrnwebdesigns.mrndev.io` /
   `mrnwebdesigns-stack`. Reconfirm active child `mrnwebdesigns-child` and parent
   `mrn-base-stack`.
2. Use the approved site-owner route to take a **fresh read-only before-snapshot**
   of `wp-content`, including the three component directories, the absent/present
   bootstrap, and all four parent-theme files listed in `deploy.py`.
   Never reuse a snapshot or rollback directory from an earlier review round.
3. From clean committed MRN Engine source, build a new private package:

   ```sh
   python3 scripts/review/20261208-mrnwebdesigns-admin/build.py \
     --before /private/fresh-fleet-1.6.21-wp-content \
     --output /private/new-admin-theme-candidate
   ```

   A full build rejects missing or changed theme files against reviewed main
   `0ae5fc21b7e063334ed70a7efb5b38f8bd88813f` (base theme 1.6.21).
   It includes the two helper changes **and** `functions.php`/`style.css`,
   preserving main's Swipe Cards and keeping both theme version declarations at
   1.6.22. If Fleet has moved on, reconcile and qualify the source/baseline first;
   do not weaken this check.
4. Review the manifest and archive checksum, stage outside the public WordPress
   root using registered alias `cloudpanel-mrnwebdesigns-stack`, then run the
   new package's `deploy.py check`.
5. The authorized `deploy.py install` must create and verify its own freshly
   labeled, remote S3 database-only Updraft backup immediately before writing.
   Failed backup, changed hashes, wrong host/owner/environment/theme or stale
   transaction state prevents installation. Bootstrap activation is last.
6. Verify installed hashes and versions, WordPress/REST health, public pages and
   login, then signed-in navigation and native save/reload on desktop/tablet/
   mobile. Record CPU and save latency separately; transport success is not
   qualification. Keep Fleet gates closed until the remaining blockers close.

The package changes only the three components, four reviewed parent-theme files,
and `000-mrn-admin-editor-pilot.php`. It does not activate a theme or mutate
authored content. All source docs/tests and run evidence stay out of the payload.

## Recovery and subsequent updates

Each new package owns its own manifest, before-files and transaction receipt.
Its `deploy.py rollback` verifies installed candidate hashes, takes another
verified remote database backup, and restores its exact before-state including
theme version files. Do not use a new package to roll back an older package.

For an already enabled pilot, `--update-component mrn-admin-ui-css` (repeatable
for coordinated component updates) excludes the theme and bootstrap and preserves
the existing opt-in on rollback. This option is **not** the first reinstall after
the current rollback.

The exact-host development bootstrap is opt-in. An existing false
`MRN_EDITOR_EXPERIENCE_ENABLED` wins. Removing the bootstrap disables the pilot
presentation; it does not revert the two ungated parent-theme helpers.

## Offline verification

```sh
python3 -m unittest discover \
  -s scripts/review/20261208-mrnwebdesigns-admin -p 'test_*.py'
```

The tests cover package scope, complete version metadata, the 1.6.21 snapshot
guard, duplicate selectors, install/rollback, failure recovery, symlinks, replay,
drift and backup refusal. They use temporary fixtures and never connect to dev.
Historical 20261103/20261104 tools are retained for traceability, not substituted
for this reinstall workflow.
