"""Exercise development handoff without a live site or provider account."""

from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
from unittest import TestCase, main, mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import development_handoff as handoff
import enroll_dev


class DevelopmentHandoffTest(TestCase):
    def setUp(self):
        host = "qualification.mrndev.io"
        self.target = {"hostname": host, "request_id": "a" * 64, "plan_sha256": "b" * 64,
                       "root": "/home/fixture/htdocs/" + host, "user": "fixture",
                       "scope": deepcopy(handoff.HANDOFF_SCOPE)}
        self.enrollment = {"site_id": 22, "url": "https://" + host, "destination_id": "3",
                           "destination_path": "scheduled/qualification"}
        self.source = {"repository": "mrnwebdesigns/qualification-site", "repository_id": 12,
                       "commit": "c" * 40, "baseline": "d" * 64}
        self.receipt = {
            **{key: self.target[key] for key in ("request_id", "plan_sha256", "hostname")},
            **self.enrollment,
            "version": 1, "provider": "mainwp-native-b2", "source_commit": self.source["commit"],
            "task_ids": {"daily": 30, "weekly": 31, "monthly": 32}, "backup_type": "full",
            "retention": deepcopy(handoff.RETENTION), "snapshot_id": 35, "encrypted": True,
            "manifest_readable": True, "offsite_verified": True, "local_archive_removed": True,
            "verified_at": 1000,
        }
        self.flow = mock.Mock()
        self.flow.publish_source.return_value = deepcopy(self.source)
        self.flow.read_source.return_value = deepcopy(self.source)
        self.flow.provider.complete_baseline.return_value = deepcopy(self.receipt)
        self.flow.provider.read_baseline.return_value = deepcopy(self.receipt)

    def perform(self, *, now=lambda: 1000, **options):
        return handoff.development_handoff(
            self.target, self.enrollment, self.flow.provider, self.flow.publish_source, self.flow.read_source,
            self.flow.journal, self.flow.recheck, self.flow.install, now, **options,
        )

    def test_git_publication_precedes_child_install_and_full_backup(self):
        proof = self.perform()
        self.assertEqual(proof["commit"], self.source["commit"])
        self.assertEqual(proof["mainwp_snapshot_id"], 35)
        names = [call[0] for call in self.flow.mock_calls]
        self.assertLess(names.index("publish_source"), names.index("install"))
        self.assertLess(names.index("install"), names.index("provider.complete_baseline"))
        requested = self.flow.provider.complete_baseline.call_args.args[0]
        self.assertEqual(self.enrollment["destination_id"], requested["destination_id"])
        self.flow.provider.read_baseline.assert_called_once_with(requested)
        self.assertEqual(["initial-source", "mainwp-baseline"], [c.args[0] for c in self.flow.journal.call_args_list])

    def test_tagging_metadata_stays_outside_the_backup_handoff(self):
        self.enrollment["development_tag_id"] = 7
        self.assertEqual(self.perform()["mainwp_snapshot_id"], 35)
        requested = self.flow.provider.complete_baseline.call_args.args[0]
        _, receipt = self.flow.journal.call_args_list[-1].args
        self.assertNotIn("development_tag_id", requested)
        self.assertNotIn("development_tag_id", receipt)

    def test_unverified_git_stops_before_pairing_or_backup(self):
        self.flow.read_source.return_value["commit"] = "e" * 40
        with self.assertRaises(handoff.RecoveryBlocked):
            self.perform()
        self.flow.install.assert_not_called()
        self.flow.provider.complete_baseline.assert_not_called()

    def test_wrong_baseline_never_produces_ready_evidence(self):
        for key, value in (
            ("source_commit", "e" * 40), ("backup_type", "db"), ("snapshot_id", 0),
            ("hostname", "other.mrndev.io"), ("site_id", 27), ("destination_path", "wrong/site"),
            ("local_archive_removed", False), ("offsite_verified", False), ("encrypted", False),
        ):
            with self.subTest(key=key), self.assertRaises(handoff.RecoveryBlocked):
                result = {**self.receipt, key: value}
                self.flow.provider.complete_baseline.return_value = result
                self.flow.provider.read_baseline.return_value = result
                self.flow.journal.reset_mock()
                try:
                    self.perform()
                finally:
                    self.assertEqual(["initial-source"], [c.args[0] for c in self.flow.journal.call_args_list])

    def test_new_site_uses_its_mainwp_allocated_folder(self):
        self.enrollment.pop("destination_path")
        self.enrollment.pop("site_id")  # MainWP allocates this during pairing.
        self.enrollment["destination_layout"] = handoff.NATIVE_DESTINATION_LAYOUT
        for path in ("22-qualification/35", "22/35"):
            with self.subTest(path=path):
                receipt = {**self.receipt, "destination_path": path}
                self.flow.provider.complete_baseline.return_value = receipt
                self.flow.provider.read_baseline.return_value = receipt.copy()
                self.assertEqual(self.perform()["mainwp_snapshot_id"], 35)
        for path in ("23-qualification/35", "22-qualification/36", "22-qualification/35/extra", "22-BAD/35"):
            with self.subTest(path=path), self.assertRaises(handoff.RecoveryBlocked):
                receipt = {**self.receipt, "destination_path": path}
                self.flow.provider.complete_baseline.return_value = receipt
                self.flow.provider.read_baseline.return_value = receipt.copy()
                self.perform()

    def test_missing_or_ambiguous_enrollment_prevents_source_publication(self):
        for changes in (
            {"destination_id": "backups"},
            {"destination_id": "03"},
            {"url": "https://unrelated.mrndev.io"},
            {"destination_layout": handoff.NATIVE_DESTINATION_LAYOUT},  # Cannot also supply an exact folder.
            {"destination_layout": "unreviewed", "destination_path": None},
        ):
            with self.subTest(changes=changes), self.assertRaises(handoff.RecoveryBlocked):
                self.enrollment = {**self.receipt, **changes}
                self.perform()
        self.flow.publish_source.assert_not_called()
        self.flow.provider.complete_baseline.assert_not_called()

    def asynchronous(self, response=None, *, budget=60):
        seconds = 1000
        pending = {"status": "pending", "site_id": 22, "task_id": 31, "started_at": 1000}
        final = {**pending, "status": "verified", "receipt": self.receipt}
        self.flow.provider.complete_baseline.return_value = pending
        self.flow.provider.poll_baseline.side_effect = [pending, final if response is None else response]
        self.flow.credentials.return_value = {"admin_username": "fixture-admin", "uniqueid": "f" * 32}

        def sleep(delay):
            nonlocal seconds
            seconds += delay

        return self.perform(now=lambda: seconds, pairing=self.flow.credentials, deadline=seconds + budget, sleep=sleep)

    def test_async_waits_for_its_exact_snapshot_without_forwarding_pairing_credentials(self):
        self.assertEqual(self.asynchronous()["mainwp_snapshot_id"], 35)
        initial = self.flow.provider.complete_baseline.call_args.args[0]
        observed = self.flow.provider.read_baseline.call_args.args[0]
        self.assertEqual(initial.pop("pairing"), self.flow.credentials.return_value)
        self.assertEqual(observed, initial)
        self.flow.provider.poll_baseline.assert_has_calls([mock.call({**observed, "site_id": 22, "task_id": 31,
                                                                   "started_at": 1000})] * 2)
        names = [call[0] for call in self.flow.mock_calls]
        self.assertLess(names.index("install"), names.index("credentials"))
        self.assertLess(names.index("provider.poll_baseline"), names.index("provider.read_baseline"))
        phases = dict(call.args for call in self.flow.journal.call_args_list)
        self.assertEqual(set(phases), {"initial-source", "mainwp-baseline-start",
                                       "mainwp-baseline-pending", "mainwp-baseline"})
        self.assertEqual(phases["mainwp-baseline-pending"]["deadline"], 1060)
        self.assertNotIn("pairing", repr(phases))

    def test_pending_backup_cannot_extend_the_original_deadline(self):
        with self.assertRaisesRegex(handoff.RecoveryBlocked, "timed out"):
            self.asynchronous(budget=8)
        self.flow.provider.complete_baseline.assert_called_once()
        self.flow.provider.poll_baseline.assert_called_once()
        self.flow.provider.read_baseline.assert_not_called()
        self.assertEqual([call.args[0] for call in self.flow.journal.call_args_list],
                         ["initial-source", "mainwp-baseline-start", "mainwp-baseline-pending"])

    def test_an_ambiguous_start_does_not_repeat_the_write_or_poll(self):
        self.flow.provider.complete_baseline.side_effect = handoff.RecoveryBlocked("ambiguous start")
        with self.assertRaisesRegex(handoff.RecoveryBlocked, "ambiguous start"):
            self.asynchronous()
        self.flow.provider.complete_baseline.assert_called_once()
        self.flow.provider.poll_baseline.assert_not_called()
        self.flow.provider.read_baseline.assert_not_called()
        self.assertEqual(self.flow.journal.call_args.args[0], "mainwp-baseline-start")

    def test_async_refuses_changed_attempt_or_nonmatching_completed_snapshot(self):
        expected = {"status": "verified", "site_id": 22, "task_id": 31, "started_at": 1000,
                    "receipt": self.receipt}
        for changes in ({"status": "failed"}, {"site_id": 27}, {"task_id": 32}, {"started_at": 1001},
                        {"receipt": {**self.receipt, "site_id": 27}},
                        {"receipt": {**self.receipt, "task_ids": {**self.receipt["task_ids"], "weekly": 32}}}):
            with self.subTest(changes=changes), self.assertRaises(handoff.RecoveryBlocked):
                self.asynchronous({**expected, **changes})
        self.flow.provider.read_baseline.assert_not_called()

    def test_source_change_during_backup_blocks_ready(self):
        self.flow.read_source.side_effect = [self.source, {**self.source, "baseline": "e" * 64}]
        with self.assertRaises(handoff.RecoveryBlocked):
            self.perform()
        self.assertEqual(["initial-source"], [c.args[0] for c in self.flow.journal.call_args_list])

    def test_other_policies_are_protected(self):
        for key, value in (("hosting_provider", "kinsta"), ("pnp", False), ("exclusions", ["hummingbird"]),
                           ("backup_scope", "quality-db-only")):
            with self.subTest(value=value), self.assertRaises(handoff.RecoveryBlocked):
                self.target["scope"] = {**handoff.HANDOFF_SCOPE, key: value}
                self.perform()
        self.flow.publish_source.assert_not_called()


