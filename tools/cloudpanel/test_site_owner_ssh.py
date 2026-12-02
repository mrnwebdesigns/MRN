import contextlib
import io
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import site_owner_ssh as ssh


class EnrollmentTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as directory:
            keys = [Path(directory) / name for name in ("pilot", "foreign")]
            for path in keys:
                subprocess.run(
                    ["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(path)],
                    check=True,
                )
            cls.private, cls.foreign = (path.read_text() for path in keys)
        cls.public = ssh.public_key(cls.private)

    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        keys, state = directory / "keys", directory / "state"
        keys.mkdir()
        state.mkdir()
        self.db = directory / "db.sqlite"
        with contextlib.closing(sqlite3.connect(self.db)) as db, db:
            db.execute(
                "CREATE TABLE site (id INTEGER PRIMARY KEY, domain_name TEXT, user TEXT, created_at TEXT)"
            )
            db.execute(
                "INSERT INTO site VALUES (7, 'pilot.example.com', 'pilot-owner', '2026-12-02 12:00:00')"
            )
        self.site = ssh.Site(7, "pilot.example.com", "pilot-owner", "2026-12-02 12:00:00")
        self.owner = ssh.Owner(self.site, 1234, 5, 6)
        self.config = directory / "config.json"
        self.enterContext(patch.multiple(
            ssh, DATABASE=self.db, PUBLIC_KEYS=keys, STATE=state, CONFIG=self.config,
        ))
        self.resolve = self.enterContext(patch.object(ssh, "resolve_owner", return_value=self.owner))
        self.enterContext(patch.object(ssh, "trusted", side_effect=lambda path, **_: path))
        self.recovery = Mock()
        self.recovery.get_or_create.return_value = ("a" * 26, self.private)
        self.secrets = Mock()
        self.key = keys / (self.owner.binding + ".pub")

    def authorized(self, user):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            ssh.authorize(user)
        return out.getvalue().strip()

    def enroll(self):
        with contextlib.redirect_stdout(io.StringIO()):
            ssh.enroll(self.owner, self.recovery, self.secrets)

    def invoke(self, **kwargs):
        arguments = {"plan": False, "baseline": False, "pilot": None, "adopt": None, "scan": False}
        return ssh.run(SimpleNamespace(**(arguments | kwargs)))

    def test_same_public_key_and_exact_owner_only(self):
        self.assertEqual(self.authorized(self.site.user), "")
        self.enroll()
        self.secrets.ensure.assert_called_once_with(self.owner, self.private, self.public)
        self.assertEqual(self.authorized(self.site.user), self.public)
        self.assertEqual(self.authorized("another-owner"), "")
        self.enroll()
        self.recovery.get_or_create.assert_called_once()

    def test_shared_owner_or_recreated_home_stops_serving_key(self):
        self.enroll()
        self.resolve.return_value = ssh.Owner(self.site, self.owner.uid, 5, 100)
        self.assertEqual(self.authorized(self.site.user), "")
        with self.assertRaisesRegex(ssh.EnrollmentError, "CloudPanel row changed"):
            ssh.enroll(self.resolve.return_value, self.recovery, self.secrets)
        self.resolve.return_value = self.owner
        with contextlib.closing(sqlite3.connect(self.db)) as db, db:
            db.execute(
                "INSERT INTO site VALUES (8, 'also.example.com', 'pilot-owner', '2026-12-02 12:01:00')"
            )
        self.assertEqual(self.authorized(self.site.user), "")

    def test_revocation_survives_scans(self):
        self.enroll()
        self.key.with_suffix(".revoked").touch()
        self.assertEqual(self.authorized(self.site.user), "")
        self.key.unlink()
        self.enroll()
        self.assertFalse(self.key.exists())
        self.recovery.get_or_create.assert_called_once()

    def test_vault_failure_or_changed_mapping_cannot_activate_key(self):
        self.secrets.ensure.side_effect = ssh.EnrollmentError("readback failed")
        with self.assertRaisesRegex(ssh.EnrollmentError, "readback failed"):
            self.enroll()
        self.assertFalse(self.key.exists())
        self.secrets.ensure.side_effect = None
        with contextlib.closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE site SET user = 'other-owner'")
        with self.assertRaisesRegex(ssh.EnrollmentError, "changed before activation"):
            self.enroll()
        self.assertFalse(self.key.exists())

    def test_infisical_create_then_readback_and_never_replace(self):
        store = ssh.SecretStore.__new__(ssh.SecretStore)
        store.project = "123"
        name = "SSH_KEY_CLOUDPANEL_" + self.owner.binding.upper()
        entry = {"secret": {
            "secretKey": name, "environment": "prod", "secretPath": "/sites",
            "type": "shared", "secretValue": self.private,
        }}
        store.request = Mock(side_effect=[None, {}, entry])
        self.assertEqual(store.ensure(self.owner, self.private, self.public), name)
        calls = store.request.call_args_list
        self.assertEqual(len(calls), 3)
        self.assertEqual(calls[1].kwargs["payload"]["secretValue"], self.private)
        self.assertEqual(calls[2], calls[0])
        entry["secret"]["secretValue"] = self.foreign
        store.request = Mock(return_value=entry)
        with self.assertRaisesRegex(ssh.EnrollmentError, "readback differs"):
            store.ensure(self.owner, self.private, self.public)
        store.request.assert_called_once()

    def test_lost_1password_create_recovers_without_generating_another_key(self):
        vault = ssh.RecoveryVault.__new__(ssh.RecoveryVault)
        vault.vault = "v" * 26
        item_id = "a" * 26
        title = f"CloudPanel SSH - {self.site.domain} - {self.site.user} - {self.owner.binding[:16]}"
        fields = [
            {"id": "private_key", "ssh_formats": {"openssh": {"value": self.private}}},
            {"id": "f1", "label": "mrn_cloudpanel_binding", "value": self.owner.binding},
            {"id": "f2", "label": "mrn_domain", "value": self.site.domain},
            {"id": "f3", "label": "mrn_site_user", "value": self.site.user},
        ]
        item = {"title": title, "category": "SSH_KEY", "vault": {"id": vault.vault}, "fields": fields}
        attempt = ssh.STATE / "fixture.attempt"
        vault.run = Mock(side_effect=[[], ssh.EnrollmentError("request timed out")])
        with self.assertRaisesRegex(ssh.EnrollmentError, "timed out"):
            vault.get_or_create(self.owner, attempt)
        self.assertTrue(attempt.is_file())
        vault.run = Mock(return_value=[])
        with self.assertRaisesRegex(ssh.EnrollmentError, "create unconfirmed"):
            vault.get_or_create(self.owner, attempt)
        vault.run.assert_called_once_with("item", "list", "--vault", vault.vault)
        vault.run = Mock(side_effect=[[{"title": title, "id": item_id}], item])
        self.assertEqual(vault.get_or_create(self.owner, attempt), (item_id, self.private))

    def test_live_service_account_id_format(self):
        identifier = "A" * 26
        config = {"op_vault_id": "v" * 26, "op_service_account_id": identifier}
        with patch.object(ssh.RecoveryVault, "run", return_value={
            "url": "https://" + ssh.OP_ACCOUNT + "/", "user_uuid": identifier,
        }):
            ssh.RecoveryVault(config, "fixture")

    def test_baseline_prevents_existing_sites_from_being_piloted(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(self.invoke(baseline=True), 0)
        state = json.loads((ssh.STATE / "baseline.json").read_text())
        self.assertEqual(state, [ssh.asdict(self.site)])
        with self.assertRaisesRegex(ssh.EnrollmentError, "created after baseline"):
            self.invoke(pilot=self.site.domain)

    def test_baseline_adoption_requires_pilot_acceptance_and_exact_unchanged_site(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.invoke(baseline=True)
        self.config.write_text('{"automatic": false}')
        with self.assertRaisesRegex(ssh.EnrollmentError, "disabled until pilot acceptance"):
            self.invoke(adopt=self.site.domain)
        self.config.write_text('{"automatic": true}')
        with contextlib.closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE site SET created_at = '2026-12-02 12:15:00'")
        with self.assertRaisesRegex(ssh.EnrollmentError, "unchanged, unambiguous baseline"):
            self.invoke(adopt=self.site.domain)


if __name__ == "__main__":
    unittest.main()
