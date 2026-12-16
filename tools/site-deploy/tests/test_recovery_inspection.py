import json
from pathlib import Path
import shlex
import sys
import unittest
from unittest.mock import patch
import subprocess

sys.path.insert(0, str(Path(__file__).parents[1]))
from deploy import Target
import atomic_runner


class RecoveryInspection(unittest.TestCase):
    def test_recovery_inspection_never_bootstraps_the_broken_theme(self):
        target = Target({'root': '/site', 'key_file': '/key', 'port': '22',
                         'known_hosts_file': '/hosts', 'user': 'owner', 'host': 'host', 'state_dir': '/private'})
        state = {'theme': '/site/wp-content/themes/child', 'git': False}
        with patch.object(target, 'shell', side_effect=['MRN_RESULT=' + json.dumps(state), '']) as shell:
            target.inspect('child', skip_themes=True)
        args = shlex.split(shell.call_args_list[0].args[0])
        self.assertIn('--skip-themes', args)
        self.assertIn('eval', args)

    def test_atomic_runner_uses_recovery_safe_identity_before_backup(self):
        plan = {'environment': 'dev', 'slug': 'child', 'expected_current': {'release_id': 'old'},
                'rollback_to': 'old'}
        config = {'backup_provider': 'updraft', 'url': 'https://site.mrndev.io', 'ready': True}
        with patch.object(atomic_runner, 'Target') as constructor:
            constructor.return_value.inspect.side_effect = ValueError('stop before backup')
            phases = []
            with self.assertRaisesRegex(ValueError, 'stop before backup'):
                atomic_runner.run(plan, config, record_write=phases.append)
            self.assertEqual([], phases)
            constructor.return_value.inspect.assert_called_once_with('child', skip_themes=True)

    def test_rollback_remains_available_when_forward_deployment_is_disarmed(self):
        plan = {'environment':'dev','slug':'child','expected_current':{'release_id':'new'},'rollback_to':'old'}
        config = {'backup_provider':'updraft','url':'https://site.mrndev.io','ready':False}
        with patch.object(atomic_runner,'Target') as target,patch.object(atomic_runner,'transfer_backup') as backup:
            target.return_value.inspect.side_effect = ValueError('identity mismatch')
            with self.assertRaisesRegex(ValueError,'identity mismatch'):atomic_runner.run(plan,config)
            target.return_value.inspect.assert_called_once_with('child',skip_themes=True)
            backup.assert_not_called()
            with self.assertRaisesRegex(ValueError,'DEPLOY_READY'):
                atomic_runner.run({key:value for key,value in plan.items() if key != 'rollback_to'},config)

    def test_untrusted_qualification_plan_cannot_bypass_readiness(self):
        plan = {'environment':'dev','source_sha':'a'*40,'qualification':True}
        config = {'backup_provider':'updraft','url':'https://site.mrndev.io','ready':False}
        with patch.dict('os.environ',{},clear=True),patch.object(atomic_runner,'Target') as target:
            with self.assertRaisesRegex(ValueError,'authorized manual qualification'):atomic_runner.run(plan,config)
            target.assert_not_called()

    def test_disarmed_rollback_still_requires_backup_before_any_transfer(self):
        pointer = {'release_id':'a'*64}
        plan = {'environment':'dev','slug':'child','expected_current':pointer,'rollback_to':'b'*64}
        config = {'backup_provider':'updraft','url':'https://site.mrndev.io','ready':False}
        with patch.object(atomic_runner,'Target') as target, patch.object(atomic_runner,'verify_identity'), \
                patch.object(atomic_runner,'verify_state_privacy'), patch.object(atomic_runner,'transfer_backup') as backup:
            target.return_value.inspect.return_value={'state':pointer,'git':False}
            phases = []

            def failed_backup(_target):
                self.assertEqual(['backup-requested'], phases)
                raise ValueError('remote backup not verified')

            backup.side_effect = failed_backup
            with self.assertRaisesRegex(ValueError, 'remote backup not verified'):
                atomic_runner.run(plan, config, record_write=phases.append)
            self.assertEqual(['backup-requested'], phases)
            backup.assert_called_once_with(target.return_value)
            target.return_value.shell.assert_not_called()
            target.return_value.controller.assert_not_called()

    def test_same_attempt_rollback_reuses_original_job_without_backup_or_transfer(self):
        from test_automatic_dev import order
        sequence = order()
        pointer = {'release_id': 'a'*64}
        pages = ['https://site.example/']
        original_job = '/private/jobs/123'
        original = {'status': 'public-verified', 'previous': {'release_id': 'b'*64}, 'current': pointer,
                    'repository': 'mrn/site', 'environment': 'live', 'slug': 'child', 'source_sha': 'a'*40,
                    'activation': {'cache': {'pages': [{'url': pages[0]}]}}, 'deployment_order': sequence,
                    'private_job': original_job, 'artifact_sha256': 'a'*64}
        config = {'host_provider': 'kinsta', 'backup_provider': 'kinsta', 'native_transaction_backup_approved': True,
                  'state_dir': '/private', 'root': '/site', 'template': 'parent', 'url': 'https://site.example',
                  'host': 'host', 'user': 'owner', 'port': '22'}
        with patch.dict(atomic_runner.os.environ, {'GITHUB_ACTIONS': 'true'}), patch.object(
                atomic_runner, 'github_order', return_value=sequence):
            plan = atomic_runner.rollback_plan(original, config, atomic_runner.os.environ)
            with patch.object(atomic_runner, 'Target') as target, patch.object(atomic_runner, 'verify_identity'), \
                    patch.object(atomic_runner, 'verify_state_privacy'), patch.object(atomic_runner, 'transfer_backup') as backup, \
                    patch.object(atomic_runner, 'invoke_controller', return_value={'status': 'public-verified'}) as controller:
                site = target.return_value
                site.inspect.return_value = {'state': pointer, 'git': False, 'deployment_order': sequence}
                self.assertEqual('public-verified', atomic_runner.run(plan, config)['status'])
                backup.assert_not_called()
                site.shell.assert_not_called()
                controller.assert_called_once()
                self.assertEqual((site, original_job), controller.call_args.args[:2])
                self.assertIsNone(controller.call_args.args[3])
                with self.assertRaisesRegex(ValueError, 'original private job path'):
                    atomic_runner.run(dict(plan, transaction_job='/elsewhere/jobs/123'), config)
            self.assertNotIn('transaction_job', atomic_runner.rollback_plan(original, config, {}))
            with self.assertRaisesRegex(ValueError, 'original deployment attempt'):
                atomic_runner.rollback_plan(dict(original, deployment_order=order(attempt=2)), config, atomic_runner.os.environ)

    def test_native_controller_keeps_credentials_out_of_arguments_and_returns_failed_receipt(self):
        target = Target({'root': '/site', 'key_file': '/key', 'port': '22',
                         'known_hosts_file': '/hosts', 'user': 'owner', 'host': 'host', 'state_dir': '/private'})
        target.password = 'private-password'
        payload = {'plan': {'repository': 'org/site'}, 'native': {'token': 'private-token'}}
        failed = subprocess.CompletedProcess([], 1, stdout='MRN_RESULT={"status":"failed"}', stderr='')
        with patch('deploy.subprocess.run', return_value=failed) as process:
            self.assertIs(failed, target.controller('/private/job/host_controller.py', payload))
        args, kwargs = process.call_args
        self.assertEqual(['sshpass', '-e', 'ssh'], args[0][:3])
        self.assertNotIn('private-token', ' '.join(args[0]))
        self.assertNotIn('private-password', ' '.join(args[0]))
        self.assertEqual(payload, json.loads(kwargs['input']))
        self.assertEqual('private-password', kwargs['env']['SSHPASS'])

    def test_native_backup_exception_is_disabled_before_connection_or_writes(self):
        with patch.object(atomic_runner, 'Target') as target:
            with self.assertRaisesRegex(ValueError, 'explicit owner approval'):
                atomic_runner.run({'environment':'live'}, {'host_provider':'kinsta','backup_provider':'kinsta'})
            target.assert_not_called()

    def test_old_run_is_rejected_before_tool_transfer_backup(self):
        from test_automatic_dev import order
        plan = {'environment':'dev', 'slug':'child', 'expected_current':{'release_id':'current'},
                'archive':'/release.tar', 'artifact_sha256':'a'*64, 'source_sha':'a'*40,
                'source_path':'.', 'deployment_order':order(2)}
        config = {'backup_provider':'updraft', 'url':'https://site.mrndev.io', 'ready':True}
        with patch.object(atomic_runner, 'Target') as target, patch.object(atomic_runner, 'verify'), \
                patch.object(atomic_runner, 'verify_identity'), patch.object(atomic_runner, 'verify_state_privacy'), \
                patch.object(atomic_runner, 'transfer_backup') as backup:
            target.return_value.inspect.return_value = {'state':plan['expected_current'], 'git':False,
                                                       'deployment_order':order(3)}
            with self.assertRaisesRegex(ValueError, 'Stale'):
                atomic_runner.run(plan, config)
            backup.assert_not_called()
