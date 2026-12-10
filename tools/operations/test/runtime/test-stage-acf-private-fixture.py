"""Synthetic custody vectors only; no licensed archive or real GitHub access."""
import hashlib
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
import subprocess
import stat

spec = importlib.util.spec_from_file_location('delivery', Path(__file__).with_name('stage-acf-private-fixture.py'))
delivery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(delivery)


class Delivery(unittest.TestCase):
    def test_ordinary_at_filename_does_not_admit_traversal_foreign_roots_aliases_or_links(self):
        for name, mode in (('../outside.txt', 0), ('another-plugin/file.php', 0),
                           ('advanced-custom-fields-pro/../outside.txt', 0), ('advanced-custom-fields-pro/a//b.txt', 0),
                           ('advanced-custom-fields-pro/unsafe name.txt', 0), ('advanced-custom-fields-pro/.git/config', 0),
                           ('advanced-custom-fields-pro/ACF.PHP', 0), ('advanced-custom-fields-pro/link', stat.S_IFLNK | 0o777)):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as raw:
                path = Path(raw).resolve() / 'synthetic.zip'
                with zipfile.ZipFile(path, 'w') as z:
                    z.writestr('advanced-custom-fields-pro/acf.php', '<?php\n/*\nPlugin Name: Advanced Custom Fields PRO\nVersion: 6.8.7\n*/')
                    entry = zipfile.ZipInfo(name)
                    entry.external_attr = mode << 16
                    z.writestr(entry, 'synthetic unsafe member')
                path.chmod(0o600)
                blob = path.read_bytes()
                with patch.object(delivery, 'SIZE', len(blob)), patch.object(delivery, 'EXPECTED', hashlib.sha256(blob).hexdigest()):
                    with self.assertRaises(ValueError): delivery.validate(path)

    def test_diagnostic_retains_closed_stage_and_status_without_private_payloads(self):
        delivery.mark('asset-metadata')
        error = subprocess.CalledProcessError(1, ['private-command'], output=b'private-response', stderr=b'HTTP 403; credential=must-never-appear')
        self.assertEqual(delivery.diagnostic(error), {'stage': 'asset-metadata', 'error': 'CalledProcessError', 'http_status': 403})
        delivery.mark('credential=must-never-appear')
        self.assertEqual(delivery.diagnostic(error)['stage'], 'withheld')

    def test_absent_or_invalid_authority_is_refused_before_gh(self):
        env = dict(GITHUB_ACTIONS='true', GITHUB_EVENT_NAME='workflow_dispatch', GITHUB_REPOSITORY='mrnwebdesigns/MRN',
                   GITHUB_REF='refs/heads/codex/enhanced-mcp-workflows', MRN_DISPOSABLE_EDITORIAL_ACF='1',
                   GH_TOKEN='synthetic-noncredential', MRN_ACF_PRO_ASSET_ID='123')
        for change in (dict(GITHUB_ACTIONS='false'), dict(GITHUB_EVENT_NAME='push'), dict(GITHUB_REPOSITORY='another/repo'),
                       dict(GITHUB_REF='refs/heads/main'), dict(MRN_DISPOSABLE_EDITORIAL_ACF='0'), dict(GH_TOKEN=''),
                       dict(MRN_ACF_PRO_ASSET_ID='https://untrusted.invalid/asset')):
            with self.subTest(change=list(change)), patch.dict(os.environ, dict(env, **change), clear=True), patch.object(delivery.subprocess, 'check_output') as gh:
                with self.assertRaises(ValueError):
                    delivery.main()
                gh.assert_not_called()

    def test_protected_delivery_is_fixed_to_reviewed_private_runner_without_expanding_legacy_delivery(self):
        self.assertEqual(delivery.repository_for({}), ('mrnwebdesigns/mrn-mainwp-operations-api', None))
        env = dict(MRN_DISPOSABLE_PROTECTED_QA='1', GITHUB_RUN_ATTEMPT='1', MRN_EDITORIAL_PREVIEW_ONLY='0')
        self.assertEqual(delivery.repository_for(env), ('mrnwebdesigns/mrn-code-qa-runner', 1416143362))
        for patch_env in (dict(MRN_DISPOSABLE_PROTECTED_QA='true'), dict(GITHUB_RUN_ATTEMPT='2'),
                          dict(MRN_EDITORIAL_PREVIEW_ONLY='1'), dict(MRN_DISPOSABLE_CONTENT_SSH='1'),
                          dict(MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY='synthetic'),
                          dict(MRN_CONTENT_QA_ED25519_PRIVATE_KEY='synthetic'), dict(MRN_CODE_QA_ED25519_PRIVATE_KEY='synthetic')):
            with self.subTest(patch=list(patch_env)):
                with self.assertRaises(ValueError): delivery.repository_for(dict(env, **patch_env))

    def test_fixed_content_integrity_permissions_links_and_version_remain_mandatory(self):
        def archive(version):
            result = io.BytesIO()
            with zipfile.ZipFile(result, 'w') as z:
                z.writestr('advanced-custom-fields-pro/assets/icon@2x.png', 'synthetic asset with ordinary @ filename')
                z.writestr('advanced-custom-fields-pro/acf.php', '<?php\n/*\nPlugin Name: Advanced Custom Fields PRO\nVersion: ' + version + '\n*/')
            return result.getvalue()
        with tempfile.TemporaryDirectory() as raw:
            path = Path(raw).resolve() / 'synthetic.zip'
            blob = archive('6.8.7')
            path.write_bytes(blob)
            path.chmod(0o600)
            with patch.object(delivery, 'SIZE', len(blob)), patch.object(delivery, 'EXPECTED', hashlib.sha256(blob).hexdigest()):
                delivery.validate(path)
                path.chmod(0o644)
                with self.assertRaises(ValueError): delivery.validate(path)
                path.chmod(0o600)
                alias = path.with_name('hardlink.zip')
                os.link(path, alias)
                with self.assertRaises(ValueError): delivery.validate(path)
                alias.unlink()
                alias.symlink_to(path)
                with self.assertRaises(ValueError): delivery.validate(alias)
                alias.unlink()
                path.write_bytes(blob[:-1] + b'x')
                with self.assertRaises(ValueError): delivery.validate(path)
            blob = archive('6.8.6')
            path.write_bytes(blob)
            with patch.object(delivery, 'SIZE', len(blob)), patch.object(delivery, 'EXPECTED', hashlib.sha256(blob).hexdigest()):
                with self.assertRaises(ValueError): delivery.validate(path)


if __name__ == '__main__':
    unittest.main()
