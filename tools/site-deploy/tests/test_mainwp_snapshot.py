"""Exercise the Dashboard WP-CLI protocol with isolated catalog and file fixtures."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

HELPER = Path(__file__).resolve().parents[1] / 'release_v1/mainwp_snapshot.php'

BOOTSTRAP = r'''<?php
namespace MainWP\Dashboard {
	class MainWP_Backup_Settings {
		static function is_native_backups_enabled() { return true; }
	}
	class MainWP_Backup_Private_Root {
		static function resolve() { return getenv('FIXTURE_ROOT') . '/'; }
		static function site_path($id) { return self::resolve() . "sites/$id/"; }
		static function storage_status() {
			return ['path' => self::resolve(), 'status' => getenv('FIXTURE_EXPOSED') ? 'public' : 'confirmed'];
		}
	}
	class MainWP_DB_Backup {
		static function instance() { return new self(); }
		function get_backup_tasks() { return isset($GLOBALS['state']['task']) ? [(object) $GLOBALS['state']['task']] : []; }
		function add_backup_task($userid, $name, $schedule, $type, $exclude, $sites, $groups, ...$rest) {
			$GLOBALS['state']['task'] = compact('userid', 'name', 'schedule', 'type', 'sites', 'groups')
				+ ['id' => 7, 'last_run' => 0, 'destinations' => '', 'delete_cloud_copies' => '1'];
			return $this->get_backup_task_by_id(7);
		}
		function get_backup_task_by_id($id) { return $this->get_backup_tasks()[0] ?? null; }
		function update_backup_task_with_values($id, $values) {
			$GLOBALS['state']['task'] = $values + $GLOBALS['state']['task'];
			return 1;
		}
	}
	class MainWP_Backup_Snapshots {
		static function instance() { return new self(); }
		function get_snapshot_by_id($id) { return $id === 101 ? (object) $GLOBALS['state']['snapshot'] : null; }
		function get_latest_complete($site_id, $task_id) { return $this->get_snapshot_by_id(101); }
	}
	class MainWP_Backup_Read_Model {
		static function snapshot_details($id) {
			return ['snapshot' => ['source' => 'local', 'restorable' => true, 'offsite' => ['state' => 'none']],
				'uploads' => [], 'chain_ids' => [101]];
		}
	}
	class MainWP_Backup_Operations {
		static function authorize_site($id, $right, $context) { return (object) ['url' => 'https://fixture.example/']; }
		static function run_task($id, $context) {
			$task = $GLOBALS['state']['task'];
			if ($task['destinations'] !== '[]' || $task['authorized_sites'] !== '42' || $task['delete_cloud_copies'] !== 0) throw new \RuntimeException('unexpected scope');
			$path = MainWP_Backup_Private_Root::site_path(42) . 'deploy.sql.gz';
			file_put_contents($path, 'local fixture');
			$now = time();
			$GLOBALS['state']['task']['last_run'] = $GLOBALS['state']['task']['completed'] = $now;
			$GLOBALS['state']['snapshot'] = ['id' => 101, 'site_id' => 42, 'task_id' => $id, 'type' => 'db',
				'created' => $now, 'status' => 'complete', 'archives' => [['path' => $path,
				'size' => filesize($path), 'sha256' => hash_file('sha256', $path)]]];
			return ['status' => 'completed'];
		}
		static function preview_delete_snapshot($site_id, $id, $cloud, $context) {
			return ['can_proceed' => $cloud === false, 'would_affect' => ['snapshot_ids' => [101]]];
		}
		static function delete_snapshot($site, $id, $expected, $cloud, $context) {
			if ($site !== 42 || $id !== 101 || $expected !== [101] || $cloud !== false) throw new \RuntimeException('unexpected delete');
			unlink($GLOBALS['state']['snapshot']['archives'][0]['path']);
			$GLOBALS['state']['snapshot']['status'] = 'pruned';
			return ['status' => 'complete', 'cloud_deletes_queued' => []];
		}
		static function delete_task($id, $snapshots, $context) {
			if ($id !== 7 || $snapshots !== false) throw new \RuntimeException('unexpected task delete');
			unset($GLOBALS['state']['task']);
			return ['status' => 'complete'];
		}
	}
}
namespace {
	class WP_CLI {
		static function error($message) { fwrite(STDERR, $message . "\n"); exit(1); }
	}
	function is_wp_error($value) { return false; }
	function get_current_user_id() { return 15; }
	function home_url() { return 'https://wpcontrol.mrndev.io'; }
	function untrailingslashit($url) { return rtrim($url, '/'); }
	function wp_json_encode($value) { return json_encode($value); }
	function get_option($key, $default = false) { return $GLOBALS['state']['options'][$key] ?? $default; }
	function add_option($key, $value, $deprecated, $autoload) { $GLOBALS['state']['options'][$key] = $value; return true; }
	define('WP_CLI', true);
	$wpdb = new class {
		function prepare($statement, $lock) { return $statement; }
		function get_var($statement) { return 1; }
	};
	$file = getenv('FIXTURE_ROOT') . '/state.json';
	$GLOBALS['state'] = file_exists($file) ? json_decode(file_get_contents($file), true) : [];
	register_shutdown_function(static function () use ($file) {
		file_put_contents($file, json_encode($GLOBALS['state']));
	});
	require getenv('FIXTURE_HELPER');
}
'''


@unittest.skipUnless(shutil.which('php'), 'PHP CLI required')
class DashboardSnapshots(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.site_path = self.root / 'sites/42'
        self.site_path.mkdir(parents=True)
        self.archive = self.site_path / 'deploy.sql.gz'
        self.bootstrap = self.root / 'bootstrap.php'
        self.bootstrap.write_text(BOOTSTRAP)
        self.request = dict(site_id=42, origin='https://fixture.example', deployment_id='run-1',
                            challenge='a' * 32, plan_sha256='b' * 64, purpose='deploy')
        self.environment = {**os.environ, 'FIXTURE_ROOT': str(self.root), 'FIXTURE_HELPER': str(HELPER),
                            'MRN_MAINWP_DEPLOY_SITE_ID': '42', 'MRN_MAINWP_DEPLOY_ORIGIN': self.request['origin'],
                            'MRN_MAINWP_DEPLOY_HUMMINGBIRD': '0',
                            'MRN_MAINWP_DEPLOY_ENCRYPTED_ROOT': str(self.root) + '/'}

    def call(self, action, snapshot_id=None, *, succeeds=True, **fields):
        result = subprocess.run(['php', str(self.bootstrap)], capture_output=True, text=True,
                                input=json.dumps({**self.request, 'action': action, 'snapshot_id': snapshot_id, **fields}),
                                env=self.environment)
        if not succeeds:
            self.assertNotEqual(result.returncode, 0)
            return result.stderr
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_local_snapshot_cleanup_is_exact_and_idempotent(self):
        other = self.site_path / 'scheduled.sql.gz'
        other.write_bytes(b'independent backup')
        start = self.call('start')
        self.assertEqual(start['snapshot_id'], 101)
        self.assertEqual(start['plan_sha256'], self.request['plan_sha256'])
        self.assertEqual(start['expires_at'] - start['issued_at'], 900)
        self.assertEqual(self.call('start'), start)
        self.assertEqual(self.call('inspect', 101)['status'], 'complete')
        self.assertTrue(self.archive.exists())
        self.assertIn('does not match', self.call('delete', 77, succeeds=False))
        self.assertTrue(self.archive.exists())
        self.assertEqual(self.call('delete', 101)['status'], 'deleted')
        self.assertEqual(self.call('delete', 101)['status'], 'deleted')
        self.assertFalse(self.archive.exists())
        self.assertEqual(other.read_bytes(), b'independent backup')

    def test_foreign_target_and_changed_archive_are_refused(self):
        self.assertIn('restricted', self.call('start', succeeds=False, site_id=41))
        self.assertFalse(self.archive.exists())
        self.call('start')
        self.archive.write_bytes(b'changed')
        self.assertIn('integrity', self.call('inspect', 101, succeeds=False))

    def test_exact_plan_hummingbird_and_protected_root(self):
        self.environment['MRN_MAINWP_DEPLOY_ENCRYPTED_ROOT'] = '/wrong/'
        self.assertIn('encrypted-volume', self.call('start', succeeds=False))
        self.environment['MRN_MAINWP_DEPLOY_ENCRYPTED_ROOT'] = str(self.root) + '/'
        for value in ('1', ''):
            self.environment['MRN_MAINWP_DEPLOY_HUMMINGBIRD'] = value
            self.assertIn('restricted', self.call('start', succeeds=False))
        self.environment['MRN_MAINWP_DEPLOY_HUMMINGBIRD'] = '0'
        self.assertFalse(self.archive.exists())
        self.call('start')
        self.environment['FIXTURE_EXPOSED'] = '1'
        self.assertIn('storage is private', self.call('inspect', 101, succeeds=False))
        self.assertIn('storage is private', self.call('delete', 101, succeeds=False))
        del self.environment['FIXTURE_EXPOSED']
        self.assertIn('plan or expiry', self.call('start', succeeds=False, plan_sha256='c' * 64))
        self.assertIn('plan or expiry', self.call('delete', 101, succeeds=False, plan_sha256='c' * 64))
        self.assertEqual(self.call('inspect', challenge='d' * 32)['status'], 'missing')
        self.assertTrue(self.archive.exists())

    def test_expiry_preserves_local_recovery_and_does_not_renew(self):
        start = self.call('start')
        file = self.root / 'state.json'
        state = json.loads(file.read_text())
        key = next(name for name in state['options'] if name.startswith('mrn_deploy_binding_'))
        state['options'][key]['issued_at'] = start['issued_at'] - 901
        state['options'][key]['expires_at'] = start['issued_at'] - 1
        file.write_text(json.dumps(state))
        self.assertIn('expired', self.call('start', succeeds=False))
        self.assertEqual(self.call('inspect', 101)['expires_at'], start['issued_at'] - 1)
        self.assertTrue(self.archive.exists())
        self.assertEqual(self.call('delete', 101)['status'], 'deleted')

    def test_maintenance_uses_separate_enrollment_and_read_only_inspector(self):
        self.request.update(deployment_id='10000000-0000-4000-8000-000000000001', purpose='maintenance')
        self.assertIn('outside the authorized route', self.call('start', succeeds=False))
        self.assertFalse(self.archive.exists())
        self.environment.update({
            'MRN_MAINWP_MAINTENANCE_ACCESS': 'manage',
            'MRN_MAINWP_MAINTENANCE_SITE_ID': '42',
            'MRN_MAINWP_MAINTENANCE_ORIGIN': self.request['origin'],
            'MRN_MAINWP_MAINTENANCE_ENCRYPTED_ROOT': str(self.root) + '/',
            'MRN_MAINWP_MAINTENANCE_HUMMINGBIRD': '0',
        })
        self.assertIn('outside the authorized route', self.call('start', deployment_id='release-id', succeeds=False))
        self.assertFalse(self.archive.exists())
        started = self.call('start')
        self.assertEqual(started['purpose'], 'maintenance')
        self.environment['MRN_MAINWP_MAINTENANCE_ACCESS'] = 'inspect'
        self.assertIn('outside the authorized route', self.call('start', succeeds=False))
        self.assertIn('outside the authorized route', self.call('delete', 101, succeeds=False))
        self.assertIn('restricted', self.call('inspect', 101, site_id=43, succeeds=False))
        self.assertIn('plan or expiry', self.call('inspect', 101, plan_sha256='f' * 64, succeeds=False))
        self.assertEqual(self.call('inspect', 101), started)
        self.assertEqual(self.call('inspect', purpose='deploy')['status'], 'missing')
        self.environment['MRN_MAINWP_MAINTENANCE_HUMMINGBIRD'] = '1'
        self.assertIn('restricted', self.call('inspect', 101, succeeds=False))
        self.assertTrue(self.archive.exists())
