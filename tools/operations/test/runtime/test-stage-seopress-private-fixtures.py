"""Synthetic private-delivery tests only: no licensed source or real GitHub access."""
import contextlib
import datetime
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile

spec = importlib.util.spec_from_file_location('seopress_delivery', Path(__file__).with_name('stage-seopress-private-fixtures.py'))
delivery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(delivery)
BEFORE_LEASE = datetime.datetime(2026, 12, 20, 14, 37, tzinfo=datetime.timezone.utc)
GH_STUB = """#!/usr/bin/env python3
import json, os, pathlib, sys, time
c=json.loads(pathlib.Path(os.environ['MRN_TEST_GH_CONFIG']).read_text())
a=sys.argv[1:]
if len(a)<4 or a[0]!='api' or '--hostname' not in a or a[a.index('--hostname')+1]!='github.com':sys.exit(21)
p=a[1];binary='Accept: application/octet-stream' in a
with pathlib.Path(os.environ['MRN_TEST_GH_LOG']).open('a')as f:f.write(json.dumps({'path':p,'binary':binary})+'\\n')
if c.get('mode')=='auth_failure':
 sys.stderr.write('HTTP 403; https://release-assets.invalid/archive?token=SYNTHETIC_SECRET_URL; GH_TOKEN=SYNTHETIC_TOKEN')
 sys.exit(1)
if c.get('mode')=='sleep':time.sleep(3)
if c.get('mode')=='stderr_overflow':sys.stderr.write('SYNTHETIC_SECRET_'*6000);sys.exit(1)
base='repos/mrnwebdesigns/mrn-mainwp-operations-api'
if p==base:result=c['repo']
elif p==base+'/releases/489188192':result=c['release']
elif p.startswith(base+'/releases/assets/'):
 ident=p.rsplit('/',1)[1];result=c['assets'][ident]
 if binary:
  b=pathlib.Path(c['files'][ident]).read_bytes()
  if c.get('mode')=='download_corrupt':b=b[:-1]+bytes([b[-1]^1])
  if c.get('mode')=='download_oversize':b+=b'SYNTHETIC_SECRET_TRAILER'
  sys.stdout.buffer.write(b);sys.exit(0)
else:sys.exit(22)
if c.get('mode')=='metadata_overflow':sys.stdout.write('X'*1048577);sys.exit(0)
sys.stdout.write(json.dumps(result))
"""


def synthetic_zip(item, *, version=None, plugin_name=None, extra=()):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_STORED) as archive:
        header = '<?php\n/*\nPlugin Name: ' + (plugin_name or item['plugin_name']) + '\nVersion: ' + (version or item['version']) + '\n*/\n// Synthetic test header; no vendor implementation.\n'
        archive.writestr(item['entry'], header)
        # Keep the synthetic ZIP larger than the stub's bounded audit log.
        archive.writestr(item['slug'] + '/assets/icon@2x.txt', b'synthetic-public-asset' * 256)
        for name, mode in extra:
            entry = zipfile.ZipInfo(name)
            entry.external_attr = mode << 16
            archive.writestr(entry, b'synthetic unsafe member')
    return output.getvalue()


