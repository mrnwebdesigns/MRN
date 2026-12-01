"""Failure-oriented tests on isolated roots; no credentials, network or sites."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build
import common
import coordinator
import fixture
import host
import qualify


class SourcePublication(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.base = Path(self.temporary.name)
        self.root = self.base / 'stack'; self.root.mkdir()
        self.depot = self.base / 'depot'; self.depot.mkdir()
        self.release = '2026.10.09-fleet-auto-123456abcdef'
        self.old = self.bundle(self.root, 'previous', b'old')
        self.previous = host.sha(self.root / 'bootstrap-bundle.json')
        self.job = self.depot / self.release; self.job.mkdir()
        source = self.base / 'candidate'; source.mkdir()
        self.new = self.bundle(source, self.release, b'new')
        build.archive_tree(source, self.job / 'bootstrap.tar')
        self.archive = host.sha(self.job / 'bootstrap.tar')
        self.manifest = host.sha(source / 'bootstrap-bundle.json')
        fleet = self.job / ('mrn-stack-release-' + self.release + '.zip')
        fleet.write_bytes(b'private fleet fixture')
        optional = self.job / 'optional-plugins.tar'
        optional.write_bytes(b'private optional fixture')
        self.proof = {'status': 'pass', 'release_id': self.release,
                      'lock_sha256': self.new['release_lock_sha256'],
                      'bootstrap_sha256': self.archive, 'fleet_sha256': host.sha(fleet),
                      'optional_sha256': host.sha(optional),
                      'source_vector_sha256': 'a' * 64, 'coverage': sorted(host.COVERAGE),
                      'site_writes': False}
        common.write(self.job / 'qualification.json', self.proof)
        common.write(self.base / '.mrn-source-lease-v1.json', {'schema_version': 1,
                     'source_root': str(self.root), 'legacy_consumers_paused': True})
        self.store = host.SourceStore(self.root, self.depot)

    def test_optional_runner_is_read_back_and_cannot_be_replaced(self):
        runner = self.job / 'mrn-site-release-v1.tar'
        runner.write_bytes(b'private runner')
        self.proof['site_release_runner_sha256'] = host.sha(runner)
        common.write(self.job / 'qualification.json', self.proof)
        self.store.qualification(self.job, self.new, self.archive)
        runner.write_bytes(b'changed private runner')
        with self.assertRaisesRegex(host.PublicationError, 'readback differs'):
            self.store.qualification(self.job, self.new, self.archive)

    def tearDown(self):
        self.temporary.cleanup()

    @staticmethod
    def bundle(root, release, value):
        lock = root / 'manifests/stack-release.lock.json'; lock.parent.mkdir()
        lock.write_bytes(value)
        plugin = root / 'shared/runtime.php'; plugin.parent.mkdir(); plugin.write_bytes(value)
        lock.chmod(0o644); plugin.chmod(0o644)
        records = [{'path': p.relative_to(root).as_posix(), 'sha256': host.sha(p),
                    'size': p.stat().st_size, 'mode': 0o644} for p in (lock, plugin)]
        manifest = {'release_id': release, 'release_lock_sha256': host.sha(lock), 'files': records}
        common.write(root / 'bootstrap-bundle.json', manifest)
        (root / 'bootstrap-bundle.json').chmod(0o644)
        return manifest

    def publish(self, fault=None):
        return self.store.publish(self.release, self.archive, self.manifest, self.previous, fault=fault)

    def test_every_bootstrap_input_has_an_explicit_publication_scope(self):
        for name in build.BOOTSTRAP_FILES:
            with self.subTest(path=name):
                self.assertEqual(host.allowed(name).as_posix(), name)

    def test_review_lifecycle_component_is_catalog_only_not_a_fleet_source(self):
        repo = self.base / 'catalog-roster'
        manifests = repo / 'stack' / 'manifests'
        manifests.mkdir(parents=True)
        component = {
            'slug': 'mrn-held-example', 'version': '1.0.0',
            'runtime_type': 'standard-plugin', 'target_tier': 'optional-shared',
            'current_distribution': 'catalog-only', 'lifecycle': 'review',
            'source': {
                'repository': 'mrn-held-example',
                'path': '/Users/example/Development/MRN-plugins/mrn-held-example',
            },
        }
        included = {
            'slug': 'mrn-supported-example', 'version': '1.0.0',
            'runtime_type': 'standard-plugin', 'target_tier': 'optional-shared',
            'current_distribution': 'catalog-only', 'lifecycle': 'active',
            'source': {
                'repository': 'mrn-supported-example',
                'path': '/Users/example/Development/MRN-plugins/mrn-supported-example',
            },
        }
        common.write(manifests / 'component-catalog.json', {
            'catalog_updated': '2026-11-17', 'components': [component, included],
        })
        common.write(manifests / 'retired-capabilities.json', {'capabilities': []})

        self.assertEqual([row['slug'] for row in common.roster(repo)], ['mrn-supported-example'])

    def test_bootstrap_script_dependencies_are_distributed(self):
        root = Path(__file__).resolve().parents[3] / 'stack'
        for name in build.BOOTSTRAP_FILES:
            if not name.startswith('scripts/') or not name.endswith('.sh'):
                continue
            dependencies = re.findall(r'\$\{STACK_ROOT\}/(scripts/[A-Za-z0-9._-]+)',
                                      (root / name).read_text())
            for dependency in dependencies:
                with self.subTest(script=name, dependency=dependency):
                    self.assertIn(dependency, build.BOOTSTRAP_FILES)

    def test_previewshare_bootstrap_includes_configuration_and_verification(self):
        for name in ('scripts/configure-previewshare.php', 'scripts/verify-previewshare.php',
                     'PREVIEWSHARE.md'):
            with self.subTest(path=name):
                self.assertIn(name, build.BOOTSTRAP_FILES)
                self.assertEqual(host.allowed(name).as_posix(), name)

    def test_new_bootstrap_scopes_do_not_admit_unrelated_paths(self):
        for name in ('configs/wordfence/unknown.json', 'configs/wordfence/private.php',
                     'scripts/unknown.php', 'scripts/configure-wordfence.php/extra',
                     'scripts/configure-previewshare.php/extra', 'scripts/verify-previewshare.sh',
                     'PREVIEWSHARE.php',
                     'MAIL-MEDIA-SECURITY.php', 'configs/wordfence/../private.json'):
            with self.subTest(path=name), self.assertRaises(host.PublicationError):
                host.allowed(name)

    def test_publication_readback_idempotence_and_retained_recovery(self):
        receipt = self.publish()
        self.assertEqual(receipt['status'], 'published_verified')
        self.assertEqual(self.publish(), receipt)
        self.assertTrue((self.job / 'rollback.tar').is_file())
        self.assertEqual((self.root / 'shared/runtime.php').read_bytes(), b'new')

    def test_missing_required_coverage_keeps_previous_current(self):
        self.proof['coverage'].remove('no-woocommerce')
        common.write(self.job / 'qualification.json', self.proof)
        with self.assertRaises(host.PublicationError): self.publish()
        self.assertEqual(host.sha(self.root / 'bootstrap-bundle.json'), self.previous)

    def test_wrong_artifact_receipt_blocks_before_write(self):
        self.proof['bootstrap_sha256'] = 'b' * 64
        common.write(self.job / 'qualification.json', self.proof)
        with self.assertRaises(host.PublicationError): self.publish()
        self.assertFalse((self.job / 'rollback.tar').exists())

    def test_source_lease_defers_publication(self):
        with self.store.lock_path.open('a') as lease:
            fcntl.flock(lease, fcntl.LOCK_SH)
            with self.assertRaises(host.Busy): self.publish()
        self.assertEqual(host.sha(self.root / 'bootstrap-bundle.json'), self.previous)

    def test_unenrolled_legacy_consumers_block(self):
        (self.base / '.mrn-source-lease-v1.json').unlink()
        with self.assertRaises(host.PublicationError): self.publish()

    def test_midwrite_failure_restores_exact_previous_files(self):
        def fail(index, name):
            if index == 0: raise RuntimeError('injected')
        with self.assertRaises(RuntimeError): self.publish(fail)
        self.assertEqual(self.store.preflight()['manifest_sha256'], self.previous)
        self.assertEqual(common.read(self.job / 'publication-receipt.json')['status'], 'rolled_back_verified')

    def test_candidate_equivalent_source_drift_is_recorded_and_published(self):
        (self.root / 'shared/runtime.php').write_bytes(b'new')
        receipt = self.publish()
        self.assertEqual(receipt['status'], 'published_verified')
        self.assertEqual(receipt['candidate_equivalent_drift'], [{
            'path': 'shared/runtime.php', 'previous_sha256': next(
                row['sha256'] for row in self.old['files'] if row['path'] == 'shared/runtime.php'),
            'candidate_sha256': host.sha(self.base / 'candidate' / 'shared/runtime.php'),
        }])

    def test_candidate_equivalent_drift_recovers_its_actual_prior_bytes(self):
        (self.root / 'shared/runtime.php').write_bytes(b'new')
        def fail(index, name):
            if index == 0: raise RuntimeError('injected')
        with self.assertRaises(RuntimeError): self.publish(fail)
        self.assertEqual((self.root / 'shared/runtime.php').read_bytes(), b'new')
        receipt = common.read(self.job / 'publication-receipt.json')
        self.assertEqual(receipt['status'], 'rolled_back_verified')
        with self.assertRaises(host.PublicationError): self.store.preflight()
        self.assertEqual(self.store.preflight(self.new)['candidate_equivalent_drift'][0]['path'], 'shared/runtime.php')

    def test_unqualified_source_drift_remains_blocked(self):
        (self.root / 'shared/runtime.php').write_bytes(b'not the candidate')
        with self.assertRaisesRegex(host.PublicationError, 'differs from qualification'):
            self.publish()

    def test_verified_rollback_retries_without_replacing_recovery_archive(self):
        def fail(index, name):
            if index == 0: raise RuntimeError('injected')
        with self.assertRaises(RuntimeError): self.publish(fail)
        checksum = host.sha(self.job / 'rollback.tar')
        self.assertEqual(self.publish()['status'], 'published_verified')
        self.assertEqual(host.sha(self.job / 'rollback.tar'), checksum)

    def test_crash_recovers_before_any_retry(self):
        class Crash(BaseException): pass
        def crash(index, name):
            if index == 0: raise Crash()
        with self.assertRaises(Crash): self.publish(crash)
        receipt = self.publish()
        self.assertEqual(receipt['status'], 'rolled_back_verified')
        self.assertEqual(self.store.preflight()['manifest_sha256'], self.previous)

    def test_unknown_interrupted_bytes_are_never_overwritten(self):
        class Crash(BaseException): pass
        def crash(index, name):
            if index == 0: raise Crash()
        with self.assertRaises(Crash): self.publish(crash)
        (self.root / 'shared/runtime.php').write_bytes(b'unknown external write')
        with self.assertRaises(host.PublicationError): self.publish()
        self.assertEqual(common.read(self.job / 'publication-receipt.json')['status'], 'uncertain')
        self.assertEqual((self.root / 'shared/runtime.php').read_bytes(), b'unknown external write')

    def test_path_traversal_symlinks_and_site_paths_rejected(self):
        for name in ('../other', 'secrets/key', '/home/site/wp-config.php', 'runtime/state', 'themes/client/style.css'):
            with self.assertRaises(host.PublicationError): host.allowed(name)
        (self.root / 'shared/escape.php').symlink_to(self.base / 'outside')
        with self.assertRaises(host.PublicationError): host.safe(self.root, 'shared/escape.php')

    def test_existing_qualified_source_metadata_is_allowed_but_credentials_are_not(self):
        self.assertEqual(str(host.allowed('mu-plugins/component/.mrn-qa.env')),
                         'mu-plugins/component/.mrn-qa.env')
        self.assertEqual(str(host.allowed('themes/mrn-base-stack/.stylelintrc.json')),
                         'themes/mrn-base-stack/.stylelintrc.json')
        for name in ('mu-plugins/component/.env','themes/mrn-base-stack/.git/config',
                     'shared/.npmrc','secrets/settings.json'):
            with self.assertRaises(host.PublicationError): host.allowed(name)

    def test_private_transfer_cannot_rebind_immutable_destination(self):
        filename = 'source.tar'; target = self.job / filename; target.write_bytes(b'old')
        checksum = hashlib.sha256(b'new').hexdigest()
        (self.job / (filename + '.incoming-' + checksum)).write_bytes(b'new')
        with self.assertRaises(host.PublicationError): self.store.accept_artifact(self.release, filename, checksum)
        self.assertEqual(target.read_bytes(), b'old')


class QualificationContracts(unittest.TestCase):
    def test_candidate_identity_separates_source_history_without_payload_changes(self):
        first = {'material_sha256': 'a' * 64, 'source_vector_sha256': 'b' * 64}
        newer = {**first, 'source_vector_sha256': 'c' * 64}
        changed = {**first, 'material_sha256': 'd' * 64}
        self.assertEqual(build.release_identity(first), build.release_identity(dict(first)))
        self.assertNotEqual(build.release_identity(first), build.release_identity(newer))
        self.assertNotEqual(build.release_identity(first), build.release_identity(changed))
        self.assertRegex(build.release_identity(first), r'^[a-f0-9]{12}$')

    def test_same_material_new_source_does_not_reuse_the_old_promotion_branch(self):
        branches = []
        with tempfile.TemporaryDirectory() as temporary:
            for vector in ('b' * 64, 'c' * 64):
                metadata = {'release_id': '2026.11.12-fleet-auto-123456abcdef',
                            'snapshot': {'material_sha256': 'a' * 64,
                                         'source_vector_sha256': vector}}
                with patch.object(coordinator, 'git', return_value='d' * 40), \
                     patch.object(coordinator, 'run', side_effect=['[]', 'https://github.com/mrnwebdesigns/MRN/pull/426']), \
                     patch.object(coordinator, 'git_network') as push:
                    self.assertEqual(coordinator.propose(Path('.'), Path(temporary), metadata), 426)
                    branches.append(push.call_args.args[-1])
            self.assertNotEqual(branches[0], branches[1])
            self.assertNotIn(':refs/heads/codex/fleet-promotion-' + 'a' * 12, branches[0])

    def test_candidate_retry_requires_the_same_source_marker_and_head(self):
        snapshot = {'material_sha256': 'a' * 64, 'source_vector_sha256': 'b' * 64}
        metadata = {'snapshot': snapshot}
        original = {'number': 426, 'state': 'OPEN', 'headRefOid': 'c' * 40,
                    'body': 'MRN_FLEET_SOURCE_VECTOR=' + 'b' * 64}
        for replacement in ({}, {'headRefOid': 'd' * 40}, {'body': 'foreign source'},
                            {'number': 427, 'body': ''}):
            existing = {**original, **replacement}
            with self.subTest(replacement=replacement), \
                 patch.object(coordinator, 'git', return_value='c' * 40), \
                 patch.object(coordinator, 'run', return_value=json.dumps([existing])), \
                 patch.object(coordinator, 'git_network') as push:
                if replacement:
                    with self.assertRaisesRegex(common.ReleaseError, 'ownership/source identity'):
                        coordinator.propose(Path('.'), Path('.'), metadata)
                else:
                    self.assertEqual(coordinator.propose(Path('.'), Path('.'), metadata), 426)
                push.assert_not_called()

    def test_accepted_qa_engine_revision_is_a_source_and_material_input(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); repo = root / 'MRN'; repo.mkdir()
            (root / 'MRN-qa-engine').mkdir()
            def git(_root, *args):
                return '' if args[0] == 'ls-files' else 'a' * 40
            with patch.object(build, 'roster', return_value=[]), \
                 patch.object(build.lock_tool, 'parse_theme_manifest', return_value=[]), \
                 patch.object(build, 'git', side_effect=git), \
                 patch.object(build, 'read', return_value={'plugins': []}), \
                 patch.object(build, 'file_hash', return_value='a' * 64), \
                 patch.object(build, 'clean_main', return_value='b' * 40) as engine:
                first = build.snapshot(repo, root / 'plugins', {'held_defaults': {}})
                engine.return_value = 'c' * 40
                second = build.snapshot(repo, root / 'plugins', {'held_defaults': {}})
            self.assertEqual(first['refs']['MRN-qa-engine'], 'b' * 40)
            self.assertEqual(first['material']['qualification_tools'], {'MRN-qa-engine': 'b' * 40})
            self.assertNotEqual(first['material_sha256'], second['material_sha256'])
            self.assertNotEqual(first['source_vector_sha256'], second['source_vector_sha256'])

    def test_shared_loader_and_canonical_deployment_contract_changes_trigger_release(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); repo = root / 'MRN'; repo.mkdir()
            (root / 'MRN-qa-engine').mkdir()
            tracked = ('tools/site-deploy/release-bootstrap.php',
                       'stack/server-config/headers.conf', 'notes/unrelated.md')
            for name in tracked:
                path = repo / name; path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('original')

            def git(_root, *args):
                if args[0] != 'ls-files':
                    return 'a' * 40
                scopes = args[1:]
                return '\n'.join(name for name in tracked if not scopes or any(
                    build.promotion.path_matches(name, scope) for scope in scopes))

            with patch.object(build, 'BOOTSTRAP_FILES', ()), \
                 patch.object(build, 'roster', return_value=[]), \
                 patch.object(build.lock_tool, 'parse_theme_manifest', return_value=[]), \
                 patch.object(build, 'git', side_effect=git), \
                 patch.object(build, 'read', return_value={'plugins': []}), \
                 patch.object(build, 'clean_main', return_value='b' * 40):
                first = build.snapshot(repo, root / 'plugins', {'held_defaults': {}})
                self.assertEqual(set(first['material']['contracts']), set(tracked[:2]))
                (repo / tracked[2]).write_text('unrelated documentation changed')
                docs = build.snapshot(repo, root / 'plugins', {'held_defaults': {}})
                self.assertEqual(first['material_sha256'], docs['material_sha256'])
                previous = docs
                for name in tracked[:2]:
                    (repo / name).write_text('accepted deployment contract changed')
                    changed = build.snapshot(repo, root / 'plugins', {'held_defaults': {}})
                    self.assertNotEqual(previous['material_sha256'], changed['material_sha256'])
                    self.assertEqual(first['material']['units'], changed['material']['units'])
                    previous = changed

            classified = build.promotion.classify_changes(list(tracked), {'components': []},
                                                          {'components': [], 'themes': []})
            self.assertEqual(classified['deployment_contracts'], sorted(tracked[:2]))
            self.assertEqual(classified['other_changes'], [tracked[2]])

    def test_mainwp_recipe_preserves_qualified_runtime_and_rejects_tooling_or_changed_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary); source = base / 'mrn-mainwp-operations-api'
            (source / 'artifacts').mkdir(parents=True)
            names = ('mrn-mainwp-operations-api.php', 'README.md', 'child/code-files.php',
                     'child/code-storage.php', 'child/code-storage-qualify.php',
                     'contracts/content-management-v1.json', 'contracts/content-core-read-v1.json',
                     'vendor/mrn-jwt/JWT.php', 'vendor/mrn-jwt/LICENSE')
            files = {name: b'accepted runtime' for name in names}
            for name, data in {**files, 'tools/build-jwt.php': b'development tool'}.items():
                path = source / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(data)
            commit = 'a' * 40; slug = 'mrn-mainwp-operations-api'
            archive = source / 'artifacts' / (slug + '-0.13.4-' + commit[:12] + '.zip')
            row = {'slug': slug, 'repository': slug, 'relative_source': '.'}
            def package(payload, override=None):
                build.fleet.deterministic_zip(archive, {slug + '/' + n: d for n, d in payload.items()})
                receipt = {'source_commit': commit, 'version': '0.13.4', 'package': archive.name,
                           'plugin_main_file': slug + '/' + slug + '.php',
                           'sha256': common.file_hash(archive),
                           'files': {n: common.digest(d) for n, d in payload.items()}}
                common.write(archive.with_suffix('.manifest.json'), {**receipt, **(override or {})})
            def git(_root, *args):
                return '' if args[0] == 'status' else commit
            with patch.object(build, 'git', side_effect=git), \
                 patch.object(build.lock_tool, 'read_header_version', return_value='0.13.4'), \
                 patch.object(build, 'run'):
                package(files)
                self.assertEqual(build.plugin_payload(row, base, base), files)
                for payload, override in (({**files, 'child/code-files.php': b'changed'}, None),
                                          ({**files, 'tools/build-jwt.php': b'development tool'}, None),
                                          (files, {'sha256': '0' * 64})):
                    package(payload, override)
                    with self.assertRaises(common.ReleaseError): build.plugin_payload(row, base, base)
            with patch.object(build, 'git', return_value=' M plugin.php'), patch.object(build, 'run') as run:
                with self.assertRaises(common.ReleaseError): build.plugin_payload(row, base, base)
                run.assert_not_called()

    def test_category_recipe_preserves_runtime_and_rejects_changed_or_development_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); source = root / 'category-visibility'
            (source / 'build').mkdir(parents=True)
            files = {'category-visibility.php': b'<?php /* Version: 1.1.0 */',
                     'uninstall.php': b'<?php', 'readme.txt': b'Stable tag: 1.1.0',
                     'assets/admin.js': b'accepted runtime'}
            row = {'slug': 'category-visibility', 'repository': 'category-visibility',
                   'relative_source': '.'}
            archive = source / 'build/category-visibility-1.1.0.zip'
            def write(payload):
                with zipfile.ZipFile(archive, 'w') as output:
                    for name, data in payload.items():
                        output.writestr('category-visibility/' + name, data)
            def git(_root, *args):
                return '' if args[0] == 'status' else 'a' * 40
            with patch.object(build, 'git', side_effect=git), \
                 patch.object(build, 'git_files', return_value={**files, 'tests/fixture.php': b'test'}), \
                 patch.object(build.lock_tool, 'read_header_version', return_value='1.1.0'), \
                 patch.object(build, 'run'):
                write(files)
                self.assertEqual(build.plugin_payload(row, root, root), files)
                write({**files, 'assets/admin.js': b'uncommitted bytes'})
                with self.assertRaises(common.ReleaseError): build.plugin_payload(row, root, root)
                write({**files, 'tests/fixture.php': b'test'})
                with self.assertRaises(common.ReleaseError): build.plugin_payload(row, root, root)
            with patch.object(build, 'git', return_value=' M plugin.php'), \
                 patch.object(build, 'run') as execute:
                with self.assertRaises(common.ReleaseError): build.plugin_payload(row, root, root)
                execute.assert_not_called()

    def test_qualification_runs_in_its_own_project_directory(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary)
            qualify.execute([sys.executable,'-c',"from pathlib import Path; Path('marker').write_text('owned')"],
                            root/'check.log',cwd=root)
            self.assertEqual((root/'marker').read_text(),'owned')

    def test_required_runtime_rows_cannot_be_skipped(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'qa.md'
            report.write_text('**Release QA Result: 100% SUCCESS**\n| Accessibility smoke | Skipped | Pass |\n')
            with self.assertRaises(common.ReleaseError): qualify.require_engine_pass(report, runtime=True)

    def test_form_success_rejects_enabled_new_site_before_submitting_or_running_qa(self):
        native = SimpleNamespace(
            inventory={'plugins': {'mrn-form-success/mrn-form-success.php': '0.1.2'}},
            url='http://127.0.0.1:12345',
            php=lambda body: {'settings': {'enabled': True, 'diagnostics': False, 'forms': []},
                              'script': False, 'woocommerce': False})
        with patch.object(qualify, 'execute') as execute:
            with self.assertRaisesRegex(common.ReleaseError, 'inactive'):
                qualify.qualify_form_success(native, '.', {}, '.', {})
            execute.assert_not_called()

    def test_form_success_rejects_remote_fixture_before_any_runtime_access(self):
        native = SimpleNamespace(
            inventory={'plugins': {'mrn-form-success/mrn-form-success.php': '0.1.2'}},
            url='https://example.invalid')
        with self.assertRaisesRegex(common.ReleaseError, 'loopback'):
            qualify.qualify_form_success(native, '.', {}, '.', {})

    def test_deterministic_build_mismatch_blocks(self):
        with tempfile.TemporaryDirectory() as temporary:
            first = Path(temporary) / 'first'; first.write_bytes(b'first')
            second = Path(temporary) / 'second'; second.write_bytes(b'second')
            with self.assertRaises(common.ReleaseError):
                coordinator.deterministic({'fleet': first, 'bootstrap_archive': first},
                                          {'fleet': second, 'bootstrap_archive': second})

    def test_fixture_zip_cannot_escape_or_contain_symlinks(self):
        with tempfile.TemporaryDirectory() as temporary:
            archive = Path(temporary) / 'unsafe.zip'
            for name, mode in (('../wp-config.php', 0o644), ('wordpress/link', 0o120777)):
                with zipfile.ZipFile(archive, 'w') as stream:
                    item = zipfile.ZipInfo(name); item.external_attr = mode << 16; stream.writestr(item, b'x')
                with self.assertRaises(common.ReleaseError): fixture.extract(archive, Path(temporary) / 'output')

    def test_immutable_zip_envelope_preserved_when_source_matches(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); repo = root / 'repo'; repo.mkdir()
            packages = root / 'inputs'; packages.mkdir()
            source = packages / 'example.zip'
            files = {'example.php': b'<?php /* Plugin Name: Example\nVersion: 1.0.0 */'}
            with zipfile.ZipFile(source, 'w') as archive:
                archive.writestr('example/example.php', files['example.php'])
            lock = {'plugins': [{'slug': 'example', 'version': '1.0.0', 'package': 'example.zip',
                                 'main_file': 'example/example.php', 'source': {'type': 'git', 'commit': 'a'*40},
                                 'sha256': common.file_hash(source), 'size_bytes': source.stat().st_size}]}
            source_row = {'slug': 'example', 'repository': 'MRN', 'relative_source': 'example'}
            def read(path): return lock if Path(path).name == 'bootstrap-packages.lock.json' else {'releases': []}
            with patch.object(build, 'read', side_effect=read), patch.object(build, 'roster', return_value=[source_row]), \
                 patch.object(build, 'git_files', return_value=files), \
                 patch.object(build.lock_tool, 'read_header_version', return_value='1.0.0'):
                result = build.default_packages(repo, root, {'held_defaults': {}}, packages, root / 'out')
            self.assertEqual(result, lock)
            self.assertEqual((root / 'out/example.zip').read_bytes(), source.read_bytes())

    def test_duplicate_plugin_archive_members_are_rejected(self):
        import warnings
        with tempfile.TemporaryDirectory() as temporary:
            path=Path(temporary)/'duplicate.zip'
            with warnings.catch_warnings(record=True) as observed:
                with zipfile.ZipFile(path,'w') as archive:
                    archive.writestr('example/plugin.php',b'first')
                    archive.writestr('example/plugin.php',b'second')
                self.assertTrue(observed)
            with self.assertRaises(common.ReleaseError): build.package_files(path,'example')

    def test_new_git_default_rebuild_requires_exact_locked_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            files = {'example.php': b'<?php /* Plugin Name: Example\nVersion: 1.0.0 */'}
            archive = root / 'locked.zip'
            build.fleet.deterministic_zip(archive, {'example/' + k: v for k, v in files.items()})
            lock = {'plugins': [{'slug': 'example', 'version': '1.0.0', 'package': 'example.zip',
                                 'main_file': 'example/example.php', 'source': {'type': 'git'},
                                 'sha256': common.file_hash(archive), 'size_bytes': archive.stat().st_size}]}
            def read(path): return lock if Path(path).name == 'bootstrap-packages.lock.json' else {'releases': []}
            with patch.object(build, 'read', side_effect=read), \
                 patch.object(build, 'roster', return_value=[{'slug': 'example', 'repository': 'MRN', 'relative_source': '.'}]), \
                 patch.object(build, 'git_files', return_value=files), \
                 patch.object(build.lock_tool, 'read_header_version', return_value='1.0.0'):
                result = build.default_packages(root, root, {'held_defaults': {}}, root / 'absent', root / 'out')
                self.assertEqual(result, lock)
                self.assertEqual((root / 'out/example.zip').read_bytes(), archive.read_bytes())
                files['example.php'] += b' changed without a version bump'
                with self.assertRaises(common.ReleaseError):
                    build.default_packages(root, root, {'held_defaults': {}}, root / 'absent', root / 'changed')

    def test_changed_same_version_package_is_rejected(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); inputs = root / 'inputs'; inputs.mkdir()
            package = inputs / 'example.zip'
            with zipfile.ZipFile(package, 'w') as archive: archive.writestr('example/example.php', b'old')
            lock = {'plugins': [{'slug':'example','version':'1.0.0','package':'example.zip',
                 'main_file':'example/example.php','source':{'type':'git'},
                 'sha256':common.file_hash(package),'size_bytes':package.stat().st_size}]}
            def read(path): return lock if Path(path).name == 'bootstrap-packages.lock.json' else {'releases': []}
            with patch.object(build, 'read', side_effect=read), \
                 patch.object(build, 'roster', return_value=[{'slug':'example','repository':'MRN','relative_source':'example'}]), \
                 patch.object(build, 'git_files', return_value={'example.php':b'new'}), \
                 patch.object(build.lock_tool, 'read_header_version', return_value='1.0.0'):
                with self.assertRaises(common.ReleaseError):
                    build.default_packages(root, root, {'held_defaults':{}}, inputs, root/'out')



class CoordinatorBoundaries(unittest.TestCase):
    def test_category_analysis_uses_locked_tools_and_refuses_foreign_vendor(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary); repo = base / 'MRN'; repo.mkdir()
            (repo / 'vendor').mkdir(); (repo / 'composer.lock').write_text('{}')
            standalone = base / 'plugins'; category = standalone / 'category-visibility'
            category.mkdir(parents=True)
            settings = {'qualification': {'composer': 'composer'}}
            with patch.object(coordinator, 'link_mirrors'), patch.object(coordinator, 'run') as run, \
                 patch.object(coordinator, 'roster', return_value=[]), \
                 patch.object(coordinator, 'git_network'), patch.object(coordinator, 'clean_main'), \
                 patch.object(coordinator, 'git', return_value=str(category / '.git/info/exclude')):
                coordinator.dependencies(repo, standalone, settings)
                self.assertEqual((category / 'vendor').resolve(), (repo / 'vendor').resolve())
                self.assertEqual(run.call_args_list[0].args[0][1], 'install')
                self.assertEqual(run.call_args_list[0].kwargs['cwd'], repo)
                self.assertIn('/vendor', (category / '.git/info/exclude').read_text())
                (category / 'vendor').unlink(); (category / 'vendor').mkdir()
                with self.assertRaises(common.ReleaseError):
                    coordinator.dependencies(repo, standalone, settings)

    def test_component_analysis_installs_its_existing_lock_and_reuses_cli_symbols(self):
        with tempfile.TemporaryDirectory() as temporary:
            base = Path(temporary); repo = base / 'MRN'; repo.mkdir()
            (repo / 'vendor').mkdir(); (repo / 'composer.lock').write_text('{}')
            standalone = base / 'plugins'
            guardrails = standalone / 'mrn-ai-guardrails'; guardrails.mkdir(parents=True)
            (guardrails / 'composer.lock').write_text('{}')
            control = standalone / 'mrn-wp-control'; control.mkdir()
            rows = [{'repository': 'mrn-ai-guardrails'}, {'repository': 'mrn-wp-control'}]
            settings = {'qualification': {'composer': 'composer'}}
            with patch.object(coordinator, 'link_mirrors'), patch.object(coordinator, 'run') as run, \
                 patch.object(coordinator, 'roster', return_value=rows), \
                 patch.object(coordinator, 'git_network'), patch.object(coordinator, 'clean_main'), \
                 patch.object(coordinator, 'git', return_value=str(control / '.git/info/exclude')):
                coordinator.dependencies(repo, standalone, settings)
                installs = [call.kwargs['cwd'] for call in run.call_args_list if call.args[0][1] == 'install']
                self.assertEqual(installs, [repo, guardrails])
                self.assertEqual((control / 'vendor').resolve(), (repo / 'vendor').resolve())
                self.assertIn('/vendor', (control / '.git/info/exclude').read_text())

    def test_publication_accepts_sealed_json_paths_and_verifies_public_readback(self):
        for serialized in (False, True):
            with self.subTest(serialized=serialized), tempfile.TemporaryDirectory() as temporary:
                root=Path(temporary);repo=root/'repo';job=root/'job';bootstrap=root/'bootstrap'
                (repo/'stack/manifests').mkdir(parents=True);job.mkdir();(bootstrap/'themes').mkdir(parents=True)
                common.write(repo/'stack/manifests/stack-release.lock.json',
                             {'themes':[{'slug':'mrn-base-stack','version':'1.0.0'}]})
                (bootstrap/'bootstrap-bundle.json').write_bytes(b'{}')
                (bootstrap/'themes/mrn-base-stack.zip').write_bytes(b'ordinary parent fixture')
                built={'bootstrap':bootstrap,'proof':{'lock_sha256':'a'*64}}
                for key in ('bootstrap_archive','fleet','optional_archive','site_release_runner'):
                    built[key]=root/(key+'.tar');built[key].write_bytes(key.encode())
                if serialized:
                    built={k:str(v) if isinstance(v,Path) else v for k,v in built.items()}
                merged='b'*40;metadata={'release_id':'2026.10.12-fleet-auto-123456abcdef',
                                       'snapshot':{'refs':{'MRN':merged}}}
                def remote(settings,operation,*args):
                    if operation=='receipt':return {'status':'not_started'}
                    if operation=='preflight-candidate':return {'manifest_sha256':'c'*64}
                    if operation=='publish':return {'status':'published_verified','lock_sha256':'a'*64}
                    return {}
                def command(arguments,**kwargs):
                    if arguments[:2]==['gh','api']:return json.dumps({'object':{'sha':merged}})
                    if arguments[:3]==['gh','release','download']:
                        destination=Path(arguments[arguments.index('--dir')+1])
                        for name in ('mrn-base-stack-1.0.0.zip','stack-release.lock.json','SHA256SUMS.txt'):
                            (destination/name).write_bytes((job/name).read_bytes())
                    return ''
                with patch.object(coordinator,'remote_host',side_effect=remote), \
                     patch.object(coordinator,'assert_refs'),patch.object(coordinator,'transfer') as transfer, \
                     patch.object(coordinator,'run',side_effect=command), \
                     patch.object(coordinator.subprocess,'run',return_value=type('Result',(),{'returncode':1})()):
                    result=coordinator.publish({'source_host':'mrndev-stack-manager'},repo,job,built,
                                               {'status':'pass','site_release_runner_sha256':common.file_hash(built['site_release_runner'])},metadata,merged)
                self.assertIn(coordinator.SITE_RELEASE_RUNNER, [call.args[-1] for call in transfer.call_args_list])
                self.assertEqual(result['status'],'published_verified')
                publication=common.read(job/'publication.json')
                self.assertEqual(publication['status'],'pass')
                self.assertEqual(set(publication['public_checksums']),
                                 {'mrn-base-stack-1.0.0.zip','stack-release.lock.json','SHA256SUMS.txt'})

    def test_qualified_cache_retains_bytes_without_advancing_fleet_and_rejects_rebinding(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);repo=root/'repo';canonical=root/'canonical'
            manifests=repo/'stack/manifests';manifests.mkdir(parents=True);canonical.mkdir()
            artifact=repo/'releases/stack-plugins/example.zip';artifact.parent.mkdir(parents=True)
            artifact.write_bytes(b'qualified immutable bytes')
            package={'path':'releases/stack-plugins/example.zip','sha256':common.file_hash(artifact)}
            common.write(manifests/'stack-plugin-releases.json',{'releases':[{'package':package}]})
            settings={'canonical_repo':str(canonical)}
            with self.assertRaises(common.ReleaseError):
                coordinator.cache_qualified_packages(settings,repo,{'status':'fail'})
            coordinator.cache_qualified_packages(settings,repo,{'status':'pass'})
            cached=canonical/package['path']
            self.assertEqual(cached.read_bytes(),artifact.read_bytes())
            self.assertFalse((canonical/'releases/fleet-ready/current.json').exists())
            coordinator.cache_qualified_packages(settings,repo,{'status':'pass'})
            cached.write_bytes(b'foreign bytes')
            with self.assertRaises(common.ReleaseError):
                coordinator.cache_qualified_packages(settings,repo,{'status':'pass'})
            self.assertEqual(cached.read_bytes(),b'foreign bytes')

    def test_cache_rejects_unregistered_bytes_and_paths_outside_release_store(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);artifact=root/'source.zip';artifact.write_bytes(b'qualified')
            settings={'canonical_repo':str(root/'canonical')}
            for package in ({'path':'releases/stack-plugins/example.zip','sha256':'0'*64},
                            {'path':'wp-content/plugins/example.zip','sha256':common.file_hash(artifact)}):
                with self.assertRaises(common.ReleaseError):
                    coordinator.cache_registered_package(settings,artifact,package)
            self.assertFalse((root/'canonical').exists())

    def test_same_source_with_different_zip_envelopes_preserves_registered_optional_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);repo=root/'repo';job=root/'job';manifests=repo/'stack/manifests'
            manifests.mkdir(parents=True);(job/'packages').mkdir(parents=True)
            files={'mrn-example.php':b'<?php /* Plugin Name: Fixture\nVersion: 1.0.0 */'}
            legacy=root/'legacy.zip';current=job/'packages/default.zip'
            with zipfile.ZipFile(legacy,'w',compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr('mrn-example/mrn-example.php',files['mrn-example.php'])
            build.fleet.deterministic_zip(current,{'mrn-example/'+k:v for k,v in files.items()})
            self.assertNotEqual(common.file_hash(current),common.file_hash(legacy))
            entry={'slug':'mrn-example','version':'1.0.0','runtime_type':'standard-plugin',
                   'target_tier':'optional-shared','current_distribution':'standard-bootstrap',
                   'source':{'path':'plugins/mrn-example'}}
            common.write(manifests/'component-catalog.json',{'catalog_updated':'2026-10-09','components':[entry]})
            common.write(manifests/'stack-plugin-releases.json',{'releases':[]})
            common.write(manifests/'optional-plugin-releases.json',{'releases':[
                {'slug':'mrn-example','version':'1.0.0','package':{'path':str(legacy),'sha256':common.file_hash(legacy)}}]})
            common.write(manifests/'bootstrap-packages.lock.json',{'plugins':[
                {'slug':'mrn-example','version':'1.0.0','source':{'type':'git'},'package':'default.zip'}]})
            with patch.object(coordinator,'roster',return_value=[{**entry,'repository':'MRN'}]), \
                 patch.object(coordinator,'git',return_value='a'*40),patch.object(coordinator,'plugin_payload',return_value=files):
                coordinator.prepare_registry(repo,root,job)
            record=common.read(manifests/'stack-plugin-releases.json')['releases'][0]
            self.assertEqual((repo/record['package']['path']).read_bytes(),legacy.read_bytes())
            self.assertEqual(build.package_files(current,'mrn-example'),files)

    def test_mainwp_registration_preserves_its_component_owned_zip_envelope(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary); repo = root / 'repo'; source = root / 'mrn-mainwp-operations-api'
            manifests = repo / 'stack/manifests'; manifests.mkdir(parents=True)
            (source / 'artifacts').mkdir(parents=True)
            slug = 'mrn-mainwp-operations-api'; commit = 'a' * 40
            files = {slug + '.php': b'accepted runtime'}
            archive = source / 'artifacts' / (slug + '-0.13.4-' + commit[:12] + '.zip')
            with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as output:
                output.writestr(slug + '/' + slug + '.php', files[slug + '.php'])
            common.write(archive.with_suffix('.manifest.json'), {'sha256': common.file_hash(archive)})
            entry = {'slug': slug, 'version': '0.13.4', 'runtime_type': 'standard-plugin',
                     'target_tier': 'dashboard-only', 'current_distribution': 'dashboard-only',
                     'source': {'path': str(source)}}
            for name, data in [('component-catalog.json', {'catalog_updated': '2026-10-13', 'components': [entry]}),
                               ('stack-plugin-releases.json', {'releases': []}),
                               ('optional-plugin-releases.json', {'releases': []}),
                               ('bootstrap-packages.lock.json', {'plugins': []})]:
                common.write(manifests / name, data)
            with patch.object(coordinator, 'roster', return_value=[{**entry, 'repository': slug}]), \
                 patch.object(coordinator, 'git', return_value=commit), \
                 patch.object(coordinator, 'plugin_payload', return_value=files):
                coordinator.prepare_registry(repo, root, root / 'job')
            record = common.read(manifests / 'stack-plugin-releases.json')['releases'][0]
            self.assertEqual(common.file_hash(repo / record['package']['path']), common.file_hash(archive))

    def test_nonbootstrap_source_is_packaged_registered_and_cannot_rebind_a_version(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo=Path(temporary)/'repo';job=Path(temporary)/'job'
            manifests=repo/'stack/manifests';manifests.mkdir(parents=True);job.mkdir()
            common.write(manifests/'stack-plugin-releases.json',{'releases':[]})
            common.write(manifests/'optional-plugin-releases.json',{'releases':[]})
            common.write(manifests/'bootstrap-packages.lock.json',{'plugins':[]})
            entry={'slug':'mrn-example','version':'1.0.0','runtime_type':'standard-plugin',
                   'target_tier':'optional-shared','current_distribution':'catalog-only',
                   'source':{'path':'plugins/mrn-example'}}
            common.write(manifests/'component-catalog.json',{'catalog_updated':'2026-10-09','components':[entry]})
            row={**entry,'repository':'MRN','relative_source':'plugins/mrn-example'}
            files={'mrn-example.php':b'<?php /* Plugin Name: Fixture\nVersion: 1.0.0 */'}
            with patch.object(coordinator,'roster',return_value=[row]), \
                 patch.object(coordinator,'git',return_value='a'*40), \
                 patch.object(coordinator,'plugin_payload',return_value=files):
                coordinator.prepare_registry(repo,Path(temporary),job)
                registry=common.read(manifests/'stack-plugin-releases.json')
                record=registry['releases'][0]
                self.assertEqual(record['current_distribution'],'catalog-only')
                self.assertEqual(build.package_files(repo/record['package']['path'],'mrn-example'),files)
                self.assertEqual(common.read(manifests/'optional-plugin-releases.json')['releases'],[record])
                # Re-run on the same bytes preserves the immutable envelope.
                coordinator.prepare_registry(repo,Path(temporary),job,repo)
                self.assertEqual(common.read(manifests/'stack-plugin-releases.json'),registry)
                files['mrn-example.php']+=b' changed'
                with self.assertRaises(common.ReleaseError):coordinator.prepare_registry(repo,Path(temporary),job,repo)

    def test_missing_optional_distribution_cannot_be_published(self):
        # A matching Fleet/default bundle cannot substitute for omitted
        # independently released plugin bytes.
        with tempfile.TemporaryDirectory() as temporary:
            first=Path(temporary)/'a';second=Path(temporary)/'b'
            first.write_bytes(b'same');second.write_bytes(b'different')
            with self.assertRaises(common.ReleaseError):
                coordinator.deterministic({'fleet':first,'bootstrap_archive':first,'optional_archive':first,'site_release_runner':first},
                    {'fleet':first,'bootstrap_archive':first,'optional_archive':second,'site_release_runner':first})

    def test_superseded_worker_proposal_is_closed_but_foreign_proposal_is_preserved(self):
        for own in (True,False):
            with tempfile.TemporaryDirectory() as temporary:
                state=Path(temporary);job=state/'jobs/test';job.mkdir(parents=True)
                common.write(state/'active.json',{'job':str(job)})
                progress={'phase':'proposed','repo':'fixture','pr':123,
                          'metadata':{'snapshot':{'source_vector_sha256':'a'*64}}}
                common.write(job/'progress.json',progress)
                proposal={'state':'OPEN','headRefOid':('b'*40 if own else 'c'*40),
                          'body':'MRN_FLEET_SOURCE_VECTOR='+'a'*64}
                with patch.object(coordinator,'verify_seal'),patch.object(coordinator,'git',return_value='b'*40), \
                     patch.object(coordinator,'run',return_value=json.dumps(proposal)) as calls:
                    if own:
                        coordinator.failure({'state_root':str(state),'report_failures':False},
                            common.ReleaseError('superseded: newer accepted source'))
                        self.assertFalse((state/'active.json').exists())
                        self.assertEqual(calls.call_args_list[-1].args[0][:3],['gh','pr','close'])
                        self.assertTrue((job/'superseded.json').is_file())
                    else:
                        with self.assertRaises(common.ReleaseError):
                            coordinator.failure({'state_root':str(state),'report_failures':False},
                                common.ReleaseError('superseded: newer accepted source'))
                        self.assertTrue((state/'active.json').exists());self.assertEqual(calls.call_count,1)

    def test_remote_default_ref_is_resolved_and_mrn_main_is_enforced(self):
        with patch.object(coordinator, 'git_network', return_value='ref: refs/heads/main\tHEAD\n'+'a'*40+'\tHEAD'):
            self.assertEqual(coordinator.remote_refs(['MRN']), {'MRN':'a'*40})
        with patch.object(coordinator, 'git_network', return_value='ref: refs/heads/feature\tHEAD\n'+'a'*40+'\tHEAD'):
            with self.assertRaises(common.ReleaseError): coordinator.remote_refs(['MRN'])

    def test_normal_pr_gates_cannot_be_skipped_or_bypassed(self):
        payload={'state':'OPEN','headRefOid':'a'*40,'statusCheckRollup':[
                 {'name':'Code gate','status':'COMPLETED','conclusion':'FAILURE'}]}
        with patch.object(coordinator,'run',return_value=json.dumps(payload)) as run, \
             patch.object(coordinator,'assert_refs'):
            with self.assertRaises(common.ReleaseError): coordinator.accept_proposal(Path('.'), 1, {})
            self.assertEqual(run.call_count,1)
        payload['statusCheckRollup'][0]['name']='Unrelated gate';payload['statusCheckRollup'][0]['conclusion']='SUCCESS'
        with patch.object(coordinator,'run',return_value=json.dumps(payload)) as run, \
             patch.object(coordinator,'assert_refs'):
            with self.assertRaises(common.ReleaseError): coordinator.accept_proposal(Path('.'),1,{})
            self.assertEqual(run.call_count,1)

    def test_completed_rehearsal_resumes_without_rebuilding_or_publishing(self):
        with tempfile.TemporaryDirectory() as temporary:
            state=Path(temporary);state.chmod(0o700)
            job=state/'jobs/example';job.mkdir(parents=True)
            repo=job/'repos/MRN';(repo/'stack/manifests').mkdir(parents=True)
            bootstrap=job/'bootstrap';bootstrap.mkdir()
            for path in (job/'fleet.zip',job/'bootstrap.tar',job/'optional.tar',job/'runner.tar',bootstrap/'bootstrap-bundle.json',repo/'stack/manifests/stack-release.lock.json'):
                path.write_bytes(b'fixture')
            checksum=common.file_hash(job/'fleet.zip')
            progress={'phase':'qualified','repo':str(repo),'standalone':str(job/'repos/MRN-plugins'),
                      'metadata':{'snapshot':{'refs':{'MRN-qa-engine':'b'*40}},'release_id':'fixture'},
                      'built':{'fleet':str(job/'fleet.zip'),'bootstrap_archive':str(job/'bootstrap.tar'),
                               'optional_archive':str(job/'optional.tar'),'site_release_runner':str(job/'runner.tar'),
                               'bootstrap':str(bootstrap),'proof':{'lock_sha256':checksum}},
                      'qualified':{'status':'pass','fleet_sha256':checksum,'bootstrap_sha256':checksum,
                                   'optional_sha256':checksum,'lock_sha256':checksum,
                                   'site_release_runner_sha256':checksum}}
            coordinator.seal(job,progress);common.write(state/'active.json',{'job':str(job)})
            with patch.object(coordinator,'publish') as publish, patch.object(coordinator,'build_all') as build:
                result=coordinator.once({'state_root':str(state),'qualification':{},'publish':False})
                self.assertEqual(result['status'],'qualified_rehearsal');publish.assert_not_called();build.assert_not_called()
            legacy = json.loads(json.dumps(progress));legacy['metadata']['snapshot']['refs'] = {}
            coordinator.seal(job, legacy)
            with self.assertRaisesRegex(common.ReleaseError, 'superseded: qualification toolchain'):
                coordinator.once({'state_root':str(state),'qualification':{},'publish':False})
            coordinator.seal(job, progress)
            (job/'fleet.zip').write_bytes(b'changed')
            with self.assertRaises(common.ReleaseError): coordinator.once({'state_root':str(state),'qualification':{},'publish':True})

    def test_known_mirror_links_are_local_state_without_hiding_source_changes(self):
        with tempfile.TemporaryDirectory() as temporary:
            repo=Path(temporary)/'repo';repo.mkdir()
            subprocess=__import__('subprocess')
            subprocess.run(['git','init','-q',str(repo)],check=True)
            standalone=Path(temporary)/'plugins';(standalone/'example').mkdir(parents=True)
            rows=[{'repository':'example','slug':'example','relative_source':'.'}]
            with patch.object(coordinator,'roster',return_value=rows):
                coordinator.link_mirrors(repo,standalone)
            self.assertEqual(common.git(repo,'status','--porcelain'),'')
            (repo/'unrelated.txt').write_text('preserve')
            self.assertIn('unrelated.txt',common.git(repo,'status','--porcelain'))
            with patch.object(coordinator,'roster',return_value=rows):
                coordinator.link_mirrors(repo,standalone)
            self.assertEqual((repo/'unrelated.txt').read_text(),'preserve')

    def test_service_does_not_inherit_app_credentials_or_site_overrides(self):
        import importlib.util
        spec=importlib.util.spec_from_file_location('fleet_launcher',Path(__file__).resolve().parents[1]/'launcher.py')
        launcher=importlib.util.module_from_spec(spec);spec.loader.exec_module(launcher)
        env=launcher.service_environment({'HOME':'/owner','PATH':'/bin','CONNECTOR_KEY':'fixture',
                 'MRN_QA_SITE_URL':'https://example.invalid','GH_TOKEN':'fixture'})
        self.assertEqual(env,{'HOME':'/owner','PATH':'/bin'})

    def test_launchagent_runs_only_the_source_launcher(self):
        import importlib.util
        spec=importlib.util.spec_from_file_location('fleet_install',Path(__file__).resolve().parents[1]/'install.py')
        install=importlib.util.module_from_spec(spec);spec.loader.exec_module(install)
        value=install.definition('/python','/launcher','/config',Path('/state'),'/bin')
        self.assertEqual(value['StartInterval'],300)
        self.assertEqual(value['ProgramArguments'],['/python','/launcher','/config'])
        self.assertNotIn('site',json.dumps(value))


class GeneratedAnalysisScope(unittest.TestCase):
    def test_real_phpstan_ignores_generated_caches_and_still_checks_source(self):
        import subprocess
        root = Path(__file__).resolve().parents[3]
        binary = root / 'vendor/bin/phpstan'
        if not binary.exists():
            self.skipTest('Install the locked root Composer dependencies for analyzer integration')
        with tempfile.TemporaryDirectory(prefix='mrn-phpstan-scope-') as temporary:
            base = Path(temporary)
            for directory in ('build/phpstan/cache', '.tmp/phpstan/cache'):
                cache = base / 'component' / directory
                cache.mkdir(parents=True)
                (cache / 'generated.php').write_text('<?php this is invalid generated cache;')
            source = base / 'component/runtime.php'
            source.write_text('<?php function mrn_scope_fixture() { mrn_missing_source_function(); }')
            config = base / 'scope.neon'
            config.write_text('includes:\n    - ' + str(root / 'phpstan.neon.dist') +
                              '\nparameters:\n    tmpDir: ' + str(base / 'results') + '\n')
            result = subprocess.run(['php', str(binary), 'analyse', '--no-progress',
                                     '--error-format=json', '--memory-limit=4G',
                                     '--configuration=' + str(config), str(base / 'component')],
                                    cwd=root, capture_output=True, text=True, timeout=120)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            report = json.loads(result.stdout)
            self.assertEqual(report['errors'], [], report)
            self.assertEqual(set(report['files']), {str(source)}, report)
            messages = report['files'][str(source)]['messages']
            self.assertTrue(any('mrn_missing_source_function' in row['message'] for row in messages), report)


if __name__ == '__main__': unittest.main()