class ProtectedProviderTest(TestCase):
    def test_private_begin_and_separately_pinned_read_routes(self):
        pins = ("writer", "observer", "inspector")
        provider = handoff.ProtectedProvider(*pins[:2], inspector=pins[2], deadline=1050)
        target = {"hostname": "qualification.mrndev.io"}
        pairing = {"admin_username": "fixture-admin", "uniqueid": "f" * 32}

        def run(argv, **kwargs):
            kwargs["stdout"].write(b"{}")
            return mock.Mock(returncode=0)

        with mock.patch.object(handoff, "command", side_effect=lambda pin: pin), mock.patch.object(
            handoff.time, "time", return_value=1000
        ), mock.patch.object(handoff.subprocess, "run", side_effect=run) as execute:
            provider.complete_baseline({**target, "pairing": pairing})
            provider.poll_baseline(target)
            provider.read_baseline(target)
            provider.call("inspect-development", target, observe=True)
            calls = execute.call_args_list
            self.assertEqual([call.args[0] for call in calls], [
                ["writer", "pair-and-create-baseline"], ["writer", "poll-mainwp-baseline"],
                ["observer", "read-mainwp-baseline"], ["inspector", "inspect-development"],
            ])
            self.assertEqual(json.loads(calls[0].kwargs["input"]), {**target, "pairing": pairing})
            for call in calls[1:]:
                self.assertEqual(json.loads(call.kwargs["input"]), target)
            self.assertTrue(all(call.kwargs["timeout"] == 50 for call in calls))
            with self.assertRaisesRegex(handoff.RecoveryBlocked, "restricted"):
                provider.read_baseline({**target, "pairing": pairing})
            self.assertEqual(execute.call_count, 4)


