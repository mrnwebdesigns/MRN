"""Exercise initial CloudPanel recovery using a disposable filesystem and provider."""

from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
import io
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import sys
from unittest import TestCase, main, mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import initial_recovery as recovery


class InitialRecoveryTest(TestCase):
    def setUp(self):
        self.now = 2000
        host = "qualification.mrndev.io"
        self.target = {
            "hostname": host, "request_id": "a" * 64, "plan_sha256": "b" * 64,
            "root": "/home/fixture/.mrn-wp-prepare-" + "a" * 64, "user": "fixture",
            "scope": deepcopy(recovery.INITIAL_SCOPE),
            "wordpress": {
                "home": "https://" + host, "siteurl": "https://" + host, "version": "7.2",
                "environment": "development", "multisite": False, "private": True,
            },
            "database": {"name": "fixture-site", "user": "fixture-db", "host": "localhost", "table_prefix": "wp_"},
        }
        root = Path(self.target["root"])
        path_patch = mock.patch.multiple(recovery.Path, resolve=mock.DEFAULT, is_dir=mock.DEFAULT)
        paths = path_patch.start()
        self.addCleanup(path_patch.stop)
        paths["resolve"].return_value = root
        paths["is_dir"].return_value = True
        prefix = "initial-enrollment/" + host + "/" + self.target["request_id"]
        self.destination = {"prefix": prefix, "bucket_id": "fixture-bucket"}
        self.enrollment = {"site_id": 22, "url": "https://" + host, "destination_id": "3",
                           "destination_path": "scheduled/qualification"}

        def obj(role):
            return {"key": prefix + "/" + role, "object_id": role, "sha256": "c" * 64, "size_bytes": 50}

        self.initial = {
            **{key: self.target[key] for key in recovery.BINDING},
            **self.destination,
            "version": 1, "provider": "initial-b2", "manifest": obj("manifest"),
            "archives": {role: obj(role) for role in recovery.REQUIRED_PARTS}, "encrypted": True,
            "readable": True, "verified_at": self.now, "reference": "fixture-recovery",
        }
        self.mainwp = {
            **{key: self.target[key] for key in ("request_id", "plan_sha256", "hostname")},
            **self.enrollment,
            "version": 1, "provider": "mainwp-native-b2", "task_ids": {"daily": 30, "weekly": 31, "monthly": 32},
            "retention": deepcopy(recovery.RETENTION), "snapshot_id": 35, "encrypted": True,
            "manifest_readable": True, "offsite_verified": True, "local_archive_removed": True,
            "verified_at": self.now,
        }
        self.flow = mock.Mock()
        self.flow.provider.checkpoint.return_value = deepcopy(self.initial)
        self.flow.provider.read_initial.return_value = deepcopy(self.initial)
        self.flow.provider.pair_and_apply_policy.return_value = deepcopy(self.mainwp)
        self.flow.provider.read_mainwp.return_value = deepcopy(self.mainwp)
        self.flow.provider.disable_initial_credentials.return_value = {
            "reference": "fixture-recovery", "credentials_disabled": True, "recovery_preserved": True,
        }

    def enroll(self):
        return recovery.enroll_private_site(
            self.target, self.destination, self.enrollment, self.flow.provider,
            self.flow.journal, self.flow.recheck, self.flow.install_child, lambda: self.now,
        )

    def test_pairing_is_after_initial_proof_and_closure_after_mainwp_proof(self):
        self.assertEqual({"initial_reference": "fixture-recovery", "mainwp_snapshot_id": 35}, self.enroll())
        names = [call[0] for call in self.flow.mock_calls]
        self.assertLess(names.index("provider.read_initial"), names.index("install_child"))
        self.assertLess(names.index("install_child"), names.index("provider.pair_and_apply_policy"))
        self.assertLess(names.index("provider.read_mainwp"), names.index("provider.disable_initial_credentials"))
        self.assertEqual(
            ["initial-recovery", "mainwp-enrollment", "initial-exception-closed"],
            [call.args[0] for call in self.flow.journal.call_args_list],
        )

    def test_initial_readback_is_required_before_any_pairing(self):
        self.flow.provider.read_initial.return_value = None
        with self.assertRaises(recovery.RecoveryBlocked):
            self.enroll()
        self.flow.install_child.assert_not_called()
        self.flow.provider.pair_and_apply_policy.assert_not_called()
        self.flow.provider.disable_initial_credentials.assert_not_called()
        self.flow.journal.assert_not_called()

    def test_wrong_or_stale_initial_receipt_is_blocked(self):
        for key, value in (
            ("hostname", "different.mrndev.io"), ("root", "/srv/htdocs"), ("request_id", "d" * 64),
            ("plan_sha256", "d" * 64), ("provider", "updraft-s3"), ("bucket_id", "other"),
            ("prefix", "other"), ("verified_at", self.now - recovery.RECEIPT_LIFETIME),
            ("encrypted", False), ("readable", False), ("archives", {}),
            ("database", {**self.target["database"], "name": "another-site"}),
        ):
            with self.subTest(key=key), self.assertRaises(recovery.RecoveryBlocked):
                changed = {**self.initial, key: value}
                recovery.verify_initial(changed, changed, self.target, self.destination, self.now)

    def test_all_recovery_parts_and_archive_integrity_are_required(self):
        for part in recovery.REQUIRED_PARTS:
            with self.subTest(part=part), self.assertRaises(recovery.RecoveryBlocked):
                missing = deepcopy(self.initial)
                del missing["archives"][part]
                recovery.verify_initial(missing, missing, self.target, self.destination, self.now)
        altered = deepcopy(self.initial)
        altered["archives"]["database"]["sha256"] = "d" * 64
        with self.assertRaises(recovery.RecoveryBlocked):
            recovery.verify_initial(self.initial, altered, self.target, self.destination, self.now)

    def test_failed_mainwp_evidence_preserves_initial_and_blocks_release(self):
        self.flow.provider.read_mainwp.return_value["local_archive_removed"] = False
        self.flow.provider.pair_and_apply_policy.return_value["local_archive_removed"] = False
        with self.assertRaises(recovery.RecoveryBlocked):
            self.enroll()
        self.flow.provider.disable_initial_credentials.assert_not_called()
        self.assertEqual(["initial-recovery"], [call.args[0] for call in self.flow.journal.call_args_list])

    def test_mainwp_receipt_binds_destination_snapshot_and_tasks(self):
        for key, value in (
            ("site_id", 23), ("url", "https://another.mrndev.io"), ("snapshot_id", 0), ("destination_id", "4"),
            ("destination_path", "scheduled/another"), ("encrypted", False), ("offsite_verified", False),
            ("manifest_readable", False), ("verified_at", self.now - recovery.RECEIPT_LIFETIME),
            ("retention", {"daily": 7, "weekly": 4, "monthly": 6}),
            ("task_ids", {"daily": 30, "weekly": 30, "monthly": 32}),
        ):
            with self.subTest(key=key), self.assertRaises(recovery.RecoveryBlocked):
                changed = {**self.mainwp, key: value}
                recovery.verify_mainwp(changed, changed, self.target, self.enrollment, self.now)

    def test_exclusions_prevent_provider_calls(self):
        for field, value in (
            ("hosting_provider", "kinsta"), ("exclusions", ["hummingbird"]),
            ("pnp", False), ("backup_scope", "quality-db-only"), ("paired", True),
        ):
            with self.subTest(value=value), self.assertRaises(recovery.RecoveryBlocked):
                self.target["scope"] = {**recovery.INITIAL_SCOPE, field: value}
                self.enroll()
        self.flow.provider.checkpoint.assert_not_called()

    def test_receipts_reject_additional_unreviewed_fields(self):
        for record, verifier, destination in (
            (self.initial, recovery.verify_initial, self.destination),
            (self.mainwp, recovery.verify_mainwp, self.enrollment),
        ):
            wrong = {**record, "extra_provider_data": True}
            with self.assertRaises(recovery.RecoveryBlocked):
                verifier(wrong, wrong, self.target, destination, self.now)

    def test_unverified_decommission_never_admits_release(self):
        self.flow.provider.disable_initial_credentials.return_value["recovery_preserved"] = False
        with self.assertRaises(recovery.RecoveryBlocked):
            self.enroll()
        self.assertEqual(["initial-recovery", "mainwp-enrollment"], [
            call.args[0] for call in self.flow.journal.call_args_list
        ])


    def test_only_a_quiescent_terminal_abort_may_close_credentials(self):
        request = {key: self.target[key] for key in ("request_id", "plan_sha256", "hostname")}
        terminal = {**request, "status": "needs_reconciliation", "writers_quiescent": True}
        with self.assertRaises(recovery.RecoveryBlocked):
            recovery.abort_private_site(self.target, terminal, self.initial["reference"],
                                        self.flow.provider, self.flow.journal)
        self.flow.provider.disable_initial_credentials.assert_not_called()
        terminal["status"] = "terminal_abort"
        recovery.abort_private_site(self.target, terminal, self.initial["reference"],
                                    self.flow.provider, self.flow.journal)
        self.flow.journal.assert_called_once_with(
            "initial-exception-aborted", {**request, "reference": self.initial["reference"]},
        )