@contextlib.contextmanager
def fixture():
    with tempfile.TemporaryDirectory(prefix='mrn-seopress-delivery-test.') as raw:
        root = Path(raw).resolve()
        runtime = root / 'runtime'
        runtime.mkdir(mode=0o700)
        output = runtime / 'github-output'
        output.touch(mode=0o600)
        binary = root / 'bin'
        binary.mkdir(mode=0o700)
        gh = binary / 'gh'
        gh.write_text(GH_STUB.replace('#!/usr/bin/env python3', '#!' + sys.executable, 1))
        gh.chmod(0o700)
        items = {key: dict(item) for key, item in delivery.ASSETS.items()}
        files, assets = {}, {}
        for key, item in items.items():
            blob = synthetic_zip(item)
            item.update(size=len(blob), sha256=hashlib.sha256(blob).hexdigest(), entries=2)
            path = root / (key + '-synthetic.zip')
            path.write_bytes(blob)
            path.chmod(0o600)
            files[str(item['id'])] = str(path)
            assets[str(item['id'])] = dict(id=item['id'], name=item['name'], size=item['size'], state='uploaded', digest='sha256:' + item['sha256'])
        config = {'repo': {'id': delivery.REPOSITORY_ID, 'full_name': delivery.REPOSITORY, 'private': True, 'visibility': 'private'},
                  'release': {'id': delivery.RELEASE_ID, 'tag_name': delivery.RELEASE_TAG, 'draft': False,
                              'prerelease': True, 'immutable': False,
                              'assets': list(assets.values())}, 'assets': assets, 'files': files}
        config_path = root / 'stub-config.json'
        config_path.write_text(json.dumps(config))
        log = root / 'stub-gh.log'
        env = dict(GITHUB_ACTIONS='true', GITHUB_EVENT_NAME='workflow_dispatch',
                   GITHUB_REPOSITORY='mrnwebdesigns/MRN', GITHUB_REF='refs/heads/codex/enhanced-mcp-workflows',
                   GITHUB_SERVER_URL='https://github.com', GITHUB_API_URL='https://api.github.com',
                   MRN_DISPOSABLE_EDITORIAL_SEOPRESS='1', MRN_DISPOSABLE_CONTENT_SSH='0',
                   GH_TOKEN='synthetic-noncredential', RUNNER_TEMP=str(runtime), GITHUB_OUTPUT=str(output),
                   PATH=str(binary),
                   MRN_TEST_GH_CONFIG=str(config_path), MRN_TEST_GH_LOG=str(log))
        env.update({item['variable']: str(item['id']) for item in items.values()})
        yield dict(root=root, runtime=runtime, output=output, env=env, items=items, config=config,
                   config_path=config_path, log=log)


def save_config(case):
    case['config_path'].write_text(json.dumps(case['config']))


def call(case, change=None, clock=None):
    stdout = io.StringIO()
    with patch.dict(os.environ, dict(case['env'], **(change or {})), clear=True), \
         patch.object(delivery, 'ASSETS', case['items']), \
         patch.object(delivery, 'now_utc', clock or (lambda: BEFORE_LEASE)), contextlib.redirect_stdout(stdout):
        delivery.main()
    return stdout.getvalue()


