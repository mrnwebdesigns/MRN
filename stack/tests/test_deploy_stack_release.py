import datetime as dt
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace


SCRIPT_PATH = Path(__file__).parents[1] / "scripts" / "deploy-stack-release-to-site.py"
SPEC = importlib.util.spec_from_file_location("deploy_stack_release", SCRIPT_PATH)
deploy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(deploy)

ROLLBACK_PATH = Path(__file__).parents[1] / "scripts" / "rollback-stack-release-on-site.py"
ROLLBACK_SPEC = importlib.util.spec_from_file_location("rollback_stack_release_from_deploy", ROLLBACK_PATH)
rollback = importlib.util.module_from_spec(ROLLBACK_SPEC)
ROLLBACK_SPEC.loader.exec_module(rollback)

EXPLICIT_OWNER = {
    "site_user": "example-owner",
    "site_root": "/home/example-owner/htdocs/example.mrndev.io",
    "ssh_alias": "cloudpanel-example",
}
EXPLICIT_LOGIN = "example-owner@cloudpanel-example"


FIXED_NOW = dt.datetime(2026, 8, 22, 12, 0, tzinfo=dt.timezone.utc)


class DeployStackReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.artifacts = self.root / "artifacts"
        sources = {
            "mu-plugins/mrn-loader.php": "<?php /* Version: 1.0.0 */\n",
            "mu-plugins/mrn-security-loader.php": "<?php /* Version: 1.0.0 */\n",
            "plugins/mrn-required/mrn-required.php": "<?php /* Version: 1.0.0 */\n",
            "shared/mrn-shared-runtime.php": "<?php /* Version: 1.0.0 */\n",
            "themes/mrn-base-stack/style.css": "/* Version: 1.0.0 */\n",
            "themes/mrn-base-stack-child/style.css": "/* Version: 1.0.0 */\n",
        }
        for relative, contents in sources.items():
            path = self.artifacts / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(contents, encoding="utf-8")

        def locked_entry(slug, runtime_type, deployed_path):
            path = self.artifacts / deployed_path
            digest, count = deploy.release_lock.tree_sha256(path)
            return {
                "slug": slug,
                "name": slug,
                "version": "1.0.0",
                "runtime_type": runtime_type,
                "required": True,
                "deployed_path": deployed_path,
                "source": {
                    "repository": "MRN",
                    "git_commit": "a" * 40,
                    "path": deployed_path,
                },
                "sha256": digest,
                "file_count": count,
            }

        def locked_theme(slug, deployed_path, mode, role):
            path = self.artifacts / deployed_path
            digest, count = deploy.release_lock.tree_sha256(path)
            return {
                "slug": slug,
                "version": "1.0.0",
                "active": mode == "site-derived",
                "verification_mode": mode,
                "deployment_role": role,
                "deployed_path": deployed_path,
                "source": {
                    "repository": "MRN",
                    "git_commit": "a" * 40,
                    "path": deployed_path,
                },
                "sha256": digest,
                "file_count": count,
            }

        self.lock = {
            "schema_version": 1,
            "release_id": "fixture-release",
            "released_at": "2026-08-22T00:00:00Z",
            "source": {"repository": "MRN", "git_commit": "a" * 40},
            "stack_version": "fixture-release",
            "hash_algorithm": "sha256-tree-v1",
            "compatibility": {
                "minimum_loader_version": "1.0.0",
                "runtime_report_schema_version": 1,
            },
            "components": [
                locked_entry("mrn-loader", "mu-loader", "mu-plugins/mrn-loader.php"),
                locked_entry(
                    "mrn-security-loader",
                    "mu-loader",
                    "mu-plugins/mrn-security-loader.php",
                ),
                locked_entry("mrn-required", "standard-plugin", "plugins/mrn-required"),
                locked_entry("mrn-shared-runtime", "shared-runtime", "shared"),
            ],
            "themes": [
                locked_theme(
                    "mrn-base-stack",
                    "themes/mrn-base-stack",
                    "exact",
                    "parent-template",
                ),
                locked_theme(
                    "mrn-base-stack-child",
                    "themes/mrn-base-stack-child",
                    "site-derived",
                    "active-stylesheet-template",
                ),
            ],
        }
        self.lock_path = self.root / "lock.json"
        self.lock_path.write_text(json.dumps(self.lock) + "\n", encoding="utf-8")
        embedded = self.artifacts / "mu-plugins/mrn-stack-release.lock.json"
        embedded.write_bytes(self.lock_path.read_bytes())

    def tearDown(self):
        self.temporary.cleanup()

    def command_runner(self, calls, include_backup=True):
        def run(command):
            text_command = [str(item) for item in command]
            calls.append(text_command)
            if text_command[0].endswith("preflight-live-site-deploy.sh"):
                backup = "BACKUP_LABEL=fixture-backup\n" if include_backup else ""
                return SimpleNamespace(
                    stdout=(
                        "SITE_HOSTNAME=example.mrndev.io\n"
                        "SITE_USER=example\n"
                        "SITE_ROOT=/home/example/htdocs/example.mrndev.io\n"
                        "SSH_ALIAS=mrndev-site-owner\n"
                        "SSH_LOGIN=example@mrndev-site-owner\n"
                        + backup
                    )
                )
            joined = " ".join(text_command)
            if "option get template" in joined:
                return SimpleNamespace(stdout="customer-parent\n")
            if "option get stylesheet" in joined:
                return SimpleNamespace(stdout="customer-child\n")
            return SimpleNamespace(stdout="")

        return run

    def test_operations_map_parent_to_live_template_and_preserve_child(self):
        operations, plugins = deploy.deployment_operations(
            self.lock, self.artifacts, "customer-parent"
        )
        targets = [operation["target"] for operation in operations]

        self.assertIn("wp-content/themes/customer-parent", targets)
        self.assertNotIn("wp-content/themes/customer-child", targets)
        self.assertIn("wp-content/shared", targets)
        self.assertIn("wp-content/mu-plugins/mrn-loader.php", targets)
        self.assertIn("wp-content/mu-plugins/mrn-security-loader.php", targets)
        self.assertEqual(
            2,
            sum(
                "mu-plugins" in target and target.endswith(".php")
                for target in targets
                if "release.lock" not in target
            ),
        )
        self.assertEqual(["mrn-required"], plugins)
        self.assertEqual("mrn-stack-release-lock", operations[-1]["slug"])

    def test_dry_run_returns_complete_plan_without_rsync_or_receipt(self):
        calls = []
        receipt = self.root / "receipt.json"

        plan = deploy.deploy(
            release_lock_path=self.lock_path,
            artifact_root=self.artifacts,
            site_hostname="example.mrndev.io",
            discovery_ssh_host="mrndev",
            receipt_out=receipt,
            dry_run=True,
            now=FIXED_NOW,
            command_runner=self.command_runner(calls),
        )

        self.assertTrue(plan["dry_run"])
        self.assertTrue(plan["child_theme_preserved"])
        self.assertFalse(receipt.exists())
        self.assertFalse(any(command[0] == "rsync" for command in calls))

    def test_default_backup_label_fits_updraft(self):
        for release_id in ("2026.12.08-fleet-auto-694eb33eaf37", "r", "x" * 120):
            label = deploy.short_backup_label("prerollback", release_id, FIXED_NOW)
            self.assertLessEqual(len(label), deploy.UPDRAFT_LABEL_MAX)
            self.assertTrue(label.startswith("prerollback-"))
            self.assertTrue(label.endswith(FIXED_NOW.strftime("%Y%m%d%H%M")))
        self.assertIn("694eb33eaf37", deploy.short_backup_label("predeploy", "2026.12.08-fleet-auto-694eb33eaf37", FIXED_NOW))
        with self.assertRaisesRegex(deploy.DeployError, "40 characters"):
            deploy.deploy(
                release_lock_path=self.lock_path,
                artifact_root=self.artifacts,
                site_hostname="example.mrndev.io",
                discovery_ssh_host="mrndev",
                receipt_out=self.root / "receipt.json",
                backup_label="l" * 41,
                dry_run=True,
                now=FIXED_NOW,
                command_runner=self.command_runner([]),
            )

    def test_explicit_site_owner_replaces_discovery_in_preflight(self):
        calls = []
        owner = {
            "site_user": "example-owner",
            "site_root": "/home/example-owner/htdocs/example.mrndev.io",
            "ssh_alias": "cloudpanel-example",
        }

        plan = deploy.deploy(
            release_lock_path=self.lock_path,
            artifact_root=self.artifacts,
            site_hostname="example.mrndev.io",
            discovery_ssh_host="mrndev",
            receipt_out=self.root / "receipt.json",
            dry_run=True,
            now=FIXED_NOW,
            command_runner=self.command_runner(calls),
            site_owner=owner,
        )

        preflight = [str(part) for part in calls[0]]
        self.assertTrue(preflight[0].endswith("preflight-live-site-deploy.sh"))
        for flag, value in (("--site-user", "example-owner"), ("--site-root", owner["site_root"]), ("--ssh-alias", "cloudpanel-example")):
            self.assertEqual(value, preflight[preflight.index(flag) + 1])
        self.assertEqual(owner, plan["site_owner_override"])

    def test_unsafe_site_owner_is_refused_before_any_command(self):
        calls = []
        for owner in (
            {"site_user": "example-owner", "site_root": "relative/path", "ssh_alias": "cloudpanel-example"},
            {"site_user": "example-owner", "site_root": "/home/x", "ssh_alias": "user@host"},
            {"site_user": "example-owner", "site_root": "/home/x"},
        ):
            with self.assertRaises(deploy.DeployError):
                deploy.deploy(
                    release_lock_path=self.lock_path,
                    artifact_root=self.artifacts,
                    site_hostname="example.mrndev.io",
                    discovery_ssh_host="mrndev",
                    receipt_out=self.root / "receipt.json",
                    dry_run=True,
                    now=FIXED_NOW,
                    command_runner=self.command_runner(calls),
                    site_owner=owner,
                )
        self.assertEqual([], calls)

    def write_runner(self, calls, statuses, receipt, fail_on_sync=False):
        """A runner for a full (non-dry-run) deploy to the explicit owner."""
        lock_sha256 = deploy.release_lock.file_sha256(self.lock_path)
        reports = [
            {
                "schema_version": 1,
                "release_lock": {"valid": True, "release_id": "old-release", "sha256": "a" * 64},
                "missing_required": [],
                "drifted_required": [],
                "legacy_flat_collisions": [],
            },
            {
                "schema_version": 1,
                "release_lock": {"valid": True, "release_id": "fixture-release", "sha256": lock_sha256},
                "missing_required": [],
                "drifted_required": [],
                "legacy_flat_collisions": [],
                "themes": [{"slug": "mrn-base-stack", "matches_release": True}],
            },
        ]

        def run(command):
            text_command = [str(item) for item in command]
            calls.append(text_command)
            joined = " ".join(text_command)
            if text_command[0].endswith("preflight-live-site-deploy.sh"):
                label = text_command[text_command.index("--backup-label") + 1]
                return SimpleNamespace(
                    stdout=(
                        "SITE_HOSTNAME=example.mrndev.io\n"
                        f"SITE_USER={EXPLICIT_OWNER['site_user']}\n"
                        f"SITE_ROOT={EXPLICIT_OWNER['site_root']}\n"
                        f"SSH_ALIAS={EXPLICIT_OWNER['ssh_alias']}\n"
                        f"SSH_LOGIN={EXPLICIT_LOGIN}\n"
                        f"BACKUP_LABEL={label}\n"
                    )
                )
            if "option get template" in joined:
                return SimpleNamespace(stdout="customer-parent\n")
            if "option get stylesheet" in joined:
                return SimpleNamespace(stdout="customer-child\n")
            if "mrn stack-report" in joined:
                return SimpleNamespace(stdout=json.dumps(reports.pop(0)))
            if text_command[-1] == "pwd":
                return SimpleNamespace(stdout="/home/example-owner\n")
            if "tar -czf" in joined:
                return SimpleNamespace(stdout="c" * 64 + "\n")
            if text_command[0] == "rsync":
                if receipt.exists():
                    statuses.append(json.loads(receipt.read_text())["status"])
                if fail_on_sync:
                    raise RuntimeError("ssh agent key expired")
            return SimpleNamespace(stdout="")

        return run

    def deploy_to_explicit_owner(self, receipt, runner):
        return deploy.deploy(
            release_lock_path=self.lock_path,
            artifact_root=self.artifacts,
            site_hostname="example.mrndev.io",
            discovery_ssh_host="mrndev",
            receipt_out=receipt,
            backup_label="fixture-backup",
            dry_run=False,
            now=FIXED_NOW,
            command_runner=runner,
            site_owner=dict(EXPLICIT_OWNER),
        )

    def test_receipt_records_explicit_site_owner_in_every_status(self):
        calls, statuses = [], []
        receipt = self.root / "receipt.json"

        self.deploy_to_explicit_owner(
            receipt, self.write_runner(calls, statuses, receipt)
        )

        # The receipt on disk while files sync is the archive-created one.
        self.assertTrue(statuses)
        self.assertEqual({"archive-created"}, set(statuses))
        saved = json.loads(receipt.read_text())
        self.assertEqual("verified-current", saved["status"])
        self.assertEqual(EXPLICIT_OWNER, saved["site_owner_override"])

        calls, statuses = [], []
        failed_receipt = self.root / "failed-receipt.json"
        with self.assertRaisesRegex(deploy.DeployError, "ssh agent key expired"):
            self.deploy_to_explicit_owner(
                failed_receipt,
                self.write_runner(calls, statuses, failed_receipt, fail_on_sync=True),
            )
        self.assertEqual(["archive-created"], statuses)
        failed = json.loads(failed_receipt.read_text())
        self.assertEqual("deployment-failed", failed["status"])
        self.assertEqual(EXPLICIT_OWNER, failed["site_owner_override"])

    def test_receipt_without_explicit_owner_records_none(self):
        calls = []
        receipt = self.root / "receipt.json"

        with self.assertRaises(deploy.DeployError):
            deploy.deploy(
                release_lock_path=self.lock_path,
                artifact_root=self.artifacts,
                site_hostname="example.mrndev.io",
                discovery_ssh_host="mrndev",
                receipt_out=receipt,
                backup_label="fixture-backup",
                dry_run=False,
                now=FIXED_NOW,
                command_runner=self.write_runner(calls, [], receipt, fail_on_sync=True),
            )
        saved = json.loads(receipt.read_text())
        self.assertEqual("deployment-failed", saved["status"])
        self.assertIn("site_owner_override", saved)
        self.assertIsNone(saved["site_owner_override"])

    def test_failed_deploy_receipt_rolls_back_through_recorded_site_owner(self):
        receipt = self.root / "receipt.json"
        with self.assertRaises(deploy.DeployError):
            self.deploy_to_explicit_owner(
                receipt, self.write_runner([], [], receipt, fail_on_sync=True)
            )

        calls = []

        def rollback_runner(command):
            text_command = [str(item) for item in command]
            calls.append(text_command)
            if text_command[0].endswith("preflight-live-site-deploy.sh"):
                label = text_command[text_command.index("--backup-label") + 1]
                return SimpleNamespace(
                    stdout=(
                        f"SITE_ROOT={EXPLICIT_OWNER['site_root']}\n"
                        f"SSH_LOGIN={EXPLICIT_LOGIN}\n"
                        f"BACKUP_LABEL={label}\n"
                    )
                )
            if "mrn stack-report" in " ".join(text_command):
                return SimpleNamespace(
                    stdout=json.dumps(
                        {
                            "release_lock": {"valid": True, "release_id": "old-release", "sha256": "a" * 64},
                            "missing_required": [],
                            "drifted_required": [],
                            "legacy_flat_collisions": [],
                        }
                    )
                )
            return SimpleNamespace(stdout="")

        result = rollback.rollback(
            receipt,
            "ROLLBACK example.mrndev.io fixture-release",
            now=FIXED_NOW,
            command_runner=rollback_runner,
        )

        self.assertEqual("verified-restored", result["status"])
        preflight = calls[0]
        self.assertTrue(preflight[0].endswith("preflight-live-site-deploy.sh"))
        for flag, value in (
            ("--site-user", EXPLICIT_OWNER["site_user"]),
            ("--site-root", EXPLICIT_OWNER["site_root"]),
            ("--ssh-alias", EXPLICIT_OWNER["ssh_alias"]),
        ):
            self.assertEqual(value, preflight[preflight.index(flag) + 1])

    def test_write_requires_matching_verified_backup_before_runtime_commands(self):
        calls = []

        with self.assertRaisesRegex(deploy.DeployError, "backup receipt"):
            deploy.deploy(
                release_lock_path=self.lock_path,
                artifact_root=self.artifacts,
                site_hostname="example.mrndev.io",
                discovery_ssh_host="mrndev",
                receipt_out=self.root / "receipt.json",
                backup_label="fixture-backup",
                dry_run=False,
                now=FIXED_NOW,
                command_runner=self.command_runner(calls, include_backup=False),
            )

        self.assertFalse(any("mrn stack-report" in " ".join(command) for command in calls))
        self.assertFalse(any(command[0] == "rsync" for command in calls))

    def test_runtime_verification_requires_exact_parent_hash(self):
        report = {
            "schema_version": 1,
            "release_lock": {
                "valid": True,
                "release_id": "fixture-release",
                "sha256": deploy.release_lock.file_sha256(self.lock_path),
            },
            "missing_required": [],
            "drifted_required": [],
            "legacy_flat_collisions": [],
            "themes": [
                {"slug": "mrn-base-stack", "matches_release": False}
            ],
        }

        with self.assertRaisesRegex(deploy.DeployError, "parent theme"):
            deploy.verify_runtime_report(
                self.lock,
                report,
                deploy.release_lock.file_sha256(self.lock_path),
            )

    def test_drifted_existing_runtime_is_not_an_acceptable_rollback_baseline(self):
        report = {
            "release_lock": {
                "valid": True,
                "release_id": "old-release",
                "sha256": "a" * 64,
            },
            "missing_required": ["mrn-required"],
            "drifted_required": [],
            "legacy_flat_collisions": [],
        }

        with self.assertRaisesRegex(deploy.DeployError, "missing_required"):
            deploy.verify_previous_runtime_report(report)


if __name__ == "__main__":
    unittest.main()
