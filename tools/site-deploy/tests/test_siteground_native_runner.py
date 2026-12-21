"""Exercise guarded SiteGround jobs through the real v1 controller and journal."""

from dataclasses import replace
import json
import os
import subprocess
from unittest.mock import patch

import test_release_v1 as fixture
from release_v1.artifact import SCHEMA, canonical, sha256
from release_v1.controller import Controller, Request, Target
from release_v1.journal import Journal
from release_v1.proof import Blocked
from release_v1.siteground_runner import SiteGroundCodeAdapter


class SiteGroundRelease(fixture.Project):
    def setUp(self):
        super().setUp()
        self.mixed = self.package()
        self.mixed_archive = self.root / 'mixed.tar'
        self.archive.rename(self.mixed_archive)
        self.mixed_source = self.source
        (self.content / fixture.ROW['assets'][0]).unlink()
        (self.content / fixture.ROW['script']).unlink()
        (self.content / 'migrations.json').write_text(json.dumps({'schema': SCHEMA, 'migrations': []}))
        self.source = fixture.commit(self.repo)
        self.receipt = self.package()
        self.now = 1_800_000_000
        self.target = Target('example/fixture', 'staging', 'site-42', 'https://fixture.example')
        self.request = Request('siteground-test', 'owner', self.target, self.source,
                               self.receipt['artifact_sha256'], ['/'])
        self.provider = fixture.Adapter(self.target, lambda: self.now)
        self.active = self.root / 'active'
        self.active.write_text(fixture.BASELINE)
        self.provider.current = self.active.read_text
        self.snapshots = {'unrelated': {'snapshot_id': 99, 'status': 'complete'}}
        self.active_job = None
        self.corrupt_job = False
        self.verify_readback = True
        self.corrupt_result = False
        self.tamper_code = False
        self.lose_lease = False
        self.expire_in_worker = False
        self.writes = []
        self.prepared = []
        state = self.root / 'journal'
        state.mkdir(mode=0o700)
        self.journal = Journal(state, b'a' * 32)
        self.adapter = SiteGroundCodeAdapter(self.provider, self, self.target, 42,
                                             ['/protected/siteground-mainwp'], self.journal,
                                             hummingbird=False, clock=lambda: self.now)
        self.controller = Controller(self.adapter, self.target, self.journal, clock=lambda: self.now)
        gateway = patch('release_v1.mainwp_backup.subprocess.run', side_effect=self.dashboard)
        gateway.start()
        self.addCleanup(gateway.stop)

    def dashboard(self, command, *, input, **kwargs):
        self.assertEqual(command, ('/protected/siteground-mainwp',))
        packet = json.loads(input)
        key = packet['challenge']
        if packet['action'] == 'start':
            self.snapshots[key] = {'snapshot_id': len(self.snapshots), 'status': 'complete',
                                   'issued_at': self.now, 'expires_at': self.now + 900}
        row = self.snapshots[key]
        if packet['action'] == 'delete':
            self.assertEqual(packet['snapshot_id'], row['snapshot_id'])
            row['status'] = 'deleted'
        if packet['action'] == 'inspect' and self.active_job:
            if not self.verify_readback:
                return subprocess.CompletedProcess(command, 1, '', 'unavailable')
            if self.lose_lease:
                self.active_job = None
            if self.expire_in_worker:
                self.now = row['expires_at']
        reply = {**packet, **row}
        return subprocess.CompletedProcess(command, 0, json.dumps(reply), '')

    def phase(self, action, request=None, archive=None):
        if archive is None and action in ('preflight', 'activate', 'migrate'):
            archive = self.archive
        confirmed = self.target.origin if action == 'rollback' else None
        return self.controller.run(action, request or self.request, archive, confirmed_origin=confirmed)

    def prepare(self, intent, code, fence):
        os.fstat(fence)
        self.prepared.append(intent)
        return {'id': 'job-' + str(len(self.prepared)), 'manifest_sha256': 'c' * 64,
                'intent_sha256': '0' * 64 if self.corrupt_job else sha256(canonical(intent))}

    def execute(self, job, intent, request, backup, code, fence):
        attempt = self.adapter.job_history(request)['attempts'][-1]
        self.assertEqual(attempt, {'job': job, 'intent': intent, 'state': 'pending'})
        self.active_job = job
        try:
            if self.tamper_code:
                code.write_bytes(b'changed after approval')
            result = self.adapter.at_write(job, intent, request, backup, code, fence, self.write)
            if self.corrupt_result:
                result['observed_release'] = fixture.BASELINE
            return result
        finally:
            self.active_job = None

    def holds_job(self, job, intent, fence):
        os.fstat(fence)
        return job == self.active_job

    def quiescent(self, request, intents, current, attempts):
        self.assertEqual(self.adapter.job_history(request)['attempts'], attempts)
        return self.active_job is None

    def write(self, intent, code, fence):
        os.fstat(fence)
        self.assertEqual(self.active.read_text(), intent['expected_release'])
        self.writes.append(intent['purpose'])
        new = self.active.with_suffix('.pending')
        new.write_text(intent['release'])
        new.replace(self.active)
        self.provider.release = self.active.read_text()

    def arm(self):
        for phase in ('preflight', 'backup'):
            self.phase(phase)

    def test_roundtrip_checks_native_proof_and_cleans_only_its_snapshot(self):
        self.arm()
        for phase in ('activate', 'proof', 'migrate', 'refresh', 'verify'):
            result = self.phase(phase)
        self.assertEqual(self.active.read_text(), self.receipt['code_sha256'])
        self.assertEqual(self.writes, ['deploy'])
        self.assertEqual(result['phases']['cleanup']['deleted'], ['1'])
        self.assertEqual(self.snapshots['unrelated']['status'], 'complete')
        self.assertNotIn('migrate', self.provider.calls)
        self.assertNotIn('activate', self.provider.calls)

    def test_failed_delivery_keeps_checkpoint_and_rollback_gets_its_own(self):
        self.arm()
        self.phase('activate')
        self.provider.fail_proof = [Blocked('fixture delivery failed')]
        with self.assertRaises(Blocked):
            self.phase('proof')
        self.assertTrue(all(row['status'] == 'complete' for row in self.snapshots.values()))
        result = self.phase('rollback')
        self.assertEqual(self.active.read_text(), fixture.BASELINE)
        self.assertEqual(self.writes, ['deploy', 'rollback'])
        self.assertNotEqual(self.prepared[0]['challenge'], self.prepared[1]['challenge'])
        self.assertEqual(result['phases']['cleanup']['deleted'], ['1', '2'])
        self.assertEqual(self.snapshots['unrelated']['status'], 'complete')

    def test_declared_migration_refused_before_a_backup_or_job(self):
        mixed = replace(self.request, source_sha=self.mixed_source, artifact_sha256=self.mixed['artifact_sha256'])
        with self.assertRaises(Blocked):
            self.phase('preflight', mixed, self.mixed_archive)
        self.assertEqual(len(self.snapshots), 1)
        self.assertEqual(self.prepared, [])
        self.assertEqual(self.writes, [])

    def assert_write_refused(self, flag, value):
        self.arm()
        setattr(self, flag, value)
        with self.assertRaises(Blocked):
            self.phase('activate')
        self.assertEqual(self.active.read_text(), fixture.BASELINE)
        self.assertEqual(self.writes, [])
        self.assertTrue(all(row['status'] == 'complete' for row in self.snapshots.values()))

    def test_wrong_sealed_job_fingerprint_blocks(self):
        self.assert_write_refused('corrupt_job', True)

    def test_independent_provider_refusal_blocks(self):
        self.assert_write_refused('verify_readback', False)

    def test_expired_after_independent_readback_blocks(self):
        self.assert_write_refused('expire_in_worker', True)

    def test_writer_fence_lost_during_provider_io_blocks(self):
        self.assert_write_refused('lose_lease', True)

    def test_changed_runner_payload_blocks(self):
        self.assert_write_refused('tamper_code', True)

    def test_ambiguous_terminal_receipt_retains_checkpoint_after_write(self):
        self.arm()
        self.corrupt_result = True
        with self.assertRaises(Blocked):
            self.phase('activate')
        self.assertEqual(self.writes, ['deploy'])
        self.assertEqual(self.active.read_text(), self.receipt['code_sha256'])
        self.assertTrue(all(row['status'] == 'complete' for row in self.snapshots.values()))
        attempt = self.adapter.job_history(self.request)['attempts'][-1]
        self.assertEqual(attempt['state'], 'pending')
        self.assertEqual(attempt['job']['id'], 'job-1')

    def test_hummingbird_enrollment_is_rejected(self):
        with self.assertRaises(ValueError):
            SiteGroundCodeAdapter(self.provider, self, self.target, 42, ['/protected/siteground-mainwp'],
                                  self.journal, hummingbird=True)