class Delivery(unittest.TestCase):
    def setUp(self):
        delivery.DEADLINE = None

    def test_success_uses_private_prerelease_id_and_exact_job_custody_only(self):
        for protected in (False, True):
            with self.subTest(protected=protected), fixture() as case:
                change = dict(MRN_DISPOSABLE_PROTECTED_QA='1', GITHUB_RUN_ATTEMPT='1', MRN_EDITORIAL_PREVIEW_ONLY='0') if protected else {}
                text = call(case, change)
                result = json.loads(text)['private_seopress_delivery']
                self.assertEqual(result['result'], 'PASS')
                values = dict(line.split('=', 1) for line in case['output'].read_text().splitlines())
                self.assertEqual(set(values), {'private_dir', 'free_archive', 'pro_archive'})
                directory = Path(values['private_dir'])
                self.assertEqual(directory.parent, case['runtime'])
                self.assertTrue(directory.name.startswith('mrn-private-fixtures.'))
                self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
                self.assertEqual(set(path.name for path in directory.iterdir()), {item['name'] for item in case['items'].values()})
                for key, item in case['items'].items():
                    archive = Path(values[key + '_archive'])
                    self.assertEqual(stat.S_IMODE(archive.stat().st_mode), 0o600)
                    self.assertEqual(archive.stat().st_nlink, 1)
                    self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(), item['sha256'])
                    self.assertEqual(result['assets'][key]['crc'], 'PASS')
                calls = [json.loads(line) for line in case['log'].read_text().splitlines()]
                self.assertEqual(len(calls), 6)
                self.assertEqual(calls[1]['path'], 'repos/' + delivery.REPOSITORY + '/releases/' + str(delivery.RELEASE_ID))
                self.assertEqual(sum(row['binary'] for row in calls), 2)
                for canary in ('<?php', 'Synthetic test header', 'synthetic-noncredential', 'SYNTHETIC_', 'release-assets'):
                    self.assertNotIn(canary, text)

    def test_bad_authority_asset_ids_hosts_keys_and_ssh_refuse_before_gh(self):
        cases = [dict(GITHUB_ACTIONS='false'), dict(GITHUB_EVENT_NAME='push'), dict(GITHUB_REPOSITORY='other/repo'),
                 dict(GITHUB_REF='refs/heads/main'), dict(MRN_DISPOSABLE_EDITORIAL_SEOPRESS='0'), dict(GH_TOKEN=''),
                 dict(MRN_PHASE3_SEOPRESS_FREE_ASSET_ID='911068185'), dict(MRN_PHASE3_SEOPRESS_PRO_ASSET_ID='911068186'),
                  dict(MRN_PHASE3_SEOPRESS_FREE_ASSET_ID='906464524'), dict(MRN_PHASE3_SEOPRESS_PRO_ASSET_ID='906464598'),
                 dict(GH_HOST='unapproved.invalid'), dict(GITHUB_API_URL='https://unapproved.invalid'),
                 dict(MRN_DISPOSABLE_CONTENT_SSH='1'), dict(MRN_DISPOSABLE_PROTECTED_QA='true'),
                 dict(MRN_CONTENT_QA_ED25519_PRIVATE_KEY='SYNTHETIC_PRIVATE'),
                 dict(MRN_CODE_QA_ED25519_PRIVATE_KEY='SYNTHETIC_PRIVATE'),
                 dict(MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY='SYNTHETIC_PRIVATE'),
                 dict(MRN_DISPOSABLE_PROTECTED_QA='1', GITHUB_RUN_ATTEMPT='2', MRN_EDITORIAL_PREVIEW_ONLY='0')]
        for change in cases:
            with self.subTest(change=list(change)), fixture() as case:
                with self.assertRaises(ValueError):
                    call(case, change)
                self.assertFalse(case['log'].exists())
                self.assertEqual(case['output'].read_text(), '')

    def test_final_lease_is_anchored_below_24_hours_with_no_rolling_budget(self):
        self.assertEqual(delivery.LEASE_EXPIRES.isoformat(), '2026-12-21T14:35:00+00:00')
        anchor = datetime.datetime(2026, 12, 20, 14, 36, 51, tzinfo=datetime.timezone.utc)
        self.assertGreater(delivery.LEASE_EXPIRES, anchor)
        self.assertLess(delivery.LEASE_EXPIRES - anchor, datetime.timedelta(hours=24))
        for at in (datetime.datetime(2026, 12, 20, 14, 36, 52, tzinfo=datetime.timezone.utc),
                   delivery.LEASE_EXPIRES - datetime.timedelta(microseconds=1)):
            with self.subTest(allowed=at.isoformat()), patch.object(delivery, 'now_utc', lambda: at):
                delivery.budget()
        for at in (delivery.LEASE_EXPIRES, anchor + datetime.timedelta(hours=24)):
            with self.subTest(refused=at.isoformat()), patch.object(delivery, 'now_utc', lambda: at):
                with self.assertRaises(ValueError):
                    delivery.budget()
                self.assertEqual(delivery.STAGE, 'lease')

    def test_expired_lease_refuses_before_any_private_lookup(self):
        with fixture() as case:
            with self.assertRaises(ValueError):
                call(case, clock=lambda: delivery.LEASE_EXPIRES)
            self.assertFalse(case['log'].exists())
            self.assertEqual(delivery.STAGE, 'lease')

    def test_lease_is_rechecked_during_delivery_and_no_archives_are_exposed(self):
        with fixture() as case:
            def clock():
                count = len(case['log'].read_text().splitlines()) if case['log'].exists() else 0
                return delivery.LEASE_EXPIRES if count >= 5 else BEFORE_LEASE
            with self.assertRaises(ValueError):
                call(case, clock=clock)
            values = case['output'].read_text()
            self.assertTrue(values.startswith('private_dir='))
            self.assertNotIn('_archive=', values)
            self.assertEqual(delivery.STAGE, 'lease')

    def test_private_repo_release_and_endpoint_metadata_cannot_be_substituted(self):
        changes = [('repo', 'private', False), ('repo', 'visibility', 'internal'), ('repo', 'id', 1), ('repo', 'full_name', 'other/repo'),
                   ('release', 'draft', True), ('release', 'draft', None), ('release', 'draft', 0),
                   ('release', 'prerelease', False), ('release', 'prerelease', None), ('release', 'prerelease', 1),
                   ('release', 'immutable', True), ('release', 'immutable', None), ('release', 'immutable', 0),
                   ('release', 'id', 1), ('release', 'tag_name', 'other-tag')]
        for where, key, value in changes:
            with self.subTest(where=where, key=key), fixture() as case:
                case['config'][where][key] = value
                save_config(case)
                with self.assertRaises(ValueError):
                    call(case)
                self.assertNotIn('_archive=', case['output'].read_text())
                self.assertFalse(any(json.loads(row)['binary'] for row in case['log'].read_text().splitlines()))
        for key, value in [('id', 1), ('name', 'other.zip'), ('size', 1), ('state', 'new'), ('digest', 'sha256:' + '0' * 64)]:
            with self.subTest(asset_key=key), fixture() as case:
                # Alter only endpoint metadata, preserving the independently checked release list.
                case['config']['assets'][str(case['items']['pro']['id'])] = dict(case['config']['assets'][str(case['items']['pro']['id'])], **{key: value})
                save_config(case)
                with self.assertRaises(ValueError):
                    call(case)
                self.assertFalse(any(json.loads(row)['binary'] for row in case['log'].read_text().splitlines()))

    def test_release_classification_properties_are_required_before_asset_reads(self):
        for key in ('draft', 'prerelease', 'immutable'):
            with self.subTest(missing=key), fixture() as case:
                del case['config']['release'][key]
                save_config(case)
                with self.assertRaises(ValueError):
                    call(case)
                calls = [json.loads(row) for row in case['log'].read_text().splitlines()]
                self.assertEqual(len(calls), 2)
                self.assertFalse(any(row['binary'] for row in calls))
                self.assertNotIn('_archive=', case['output'].read_text())

    def test_release_membership_is_independent_and_exact(self):
        for mode in ('missing', 'duplicate', 'wrong-name'):
            with self.subTest(mode=mode), fixture() as case:
                if mode == 'missing':
                    case['config']['release']['assets'].pop()
                elif mode == 'duplicate':
                    case['config']['release']['assets'][1] = dict(case['config']['release']['assets'][0])
                else:
                    case['config']['release']['assets'][0] = dict(case['config']['release']['assets'][0], name='other.zip')
                save_config(case)
                with self.assertRaises(ValueError): call(case)
                self.assertFalse(any(json.loads(row)['binary'] for row in case['log'].read_text().splitlines()))
                self.assertNotIn('_archive=', case['output'].read_text())

    def test_wrong_downloads_fail_closed_with_cleanup_reference_only(self):
        for mode in ('download_corrupt', 'download_oversize', 'metadata_overflow', 'stderr_overflow'):
            with self.subTest(mode=mode), fixture() as case:
                case['config']['mode'] = mode
                save_config(case)
                with self.assertRaises(ValueError):
                    call(case)
                lines = case['output'].read_text().splitlines()
                self.assertEqual(len(lines), 1)
                directory = Path(lines[0].split('=', 1)[1])
                self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
                self.assertNotIn('_archive=', '\n'.join(lines))
                for path in directory.iterdir():
                    self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
                    self.assertLessEqual(path.stat().st_size, max(item['size'] for item in case['items'].values()))

    def test_cli_failure_redacts_signed_urls_token_and_raw_gh_stderr(self):
        with fixture() as case:
            case['config']['mode'] = 'auth_failure'
            save_config(case)
            stdout, stderr = io.StringIO(), io.StringIO()
            with patch.dict(os.environ, case['env'], clear=True), patch.object(delivery, 'ASSETS', case['items']), \
                 patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), \
                 contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                result = delivery.entrypoint()
            self.assertEqual(result, 1)
            report = json.loads(stderr.getvalue())['private_seopress_delivery_refused']
            self.assertEqual(report['http_status'], 403)
            self.assertEqual(report['stage'], 'repository-metadata')
            for canary in ('SYNTHETIC', 'https:', 'token=', 'GH_TOKEN', 'Traceback'):
                self.assertNotIn(canary, stderr.getvalue() + stdout.getvalue())

    def test_traversal_alias_link_foreign_root_and_unsafe_names_rejected(self):
        item = delivery.ASSETS['free']
        cases = [('../outside', 0), ('other-plugin/file.php', 0), ('wp-seopress/../outside', 0),
                 ('wp-seopress/a//b.txt', 0), ('wp-seopress/.git/config', 0), ('wp-seopress/SEOPRESS.PHP', 0),
                 ('wp-seopress/unsafe name.txt', 0), ('wp-seopress/link', stat.S_IFLNK | 0o777)]
        for name, mode in cases:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as raw:
                path = Path(raw).resolve() / 'synthetic.zip'
                blob = synthetic_zip(item, extra=((name, mode),))
                path.write_bytes(blob)
                path.chmod(0o600)
                synthetic = dict(item, size=len(blob), sha256=hashlib.sha256(blob).hexdigest(), entries=3)
                with patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), self.assertRaises(ValueError):
                    delivery.validate(path, synthetic)

    def test_version_product_crc_and_existing_resource_bounds_are_mandatory(self):
        item = delivery.ASSETS['pro']
        for change in (dict(version='10.2'), dict(plugin_name='Another Plugin')):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as raw:
                path = Path(raw).resolve() / 'synthetic.zip'
                blob = synthetic_zip(item, **change)
                path.write_bytes(blob)
                path.chmod(0o600)
                synthetic = dict(item, size=len(blob), sha256=hashlib.sha256(blob).hexdigest(), entries=2)
                with patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), self.assertRaises(ValueError):
                    delivery.validate(path, synthetic)
        with tempfile.TemporaryDirectory() as raw:
            path = Path(raw).resolve() / 'synthetic.zip'
            blob = synthetic_zip(item)
            damaged = blob.replace(b'synthetic-public-asset', b'Synthetic-public-asset', 1)
            self.assertNotEqual(blob, damaged)
            path.write_bytes(damaged)
            path.chmod(0o600)
            synthetic = dict(item, size=len(damaged), sha256=hashlib.sha256(damaged).hexdigest(), entries=2)
            with patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), self.assertRaises(zipfile.BadZipFile):
                delivery.validate(path, synthetic)
            path.write_bytes(blob)
            synthetic.update(size=len(blob), sha256=hashlib.sha256(blob).hexdigest())
            for constant, value in [('MAX_FILES', 1), ('MAX_MEMBER', 10), ('MAX_DECODED', 10)]:
                with self.subTest(limit=constant), patch.object(delivery, constant, value), patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), self.assertRaises(ValueError):
                    delivery.validate(path, synthetic)

    def test_archive_permissions_hardlinks_and_symlinks_are_rejected(self):
        item = delivery.ASSETS['free']
        with tempfile.TemporaryDirectory() as raw:
            root = Path(raw).resolve()
            path = root / 'synthetic.zip'
            blob = synthetic_zip(item)
            path.write_bytes(blob)
            path.chmod(0o600)
            synthetic = dict(item, size=len(blob), sha256=hashlib.sha256(blob).hexdigest(), entries=2)
            with patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE):
                delivery.validate(path, synthetic)
                path.chmod(0o644)
                with self.assertRaises(ValueError): delivery.validate(path, synthetic)
                path.chmod(0o600)
                link = root / 'alias.zip'
                os.link(path, link)
                with self.assertRaises(ValueError): delivery.validate(path, synthetic)
                link.unlink()
                link.symlink_to(path)
                with self.assertRaises(ValueError): delivery.validate(link, synthetic)

    def test_output_custody_refuses_symlink_or_foreign_command_file(self):
        with fixture() as case:
            outside = case['root'] / 'outside-output'
            outside.touch(mode=0o600)
            with self.assertRaises(ValueError): call(case, dict(GITHUB_OUTPUT=str(outside)))
            case['output'].unlink()
            case['output'].symlink_to(outside)
            with self.assertRaises(ValueError): call(case)
            self.assertFalse(case['log'].exists())
            self.assertEqual(outside.read_text(), '')

    def test_writable_shared_runtime_root_refuses_before_gh(self):
        with fixture() as case:
            case['runtime'].chmod(0o777)
            with self.assertRaises(ValueError): call(case)
            self.assertFalse(case['log'].exists())
            self.assertEqual(case['output'].read_text(), '')

    def test_download_timeout_kills_only_its_own_child_and_never_emits_raw_error(self):
        with fixture() as case:
            case['config']['mode'] = 'sleep'
            save_config(case)
            destination = case['runtime'] / 'synthetic.tmp'
            started = time.monotonic()
            with patch.object(delivery, 'now_utc', return_value=BEFORE_LEASE), self.assertRaises(subprocess.TimeoutExpired):
                delivery.gh_to_file('repos/' + delivery.REPOSITORY, destination, case['env'], 1048576, 0.05)
            self.assertLess(time.monotonic() - started, 2)
            self.assertEqual(stat.S_IMODE(destination.stat().st_mode), 0o600)


if __name__ == '__main__':
    unittest.main()
