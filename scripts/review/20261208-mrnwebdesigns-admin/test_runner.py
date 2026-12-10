"""Offline payload, runner ordering and file transaction tests."""
import importlib.util
import json
from pathlib import Path
import tempfile
import subprocess
import time
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name, HERE / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


TX = load("live-transaction")
JOBS = load("runner-jobs")


class ProductionJobs(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.mu = root / "mu"
        self.work = root / "work"
        self.candidate = self.work / "candidate"
        for slug in TX.COMPONENTS:
            for base, data in ((self.mu, "old"), (self.candidate, "new")):
                (base / slug).mkdir(parents=True)
                (base / slug / f"{slug}.php").write_text(data)
        boot = self.candidate / TX.BOOTSTRAP
        boot.write_text("bootstrap")
        self.manifest = dict(before=TX.read_components(self.mu),
                             after=TX.read_components(self.candidate),
                             bootstrap=JOBS.sha(boot))
        self.root = root

    def test_install_and_rollback(self):
        TX.activate(self.mu, self.work, self.manifest)
        self.assertEqual(TX.read_components(self.mu), self.manifest["after"])
        self.assertTrue((self.mu / TX.BOOTSTRAP).exists())
        TX.activate(self.mu, self.work, self.manifest, rollback=True)
        self.assertEqual(TX.read_components(self.mu), self.manifest["before"])
        self.assertFalse((self.mu / TX.BOOTSTRAP).exists())

    def test_extra_live_file_blocks_install(self):
        (self.mu / TX.COMPONENTS[0] / "extra.php").touch()
        with self.assertRaisesRegex(ValueError, "live drift"):
            TX.activate(self.mu, self.work, self.manifest)
        self.assertFalse((self.work / "before").exists())

    def test_rollback_refuses_drift(self):
        TX.activate(self.mu, self.work, self.manifest)
        (self.mu / TX.COMPONENTS[0] / "extra.php").touch()
        with self.assertRaisesRegex(ValueError, "inventory drift"):
            TX.activate(self.mu, self.work, self.manifest, rollback=True)
        self.assertTrue((self.mu / TX.BOOTSTRAP).exists())

    def test_bootstrap_boundary(self):
        for case in (
            ("production", "mrnwebdesigns.com", "unset", "true"),
            ("production", "mrnwebdesigns.com", "false", "false"),
            ("production", "mrnwebdesigns.com", "true", "true"),
            ("development", "mrnwebdesigns.com", "unset", "unset"),
            ("production", "mrnwebdesigns.mrndev.io", "unset", "unset"),
            ("production", "mrnwebdesigns.com.example.org", "unset", "unset"),
        ):
            with self.subTest(case=case):
                subprocess.run(["php", str(HERE / "test_bootstrap.php"), *case], check=True)

    def test_missing_or_stale_snapshot_is_refused(self):
        path = self.root / "before.json"
        for stamp in (None, int(time.time()) - 21601, int(time.time()) + 60):
            path.write_text(json.dumps(dict(host=JOBS.HOST, captured_at=stamp,
                                            components=self.manifest["before"])))
            with self.assertRaisesRegex(ValueError, "expired"):
                JOBS.package(self.root, "test", path)
            self.assertFalse((self.root / "candidate.zip").exists())

    def test_gates_and_paths(self):
        def package(out, job, snapshot):
            (out / "manifest.json").write_text("{}")
            (out / "candidate.zip").write_bytes(b"preview")
            return "a" * 64

        with patch.object(JOBS, "package", package):
            result = JOBS.build("admin-pilot", self.root, "test")
        install = json.loads((self.root / "test/job.json").read_text())
        rollback = json.loads((self.root / "test-rollback/job.json").read_text())
        self.assertEqual(result["installManifestSha256"], JOBS.sha(self.root / "test/job.json"))
        self.assertEqual(install["target"], JOBS.TARGET)
        self.assertEqual([s["type"] for s in install["steps"]],
                         ["upload", "upload", "upload", "gate", "run", "run"])
        self.assertEqual([s["type"] for s in rollback["steps"]], ["gate", "run", "run"])
        self.assertTrue(all(s["remotePath"].startswith("mrn-admin-pilot/test/")
                            for s in install["steps"][:3]))
        self.assertIn("wp cache flush && wp sg purge", install["steps"][-1]["command"])
