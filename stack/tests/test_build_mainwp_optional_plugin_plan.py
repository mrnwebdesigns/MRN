import datetime as dt
import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path


SCRIPT_PATH = Path(__file__).parents[1] / "scripts" / "build-mainwp-optional-plugin-plan.py"
SPEC = importlib.util.spec_from_file_location("optional_plugin_plan", SCRIPT_PATH)
planner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(planner)


def run(*command, cwd):
    result = subprocess.run(
        [str(item) for item in command],
        cwd=cwd,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise AssertionError(result.stderr or result.stdout)
    return result.stdout.strip()


def write_json(path, payload):
    Path(path).write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def checksum(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def build_zip(path, version):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "mrn-database-retention/mrn-database-retention.php",
            "<?php\n/**\n * Plugin Name: MRN Database Retention\n"
            f" * Version: {version}\n */\n",
        )
        archive.writestr(
            "mrn-database-retention/includes/policy.php",
            "<?php\n",
        )


class OptionalPluginPlanTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.source = self.root / "mrn-database-retention"
        self.source.mkdir()
        run("git", "init", "--initial-branch=main", cwd=self.source)
        run("git", "config", "user.email", "qa@example.com", cwd=self.source)
        run("git", "config", "user.name", "QA Fixture", cwd=self.source)
        (self.source / "mrn-database-retention.php").write_text(
            "<?php\n/** Version: 1.1.1 */\n",
            encoding="utf-8",
        )
        run("git", "add", ".", cwd=self.source)
        run("git", "commit", "-m", "Release 1.1.1", cwd=self.source)
        self.commit = run("git", "rev-parse", "HEAD", cwd=self.source)
        self.origin = self.root / "origin.git"
        run("git", "init", "--bare", self.origin, cwd=self.source)
        run("git", "remote", "add", "origin", self.origin, cwd=self.source)
        run("git", "push", "-u", "origin", "main", cwd=self.source)

        self.artifact = self.root / "mrn-database-retention-1.1.1.zip"
        self.rollback = self.root / "mrn-database-retention-1.1.0.zip"
        build_zip(self.artifact, "1.1.1")
        build_zip(self.rollback, "1.1.0")
        self.catalog_path = self.root / "component-catalog.json"
        self.releases_path = self.root / "optional-plugin-releases.json"
        self.inventory_path = self.root / "inventory.json"
        self.generated_at = dt.datetime(2026, 9, 14, 12, 10, tzinfo=dt.timezone.utc)

        self.catalog = {
            "components": [
                {
                    "slug": "mrn-database-retention",
                    "version": "1.1.1",
                    "target_tier": "maintenance-only",
                    "current_distribution": "catalog-only",
                }
            ]
        }
        self.releases = {
            "releases": [
                {
                    "slug": "mrn-database-retention",
                    "version": "1.1.1",
                    "target_tier": "maintenance-only",
                    "current_distribution": "catalog-only",
                    "source": {
                        "repository": "mrnwebdesigns/mrn-database-retention",
                        "path": str(self.source),
                        "git_commit": self.commit,
                    },
                    "package": {
                        "path": str(self.artifact),
                        "filename": self.artifact.name,
                        "main_file": "mrn-database-retention/mrn-database-retention.php",
                        "size_bytes": self.artifact.stat().st_size,
                        "sha256": checksum(self.artifact),
                    },
                    "update_policy": {"mode": "upgrade-only"},
                }
            ]
        }
        self.inventory = {
            "schema_version": 1,
            "site": {
                "site_id": 123,
                "site_url": "https://example.com",
                "inventory_synced_at": "2026-09-14T12:00:00Z",
                "plugin": {
                    "slug": "mrn-database-retention",
                    "installed": True,
                    "active": False,
                    "version": "1.1.0",
                },
                "backup_readiness": {
                    "ready": True,
                    "provider": "UpdraftPlus",
                    "remote_destination_configured": True,
                    "wp_cli_available": True,
                    "backup_command_available": True,
                },
                "rollback_readiness": {
                    "ready": True,
                    "version": "1.1.0",
                    "package_path": str(self.rollback),
                    "package_sha256": checksum(self.rollback),
                },
            },
        }
        self.write_inputs()

    def tearDown(self):
        self.temporary.cleanup()

    def write_inputs(self):
        write_json(self.catalog_path, self.catalog)
        write_json(self.releases_path, self.releases)
        write_json(self.inventory_path, self.inventory)

    def build(self):
        self.write_inputs()
        return planner.build_plan(
            catalog_path=self.catalog_path,
            releases_path=self.releases_path,
            inventory_path=self.inventory_path,
            artifact_path=None,
            plugin_slug="mrn-database-retention",
            plan_id="db-retention-example-20260914",
            generated_at=self.generated_at,
            max_inventory_age_seconds=900,
        )

    def test_builds_one_site_upgrade_only_plan_and_preserves_active_state(self):
        plan = self.build()

        self.assertEqual("upgrade-only", plan["operation"])
        self.assertEqual(123, plan["site"]["site_id"])
        self.assertEqual("https://example.com", plan["site"]["site_url"])
        self.assertTrue(plan["site"]["installed"])
        self.assertFalse(plan["site"]["active"])
        self.assertEqual("1.1.0", plan["site"]["current_version"])
        self.assertEqual("1.1.1", plan["site"]["target_version"])
        self.assertEqual(checksum(self.artifact), plan["preflight"]["package_sha256"])
        self.assertTrue(plan["preflight"]["backup_readiness"]["ready"])
        self.assertTrue(plan["preflight"]["rollback_readiness"]["ready"])
        self.assertEqual(
            self.rollback.name,
            plan["preflight"]["rollback_readiness"]["package_filename"],
        )
        self.assertEqual(
            "mrn-database-retention/mrn-database-retention.php",
            plan["preflight"]["rollback_readiness"]["main_file"],
        )
        self.assertEqual(
            "mrn-mainwp/preflight-optional-plugin-update-v1",
            plan["execution_contract"]["preflight_ability"],
        )
        self.assertEqual("0.9.9", plan["execution_contract"]["minimum_controller_version"])
        schema = json.loads((Path(__file__).parents[1] / "manifests" / "optional-plugin-update-plan.schema.json").read_text())
        self.assertEqual(
            schema["else"]["properties"]["execution_contract"]["properties"]["minimum_controller_version"]["const"],
            plan["execution_contract"]["minimum_controller_version"],
        )
        self.assertEqual(
            "controller-preflight",
            plan["execution_contract"]["precondition_hash_source"],
        )
        self.assertEqual(
            "operator-supplied-checksum-locked-package",
            plan["execution_contract"]["rollback_artifact_model"],
        )
        self.assertFalse(plan["execution_contract"]["allow_new_install"])

    def test_registry_artifact_paths_are_repository_relative(self):
        expected = Path(__file__).parents[2] / "releases" / "plugins" / "example.zip"

        self.assertEqual(
            expected.resolve(),
            planner.resolve_artifact_path("releases/plugins/example.zip"),
        )
        self.assertEqual(
            self.artifact.resolve(),
            planner.resolve_artifact_path(self.artifact),
        )

    def test_refuses_missing_plugin_instead_of_creating_install_plan(self):
        self.inventory["site"]["plugin"]["installed"] = False

        with self.assertRaisesRegex(planner.PlanError, "new installation"):
            self.build()

    def test_refuses_stale_inventory(self):
        self.inventory["site"]["inventory_synced_at"] = "2026-09-14T11:00:00Z"

        with self.assertRaisesRegex(planner.PlanError, "not fresh"):
            self.build()

    def test_refuses_platform_required_component(self):
        self.catalog["components"][0]["target_tier"] = "platform-required"
        self.releases["releases"][0]["target_tier"] = "platform-required"

        with self.assertRaisesRegex(planner.PlanError, "schema-2"):
            self.build()

    def test_accepts_non_platform_standard_bootstrap_distribution(self):
        self.catalog["components"][0]["current_distribution"] = "standard-bootstrap"
        self.releases["releases"][0]["current_distribution"] = "standard-bootstrap"

        plan = self.build()

        self.assertEqual(
            "standard-bootstrap", plan["plugin"]["current_distribution"]
        )

    def test_accepts_allowlisted_non_mrn_slug(self):
        self.assertIsNotNone(
            planner.SLUG_PATTERN.fullmatch("background-video-popout-disabler")
        )
        self.assertIsNone(planner.SLUG_PATTERN.fullmatch("unapproved-plugin"))

    def test_accepts_authenticated_mainwp_backup_api_readiness(self):
        self.inventory["site"]["backup_readiness"] = {
            "ready": True,
            "provider": "UpdraftPlus",
            "remote_destination_configured": True,
            "backup_api_available": True,
            "plugin_installed": True,
            "plugin_active": True,
        }
        plan = self.build()
        self.assertTrue(plan["preflight"]["backup_readiness"]["backup_api_available"])
        self.assertTrue(plan["execution_contract"]["requires_fresh_database_backup_receipt"])
        for key in ("backup_api_available", "plugin_installed", "plugin_active", "remote_destination_configured"):
            with self.subTest(key=key):
                self.inventory["site"]["backup_readiness"][key] = False
                with self.assertRaisesRegex(planner.PlanError, "remote database backup"):
                    self.build()
                self.inventory["site"]["backup_readiness"][key] = True

    def test_refuses_unproven_backup_transport(self):
        self.inventory["site"]["backup_readiness"].pop("wp_cli_available")
        with self.assertRaisesRegex(planner.PlanError, "remote database backup"):
            self.build()

    def test_refuses_missing_backup_readiness(self):
        self.inventory["site"]["backup_readiness"]["ready"] = False

        with self.assertRaisesRegex(planner.PlanError, "not ready"):
            self.build()

    def test_refuses_unverified_rollback_artifact(self):
        self.inventory["site"]["rollback_readiness"]["package_sha256"] = "0" * 64

        with self.assertRaisesRegex(planner.PlanError, "Rollback package checksum"):
            self.build()

    def test_refuses_unsafe_rollback_artifact(self):
        with zipfile.ZipFile(self.rollback, "a") as archive:
            archive.writestr("../escape.php", "<?php\n")
        self.inventory["site"]["rollback_readiness"]["package_sha256"] = checksum(
            self.rollback
        )

        with self.assertRaisesRegex(planner.PlanError, "unsafe path"):
            self.build()

    def test_editor_pilot_requires_the_dashboard_pilot_release(self):
        slug = planner.EDITOR_SLUG
        main = f"{slug}/{slug}.php"
        for path, version in ((self.artifact, "0.4.13"), (self.rollback, "0.1.0")):
            with zipfile.ZipFile(path, "w") as package:
                package.writestr(main, f"<?php\n/**\n * Version: {version}\n */\n")
        release = self.releases["releases"][0]
        for row in (self.catalog["components"][0], release):
            row.update(slug=slug, target_tier="development-only", version="0.4.13")
        release["source"]["repository"] = f"mrnwebdesigns/{slug}"
        release["package"].update(main_file=main, size_bytes=self.artifact.stat().st_size,
                                  sha256=checksum(self.artifact))
        site = self.inventory["site"]
        site["site_url"] = "https://platform.mrndev.io/"
        site["plugin"].update(slug=slug, version="0.1.0", active=True)
        site["rollback_readiness"].update(version="0.1.0", package_sha256=checksum(self.rollback))
        self.write_inputs()
        plan = planner.build_plan(
            catalog_path=self.catalog_path, releases_path=self.releases_path,
            inventory_path=self.inventory_path, artifact_path=None, plugin_slug=slug,
            plan_id="editor-pilot", generated_at=self.generated_at, max_inventory_age_seconds=900,
        )
        self.assertEqual("0.17.14", plan["execution_contract"]["minimum_controller_version"])
        self.assertTrue(plan["site"]["active"])
        self.assertFalse(plan["execution_contract"]["allow_new_install"])

    def test_editor_pilot_rejects_other_sites_and_versions(self):
        slug = "mrn-contextual-content-editor"
        site = self.inventory["site"]
        for url, current, target in (
            ("https://example.com", "0.1.0", "0.4.13"),
            ("https://platform.mrndev.io/other", "0.1.0", "0.4.13"),
            ("https://platform.mrndev.io/", "0.1.1", "0.4.13"),
            ("https://platform.mrndev.io/", "0.1.0", "0.4.14"),
        ):
            with self.subTest(url=url, current=current, target=target):
                site["site_url"] = url
                site["plugin"].update(slug=slug, version=current)
                with self.assertRaisesRegex(planner.PlanError, "editor pilot"):
                    planner.validate_site(self.inventory, slug, target, self.generated_at, 900, f"{slug}/{slug}.php")

    def test_standalone_editor_is_an_optional_upgrade_on_an_independent_site(self):
        slug = planner.EDITOR_SLUG
        main = f"{slug}/{slug}.php"
        for path, version in ((self.artifact, "0.4.15"), (self.rollback, "0.4.14")):
            with zipfile.ZipFile(path, "w") as package:
                package.writestr(main, f"<?php\n/**\n * Version: {version}\n */\n")
        release = self.releases["releases"][0]
        for row in (self.catalog["components"][0], release):
            row.update(slug=slug, target_tier="optional-shared", version="0.4.15")
        release["source"]["repository"] = f"mrnwebdesigns/{slug}"
        release["package"].update(main_file=main, size_bytes=self.artifact.stat().st_size,
                                  sha256=checksum(self.artifact))
        site = self.inventory["site"]
        site["plugin"].update(slug=slug, version="0.4.14", active=False)
        site["rollback_readiness"].update(version="0.4.14", package_sha256=checksum(self.rollback))
        self.write_inputs()
        plan = planner.build_plan(
            catalog_path=self.catalog_path, releases_path=self.releases_path,
            inventory_path=self.inventory_path, artifact_path=None, plugin_slug=slug,
            plan_id="editor-standalone", generated_at=self.generated_at, max_inventory_age_seconds=900,
        )
        self.assertEqual("0.17.15", plan["execution_contract"]["minimum_controller_version"])
        self.assertFalse(plan["site"]["active"])
        self.assertFalse(plan["execution_contract"]["allow_new_install"])
        site["plugin"]["installed"] = False
        with self.assertRaisesRegex(planner.PlanError, "absent"):
            planner.validate_site(self.inventory, slug, "0.4.15", self.generated_at, 900, main)

    def test_refuses_downgrade_or_noop(self):
        self.inventory["site"]["plugin"]["version"] = "1.1.1"
        self.inventory["site"]["rollback_readiness"]["version"] = "1.1.1"

        with self.assertRaisesRegex(planner.PlanError, "current_version < target_version"):
            self.build()


class OptionalReleaseCatalogTests(unittest.TestCase):
    def test_editor_is_catalog_only_and_out_of_bootstrap(self):
        manifests = Path(__file__).parents[1] / "manifests"
        slug = planner.EDITOR_SLUG
        catalog = json.loads((manifests / "component-catalog.json").read_text())
        entry = planner.find_entry(catalog, "components", slug, "Component catalog")
        portable = planner.version_tuple(entry["version"], "Editor") >= planner.EDITOR_STANDALONE
        self.assertEqual("supported" if portable else "supported-development", entry["lifecycle"])
        self.assertEqual("optional-shared" if portable else "development-only", entry["target_tier"])
        self.assertEqual("catalog-only", entry["current_distribution"])
        self.assertNotIn(slug, (manifests / "plugins.txt").read_text())
        packages = json.loads((manifests / "bootstrap-packages.lock.json").read_text())
        self.assertNotIn(slug, {row["slug"] for row in packages["plugins"]})

    def test_database_retention_release_stays_optional_and_out_of_bootstrap(self):
        stack = Path(__file__).parents[1]
        catalog = json.loads(
            (stack / "manifests/component-catalog.json").read_text(encoding="utf-8")
        )
        releases = json.loads(
            (stack / "manifests/optional-plugin-releases.json").read_text(
                encoding="utf-8"
            )
        )
        entry = next(
            item
            for item in catalog["components"]
            if item["slug"] == "mrn-database-retention"
        )
        release = next(
            item
            for item in releases["releases"]
            if item["slug"] == "mrn-database-retention"
        )
        manifest = (stack / "manifests/plugins.txt").read_text(encoding="utf-8")

        self.assertGreaterEqual(planner.version_tuple(entry["version"], "version"), (1, 1, 1))
        self.assertEqual("maintenance-only", entry["target_tier"])
        self.assertEqual("catalog-only", entry["current_distribution"])
        self.assertEqual(entry["version"], release["version"])
        self.assertEqual(entry["target_tier"], release["target_tier"])
        self.assertEqual("upgrade-only", release["update_policy"]["mode"])
        self.assertTrue(release["update_policy"]["preserve_active_state"])
        self.assertNotIn("mrn-database-retention.zip", manifest)
        self.assertEqual(
            "mrnwebdesigns/mrn-database-retention",
            release["source"]["repository"],
        )
        self.assertRegex(release["source"]["git_commit"], r"^[a-f0-9]{40}$")
        self.assertRegex(release["package"]["sha256"], r"^[a-f0-9]{64}$")

        controller = next(
            item
            for item in catalog["components"]
            if item["slug"] == "mrn-mainwp-operations-api"
        )
        self.assertGreaterEqual(planner.version_tuple(controller["version"], "version"), (0, 10, 0))
        self.assertEqual("dashboard-only", controller["target_tier"])
        self.assertIn("mrn-mainwp WordPress Abilities", " ".join(controller["data"]["routes"]))
        self.assertNotIn("Defender (legacy compatibility only)", entry["dependencies"]["soft"])

    def test_consent_integrations_are_registered_but_stay_out_of_bootstrap(self):
        stack = Path(__file__).parents[1]
        catalog = json.loads(
            (stack / "manifests/component-catalog.json").read_text(encoding="utf-8")
        )
        releases = json.loads(
            (stack / "manifests/optional-plugin-releases.json").read_text(
                encoding="utf-8"
            )
        )
        manifest = (stack / "manifests/plugins.txt").read_text(encoding="utf-8")
        release_by_slug = {item["slug"]: item for item in releases["releases"]}
        expected = {
            "mrn-cookie-consent": {
                "version": "1.1.43",
                "commit": "1e14bd239e2e9651033be31fe36b694fa19856de",
                "main_file": "mrn-cookie-consent/mrn-cookie-consent.php",
            },
            "mrn-gtm-injector": {
                "version": "1.0.14",
                "commit": "1c8908013fa0b35581409c13502f9a98894a96a0",
                "main_file": "mrn-gtm-injector/mrn-gtm-injector.php",
            },
        }

        for slug in ("mrn-cookie-consent", "mrn-gtm-injector"):
            entry = next(
                item for item in catalog["components"] if item["slug"] == slug
            )
            self.assertEqual("optional-integration", entry["target_tier"])
            self.assertEqual("catalog-only", entry["current_distribution"])
            self.assertEqual(expected[slug]["version"], entry["version"])
            self.assertNotIn(f"{slug}.zip", manifest)
            release = release_by_slug[slug]
            self.assertEqual(expected[slug]["version"], release["version"])
            self.assertEqual(expected[slug]["commit"], release["source"]["git_commit"])
            self.assertEqual(expected[slug]["main_file"], release["package"]["main_file"])

    def test_non_platform_plugins_preserve_upgrade_releases_and_retirement_policy(self):
        stack = Path(__file__).parents[1]
        catalog = json.loads(
            (stack / "manifests/component-catalog.json").read_text(encoding="utf-8")
        )
        releases = json.loads(
            (stack / "manifests/optional-plugin-releases.json").read_text(
                encoding="utf-8"
            )
        )
        manifest = (stack / "manifests/plugins.txt").read_text(encoding="utf-8")
        catalog_by_slug = {item["slug"]: item for item in catalog["components"]}
        release_by_slug = {item["slug"]: item for item in releases["releases"]}
        # Source acceptance and distribution are separate: the last qualified
        # default may lag the catalog while an accepted promotion is pending.
        expected = {
            "background-video-popout-disabler": ("1.0.2", "1.0.2", "catalog-only"),
            "mrn-acf-character-count": ("1.1.9", "1.1.9", "catalog-only"),
            "mrn-announcements": ("1.8.2", "1.8.2", "standard-bootstrap"),
            "mrn-fontawesome-profile-manager": ("0.5.1", "0.5.1", "standard-bootstrap"),
            "mrn-recaptcha-enterprise-manager": ("0.2.2", "0.1.4", "standard-bootstrap"),
            "mrn-reusable-block-library": ("0.2.0", "0.2.0", "standard-bootstrap"),
            "mrn-seo-helper": ("0.5.0", "0.5.0", "catalog-only"),
        }

        for slug, (source_version, package_version, distribution) in expected.items():
            with self.subTest(slug=slug):
                entry = catalog_by_slug[slug]
                release = release_by_slug[slug]
                if slug in {"background-video-popout-disabler", "mrn-announcements",
                            "mrn-fontawesome-profile-manager", "mrn-reusable-block-library"}:
                    self.assertGreaterEqual(planner.version_tuple(entry["version"], "version"),
                                            planner.version_tuple(source_version, "baseline"))
                    self.assertEqual(entry["version"], release["version"])
                elif slug == "mrn-recaptcha-enterprise-manager":
                    self.assertGreaterEqual(planner.version_tuple(entry["version"], "version"),
                                            planner.version_tuple(source_version, "baseline"))
                    self.assertGreaterEqual(planner.version_tuple(release["version"], "version"),
                                            planner.version_tuple(package_version, "baseline"))
                    self.assertGreaterEqual(planner.version_tuple(entry["version"], "version"),
                                            planner.version_tuple(release["version"], "version"))
                    bootstrap = json.loads((stack / "manifests/bootstrap-packages.lock.json").read_text())
                    package = next(row for row in bootstrap["plugins"] if row["slug"] == slug)
                    self.assertEqual(package["version"], release["version"])
                    self.assertEqual(package["sha256"], release["package"]["sha256"])
                    policy = json.loads((stack.parent / "tools/fleet-release/policy.json").read_text())
                    hold = policy["held_defaults"].get(slug)
                    if hold:
                        self.assertEqual(hold["version"], release["version"])
                else:
                    # Retired inputs stay pinned.
                    self.assertEqual(source_version, entry["version"])
                    self.assertEqual(package_version, release["version"])
                self.assertEqual(distribution, entry["current_distribution"])
                self.assertEqual(distribution, release["current_distribution"])
                self.assertNotEqual("platform-required", entry["target_tier"])
                self.assertEqual(entry["target_tier"], release["target_tier"])
                self.assertEqual("upgrade-only", release["update_policy"]["mode"])
                self.assertEqual(distribution == "standard-bootstrap", f"{slug}.zip" in manifest)
                self.assertRegex(release["source"]["git_commit"], r"^[a-f0-9]{40}$")
                self.assertRegex(release["package"]["sha256"], r"^[a-f0-9]{64}$")

        # Preserve the original immutable record in Git history while allowing
        # the current qualified optional target to advance automatically.
        registry_path = "stack/manifests/optional-plugin-releases.json"
        repository = stack.parent
        reusable_release = None
        for revision in run("git", "log", "--format=%H", "--", registry_path, cwd=repository).splitlines():
            historical = json.loads(run("git", "show", revision + ":" + registry_path, cwd=repository))
            reusable_release = next((row for row in historical["releases"]
                if row["slug"] == "mrn-reusable-block-library" and row["version"] == "0.2.0"), None)
            if reusable_release:
                break
        self.assertIsNotNone(reusable_release)
        self.assertEqual(
            "ef45cee815dbcc88b9d87050812f0951e1e51281",
            reusable_release["source"]["git_commit"],
        )
        self.assertEqual(55274, reusable_release["package"]["size_bytes"])
        self.assertEqual(
            "6fab9fbe8fddf19f6a70f88c183451a3805181659b39a488003f1a04b18b1faa",
            reusable_release["package"]["sha256"],
        )


if __name__ == "__main__":
    unittest.main()
