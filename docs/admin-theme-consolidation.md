# Admin theme pilot consolidation

## Review source and boundaries

Continue all review rounds on `codex/admin-theme-20261209`, based on main
`0ae5fc21b7e063334ed70a7efb5b38f8bd88813f`. The worktree is outside the
canonical checkout on MRN Engine:

`/home/mrn-server-admin/Development/MRN-workspaces/admin-editor-reconcile-20261208/admin-theme`

This is a draft PR to main. Do not merge or deploy it as part of consolidation.
Claude owns dev's existing private-package rollback chain and Fleet 1.6.21
installation. No dev runtime or private package was accessed or modified here.

## Logical commit groups

1. Shared admin/editor components: all UI, appearance, login, table/actions,
   dashboard, section navigation, nested outline, responsive editor and dark
   surface changes, together with their existing tests/contracts.
2. Parent-theme helpers and performance diagnostics: reapply the two helper
   patches to current main; retain Swipe Cards; update both theme version
   declarations without replacing newer release metadata.
3. Review tooling and evidence hygiene: exact-host opt-in, historical tools,
   guarded fresh-snapshot builder, transaction tests, archive links and ignores.

| Component | Main | Archived pilot | Consolidated candidate |
| --- | --- | --- | --- |
| Admin UI CSS | 3.2.4 | 3.3.12 | 3.3.13 |
| Editor Lockdown | 1.0.34 | 1.0.45 | 1.0.46 |
| Dashboard Support | 1.3.0 | 1.3.2 | 1.3.3 |
| Base theme | 1.6.21 | Older pilot baseline | 1.6.22 |

Plugin headers and their component `stack.lock` versions agree. Main's Stack
release locks, catalog, manifests and release metadata remain untouched; these
are candidate component versions, not a published Fleet release.

## Preservation and evidence

