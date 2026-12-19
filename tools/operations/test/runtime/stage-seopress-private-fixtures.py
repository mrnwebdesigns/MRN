"""Stage two leased, pinned private SEOPress fixtures; never upload their contents."""
import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import re
import resource
import selectors
import signal
import stat
import subprocess
import sys
import tempfile
import time
import zipfile

REPOSITORY = 'mrnwebdesigns/mrn-mainwp-operations-api'
REPOSITORY_ID = 1333363897
RELEASE_ID = 489188192
RELEASE_TAG = 'phase3-seopress-10.3-20261219'
# Fixed lease history: 2026-12-19T21:11:54.727390+00:00, then
# 2026-12-19T23:11:54.727390+00:00. Neither old receipt is rewritten.
# Final cap is anchored to the original 2026-12-19T15:11:55+00:00 upload,
# strictly below 24 hours; no moving anchor or rolling renewal.
# Decision SHA-256: 43499a6732cb269f34f61ce4378055aa5c0a9386ab01a31b4f437989b08744d6
LEASE_EXPIRES = datetime.datetime.fromisoformat('2026-12-20T15:11:54.727390+00:00')
ASSETS = {
    'free': {'variable': 'MRN_PHASE3_SEOPRESS_FREE_ASSET_ID', 'id': 906464524,
             'name': 'wp-seopress.10.3.zip', 'size': 2896155,
             'sha256': '6000bd2e1f1c6092414b2b1d6045c425a9b5fd0ec05c558c8b876e6b2e4d03c8',
             'slug': 'wp-seopress', 'entry': 'wp-seopress/seopress.php',
             'plugin_name': 'SEOPress', 'version': '10.3', 'entries': 1626},
    'pro': {'variable': 'MRN_PHASE3_SEOPRESS_PRO_ASSET_ID', 'id': 906464598,
            'name': 'wp-seopress-pro-10-3.zip', 'size': 4706682,
            'sha256': '809e10586aa13de117bdc049fb8e0c7beabe66caab13c69c766b644f3db239e3',
            'slug': 'wp-seopress-pro', 'entry': 'wp-seopress-pro/seopress-pro.php',
            'plugin_name': 'SEOPress PRO', 'version': '10.3', 'entries': 2713},
}
MAX_FILES = 4000
MAX_DECODED = 96 * 1048576
MAX_MEMBER = 16 * 1048576
MAX_METADATA = 1048576
MAX_STDERR = 65536
MAX_SECONDS = 300
STAGE = 'authority'
DEADLINE = None


def mark(stage):
    global STAGE
    STAGE = stage


def need(condition):
    if not condition:
        raise ValueError('Private SEOPress custody or integrity refused')


def now_utc():
    return datetime.datetime.now(datetime.timezone.utc)


def budget():
    if now_utc() >= LEASE_EXPIRES:
        mark('lease')
        need(False)
    if DEADLINE is not None and time.monotonic() >= DEADLINE:
        mark('time-budget')
        need(False)


def diagnostic(error):
    stages = ('authority', 'lease', 'time-budget', 'runtime-root', 'output-custody', 'private-directory',
              'repository-metadata', 'repository-private', 'release-metadata', 'release-identity',
              'asset-metadata', 'asset-identity', 'asset-download', 'archive-custody', 'archive-sha',
              'archive-entries', 'archive-header', 'archive-crc', 'output')
    classes = ('CalledProcessError', 'TimeoutExpired', 'ValueError', 'BadZipFile', 'LargeZipFile',
               'FileNotFoundError', 'PermissionError', 'KeyError', 'JSONDecodeError', 'OSError',
               'UnicodeDecodeError')
    stderr = getattr(error, 'stderr', b'') or b''
    if not isinstance(stderr, bytes):
        stderr = stderr.encode()
    status = re.search(rb'HTTP (401|403|404|429|500|502|503)', stderr[:MAX_STDERR])
    return {'stage': STAGE if STAGE in stages else 'withheld',
            'error': type(error).__name__ if type(error).__name__ in classes else 'withheld',
            'http_status': int(status[1]) if status else None}


