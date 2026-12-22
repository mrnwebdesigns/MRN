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
- Install the pinned MainWP Child and pair the exact HTTPS URL. Assign the
  protected MainWP tag named **Development** and independently confirm
  membership before handoff. Then apply the native B2 policy. Confirm daily, weekly and monthly tasks, 7/4/12 retention,
  a full encrypted snapshot, offsite verification, a readable manifest and
  Dashboard-local archive cleanup. Bind the snapshot receipt to the approved
  site and initial Git commit.
- Read Git and the installed child-theme baseline again before marking the
  job ready for development. Store source and MainWP evidence separately.
  Keep the same claim and restricted access while a failure or ambiguous
  operation awaits reconciliation.

## Host capabilities

The provisioning workflow must provide `restrict-development` and
`provision` checks for the exact development boundary. The verifier and the
protected Dashboard route need access to that exact HTTPS installation.
The protected handoff enrollment pins the MainWP destination ID and the exact
**Development** tag ID. The writer and independent observer return the
same tag ID after checking membership of the exact site.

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
