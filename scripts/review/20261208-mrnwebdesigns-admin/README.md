# MRN Web Designs admin team review

This is the explicitly requested installation of the admin editor pilot on
`https://mrnwebdesigns.mrndev.io`, using the dedicated site owner
`mrnwebdesigns-stack`. Production and other hosts remain excluded.

The candidate comes from the reconciled pilot branch. It is a bounded team
review, not Fleet qualification. Whole-editor CPU, residual native-save latency,
and separate Hub provisioning/restart qualification remain open.

## Scope and preparation

Use MRN Engine for source, QA and packaging. The site-owned child theme remains
`mrnwebdesigns-child`; its parent remains `mrn-base-stack`. Preserve content,
plugins, settings and credentials. The explicit package contains changed runtime
files from Admin UI CSS, Editor Lockdown and Dashboard Support; two previously
reviewed parent helpers; and an exact-host development opt-in MU bootstrap.

The target's three existing component directories and the two parent helpers
were compared against shared main `6993356392ed6c69a96f79b8d4a6510963c2efe0`:
every existing file matched. A fresh installation check still refuses drift.
The builder omits unchanged files and all tests/docs.

From clean committed task source:

```sh
python3 scripts/review/20261208-mrnwebdesigns-admin/build.py \
  --before /private/target-wp-content-snapshot --output /private/candidate
```

Transport through registered alias `cloudpanel-mrnwebdesigns-stack` using the
approved Infisical-backed SSH loader. Stage outside the public WordPress root.
Verify the archive checksum, then execute the candidate's `deploy.py check`.

## Installation and recovery

`python3 deploy.py install` checks exact host, owner, development environment,
active theme, all before/after hashes and PHP syntax. It calls the unchanged
canonical `tools/site-deploy/backup.php` helper to create and verify a freshly
labeled remote database-only Updraft backup. A failure prevents activation.

The private transaction receipt records the source commit and file hashes.
Original files are retained in the private rollback directory. Dependencies
install before entrypoints and the opt-in bootstrap installs last. Automatic
failure recovery restores changed files. `python3 deploy.py rollback` requires
an installed receipt and unchanged candidate files, makes another verified
backup, and restores the complete original inventory.

For emergency opt-out, remove only
`wp-content/mu-plugins/000-mrn-admin-editor-pilot.php` through the authorized
backup-gated workflow. An existing false `MRN_EDITOR_EXPERIENCE_ENABLED` constant
also wins. Do not silently rewrite a partially completed transaction.

## Verification

Run the isolated deployment transaction tests and focused host/editor/login
regressions, plus the MRN QA commit gate and full component QA. Post-install
verification must check the exact installed hashes, WordPress boot, active theme,
REST health, public page/login responses and authenticated admin workflows.
Record unavailable runtime checks honestly; source QA alone does not prove
browser compatibility with this site's newer ACF and WPForms versions.

## Installed review status

Candidate `40a6c8ddc0ac084ad27c5d8ed6aa33c78080cda1` was installed on
2026-12-08 after a verified S3 database backup. All 26 installed hashes match.
The [installation receipt](installed-review.json) records the exact inventory,
backup evidence, QA results and remaining gates.

Public homepage/login smoke and accessibility passed. Login checks passed at
desktop, tablet and mobile widths in both light and dark modes (12 checks).
Authenticated admin/editor/save checks are pending sign-in; this is not a
release/Fleet signoff. The target browser remains at its normal WordPress login.

## Subsequent component-only review update

For an already enabled pilot, `build.py --update-component mrn-admin-ui-css`
limits the candidate to changed runtime files in that component. The manifest
records `pilot_before: true`; checks and rollback preserve the existing opt-in
bootstrap. All hash, backup, lock and recovery gates still apply. This does not
authorize any additional host or change the original installation receipt.

For a coordinated Admin UI/Editor Lockdown update, repeat the selector:

```sh
python3 scripts/review/20261208-mrnwebdesigns-admin/build.py \
  --before /private/target-wp-content-snapshot --output /private/candidate \
  --update-component mrn-admin-ui-css --update-component mrn-editor-lockdown
```

Repeated selectors are deduplicated. Only the selected components' changed
runtime files are packaged; the opt-in bootstrap and parent helpers are excluded.
The transaction still verifies all file hashes and requires its own fresh remote
database backup before installing.
