import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, Mock
import os
import subprocess
import tempfile

sys.path.insert(0, str(Path(__file__).parents[1]))
import host_controller as host
import test_atomic_store as fixture
from deploy import digest


class HostControllerContract(unittest.TestCase):
    def test_public_preflight_failure_retains_evidence_without_activation_or_recovery(self):
        with patch.object(host, 'verify_uncached_html', side_effect=ValueError('HTTP unavailable')), patch.object(host, 'backup') as backup:
            receipt = host.execute(self.plan)
        self.assertEqual('preflight-failed', receipt['status'])
        self.assertFalse(receipt['activation_attempted'])
        self.assertEqual([], receipt['steps'])
        self.assertIsNone(self.fixture.store.pointer())
        self.assertEqual(self.fixture.before, fixture.inventory(self.fixture.theme))
        backup.assert_not_called()

    @classmethod
    def setUpClass(cls):
        fixture.AtomicStoreContract.setUpClass()

    @classmethod
    def tearDownClass(cls):
        fixture.AtomicStoreContract.tearDownClass()

    def setUp(self):
        self.fixture = fixture.AtomicStoreContract()
        self.fixture.setUp()
        f = self.fixture
        release = fixture.release_fixture.ReleaseArtifactContract
        self.plan = dict(environment='dev', repository='mrn/site', url='https://test.mrndev.io',
                         root=str(f.content.parent), template='parent', slug='child', state_dir=str(f.state),
                         backup_provider='updraft', pages=['https://test.mrndev.io/'],
                         baseline=digest(f.before), expected_current=None, adopt=True,
                         archive=str(release.archive), artifact_sha256=release.expected,
                         source_sha=release.sha, source_path='.', exercise_rollback=True)
        binding = {key: self.plan[key] for key in ('repository', 'environment', 'url', 'root', 'template', 'slug')}
        self.patches = [
            patch.object(host, 'identity', return_value=({'content': str(f.content)}, binding, {})),
            patch.object(host, 'verify_uncached_html', return_value={}),
            patch.object(host, 'legacy_assets', return_value={'old': {}}),
            patch.object(host, 'verify_legacy_assets'),
            patch.object(host, 'http_check'),
        ]
        for item in self.patches:
            item.start()

    def tearDown(self):
        for item in reversed(self.patches):
            item.stop()
        self.fixture.tearDown()

    def test_backup_precedes_every_activation_and_rollback(self):
        operations = []
        def save(root, operation):
            operations.append(operation)
            return {'valid': True, 'nonce': operation}
        with patch.object(host, 'backup', side_effect=save), patch.object(host, 'public_check', return_value={}):
            receipt = host.execute(self.plan)
        self.assertEqual(['adopt', 'stage', 'activate', 'rollback', 'reactivate'], operations)
        self.assertEqual('public-verified', receipt['status'])
        self.assertEqual(self.plan['artifact_sha256'], self.fixture.store.pointer()['release_id'])
        self.assertTrue(receipt['runtime_qa_required'])

    def test_backup_failure_does_not_install_the_loader(self):
        with patch.object(host, 'backup', side_effect=ValueError('backup unavailable')):
            receipt = host.execute(self.plan)
        self.assertEqual('failed', receipt['status'])
        self.assertIsNone(self.fixture.store.pointer())
        self.assertEqual(self.fixture.before, fixture.inventory(self.fixture.theme))

    def test_failed_public_activation_returns_to_the_verified_legacy_release(self):
        responses = [{}, ValueError('wrong asset bytes'), {}]
        with patch.object(host, 'backup', return_value={'valid': True}), patch.object(host, 'public_check', side_effect=responses):
            receipt = host.execute(self.plan)
        self.assertEqual('failed', receipt['status'])
        self.assertIsNone(self.fixture.store.pointer()['public_path'])
        self.assertIn('recovery', receipt)
        self.fixture.store.verify_public_snapshot()

    def test_exhausted_rate_limit_is_not_restarted_by_cache_propagation_loop(self):
        error = host.PublicHTTPError({'url': 'https://test.mrndev.io/asset.js', 'http_status': 429, 'attempts': 4})
        with patch.object(host, 'html_cache', return_value={}), patch.object(
                host, 'verify_cached_public', side_effect=error) as verify, patch.object(host.time, 'sleep') as sleep:
            with self.assertRaises(host.PublicHTTPError):
                host.public_check(dict(self.plan, host_provider='wpengine'), self.fixture.store,
                                  {'release_id': 'a' * 64, 'public_path': None}, delivery_cache=Mock())
        self.assertEqual(1, verify.call_count)
        sleep.assert_not_called()

    def test_rate_limited_activation_retains_diagnostics_and_backup_gated_recovery(self):
        error = host.PublicHTTPError({'url': 'https://test.mrndev.io/asset.js', 'http_status': 429, 'attempts': 4})
        with patch.object(host, 'backup', return_value={'valid': True}) as backup, patch.object(
                host, 'public_check', side_effect=[{}, error, {}]):
            receipt = host.execute(self.plan)
        self.assertEqual('failed', receipt['status'])
        self.assertEqual(429, receipt['diagnostics'][0]['http']['http_status'])
        self.assertEqual(['adopt', 'stage', 'activate', 'recover'], [call.args[1] for call in backup.call_args_list])
        self.assertIn('recovery', receipt)
        self.assertIsNone(self.fixture.store.pointer()['public_path'])

    def test_initial_loader_incompatibility_restores_original_public_functions(self):
        with patch.object(host, 'backup', return_value={'valid': True}), patch.object(host, 'public_check', side_effect=ValueError('FPM cannot load private code')):
            receipt = host.execute(self.plan)
        self.assertEqual('original-public-bootstrap-restored', receipt['recovery']['status'])
        self.assertIsNone(self.fixture.store.pointer())
        self.assertEqual(self.fixture.before, fixture.inventory(self.fixture.theme))
        # Retained recovery snapshots do not prevent a later corrected adoption.
        with self.fixture.store.locked_store():
            self.fixture.adopt()

    def test_live_is_rejected_before_wordpress_or_backup(self):
        # Bypass only the test's identity stub to exercise the actual boundary.
        self.patches[0].stop()
        with patch.object(host, 'wp') as wp:
            with self.assertRaisesRegex(ValueError, 'restricted to MRN Dev'):
                host.identity({**self.plan, 'environment': 'live'})
            wp.assert_not_called()

    def test_native_snapshot_is_reverified_before_every_step_without_updraft(self):
        adapter = Mock()
        adapter.verify_transaction_backup.return_value = {'valid':True, 'provider':'kinsta'}
        plan = dict(self.plan, host_provider='kinsta', backup_provider='kinsta',
                    ssh_host='host', ssh_user='owner', ssh_port='22', native_backup_receipt={'backup_id':42})
        with patch.object(host, 'backup') as updraft, patch.object(host, 'public_check', return_value={}):
            receipt = host.execute(plan, adapter)
        self.assertEqual('public-verified', receipt['status'])
        self.assertEqual(['adopt','stage','activate','rollback','reactivate'],
                         [call.args[1] for call in adapter.verify_transaction_backup.call_args_list])
        updraft.assert_not_called()
        self.assertNotIn('token', json.dumps(receipt))

    def start_native_transaction(self):
        from test_automatic_dev import order

        provider = Mock()
        provider.verify_transaction_backup.side_effect = lambda receipt, operation: dict(receipt, operation=operation)
        pages = {'cache': {'pages': [{'url': self.plan['pages'][0], 'phase': 'first'}]}}
        job = self.fixture.state / 'jobs' / '123'
        job.mkdir(parents=True, mode=0o700)
        plan = dict(self.plan, host_provider='kinsta', backup_provider='kinsta',
                    ssh_host='host', ssh_user='owner', ssh_port='22', exercise_rollback=False,
                    native_backup_receipt={'valid': True, 'provider': 'kinsta', 'backup_id': 42},
                    deployment_order={**order(), 'source_sha': self.plan['source_sha']})
        with patch.object(host, 'public_check', return_value=pages):
            receipt = host.execute(plan, provider, job_dir=job)
        self.assertEqual('public-verified', receipt['status'])
        self.assertEqual(receipt, json.loads((job / 'activation-receipt.json').read_text()))
        plan.pop('native_backup_receipt')
        plan.update(adopt=False, expected_current=receipt['current'], transaction_job=str(job),
                    rollback_to=receipt['previous']['release_id'])
        provider.reset_mock()
        return plan, provider, receipt, job

    def test_same_transaction_rollback_checks_original_native_snapshot_and_previous_artifact(self):
        plan, provider, original, job = self.start_native_transaction()
        with patch.object(host, 'backup') as updraft, patch.object(host, 'public_check', return_value={}):
            receipt = host.execute(plan, provider, job_dir=job)
        self.assertEqual('public-verified', receipt['status'])
        self.assertEqual('same-transaction-code-rollback', receipt['action'])
        self.assertEqual(original['previous'], self.fixture.store.pointer())
        provider.verify_transaction_backup.assert_called_once_with(original['steps'][-1]['backup'], 'rollback')
        provider.backup.assert_not_called()
        updraft.assert_not_called()

    def test_same_transaction_rollback_rejects_foreign_receipts_and_missing_snapshot(self):
        plan, provider, original, job = self.start_native_transaction()
        for change in ({'artifact_sha256': 'e'*64}, {'rollback_to': 'a'*64},
                       {'pages': ['https://test.mrndev.io/another/']}):
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'original'):
                host.execute(dict(plan, **change), provider, job_dir=job)
        provider.verify_transaction_backup.assert_not_called()
        provider.verify_transaction_backup.side_effect = RuntimeError('snapshot is missing')
        receipt = host.execute(plan, provider, job_dir=job)
        self.assertEqual('failed', receipt['status'])
        self.assertEqual(original['current'], self.fixture.store.pointer())
        provider.verify_transaction_backup.assert_called_once()
        provider.backup.assert_not_called()

    def test_failed_rollback_proof_does_not_reactivate_failed_release(self):
        plan, provider, original, job = self.start_native_transaction()
        with patch.object(host, 'public_check', side_effect=ValueError('cache proof unavailable')):
            receipt = host.execute(plan, provider, job_dir=job)
        self.assertEqual('failed', receipt['status'])
        self.assertEqual(original['previous'], self.fixture.store.pointer())
        self.assertEqual(original['previous'], receipt['current'])
        provider.verify_transaction_backup.assert_called_once()
        provider.backup.assert_not_called()

    def test_missing_native_backup_blocks_adoption(self):
        adapter = Mock()
        adapter.verify_transaction_backup.side_effect = ValueError('snapshot missing')
        plan = dict(self.plan, host_provider='kinsta', backup_provider='kinsta',
                    ssh_host='host', ssh_user='owner', ssh_port='22')
        receipt = host.execute(plan, adapter)
        self.assertEqual('failed', receipt['status'])
        self.assertIsNone(self.fixture.store.pointer())
        self.assertEqual(self.fixture.before, fixture.inventory(self.fixture.theme))

    def test_native_public_gate_waits_for_edge_then_still_checks_public_assets(self):
        plan = dict(self.plan, host_provider='kinsta')
        store, adapter = Mock(), Mock()
        pointer = {'release_id':'a'*64,'public_path':None}
        events = []
        adapter.refresh_edge_html.side_effect = lambda *args: events.append('edge') or {'status':'complete'}
        with patch.object(host,'html_cache',side_effect=lambda *args:events.append('origin') or {}), \
                patch.object(host,'verify_cached_public',side_effect=lambda *args:events.append('public') or {}), \
                patch.object(host,'legacy_assets',side_effect=lambda *args:events.append('assets') or {}):
            receipt = host.public_check(plan,store,pointer,adapter)
        self.assertEqual(['origin','edge','public','assets'],events)
        self.assertEqual('complete',receipt['cache']['edge']['status'])
        adapter.refresh_edge_html.assert_called_once_with(plan['url'],plan['pages'])
        store.verify_public_snapshot.assert_called_once()

    def test_missing_native_edge_identity_blocks_before_any_cache_write(self):
        with patch.object(host,'html_cache') as origin:
            with self.assertRaisesRegex(ValueError,'Native Kinsta identity'):
                host.public_check(dict(self.plan,host_provider='kinsta'),Mock(),{'release_id':'a'*64})
            origin.assert_not_called()

    def test_failed_native_edge_operation_blocks_public_acceptance(self):
        adapter = Mock()
        adapter.refresh_edge_html.side_effect = RuntimeError('edge purge pending')
        with patch.object(host,'html_cache',return_value={}), patch.object(host,'verify_cached_public') as public:
            with self.assertRaisesRegex(RuntimeError,'edge purge pending'):
                host.public_check(dict(self.plan,host_provider='kinsta'),Mock(),{'release_id':'a'*64},adapter)
            public.assert_not_called()

    def test_recovery_failure_receipt_preserves_location_without_secret_text(self):
        try:
            try:
                raise PermissionError(13, 'private-token-do-not-log', '/private/site/current.json')
            except PermissionError:
                raise RuntimeError('another-private-token')
        except RuntimeError as error:
            receipt = host.failure_receipt(error)
        self.assertEqual('requires-inspection', receipt['status'])
        self.assertEqual(['RuntimeError','PermissionError'], [row['type'] for row in receipt['diagnostics']])
        self.assertEqual(13, receipt['diagnostics'][1]['errno'])
        self.assertEqual('/private/site/current.json', receipt['diagnostics'][1]['path'])
        self.assertNotIn('private-token', json.dumps(receipt))
        self.assertTrue(receipt['diagnostics'][0]['frames'])

    def test_newer_run_blocks_old_queued_run_before_backup_or_activation(self):
        from test_automatic_dev import order
        newer = dict(self.plan, deployment_order={**order(3), 'source_sha':self.plan['source_sha']})
        with patch.object(host, 'backup', return_value={'valid':True}), patch.object(host, 'public_check', return_value={}):
            self.assertEqual('public-verified', host.execute(newer)['status'])
        pointer = self.fixture.store.pointer()
        older = dict(self.plan, adopt=False, expected_current=pointer,
                     deployment_order={**order(2), 'source_sha':self.plan['source_sha']})
        with patch.object(host, 'backup') as backup:
            with self.assertRaisesRegex(ValueError, 'Stale'):
                host.execute(older)
            backup.assert_not_called()
        self.assertEqual(pointer, self.fixture.store.pointer())

    def test_order_receipt_is_backed_up_and_does_not_disappear_on_rollback(self):
        from test_automatic_dev import order
        sequence = {**order(3), 'source_sha':self.plan['source_sha']}
        path = self.fixture.state / 'deployment-order.json'
        observations = []
        def backup(root, operation):
            observations.append((operation, path.exists()))
            return {'valid':True}
        with patch.object(host, 'backup', side_effect=backup), patch.object(host, 'public_check', return_value={}):
            receipt = host.execute(dict(self.plan, deployment_order=sequence))
        self.assertEqual(('stage', False), observations[1])
        self.assertEqual(('activate', True), observations[2])
        self.assertEqual(sequence, json.loads(path.read_text()))
        self.assertEqual(sequence, receipt['deployment_order'])
        self.assertEqual(self.plan['source_sha'], receipt['source_sha'])

    def test_automatic_live_plan_is_rejected_under_host_lock(self):
        from test_automatic_dev import order
        with patch.object(host, 'backup') as backup:
            with self.assertRaisesRegex(ValueError, 'Dev-only'):
                host.execute(dict(self.plan, environment='live', deployment_order=order()))
            backup.assert_not_called()

    def test_failed_newer_activation_retains_order_after_recovery(self):
        from test_automatic_dev import order
        sequence = {**order(3), 'source_sha':self.plan['source_sha']}
        with patch.object(host, 'backup', return_value={'valid':True}), patch.object(
                host, 'public_check', side_effect=[{}, ValueError('bad new asset'), {}]):
            receipt = host.execute(dict(self.plan, deployment_order=sequence))
        self.assertEqual('failed', receipt['status'])
        self.assertIn('recovery', receipt)
        pointer = self.fixture.store.pointer()
        self.assertIsNone(pointer['public_path'])
        with patch.object(host, 'backup') as backup:
            with self.assertRaisesRegex(ValueError, 'Stale'):
                host.execute(dict(self.plan, adopt=False, expected_current=pointer,
                                  deployment_order={**sequence, 'run_number':2, 'run_id':'102'}))
            backup.assert_not_called()


class CacheInputTransport(unittest.TestCase):
    def test_large_scope_reaches_cli_without_large_environment_or_argument(self):
        urls = ['https://example.org/' + 'a' * 80 + str(n) + '/' for n in range(2180)]
        plan = {'root':'/site','url':'https://example.org','host_provider':'nexcess','pages':urls}
        # Run an actual child process; a mocked subprocess misses Linux's
        # per-string exec limit, which broke Gloves before its first activation.
        with tempfile.TemporaryDirectory() as directory:
            cli = Path(directory) / 'wp'
            cli.write_text('#!' + sys.executable + '\nimport sys,json,os\n'
                           'assert "MRN_HTML_CACHE_REQUEST" not in os.environ\n'
                           'assert max(map(len,sys.argv)) < 32768\n'
                           'request=json.load(sys.stdin)\n'
                           'print("MRN_RESULT="+json.dumps({"urls":request["urls"]}))\n')
            cli.chmod(0o700)
            with patch.dict(os.environ, {'PATH':directory + os.pathsep + os.environ['PATH']}):
                receipt = host.html_cache(plan, 'refresh')
        self.assertEqual(urls, receipt['urls'])


if __name__ == '__main__':
    unittest.main()
