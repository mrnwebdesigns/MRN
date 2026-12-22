# CloudPanel site-owner SSH enrollment

The timer discovers sites created in CloudPanel, including through its UI.
Each unambiguous site owner gets a static Ed25519 key. Infisical is the
operator's normal source. An SSH Key item in the MRN business 1Password
account holds the same key for recovery. GitHub deployment keys and existing
shared site-owner access follow their existing workflows.

The worker first obtains the recovery item, creating it only on its first
attempt, then creates or verifies the exact Infisical secret. Both copies must
derive the same public key before the worker publishes it for sshd. The helper
checks the current CloudPanel mapping, Linux UID and home identity each time it
serves a key. Shared Linux owners require operator review. A failed or uncertain
1Password create resumes by looking up the exact item. If the item is still
missing, resolve the attempt with the provider before clearing its marker.
An existing mismatched Infisical secret requires investigation. Preserve the
root-private enrollment state across reinstall and restore.

## Install and pilot on the CloudPanel host

1. Provision a dedicated Infisical Secrets Manager project with the `prod`
   environment and `/sites` folder. Give a Universal Auth machine identity
   only the permissions needed to create and read secrets in that project.
   Create a dedicated MRN-business 1Password recovery vault and a distinct
   service account with `read_items,write_items` for that vault. Restrict
   vault membership and Infisical read access to the operators who need the
   corresponding SSH access. Use separate projects and vaults for other hosts.
2. Install the reviewed checkout's `site_owner_ssh.py` as
   `/usr/local/sbin/mrn-cloudpanel-site-ssh` (root:root, mode 0755). Make
   `op` available at its configured root-owned absolute path. Back up the installed
   AuthorizedKeysCommand and sshd drop-in, retain an established admin session,
   and run the repo's `stack/server-config/mrndev/install-site-owner-authorized-keys-command.sh`
   through the host change workflow. Check `sshd -t` and test a second admin
   session and a legacy site-owner login before proceeding.
3. Create `/etc/mrn/cloudpanel-site-ssh.json` owned by root, mode 0600.
   Use these fields and leave automatic enrollment disabled for the pilot.

   ```json
   {
     "automatic": false,
     "infisical_project_id": "<project UUID>",
     "op_vault_id": "<recovery vault UUID>",
     "op_service_account_id": "<recovery service account UUID>",
     "op_binary": "/opt/mrn-site-deploy/bin/op"
   }
   ```

   Install encrypted systemd credentials at
   `/etc/mrn/cloudpanel-onepassword.cred` and
   `/etc/mrn/cloudpanel-infisical.cred`. Use `systemd-creds encrypt` with
   private stdin and encrypted credential names `onepassword` and `infisical`
   respectively. The inputs are the 1Password service account token and a JSON
   object with `clientId` and `clientSecret`. Keep portable recovery copies
   in operator custody. The host-bound encrypted files do not serve as a backup.
4. Run `mrn-cloudpanel-site-ssh --plan` and then
   `mrn-cloudpanel-site-ssh --baseline` as root. Take the baseline once before
   creating a uniquely named disposable site using the CloudPanel UI. The
   baseline excludes pre-existing sites and identities from automatic enrollment.
5. Run the pilot with credentials delivered by systemd and automatic enrollment
   still disabled. Substitute the exact pilot domain for `PILOT_DOMAIN`.

   ```bash
   sudo systemd-run --wait --collect \
     -p LoadCredentialEncrypted=onepassword:/etc/mrn/cloudpanel-onepassword.cred \
     -p LoadCredentialEncrypted=infisical:/etc/mrn/cloudpanel-infisical.cred \
     -p LimitCORE=0 \
     /usr/local/sbin/mrn-cloudpanel-site-ssh --pilot PILOT_DOMAIN
   ```

6. Check the two vault records against the same public fingerprint. From the
   Mac, load only this site's Infisical key into the standard SSH agent. With
   the provider-verified host key pinned, use `IdentitiesOnly=yes`,
   `StrictHostKeyChecking=yes`, and the matching public key file to prove
   login to the pilot owner. With the same identity settings, prove a second
   disposable site owner denies the key. Repeat the first login with only the
   1Password agent and the exact recovery item. Repeat the pilot command and
   verify a single item, secret and installed public key remain.
7. Install the reviewed service and timer. Set `automatic` to true and enable
   the timer. Create a second uniquely owned disposable site to verify discovery
   and the full enrollment path through the normal timer. Review the journal
   for enrollment, skipped records and pending errors.

For an approved existing site, run the same credential-bound systemd command
with `--adopt EXACT_DOMAIN` after pilot acceptance. Adoption requires the same
CloudPanel record and owner as the initial baseline. Prove login through the
site's new key before changing its operator alias or retiring the shared key.

## Recovery and operations

- When Infisical is unavailable, a previously synced 1Password desktop app
  can present the recovery identity through its SSH agent. SSH still needs
  network reachability to the host. Confirm the recovery item has synced to
  the device before relying on it.
- Disable the timer to stop automatic issuance. To roll back the SSH hook,
  restore the saved command and drop-in, validate with `sshd -t`, then reload.
  To revoke the per-site key, create a root-owned `<binding>.revoked` file next
  to the target's `<binding>.pub` file. Keep the marker and both vault copies
  through reconciliation.
- Deleting a site prevents its key from being served once the CloudPanel
  mapping disappears. The timer does not delete credentials from either vault
  or rotate a previously enrolled site when its account changes. A CloudPanel
  row, domain or owner reused from the original baseline requires separate
  review. Keep the enrollment state and credential bindings when backing up
  or migrating the host.