def authority(env):
    need(env.get('GITHUB_ACTIONS') == 'true' and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch')
    need(env.get('GITHUB_REPOSITORY') == 'mrnwebdesigns/MRN')
    need(env.get('GITHUB_REF') == 'refs/heads/codex/enhanced-mcp-workflows')
    need(env.get('MRN_DISPOSABLE_EDITORIAL_SEOPRESS') == '1' and bool(env.get('GH_TOKEN')))
    need(env.get('MRN_DISPOSABLE_CONTENT_SSH', '0') == '0')
    need(env.get('MRN_DISPOSABLE_PROTECTED_QA', '0') in ('0', '1'))
    if env.get('MRN_DISPOSABLE_PROTECTED_QA') == '1':
        need(env.get('GITHUB_RUN_ATTEMPT') == '1' and env.get('MRN_EDITORIAL_PREVIEW_ONLY') == '0')
    need(not any(env.get(key) for key in ('MRN_ENHANCED_MCP_QA_APP_PRIVATE_KEY',
                                        'MRN_CONTENT_QA_ED25519_PRIVATE_KEY', 'MRN_CODE_QA_ED25519_PRIVATE_KEY')))
    need(env.get('GH_HOST', 'github.com') in ('', 'github.com'))
    need(env.get('GITHUB_SERVER_URL', 'https://github.com') == 'https://github.com')
    need(env.get('GITHUB_API_URL', 'https://api.github.com') == 'https://api.github.com')
    for item in ASSETS.values():
        need(env.get(item['variable']) == str(item['id']))
    budget()


def private_root(env):
    mark('runtime-root')
    root = Path(env['RUNNER_TEMP'])
    need(root.is_absolute() and root.is_dir() and not root.is_symlink())
    root_info = root.lstat()
    need(root_info.st_uid == os.getuid() and not stat.S_IMODE(root_info.st_mode) & 0o022)
    need(not any(part.is_symlink() for part in root.parents))
    need(not any(character in str(root) for character in ('\n', '\r', '\x00')))
    mark('output-custody')
    output = Path(env['GITHUB_OUTPUT'])
    need(output.is_absolute() and not any(character in str(output) for character in ('\n', '\r', '\x00')))
    info = output.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid())
    need(not any(part.is_symlink() for part in output.parents))
    need(output.resolve().is_relative_to(root.resolve()))
    mark('private-directory')
    directory = Path(tempfile.mkdtemp(prefix='mrn-private-fixtures.', dir=root))
    directory.chmod(0o700)
    info = directory.lstat()
    need(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700)
    # The existing always-cleanup step receives custody even on later failure.
    with output.open('a') as stream:
        stream.write('private_dir=' + str(directory) + '\n')
    return directory, output


def gh_stream(path, output, env, maximum, timeout, octets=False):
    budget()
    command = ['gh', 'api', path, '--hostname', 'github.com']
    if octets:
        command += ['-H', 'Accept: application/octet-stream']
    effective = dict(env, GH_HOST='github.com', GH_DEBUG='', GH_PROMPT_DISABLED='1', GH_PAGER='cat')
    def bounded():
        resource.setrlimit(resource.RLIMIT_FSIZE, (maximum, maximum))
    stderr = bytearray()
    written = 0
    until = min(DEADLINE if DEADLINE is not None else float('inf'), time.monotonic() + timeout)
    process = subprocess.Popen(command, env=effective, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               preexec_fn=bounded, start_new_session=True)
    selector = selectors.DefaultSelector()
    selector.register(process.stdout, selectors.EVENT_READ, 'output')
    selector.register(process.stderr, selectors.EVENT_READ, 'error')
    try:
        while selector.get_map():
            budget()
            if time.monotonic() >= until:
                raise subprocess.TimeoutExpired(command, timeout)
            for key, _ in selector.select(min(0.2, max(0, until - time.monotonic()))):
                chunk = os.read(key.fileobj.fileno(), 65536)
                if not chunk:
                    selector.unregister(key.fileobj)
                    continue
                if key.data == 'output':
                    written += len(chunk)
                    need(written <= maximum)
                    output.write(chunk)
                else:
                    need(len(stderr) + len(chunk) <= MAX_STDERR)
                    stderr.extend(chunk)
        returncode = process.wait(timeout=max(0.01, until - time.monotonic()))
        if returncode:
            raise subprocess.CalledProcessError(returncode, command, stderr=bytes(stderr))
    finally:
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait()
        selector.close()
        process.stdout.close()
        process.stderr.close()
    budget()


def gh_to_file(path, destination, env, maximum, timeout, octets=False):
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, 'O_NOFOLLOW', 0)
    with os.fdopen(os.open(destination, flags, 0o600), 'wb') as output:
        gh_stream(path, output, env, maximum, timeout, octets=octets)


def api(path, env):
    # Metadata and bounded stderr stay in memory; no raw response or signed URL file.
    with io.BytesIO() as output:
        gh_stream(path, output, env, MAX_METADATA, 60)
        return json.loads(output.getvalue())


def asset_identity(metadata, item):
    need(isinstance(metadata, dict) and metadata.get('id') == item['id'])
    need(metadata.get('name') == item['name'] and metadata.get('size') == item['size'])
    need(metadata.get('state') == 'uploaded')
    need(metadata.get('digest') in (None, 'sha256:' + item['sha256']))


