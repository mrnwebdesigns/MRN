#!/usr/bin/env python3
"""Extend the existing current-provider composer only for the explicit SEO fixture."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

PROVIDER = '32cd685e1d50ae7edce98d553446499e9138e08c'
COMPOSER_SHA256 = '5621be1a086b26be3816c988d784071a14db171a2142cb89c6e4ed67f52eda19'


def need(value):
    if not value:
        raise ValueError('SEOPRESS_COMPOSER_REFUSED')


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def verify_package(candidate, output):
    need(git(candidate, 'rev-parse', 'HEAD').decode().strip() == PROVIDER)
    packages = list(output.glob('*.zip'))
    need(len(packages) == 1)
    with zipfile.ZipFile(packages[0]) as archive:
        need(archive.testzip() is None)
        entries = [name for name in archive.namelist() if not name.endswith('/')]
        stamp_name = 'mrn-mainwp-operations-api/release-source.json'
        stamp = json.loads(archive.read(stamp_name))
        need(stamp['source_commit'] == PROVIDER and isinstance(stamp['files'], dict))
        need(set(entries) == {stamp_name} | {'mrn-mainwp-operations-api/' + name for name in stamp['files']})
        for name, expected in stamp['files'].items():
            need(not name.startswith('/') and '..' not in Path(name).parts)
            actual = archive.read('mrn-mainwp-operations-api/' + name)
            need(hashlib.sha256(actual).hexdigest() == expected
                 and actual == git(candidate, 'show', PROVIDER + ':' + name))
    print(json.dumps({'seopress_package_bytes': {'result': 'PASS', 'source_commit': PROVIDER,
                     'runtime_files': len(stamp['files']), 'zip_sha256': hashlib.sha256(packages[0].read_bytes()).hexdigest()}}))


def append_package_proof(source, build, proof):
    # The original redirect belongs to the packager, never the proof subprocess.
    command = build + ' > "$fixture_dir/provider-package.json"'
    need(source.count(command) == 1)
    return source.replace(command, command + proof)


CRON_CONFIG_ANCHORS = (('fixture', 'fixture_extra="define(\'WP_HOME\',\'https://wpcontrol.mrndev.io\');define(\'WP_SITEURL\',\'https://wpcontrol.mrndev.io\');define(\'WP_ENVIRONMENT_TYPE\',\'local\');"', 'docker run -d --name "$fixture_wp"'), ('child', '  child_extra="define(\'WP_HOME\',\'https://child.fixture.example.invalid\');define(\'WP_SITEURL\',\'https://child.fixture.example.invalid\');define(\'WP_ENVIRONMENT_TYPE\',\'local\');"', 'docker run -d --name "$fixture_child_wp"'))

def disable_fixture_cron(source):
    """Disable spawning before the two exact disposable web configurations exist."""
    need(isinstance(source, str) and 'DISABLE_WP_CRON' not in source)
    result = source
    for role, assignment, launch in CRON_CONFIG_ANCHORS:
        # Reject duplicate, moved or altered startup seams rather than patching
        # another execution path. Existing scheduled database data is untouched.
        need(result.splitlines().count(assignment) == 1
             and result.count(role + '_extra=') == 1
             and result.count(launch) == 1)
        position = result.index(assignment)
        need(position < result.index(launch) and assignment.endswith('"'))
        replacement = assignment[:-1] + "define('DISABLE_WP_CRON',true);" + '"'
        result = result.replace(assignment + '\n', replacement + '\n')
        need(result.splitlines().count(replacement) == 1
             and result.index(replacement) < result.index(launch))
    need(result.count("define('DISABLE_WP_CRON',true);") == 2)
    return result


def main():
    if len(sys.argv) == 4 and sys.argv[1] == '--verify-package':
        verify_package(Path(sys.argv[2]).resolve(strict=True), Path(sys.argv[3]).resolve(strict=True))
        return
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['provider-root', 'fixture-root', 'runner-root']:
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--candidate-commit', required=True)
    args = parser.parse_args()
    candidate = args.provider_root.resolve(strict=True)
    need(args.candidate_commit == PROVIDER and git(candidate, 'rev-parse', 'HEAD').decode().strip() == PROVIDER)
    need(not git(candidate, 'status', '--porcelain', '--untracked-files=no').strip())
    composer = candidate / 'tests/runtime/prepare-editorial-compat.py'
    need(hashlib.sha256(composer.read_bytes()).hexdigest() == COMPOSER_SHA256)
    spec = importlib.util.spec_from_file_location('reviewed_provider_composer', composer)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    need(module.authorized_environment(os.environ)
         and os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
         and os.environ.get('MRN_DISPOSABLE_EDITORIAL_SEOPRESS') == '1'
         and os.environ.get('MRN_DISPOSABLE_EDITORIAL_ACF', '0') == '0'
         and os.environ.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0')
    need(os.environ.get('MRN_EDITORIAL_PREVIEW_ONLY') == '1'
         or os.environ.get('MRN_DISPOSABLE_PROTECTED_QA') == '1')
    base = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix='mrn-editorial-seopress-') as private:
        destination = Path(private) / 'fixture'
        destination.mkdir(mode=0o700)
        receipt = module.compose(args.fixture_root.resolve(strict=True), candidate, destination,
                                 args.runner_root.resolve(strict=True) / 'test/fixtures/native-wordpress-image.patch')
        harness = destination / 'tests/runtime/run-dashboard-api.sh'
        text = harness.read_text()
        text = disable_fixture_cron(text)
        anchor = '    docker exec -e MRN_DISPOSABLE_NATIVE_WEB_UID="$child_web_uid" -e MRN_DISPOSABLE_NATIVE_WEB_GID="$child_web_gid" "$fixture_child_cli" wp --allow-root eval-file /fixture-source/native-editorial-child.php\n'
        setup = '    python3 ' + __import__('shlex').quote(str(base / 'setup-seopress-editorial.py')) + ' "$fixture_dir" "$fixture_child_wp" "$fixture_child_cli" ' + __import__('shlex').quote(str(candidate)) + '\n'
        text = module.replace_once(text, anchor, anchor + setup)
        build = 'python3 ' + __import__('shlex').quote(str(candidate / 'tools/package-release.py')) + ' --ref HEAD --output-dir "$fixture_dir/provider-package"'
        proof = '\npython3 ' + __import__('shlex').quote(str(Path(__file__).resolve())) + ' --verify-package ' + __import__('shlex').quote(str(candidate)) + ' "$fixture_dir/provider-package"'
        text = append_package_proof(text, build, proof)
        harness.write_text(text)
        receipt['seopress_extension'] = {'schema': 1, 'composer_sha256': COMPOSER_SHA256,
                                        'base_composition_sha256': receipt['composition_sha256'],
                                        'composition_sha256': hashlib.sha256(harness.read_bytes()).hexdigest(),
                                        'provider_runtime_commit': PROVIDER,
                                        'fixture_cron_disabled_before_boot': True,
                                        'source_pins_unchanged': True, 'production_modified': False}
        print(json.dumps(receipt), flush=True)
        env = dict(os.environ, MRN_DISPOSABLE_NATIVE_DB_HOOK=str(destination / 'tests/runtime/native-db-hook.sh'))
        result = subprocess.run(['bash', str(harness)], env=env)
        raise SystemExit(result.returncode)


if __name__ == '__main__':
    main()
