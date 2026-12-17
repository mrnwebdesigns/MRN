"""Execute the Stack importer against disposable configuration and a CLI recorder."""

import os
from pathlib import Path
import secrets
import subprocess
from tempfile import TemporaryDirectory
from unittest import TestCase, main

STACK = Path(__file__).resolve().parents[1]
IMPORTER = STACK / "configs/importers/stack-export-importer.sh"


class BackupImportBoundary(TestCase):
    def test_default_bootstrap_manifest_has_no_updraft_settings(self):
        self.assertNotIn("updraft", (STACK / "manifests/importers.txt").read_text().lower())

    def test_explicit_and_generic_updraft_imports_fail_before_wp_cli(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            env = {
                "PATH": str(root) + os.pathsep + os.environ["PATH"], "STACK_ROOT": str(root),
                "SITE_PATH": str(root), "WP_PATH": str(root), "SITE_USER": "fixture",
                "STACK_IMPORTER_STRICT": "1",
            }
            recorder = root / "sudo"
            recorder.write_text("#!/bin/sh\nprintf '%s\\n' \"$@\" >> " + str(root / "called") + "\n")
            recorder.chmod(0o700)
            (root / "manifests").mkdir()
            value = secrets.token_urlsafe(32)
            fixture = root / "input.json"
            fixture.write_text(value)
            for entry in (
                "updraftplus_settings_json|{path}|updraft_options",
                "option_json|{path}|updraft_s3",
                "site_option_text|{path}|UPDRAFT_INTERVAL",
            ):
                with self.subTest(entry=entry):
                    (root / "manifests/importers.txt").write_text(entry.format(path=fixture) + "\n")
                    result = subprocess.run(["/usr/bin/bash", str(IMPORTER)], env=env, capture_output=True, text=True)
                    self.assertEqual(1, result.returncode)
                    self.assertIn("approved backup provider", result.stderr)
                    self.assertNotIn(value, result.stdout + result.stderr)
                    self.assertFalse((root / "called").exists())


if __name__ == "__main__":
    main()
