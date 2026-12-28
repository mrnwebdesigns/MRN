"""Run only against the prepared, loopback-only MainWP 6.5.2 fixture."""

import copy
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import time
import unittest


@unittest.skipUnless(os.environ.get("MRN_RECOVERY_FIXTURE"), "prepared offline fixture required")
class DisposableRecovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workspace = Path(os.environ["MRN_RECOVERY_FIXTURE"]).resolve(strict=True)
        cls.pid = int((workspace / "namespace.pid").read_text())
        assert os.readlink("/proc/self/ns/net") != os.readlink(f"/proc/{cls.pid}/ns/net")
        links = subprocess.check_output(
            ["nsenter", "--target", str(cls.pid), "--user", "--net", "--preserve-credentials", "ip", "-o", "link", "show"],
            text=True,
        ).splitlines()
        assert len(links) == 1 and links[0].split(": ")[1] == "lo"
        rootfs = workspace / "rootfs"
        cls.fixture = rootfs / "fixture/recovery-fixture"
        cls.jobs = rootfs / "fixture/recovery"
        cls.input = cls.fixture / "protected-input.json"
        cls.requests = cls.fixture / "requests.log"
        cls.objects = cls.fixture / "objects/85-disposable"
        cls.approval = json.loads((cls.jobs / "demo-job/approval.json").read_text())
        cls.secrets = tuple(json.loads(cls.input.read_text()).values())
        cls.isolated = [
            "nsenter", "--target", str(cls.pid), "--user", "--mount", "--net",
            "--preserve-credentials", "/usr/sbin/chroot", str(rootfs),
        ]
        cls.cli = cls.isolated + [
            "/fixture/wp-bootstrap.sh", "-d", "memory_limit=512M", "/fixture/wp-cli.phar",
            "--path=/fixture/dashboard", "--allow-root", "eval-file", "/fixture/recovery-fixture/verify.php",
        ]
        cls.database = cls.isolated + [
            "/usr/bin/mariadb", "--no-defaults", "--socket=/run/mrn-test.sock", "-uroot", "-N", "-e",
        ]

    def setUp(self):
        self.requests.touch(mode=0o600)
        self.requests.write_text("")
        job_id = hashlib.sha256(self._testMethodName.encode()).hexdigest()[:16]
        self.job = self.jobs / f"fixture-{job_id}"
        self.job.mkdir(mode=0o700)
        self.addCleanup(shutil.rmtree, self.job)
        self.approve()

    def approve(self, change=lambda approval: None):
        approval = copy.deepcopy(self.approval)
        change(approval)
        path = self.job / "approval.json"
        path.touch(mode=0o600)
        path.write_text(json.dumps(approval))

    def toggle(self, name):
        marker = self.fixture / name
        marker.touch()
        self.addCleanup(marker.unlink, missing_ok=True)
        return marker

    def invoke(self, cmd, *args, expected=0, input_file=None):
        def run(stdin):
            return subprocess.run(
                self.cli + [cmd, self.job.name, *args], stdin=stdin,
                capture_output=True, text=True, timeout=30, check=False,
            )

        if cmd == "abort":
            run_result = run(subprocess.DEVNULL)
        else:
            with (input_file or self.input).open() as stdin:
                run_result = run(stdin)
        self.assertEqual(expected, run_result.returncode, run_result.stdout + run_result.stderr)
        for secret in self.secrets:
            self.assertNotIn(secret, run_result.stdout + run_result.stderr)
        if expected == -signal.SIGKILL:
            return None
        return json.loads(run_result.stdout)

    def refusal(self, expected_code, cmd="stage", input_file=None):
        response = self.invoke(cmd, expected=1, input_file=input_file)
        self.assertEqual({"status": "refused", "code": expected_code}, response)

    def scratch_databases(self):
        query = (
            "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA "
            "WHERE LEFT(SCHEMA_NAME, 10) = 'mainwp_tr_';"
        )
        return subprocess.check_output(self.database + [query], text=True).splitlines()

    def clean(self):
        self.assertFalse((self.job / "stage").exists())
        self.assertEqual([], self.scratch_databases())
        native = self.jobs / "native/test-restore"
        if native.is_dir():
            self.assertFalse(any(item.is_dir() for item in native.iterdir()))

    def test_resumes_mid_artifact_and_replays_full_chain(self):
        delay = self.toggle("delay")
        pending = self.invoke("stage", "1")
        self.assertEqual("pending", pending["status"])
        partial, = (self.job / "stage").glob("*.partial")
        self.assertEqual(160, partial.stat().st_size)
        with partial.open("ab") as stream:
            stream.write(b"interrupted-next-write")
        first_requests = self.requests.read_text().splitlines()
        self.assertEqual(7, len(first_requests))
        self.assertEqual([], self.scratch_databases())
        self.refusal("stage_incomplete", "verify")
        self.assertTrue(partial.exists())
        delay.unlink()
        self.assertEqual("staged", self.invoke("stage", "30")["status"])
        fetched = self.requests.read_text().splitlines()
        self.assertTrue(all(fetched.count(key) == 1 for key in first_requests))
        self.assertFalse(any("/482/files/dump" in key or "/486/files/dump" in key for key in fetched))
        result = self.invoke("verify")
        self.assertEqual([482, 486, 785], result["chain"])
        self.assertEqual("verified", result["status"])
        self.assertTrue(result["cleanup_verified"])
        self.assertEqual(
            {"database_tables": 1, "database_origin_verified": True, "files_extracted": 3,
             "file_assertions": 4, "tombstones_applied": 1},
            result["checks"],
        )
        self.assertEqual(fetched, self.requests.read_text().splitlines())
        self.clean()

    def test_wrong_origin(self):
        self.approve(lambda a: a.update(origin="https://wrong-source.example"))
        self.refusal("manifest_identity_mismatch")
        self.assertEqual([], self.scratch_databases())
        self.assertFalse((self.job / "stage/s482-a0-part.zip").exists())

    def test_wrong_site_and_prefix(self):
        self.approve(lambda a: a.update(site_id=86))
        self.refusal("invalid_chain_scope")
        self.assertEqual("", self.requests.read_text())

    def test_wrong_terminal_snapshot(self):
        self.approve(lambda a: a.update(snapshot_id=486))
        self.refusal("terminal_snapshot_mismatch")
        self.assertEqual("", self.requests.read_text())

    def test_incomplete_parent_chain(self):
        self.approve(lambda a: a["chain"].pop(1))
        self.refusal("manifest_identity_mismatch")
        self.assertNotIn("/chunks/", self.requests.read_text())

    def test_excluded_cohort(self):
        self.approve(lambda a: a.update(hummingbird=True))
        self.refusal("invalid_approval")
        self.assertEqual("", self.requests.read_text())

    def test_expired_approval(self):
        self.approve(lambda a: a.update(expires_at=int(time.time()) - 1))
        self.refusal("approval_expired_or_out_of_range")
        self.assertEqual("", self.requests.read_text())

    def expire_during_request(self, path_or_segment):
        expiry = int(time.time()) + 60
        self.approve(lambda approval: approval.update(expires_at=expiry))
        marker = self.toggle("expire-during-request")
        marker.write_text(f"{expiry}\n{path_or_segment}")
        self.addCleanup((self.fixture / "clock").unlink, missing_ok=True)

    def test_lease_expiring_during_manifest_read_blocks_tag_read(self):
        self.expire_during_request("/482/manifest.json")
        self.refusal("approval_expired")
        self.assertEqual(["85-disposable/482/manifest.json"], self.requests.read_text().splitlines())
        self.assertTrue(self.invoke("abort")["cleanup_verified"])
        self.clean()

    def test_lease_expiring_during_chunk_read_preserves_progress_for_abort(self):
        self.expire_during_request("/chunks/")
        self.refusal("approval_expired")
        requests = self.requests.read_text().splitlines()
        self.assertEqual(7, len(requests))
        self.assertIn("/chunks/", requests[-1])
        partial, = (self.job / "stage").glob("*.partial")
        self.assertEqual(160, partial.stat().st_size)
        self.refusal("approval_expired_or_out_of_range", "verify")
        self.assertTrue(self.invoke("abort")["cleanup_verified"])
        self.assertEqual(requests, self.requests.read_text().splitlines())
        self.clean()

    def test_changed_approval_cannot_resume(self):
        self.invoke("stage", "30")
        self.approve(lambda a: a["files"].update({"wp-content/added.txt": None}))
        self.refusal("workspace_approval_changed", "verify")
        self.approve()
        self.assertTrue(self.invoke("abort")["cleanup_verified"])
        self.clean()

    def test_secret_input_rejects_group_read_and_redacts_wrong_passphrase(self):
        unsafe = self.job / "unsafe-input.json"
        unsafe.write_text(self.input.read_text())
        unsafe.chmod(0o640)
        self.refusal("secret_input_permissions_refused", input_file=unsafe)
        self.assertEqual("", self.requests.read_text())
        content = json.loads(self.input.read_text())
        content["passphrase"] = "fixture-invalid-value"
        unsafe.write_text(json.dumps(content))
        unsafe.chmod(0o600)
        self.refusal("recovery_key_rejected", input_file=unsafe)
        for secret in (*self.secrets, content["passphrase"]):
            self.assertNotIn(secret, self.requests.read_text())
            for path in (self.job / "stage").iterdir():
                self.assertNotIn(secret.encode(), path.read_bytes())
        self.assertTrue(self.invoke("abort")["cleanup_verified"])
        self.clean()

    def test_signed_manifest_integrity_failure(self):
        manifest = self.objects / "482/manifest.json"
        original = manifest.read_bytes()
        self.addCleanup(manifest.write_bytes, original)
        manifest.write_bytes(original + b" ")
        self.refusal("manifest_integrity_failed")
        self.assertNotIn("/chunks/", self.requests.read_text())
        self.assertEqual([], self.scratch_databases())

    def test_storage_redirect_blocked(self):
        self.toggle("redirect")
        self.refusal("storage_redirect_refused")
        self.assertEqual(["85-disposable/482/manifest.json"], self.requests.read_text().splitlines())

    def test_sealed_unit_corruption(self):
        chunk = next((self.objects / "482/chunks").iterdir())
        original = chunk.read_bytes()
        self.addCleanup(chunk.write_bytes, original)
        chunk.write_bytes(bytes([original[0] ^ 1]) + original[1:])
        self.refusal("sealed_unit_integrity_failed")
        self.assertEqual([], self.scratch_databases())

    def test_tampered_staged_archive_refused_before_database_write(self):
        self.invoke("stage", "30")
        archive, = (self.job / "stage").glob("s482-a*-part.zip")
        original = archive.read_bytes()
        archive.write_bytes(bytes([original[0] ^ 1]) + original[1:])
        self.refusal("artifact_integrity_failed", "verify")
        self.clean()

    def test_wrong_file_assertion_cleans_database_and_tree(self):
        self.approve(lambda a: a["files"].update({"wp-content/changed.txt": "0" * 64}))
        self.invoke("stage", "30")
        self.refusal("file_checksum_assertion_failed", "verify")
        self.clean()

    def test_filesystem_symlink_and_job_lock(self):
        lock = self.job / "lock"
        lock.touch(mode=0o600)
        with lock.open("rb") as stream:
            fcntl.flock(stream, fcntl.LOCK_EX)
            self.refusal("job_busy")
        self.invoke("stage", "30")
        link = self.job / "stage/link"
        link.symlink_to(self.input)
        self.refusal("stage_file_refused", "verify")
        link.unlink()
        self.assertTrue(self.invoke("abort")["cleanup_verified"])
        self.clean()

    def test_hard_stop_leaves_bound_scratch_and_abort_removes_it(self):
        self.invoke("stage", "30")
        kill = self.toggle("kill-verify")
        self.invoke("verify", expected=-signal.SIGKILL)
        kill.unlink()
        journal = json.loads((self.job / "stage/scratch.json").read_text())
        self.assertEqual([journal["database"]], self.scratch_databases())
        self.assertTrue((self.jobs / "native/test-restore" / journal["token"]).is_dir())
        outcome = self.invoke("abort")
        self.assertEqual("aborted", outcome["status"])
        self.assertTrue(outcome["cleanup_verified"])
        self.clean()


if __name__ == "__main__":
    unittest.main()
