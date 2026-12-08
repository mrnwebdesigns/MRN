"""Exercise activation, rollback and refusal without a WordPress runtime."""
import contextlib
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import pwd
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("deployment", Path(__file__).with_name("deploy.py"))
D = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(D)

class TransactionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.root = base / "htdocs" / D.HOST
        self.root.mkdir(parents=True)
        self.package = base / "private"
        self.package.mkdir()
        for key, value in dict(ROOT=self.root, PACKAGE=self.package,
                               STATE=self.package / "transaction.json",
                               OWNER=pwd.getpwuid(os.getuid()).pw_name).items():
            self.patch(key, value)
        self.name = "mu-plugins/mrn-admin-ui-css/mrn-admin-ui-css.php"
        old = self.root / "wp-content" / self.name
        old.parent.mkdir(parents=True)
        old.write_text("<?php // original")
        records = {}
        for name, body in ((self.name, "<?php // candidate"), (D.BOOTSTRAP, "<?php // enable")):
            target = self.package / "payload" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(body)
            records[name] = dict(before=D.digest(self.root / "wp-content" / name), after=D.digest(target))
        helper = self.package / "backup.php"
        helper.write_text("<?php // backup")
        self.manifest = dict(host=D.HOST, commit="a" * 40,
                             backup_helper_sha256=D.digest(helper), files=records)
        (self.package / "manifest.json").write_text(json.dumps(self.manifest))
        self.backups = []
        self.patch("backup_database", self.backup)
        self.patch("identity", self.identity)
        self.run_patch = patch.object(D.subprocess, "run")
        self.run_patch.start()
        self.addCleanup(self.run_patch.stop)

    def patch(self, name, value):
        p = patch.object(D, name, value)
        p.start()
        self.addCleanup(p.stop)

    def identity(self):
        return dict(pilot=(self.root / "wp-content" / D.BOOTSTRAP).exists())

    def backup(self, commit):
        self.backups.append(commit)
        return dict(valid=True, nonce="0123456789ab")

    def run_mode(self, mode):
        with patch("sys.argv", ["deploy.py", mode]), contextlib.redirect_stdout(io.StringIO()):
            D.main()

    def test_install_then_explicit_rollback(self):
        self.run_mode("check")
        self.assertEqual(self.backups, [])
        self.run_mode("install")
        D.verify_files(self.manifest, "after")
        self.assertEqual(json.loads(D.STATE.read_text())["changed"][-1], D.BOOTSTRAP)
        self.run_mode("rollback")
        D.verify_files(self.manifest, "before")
        self.assertEqual(len(self.backups), 2)


    def test_component_update_keeps_existing_opt_in_on_rollback(self):
        bootstrap = self.root / "wp-content" / D.BOOTSTRAP
        bootstrap.write_text("<?php // already enabled")
        self.manifest["pilot_before"] = True
        del self.manifest["files"][D.BOOTSTRAP]
        (self.package / "manifest.json").write_text(json.dumps(self.manifest))
        self.run_mode("check")
        self.run_mode("install")
        D.verify_files(self.manifest, "after")
        self.assertEqual(bootstrap.read_text(), "<?php // already enabled")
        self.run_mode("rollback")
        D.verify_files(self.manifest, "before")
        self.assertTrue(self.identity()["pilot"])

    def test_theme_version_files_are_restored_with_helpers(self):
        for name in D.THEME_FILES:
            previous = self.root / "wp-content" / name
            previous.parent.mkdir(parents=True, exist_ok=True)
            previous.write_text("/* reviewed 1.6.21 */")
            candidate = self.package / "payload" / name
            candidate.parent.mkdir(parents=True, exist_ok=True)
            candidate.write_text("/* candidate 1.6.22 */")
            self.manifest["files"][name] = dict(before=D.digest(previous), after=D.digest(candidate))
        (self.package / "manifest.json").write_text(json.dumps(self.manifest))
        self.run_mode("install")
        D.verify_files(self.manifest, "after")
        self.run_mode("rollback")
        D.verify_files(self.manifest, "before")

    def test_failed_activation_restores_every_file(self):
        self.patch("identity", lambda: dict(pilot=False))
        with self.assertRaisesRegex(RuntimeError, "did not activate"):
            self.run_mode("install")
        D.verify_files(self.manifest, "before")
        self.assertEqual(json.loads(D.STATE.read_text())["status"], "rolled-back-after-error")

    def test_drift_rejected_before_backup(self):
        (self.root / "wp-content" / self.name).write_text("concurrent edit")
        with self.assertRaisesRegex(RuntimeError, "drift"):
            self.run_mode("install")
        self.assertFalse(self.backups)
        self.assertFalse(D.STATE.exists())

    def test_backup_failure_never_writes_runtime(self):
        def failed(commit):
            raise RuntimeError("backup unavailable")
        self.patch("backup_database", failed)
        with self.assertRaisesRegex(RuntimeError, "backup unavailable"):
            self.run_mode("install")
        D.verify_files(self.manifest, "before")

    def test_symlink_refused(self):
        path = self.root / "wp-content" / self.name
        path.rename(path.with_suffix(".old"))
        path.symlink_to(path.with_suffix(".old"))
        with self.assertRaisesRegex(RuntimeError, "Symlink"):
            self.run_mode("check")

    def test_paths_and_replay_refused(self):
        for path in ("../wp-config.php", "/etc/passwd", "themes/mrnwebdesigns-child/style.css",
                     "mu-plugins/mrn-admin-ui-css/tests/example.php"):
            self.assertFalse(D.permitted(path))
        self.run_mode("install")
        with self.assertRaisesRegex(RuntimeError, "already exists"):
            self.run_mode("install")
        self.assertEqual(len(self.backups), 1)

if __name__ == "__main__":
    unittest.main()
