"""One job-private copy from the existing private repository; never an artifact."""
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys
import tempfile
import zipfile

REPOSITORY = 'mrnwebdesigns/mrn-mainwp-operations-api'
EXPECTED = '5eeb3d73df64c12e2929782906e5c33aaf584899619ee93227319be070d9e315'
SIZE = 9699419
STAGE = 'authority'


def mark(stage):
    global STAGE
    STAGE = stage


def diagnostic(error):
    stages = ('authority', 'runtime-root', 'repository-metadata', 'repository-private', 'asset-metadata', 'asset-identity',
              'private-directory', 'asset-download', 'archive-custody', 'archive-sha', 'archive-entries', 'archive-header', 'archive-crc', 'output')
    stderr = getattr(error, 'stderr', b'') or b''
    if not isinstance(stderr, bytes):
        stderr = stderr.encode()
    status = re.search(rb'HTTP (401|403|404|429|500|502|503)', stderr)
    return {'stage': STAGE if STAGE in stages else 'withheld',
            'error': type(error).__name__ if type(error).__name__ in ('CalledProcessError', 'TimeoutExpired', 'ValueError', 'BadZipFile', 'FileNotFoundError', 'PermissionError', 'KeyError', 'JSONDecodeError', 'OSError') else 'withheld',
            'http_status': int(status[1]) if status else None}


def need(condition):
    if not condition:
        raise ValueError('Private ACF custody or integrity refused')


def repository_for(env):
    mode = env.get('MRN_DISPOSABLE_PROTECTED_QA', '0')
    need(mode in ('0', '1'))
    need(not any(env.get(key) for key in ('MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY',
                                        'MRN_CONTENT_QA_ED25519_PRIVATE_KEY', 'MRN_CODE_QA_ED25519_PRIVATE_KEY')))
    if mode == '1':
        need(env.get('GITHUB_RUN_ATTEMPT') == '1' and env.get('MRN_EDITORIAL_PREVIEW_ONLY') == '0')
        need(env.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0')
        return 'mrnwebdesigns/mrn-code-qa-runner', 1416143362
    return REPOSITORY, None


def validate(path):
    mark('archive-custody')
    info = path.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid())
    need(stat.S_IMODE(info.st_mode) == 0o600 and info.st_size == SIZE)
    need(not any(p.is_symlink() for p in path.parents))
    mark('archive-sha')
    need(hashlib.sha256(path.read_bytes()).hexdigest() == EXPECTED)
    mark('archive-entries')
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        need(0 < len(entries) <= 4000 and sum(e.file_size for e in entries) <= 96 * 1048576)
        names = set()
        for entry in entries:
            parts = entry.filename.rstrip('/').split('/')
            need(parts[0] == 'advanced-custom-fields-pro' and not any(p in ('', '.', '..', '.git') for p in parts))
            need(re.fullmatch(r'[A-Za-z0-9._/@-]+', entry.filename.rstrip('/')))
            need(entry.filename.casefold() not in names and not entry.flag_bits & 1)
            need(stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG, stat.S_IFDIR) and entry.file_size <= 16 * 1048576)
            names.add(entry.filename.casefold())
        mark('archive-header')
        main = archive.read('advanced-custom-fields-pro/acf.php').decode('utf-8')
        need(re.search(r'Plugin Name:\s*Advanced Custom Fields PRO\s*(?:\r?\n|\*/)', main))
        need(re.search(r'Version:\s*6\.8\.7\s*(?:\r?\n|\*/)', main))
        mark('archive-crc')
        need(archive.testzip() is None)


def main():
    mark('authority')
    os.umask(0o077)
    need(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch')
    need(os.environ.get('GITHUB_REPOSITORY') == 'mrnwebdesigns/MRN' and os.environ.get('GITHUB_REF') == 'refs/heads/codex/enhanced-mcp-workflows')
    need(os.environ.get('MRN_DISPOSABLE_EDITORIAL_ACF') == '1' and os.environ.get('GH_TOKEN'))
    asset = os.environ.get('MRN_ACF_PRO_ASSET_ID', '')
    need(re.fullmatch(r'[1-9][0-9]{0,19}', asset))
    repository, repository_id = repository_for(os.environ)
    mark('runtime-root')
    root = Path(os.environ['RUNNER_TEMP'])
    need(root.is_dir() and not root.is_symlink())
    env = dict(os.environ, GH_DEBUG='', GH_PROMPT_DISABLED='1')
    def api(path):
        return json.loads(subprocess.check_output(['gh', 'api', path], env=env, stderr=subprocess.PIPE, timeout=60))
    mark('repository-metadata')
    repo = api('repos/' + repository)
    mark('repository-private')
    need(repo['private'] is True and repo['full_name'] == repository)
    need(repository_id is None or repo['id'] == repository_id)
    mark('asset-metadata')
    metadata = api('repos/' + repository + '/releases/assets/' + asset)
    mark('asset-identity')
    need(metadata['id'] == int(asset) and metadata['size'] == SIZE and metadata['state'] == 'uploaded')
    mark('private-directory')
    directory = Path(tempfile.mkdtemp(prefix='mrn-private-fixtures.', dir=root))
    directory.chmod(0o700)
    # Record cleanup custody before download/validation, including failed runs.
    output = Path(os.environ['GITHUB_OUTPUT'])
    with output.open('a') as stream:
        stream.write('private_dir=' + str(directory) + '\n')
    destination = directory / 'acf-pro-6.8.7.zip'
    def bounded():
        resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1048576, 16 * 1048576))
    with destination.open('xb') as stream:
        mark('asset-download')
        subprocess.run(['gh', 'api', 'repos/' + repository + '/releases/assets/' + asset, '-H', 'Accept: application/octet-stream'],
                       env=env, stdout=stream, stderr=subprocess.PIPE, check=True, timeout=120, preexec_fn=bounded)
    validate(destination)
    mark('output')
    with output.open('a') as stream:
        stream.write('archive=' + str(destination) + '\n')
    print('Private pinned ACF 6.8.7 delivery: identity, custody, size, SHA-256 and CRC PASS')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps({'private_acf_delivery_refused': diagnostic(error)}), file=sys.stderr)
        sys.exit(1)