class ProtectedProviderTest(TestCase):
    def test_private_input_and_separate_observer_transport(self):
        with TemporaryDirectory() as folder:
            directory = Path(folder)
            writer, observer = directory / "writer", directory / "observer"
            credentials = directory / "initial-input"
            value = secrets.token_urlsafe(32)
            credentials.write_text(json.dumps({"application_key": value}))
            program = """#!/usr/bin/python3
import base64, json, os, sys
action, receipt_fd = sys.argv[1:]
request = json.load(os.fdopen(int(receipt_fd)))
raw = sys.stdin.read()
if action == "checkpoint":
    credential = json.loads(raw)["application_key"]
    encoded = base64.b64encode(credential.encode()).decode()
    assert not any(secret in item for item in [*sys.argv, *os.environ.values(), str(request)]
                   for secret in (credential, encoded))
    if request["target"].get("test_echo"):
        print(json.dumps({"reference": encoded}))
    else:
        sys.stderr.write(credential)
        print(json.dumps({"result": "fixture checkpoint"}))
else:
    assert os.path.basename(sys.argv[0]) == "observer" and not raw
    print(json.dumps({"result": "fixture observer"}))
"""
            for path in (writer, observer):
                path.write_text(program)
                path.chmod(0o700)
            provider = recovery.ProtectedProvider({"path": writer}, {"path": observer}, credentials)
            with mock.patch.object(recovery, "command", side_effect=lambda settings: settings["path"]), mock.patch.object(
                recovery, "open_private_input", side_effect=lambda path: path.open("rb")
            ), redirect_stdout(io.StringIO()) as stdout, redirect_stderr(io.StringIO()) as stderr:
                self.assertEqual({"result": "fixture checkpoint"}, provider.checkpoint({}, {}))
                self.assertEqual({"result": "fixture observer"}, provider.read_initial({}, {}))
                with self.assertRaisesRegex(recovery.RecoveryBlocked, "unsafe receipt"):
                    provider.checkpoint({"test_echo": True}, {})
                self.assertEqual("", stdout.getvalue())
                self.assertEqual("", stderr.getvalue())


if __name__ == "__main__":
    main()
