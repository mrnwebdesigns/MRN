#!/usr/bin/env python3
"""Stage exact leased SEO fixtures into the existing isolated Child only."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

STAGE = 'authority'

def need(value):
    if not value:
        raise ValueError('SEOPRESS_FIXTURE_REFUSED')

def command(args, timeout=120):
    result = subprocess.run(args, capture_output=True, timeout=timeout)
    need(result.returncode == 0 and len(result.stdout) <= 65536 and len(result.stderr) <= 65536)
    return result.stdout

def main():
    global STAGE
    need(len(sys.argv) == 5)
    directory, child_http, child_cli, candidate = sys.argv[1:]
    env = os.environ
    need(env.get('GITHUB_ACTIONS') == 'true' and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
         and env.get('GITHUB_REPOSITORY') == 'mrnwebdesigns/MRN'
         and env.get('GITHUB_REF') == 'refs/heads/codex/enhanced-mcp-workflows'
         and env.get('MRN_DISPOSABLE_EDITORIAL_SEOPRESS') == '1'
         and env.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0'
         and env.get('MRN_DISPOSABLE_EDITORIAL_ACF', '0') == '0')
    need(os.environ.get('MRN_EDITORIAL_PREVIEW_ONLY') == '1'
         or os.environ.get('MRN_DISPOSABLE_PROTECTED_QA') == '1')
    need(re.fullmatch(r'mrn-api-[0-9]+-[0-9]+-child-wp', child_http)
         and child_cli == child_http[:-2] + 'cli')
    directory = Path(directory).resolve(strict=True)
    need(directory.is_dir() and directory.stat().st_uid == os.getuid()
         and directory.stat().st_mode & 0o077 == 0)
    candidate = Path(candidate).resolve(strict=True)
    need(command(['git', '-C', str(candidate), 'rev-parse', 'HEAD']).decode().strip()
         == '32cd685e1d50ae7edce98d553446499e9138e08c')
    need(not command(['git', '-C', str(candidate), 'status', '--porcelain', '--untracked-files=no']).strip())
    base = Path(__file__).resolve().parent
    spec = importlib.util.spec_from_file_location('seopress_private_custody', base / 'stage-seopress-private-fixtures.py')
    custody = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(custody)
    with tempfile.TemporaryDirectory(prefix='seopress-private-', dir=directory) as private:
        private = Path(private)
        for key, slug in [('free', 'wp-seopress'), ('pro', 'wp-seopress-pro')]:
            STAGE = 'private-' + key + '-integrity'
            archive = Path(env['MRN_DISPOSABLE_SEOPRESS_' + key.upper() + '_ARCHIVE'])
            custody.validate(archive, custody.ASSETS[key])
            with zipfile.ZipFile(archive) as package:
                package.extractall(private)
            root = private / slug
            need(root.is_dir() and not root.is_symlink())
            for path in root.rglob('*'):
                need(not path.is_symlink())
                path.chmod(0o755 if path.is_dir() else 0o644)
            root.chmod(0o755)
            STAGE = 'private-' + key + '-owned-child-copy'
            command(['docker', 'cp', str(root), child_http + ':/var/www/html/wp-content/plugins/' + slug])
        STAGE = 'real-plugin-activation'
        command(['docker', 'exec', child_cli, 'wp', '--allow-root', 'plugin', 'activate', 'wp-seopress', 'wp-seopress-pro'])
        STAGE = 'prebaseline-public-state-and-sentinels'
        command(['docker', 'cp', str(base / 'seopress-editorial-child.php'), child_cli + ':/tmp/mrn-seopress-editorial-child.php'])
        command(['docker', 'exec', child_cli, 'wp', '--allow-root', 'eval', "require '/tmp/mrn-seopress-editorial-child.php';"])
        for name, source in [('mrn-seopress-helper.php', 'child/content-seopress-compat.php'),
                             ('mrn-seopress-posts.php', 'child/content-posts.php'),
                             ('mrn-content-parity.php', 'child/content-parity.php')]:
            STAGE = 'exact-runtime-fixture-source'
            path = candidate / source
            need(path.read_bytes() == command(['git', '-C', str(candidate), 'show', 'HEAD:' + source]))
            command(['docker', 'cp', str(path), child_http + ':/tmp/' + name])
            command(['docker', 'exec', child_http, 'chmod', '644', '/tmp/' + name])
        dashboard_cli = child_http[:-len('-child-wp')] + '-cli'
        for container in [child_http, dashboard_cli]:
            command(['docker', 'cp', str(base / 'seopress-recovery-observer.php'), container + ':/tmp/mrn-seopress-recovery-observer.php'])
            command(['docker', 'exec', container, 'chmod', '644', '/tmp/mrn-seopress-recovery-observer.php'])
        command(['docker', 'cp', str(base / 'seopress-native-preflight.php'), child_http + ':/tmp/mrn-seopress-preflight.php'])
        command(['docker', 'exec', child_http, 'chmod', '644', '/tmp/mrn-seopress-preflight.php'])
        command(['docker', 'cp', child_cli + ':/fixture-private/seopress-baseline.json', str(directory / 'seopress-baseline.json')])
        (directory / 'seopress-baseline.json').chmod(0o600)
    print(json.dumps({'seopress_fixture_stage': {'result': 'PASS', 'version': '10.3',
                     'source_commit': '32cd685e1d50ae7edce98d553446499e9138e08c',
                     'public_indexing_enabled': False, 'mainwp_logging_enabled': False,
                     'production_modified': False}}))

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps({'seopress_fixture_refused': {'stage': STAGE, 'class': type(error).__name__}}), file=sys.stderr)
        raise SystemExit(1)
