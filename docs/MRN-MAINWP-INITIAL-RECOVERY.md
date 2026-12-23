# New CloudPanel site development handoff

The [Stack backup policy](../stack/BACKUP_POLICY.md) defines routine MainWP
B2 backups and the separate recovery requirements for shared sites.
A newly created, development-only CloudPanel WordPress installation
receives its first full backup after Stack bootstrap and verification.

## Creation and first bootstrap

The worker holds the exact hostname claim, checks the CloudPanel namespace
and owner are unused, and creates only the approved development installation.
Before moving stock WordPress to the document root, verify its clean baseline
and confirm development-only access. Confirm the access boundary, TLS,
physical root, and scanner exclusion again after moving the directory.
A private creation receipt binds the original request, digest, site owner
and root with a fresh timestamp. The first bootstrap requires that receipt,
clean WordPress readback and a selected Stack release implementing contract
version 2. An existing site uses its ordinary pre-write recovery gate.

## Initial source and backup

- Run the source-only stages of MRN GitHub enrollment for the verified child
  theme. The protected enrollment configuration supplies the approved GitHub
  credential route. The controller runs source QA, creates
  or resumes the exact private repository, publishes its initial commit,
  and independently reads back the commit and installed source baseline.
  Its source-only journal is separate from automatic deployment enrollment.
- Install the pinned MainWP Child, pair the exact HTTPS URL and apply the
  native B2 policy. Confirm daily, weekly and monthly tasks, 7/4/12 retention,
  a full encrypted snapshot, offsite verification, a readable manifest and
  Dashboard-local archive cleanup. Bind the snapshot receipt to the approved
  site and initial Git commit.
- Read Git and the installed child-theme baseline again before marking the
  job ready for development. Store source and MainWP evidence separately.
  Keep the same claim and restricted access while a failure or ambiguous
  operation awaits reconciliation.

## First backup progression

The protected host records the original attempt and starts the Dashboard
operation once after bootstrap, verified private Git publication, and Child
installation. Pairing credentials travel only on the pinned writer's standard
input for `pair-and-create-baseline`. The writer acknowledges the exact site,
weekly task and start time. The worker records that identity and uses the
read-only `poll-mainwp-baseline` operation until its own original worker
deadline. MainWP's web progress endpoint only reads the private host receipt.

A successful poll carries the exact weekly task's verified baseline receipt.
The existing `read-mainwp-baseline` observer verifies it independently before
the site is ready. If the writer's acknowledgement is ambiguous or the worker
runs out of time, preserve the most recent private receipt for operator
reconciliation. A later status read does not repeat pairing, backup, bootstrap
or Git publication.

## Host capabilities

The provisioning workflow must provide `restrict-development` and
`provision` checks for the exact development boundary. The verifier and the
protected Dashboard route need access to that exact HTTPS installation.
Stack Manager applies the **Development** tag as part of rollout. The
protected backup handoff enrollment pins the MainWP destination ID, and
its readiness evidence covers source publication and the native backup.

For fresh enrollment, set `destination_layout` to `mainwp-owned-snapshot`
in the protected destination record. MainWP allocates site and snapshot IDs
during enrollment. The observer reads the exact upload folder from MainWP,
and the shared gate checks that the returned folder belongs to those IDs.
An enrollment may alternatively pin a known `destination_path`.

The native backup observer must read the real task, snapshot, delivery and
cleanup records. The configured Dashboard MCP Updraft tools and its
separate deployment-only database snapshots cannot provide that evidence.

Existing MainWP P&P schedules and the established deployment and
maintenance recovery gates continue under their own enrollments.
