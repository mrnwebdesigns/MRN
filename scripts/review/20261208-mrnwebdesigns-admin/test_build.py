"""Offline package contract: fresh 1.6.21 base, complete metadata, scoped updates."""
import contextlib
import importlib.util
import io
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[2]
BASE = "0ae5fc21b7e063334ed70a7efb5b38f8bd88813f"
SPEC = importlib.util.spec_from_file_location("deploy", HERE / "deploy.py")
DEPLOY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEPLOY)


class BuildTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / "source"
        self.here = self.source / "scripts/review/20261208-mrnwebdesigns-admin"
        self.here.mkdir(parents=True)
        self.before = self.root / "before"
        self.output = self.root / "candidate"
        for name in ("build.py", "000-mrn-admin-editor-pilot.php"):
            shutil.copyfile(HERE / name, self.here / name)
        self.put(self.here / "deploy.py", (HERE / "deploy.py").read_bytes())
        self.put(self.source / "tools/site-deploy/backup.php", b"<?php // fixture backup")
        self.entries = []
        for component in DEPLOY.COMPONENTS:
            entry = "mu-plugins/" + component + "/" + component + ".php"
            self.entries.append(entry)
            self.put(self.source / entry, b"<?php // candidate")
            self.put(self.before / entry, b"<?php // previous")
        self.base = {}
        for name in DEPLOY.THEME_FILES:
            content = subprocess.check_output(["git", "show", BASE + ":stack/" + name], cwd=SOURCE)
            self.base[name] = content
            self.put(self.before / name, content)
            self.put(self.source / "stack" / name, (SOURCE / "stack" / name).read_bytes())

    @staticmethod
    def put(path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    def git(self, args, **kwargs):
        if args[1] == "status":
            return b""
        if args[1] == "ls-files":
            return "\n".join(p for p in self.entries if p.rsplit("/", 1)[0] in args[2:])
        if args[1] == "show":
            return self.base[args[2].split(":stack/", 1)[1]]
        if args[1] == "rev-parse":
            return "a" * 40
        self.fail("Unexpected Git command: " + repr(args))

    def run_build(self, *options):
        args = ["build.py", "--before", str(self.before), "--output", str(self.output), *options]
        with patch.object(sys, "argv", args), patch.dict(sys.modules, {"deploy": DEPLOY}), \
                patch.object(subprocess, "check_output", self.git), contextlib.redirect_stdout(io.StringIO()):
            runpy.run_path(str(self.here / "build.py"), run_name="__main__")
        import json
        return json.loads((self.output / "manifest.json").read_text())

    def test_full_install_includes_helpers_and_matching_version_files(self):
        manifest = self.run_build()
        expected = set(self.entries) | set(DEPLOY.THEME_FILES) | {DEPLOY.BOOTSTRAP}
        self.assertEqual(set(manifest["files"]), expected)
        self.assertEqual(manifest["theme_before_version"], "1.6.21")
        self.assertEqual(manifest["theme_after_version"], "1.6.22")
        for name, record in manifest["files"].items():
            self.assertTrue(DEPLOY.permitted(name))
            self.assertEqual(record["before"], DEPLOY.digest(self.before / name))
            self.assertEqual(record["after"], DEPLOY.digest(self.output / "payload" / name))

    def test_drifted_or_missing_theme_snapshot_fails_before_build(self):
        file = self.before / DEPLOY.THEME_FILES[0]
        for content in (b"<?php // drift", None):
            if content is None:
                file.unlink()
            else:
                file.write_bytes(content)
            with self.assertRaisesRegex(SystemExit, "fresh reviewed Fleet 1.6.21"):
                self.run_build()
            self.assertFalse(self.output.exists())

    def test_component_update_excludes_theme_and_opt_in(self):
        manifest = self.run_build("--update-component", DEPLOY.COMPONENTS[0],
                                  "--update-component", DEPLOY.COMPONENTS[0])
        self.assertEqual(set(manifest["files"]), {self.entries[0]})
        self.assertTrue(manifest["pilot_before"])
        self.assertNotIn("theme_base_commit", manifest)


if __name__ == "__main__":
    unittest.main()