Before modifying source, the latest tip and all seven stacked branch histories
were preserved by pushed annotated tag
[`archive/admin-editor-pilot-20261208`](https://github.com/mrnwebdesigns/MRN/tree/archive/admin-editor-pilot-20261208),
at [`08da02d7cf15c3c744e478b82da51e0b5e9917e9`](https://github.com/mrnwebdesigns/MRN/commit/08da02d7cf15c3c744e478b82da51e0b5e9917e9).
This includes two surface-cleanup commits after the six-branch sequence originally
listed. All 129 pilot-side commits remain reachable.

There are 1,267 original evidence paths under `docs/admin-editor-pilot/` and
`outputs/admin-editor-pilot/`, plus seven later report/receipt files under the
current review script directory. All **1,274 files** were archived outside Git and
compared byte-for-byte against the tagged tree:

- Engine archive:
  `/home/mrn-server-admin/Development/MRN-workspaces/admin-editor-reconcile-20261208/archives/admin-editor-pilot-20261208/evidence.tar.gz`
- Adjacent `manifest.json` records every path, size and SHA-256.
- Archive SHA-256:
  `d8abaacc0de79c8e85b78d7d14563d7aace400f08a7f03e82071ccc85a5b395b`
- [Historical review documentation and screenshots](https://github.com/mrnwebdesigns/MRN/tree/08da02d7cf15c3c744e478b82da51e0b5e9917e9/docs/admin-editor-pilot)
- [Historical review receipts](https://github.com/mrnwebdesigns/MRN/tree/08da02d7cf15c3c744e478b82da51e0b5e9917e9/scripts/review/20261208-mrnwebdesigns-admin)

The new code branch carries all 114 non-evidence delta paths, including old
one-off review tools and performance scripts. Deliberate differences from the
archive are version bumps, updated documentation links, evidence ignores, and the
review builder/transaction changes needed for main's 1.6.21 baseline.
No pilot runtime functionality was intentionally removed. The previously
withdrawn JavaScript optimization stays withdrawn.

Current QA logs, screenshots, and the preservation audit live beside the worktree
under `../consolidation-qa/`. `/outputs/`, the old evidence folder, and generated
review receipts are ignored. Nothing from those folders is added to the PR.

## Qualification and remaining blockers

Full-source MRN QA ran for Admin UI CSS, Editor Lockdown and Dashboard Support.
Every logical commit also has an MRN QA index-snapshot commit-gate proof.

Additional offline/local checks cover:

- Shared surfaces: 14 control families × 12 viewport/appearance combinations,
  plus focus/hover and form-value preservation.
- TinyMCE/ACF editor appearance: eight viewport/appearance combinations;
  content, dirty state and undo preservation.
- Dashboard appearance: eight combinations, Entries regression and zero axe
  violations in the fixture.
- Nested outline names/reveal/lifecycle/content preservation and accessibility.
- Host gate in enabled, disabled and unset modes; public login boundary;
  native/ACF editor routing and asset scope.
- Main's Swipe Cards renderer, including unchanged Keep Tabs/Accordion behavior.
- Offline reviewed-package and transaction regression tests.

These are bounded fixtures using previously captured WordPress/ACF/plugin assets,
not current signed-in dev proof. PHPStan is advisory because this checkout lacks
the configured WP-CLI stub. Semgrep is skipped because no configuration is
available. Live API, signed-in browser, whole-editor performance, remote parity,
backup and deploy-readiness checks are deliberately deferred: this task neither
selects a deployment nor touches dev while its rollback is in progress.
Static API surface/security checks ran.

The draft PR must keep these release blockers explicit:

1. Whole-editor CPU.
2. Residual native-save latency.
3. Separate Hub provisioning/restart qualification.
4. Signed-in editor navigation and native save/reload checks on dev.

**Dormant Fleet proposal:** the three admin/editor components are candidates for
a separately qualified dormant payload: presentation checks the explicit true
switch plus the allowed host boundary; the bootstrap is review tooling, not an
automatically installed Fleet file. Disabled/unset and unrelated-host tests pass.
However, the complete PR is **not entirely dormant**: the parent revision-cache
hook and General Settings description helper are not behind that switch.
Do not ship the combined change to Fleet as “disabled by default” until those
helpers are independently qualified or explicitly gated, and merged-source
promotion/distribution QA passes. An opt-in switch does not close the listed
runtime blockers. Release/Fleet gates remain closed.

## Old refs: removal requires owner approval

All seven refs and their old worktrees are retained. After reviewing the
preservation audit and new PR, the owner can approve removal of:

- `codex/admin-editor-pilot-20261029` — `214a6655bc0269a9d620ca94cf030484a5d68e05`
- `codex/admin-editor-team-review-20261208` — `ed13e7c262052ff578f7e7a67e30fd7e36680e4d`
- `codex/admin-dashboard-dark-20261208` — `2ec18ca37d91e054ecda3a574aa897661187fb4c`
- `codex/admin-editor-dark-20261208` — `7dd0b52717413ca898020e4dcea245b51981da9d`
- `codex/admin-acf-accordion-dark-20261208` — `2d9647b4eeadce6b0be3dc9e2bce4764f4a170fe`
- `codex/admin-editor-fluid-20261208` — `a79d6dbdecb131744dfeccf36917e8e5449f74ae`
- `codex/admin-editor-surfaces-20261208` — `08da02d7cf15c3c744e478b82da51e0b5e9917e9`

Stray Mac worktree:
`/Users/khofmeyer/Development/MRN/.worktrees/admin-editor-pilot-20261029`.

Do not delete or force-push these refs, remove their worktrees, or drop the archive
tag without the owner's explicit approval. No such cleanup was performed here.

## Future dev reinstall

Use the [review workflow](../scripts/review/20261208-mrnwebdesigns-admin/README.md)
only after owner authorization and Claude's completed rollback/Fleet installation.
Take a fresh before-snapshot on 1.6.21, run `build.py` from clean committed source,
review the manifest, run the package preflight, and pass its freshly verified
remote database-only Updraft backup gate before installation. Verify installed
hashes and signed-in navigation/save/reload afterward. Never reuse an old private
package or before-snapshot.