class InitialSourceTest(TestCase):
    def test_publishes_once_and_stops_before_runtime_enrollment(self):
        with TemporaryDirectory() as directory:
            root = "/home/fixture/htdocs/qualification.mrndev.io"
            repo = "mrnwebdesigns/qualification-site"
            config = {"state_root": directory, "tooling_ref": "a" * 40, "github_owner_type": "Organization"}
            site = {"root": root, "repository": repo}
            github = mock.Mock()
            github.head.side_effect = ["b" * 40, "c" * 40, "c" * 40]
            github.make_commit.return_value = "c" * 40
            github.request.side_effect = lambda *args: {
                "full_name": repo, "private": True, "default_branch": "main", "id": 5,
                "description": "MRN Dev enrollment " + github.ensure_repository.call_args.args[0],
            }
            with mock.patch.multiple(
                enroll_dev, load_config=mock.DEFAULT, identify=mock.DEFAULT, credentials=mock.DEFAULT,
                snapshot=mock.DEFAULT, source_files=mock.DEFAULT, source_qa=mock.DEFAULT,
                GitHub=mock.DEFAULT, runtime_prepare=mock.DEFAULT,
            ) as fixtures:
                fixtures["load_config"].return_value = config
                fixtures["identify"].return_value = site
                fixtures["credentials"].return_value = {"github_token": mock.sentinel.repository_access}
                fixtures["snapshot"].return_value = ({"style.css": b"fixture"}, "d" * 64)
                fixtures["source_files"].return_value = {"style.css": b"fixture"}
                fixtures["GitHub"].return_value = github
                published = enroll_dev.initial_source("fixture-config", root, publish=True)
                observed = enroll_dev.initial_source("fixture-config", root, publish=False)
                self.assertEqual(published, observed)
                self.assertEqual("c" * 40, observed["commit"])
                self.assertEqual(5, observed["repository_id"])
                fixtures["source_qa"].assert_called_once()
                fixtures["runtime_prepare"].assert_not_called()
            github.publish.assert_called_once_with("b" * 40, "c" * 40)
            github.dispatch.assert_not_called()


if __name__ == "__main__":
    main()
