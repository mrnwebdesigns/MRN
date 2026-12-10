"""Offline package contract: component-only full installs, scoped updates."""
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
    @staticmethod
    def put(path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    def git(self, args, **kwargs):
        if args[1] == "status":
            return b""
        if args[1] == "ls-files":
            return "\n".join(p for p in self.entries if p.rsplit("/", 1)[0] in args[2:])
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

    def test_full_install_includes_only_components_and_bootstrap(self):
        manifest = self.run_build()
        expected = set(self.entries) | {DEPLOY.BOOTSTRAP}
        self.assertEqual(set(manifest["files"]), expected)
        for name, record in manifest["files"].items():
            self.assertTrue(DEPLOY.permitted(name))
            self.assertEqual(record["before"], DEPLOY.digest(self.before / name))
            self.assertEqual(record["after"], DEPLOY.digest(self.output / "payload" / name))

    def test_component_update_excludes_theme_and_opt_in(self):
        manifest = self.run_build("--update-component", DEPLOY.COMPONENTS[0],
                                  "--update-component", DEPLOY.COMPONENTS[0])
        self.assertEqual(set(manifest["files"]), {self.entries[0]})
        self.assertTrue(manifest["pilot_before"])
        self.assertNotIn("theme_base_commit", manifest)


if __name__ == "__main__":
    unittest.main()