def validate(path, item):
    budget()
    mark('archive-custody')
    info = path.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid())
    need(stat.S_IMODE(info.st_mode) == 0o600 and info.st_size == item['size'])
    need(not any(parent.is_symlink() for parent in path.parents))
    mark('archive-sha')
    need(hashlib.sha256(path.read_bytes()).hexdigest() == item['sha256'])
    mark('archive-entries')
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        need(len(entries) == item['entries'] and 0 < len(entries) <= MAX_FILES)
        need(sum(entry.file_size for entry in entries) <= MAX_DECODED)
        names = set()
        for entry in entries:
            budget()
            parts = entry.filename.rstrip('/').split('/')
            need(parts[0] == item['slug'] and not any(part in ('', '.', '..', '.git') for part in parts))
            need(re.fullmatch(r'[A-Za-z0-9._/@-]+', entry.filename.rstrip('/')))
            alias = entry.filename.rstrip('/').casefold()
            need(alias not in names and not entry.flag_bits & 1)
            need(stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG, stat.S_IFDIR))
            need(entry.file_size <= MAX_MEMBER and entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
            need(not entry.is_dir() or entry.file_size == 0)
            need(stat.S_IFMT(entry.external_attr >> 16) != stat.S_IFDIR or entry.is_dir())
            names.add(alias)
        mark('archive-header')
        with archive.open(item['entry']) as stream:
            header = stream.read(8192).decode('utf-8')
        need(re.search(r'^[ \t/*#@]*Plugin Name:[ \t]*' + re.escape(item['plugin_name']) + r'[ \t]*(?:\r?$|\*/[ \t]*\r?$)', header, re.M))
        need(re.search(r'^[ \t/*#@]*Version:[ \t]*' + re.escape(item['version']) + r'[ \t]*(?:\r?$|\*/[ \t]*\r?$)', header, re.M))
        mark('archive-crc')
        decoded = 0
        for entry in entries:
            if entry.is_dir():
                continue
            count = 0
            with archive.open(entry) as stream:
                while True:
                    budget()
                    chunk = stream.read(65536)
                    if not chunk:
                        break
                    count += len(chunk)
                    decoded += len(chunk)
                    need(count <= entry.file_size and decoded <= MAX_DECODED)
            need(count == entry.file_size)
    budget()
    return {'entries': len(entries), 'decoded_bytes': decoded, 'crc': 'PASS'}


def main():
    global DEADLINE
    mark('authority')
    DEADLINE = time.monotonic() + MAX_SECONDS
    os.umask(0o077)
    env = dict(os.environ)
    authority(env)
    directory, output = private_root(env)
    mark('repository-metadata')
    repo = api('repos/' + REPOSITORY, env)
    mark('repository-private')
    need(repo.get('private') is True and repo.get('visibility') == 'private'
         and repo.get('id') == REPOSITORY_ID and repo.get('full_name') == REPOSITORY)
    mark('release-metadata')
    release = api('repos/' + REPOSITORY + '/releases/' + str(RELEASE_ID), env)
    mark('release-identity')
    need(release.get('id') == RELEASE_ID and release.get('tag_name') == RELEASE_TAG
         and release.get('draft') is False and release.get('prerelease') is True
         and release.get('immutable') is False)
    listed = release.get('assets')
    need(isinstance(listed, list) and len(listed) == 2)
    need({entry.get('id') for entry in listed} == {item['id'] for item in ASSETS.values()})
    for item in ASSETS.values():
        asset_identity(next(entry for entry in listed if entry.get('id') == item['id']), item)
    mark('asset-metadata')
    for key, item in ASSETS.items():
        mark('asset-metadata')
        metadata = api('repos/' + REPOSITORY + '/releases/assets/' + str(item['id']), env)
        mark('asset-identity')
        asset_identity(metadata, item)
    results = {}
    for key, item in ASSETS.items():
        budget()
        destination = directory / item['name']
        mark('asset-download')
        gh_to_file('repos/' + REPOSITORY + '/releases/assets/' + str(item['id']), destination,
                   env, item['size'], 120, octets=True)
        results[key] = dict(validate(destination, item), asset_id=item['id'], name=item['name'],
                            version=item['version'], sha256=item['sha256'], bytes=item['size'])
    budget()
    mark('output')
    with output.open('a') as stream:
        for key, item in ASSETS.items():
            stream.write(key + '_archive=' + str(directory / item['name']) + '\n')
    print(json.dumps({'private_seopress_delivery': {'result': 'PASS', 'repository_id': REPOSITORY_ID,
                     'release_id': RELEASE_ID, 'lease_expires_at': LEASE_EXPIRES.isoformat(), 'assets': results}}, sort_keys=True))


def entrypoint():
    try:
        main()
        return 0
    except Exception as error:
        print(json.dumps({'private_seopress_delivery_refused': diagnostic(error)}), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(entrypoint())
