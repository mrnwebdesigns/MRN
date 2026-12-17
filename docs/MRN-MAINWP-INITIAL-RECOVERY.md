# MainWP initial enrollment recovery

The [Stack backup policy](../stack/BACKUP_POLICY.md) separates initial CloudPanel
recovery, routine MainWP B2 backups and the previously qualified deployment
backup paths. The initial enrollment contract is for exact unpaired private
CloudPanel Dev requests with approved P&P eligibility.

## Protected provider contract

The worker holds the existing exclusive hostname claim and scanner lock.
Verify the physical stage, site owner, WordPress identity, exact database,
network privacy, absence of preexisting Child pairing and P&P eligibility
before admitting it. Use root-owned and non-writable executable paths with
reviewed digests. Provider credentials come from approved custody through
protected stdin or a root-owned file with mode 0600. The worker passes only
the non-secret target and journal identity between phases. The packaged
transport sends the action and a descriptor number as arguments. The
descriptor holds the JSON request. An owner-only credential JSON object
with secret values reaches only the initial checkpoint command on stdin.
The observer reads through its own approved custody route.

- `checkpoint` makes one encrypted full B2 recovery point for the exact
  private stage. Its independently retrieved evidence includes the
  manifest plus the files, wp-config, database and SSH/config archives.
  Their object IDs, paths, sizes and hashes bind to the approved B2 bucket
  and initial-enrollment namespace, ending in the exact hostname and
  request ID. Bind the inspected WordPress and MySQL identities and a
  bounded recovery reference. Verify archive and manifest readability
  using the approved provider's recovery tooling.
- `read_initial` independently reads the remote manifest and object evidence.
  It returns the same normalized fields as the receipt. Either a previously
  written local file or the checkpoint command's initial response requires
  separate provider readback.
- `pair_and_apply_policy` installs and pairs the approved Child through a
  protected Dashboard route, applies the exact daily, weekly and monthly
  tasks and verifies one full native B2 snapshot. Admit the new site ID
  resolved from the exact canonical URL.
- `read_mainwp` reads the exact paired site, its tasks, the encrypted
  snapshot, its readable offsite manifest and Dashboard-local cleanup.
  For enrollment, verify the tuple of task IDs and 7/4/12 retention, the
  enrolled destination ID/path, and the offsite verification status.
- `disable_initial_credentials` uses the protected provider route to
  disable initial credentials and verifies their removal from runtime use.
  It reports closure and preservation of the initial recovery point. On
  terminal abort, the operator closes the exception through the same
  protected route and retains its recovery point. Reconcile ambiguous
  pairing or backup outcomes using the original job claim and receipts.

`tools/site-deploy/initial_recovery.py` validates the version 1 receipt
fields and sequences the independent readbacks. Persist the initial and
MainWP receipts separately in the worker's root-owned mode-0600 journal.
Only the same admitted worker may use the verified result to release
publication and bootstrap. Protect queued and interrupted claims and
recheck the stage after each proof. Reconcile ambiguous provider writes
under the original operation ID.

## Qualification and exclusions

The existing Dashboard-only v1 deployment backup helper is limited to
local encrypted-volume database snapshots. Keep its deployment purpose
separate from routine B2 enrollment and full initial recovery.
The production Dashboard MCP inventory checked for this change exposed
MRN's Updraft policy and database-backup tools. Qualify the Dashboard-side
protected route for exact B2 task, encryption, manifest and cleanup
evidence, and prove it can access the exact private CloudPanel stage
before enrolling a real target. The Stack Manager worker also checks for
MainWP B2 contract version 1 in the verified Stack bootstrap bytes before
admitting a new site. Older Stack releases keep their existing policy.

Keep existing deployment and maintenance recovery gates until the exact
replacement workflow qualifies. Keep the Hummingbird, Kinsta, non-P&P and
Quality DB-only exclusions. Existing MainWP P&P schedules remain intact.
Historical S3 recovery points remain available under their existing policy.
