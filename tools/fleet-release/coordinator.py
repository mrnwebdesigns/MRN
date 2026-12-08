#!/usr/bin/env python3
"""Serialize accepted-source qualification/publication; never deploy a site."""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

from build import (build_all, default_packages, generate_lock, main_file,
                   prepare_metadata, snapshot, package_files, plugin_payload, release_identity)
from common import (COMMIT, SHA256, ReleaseError, canonical, clean_main, digest,
                    file_hash, fleet, git, lock_tool, promotion, read,
                    relative, repository_name, roster, run, write)
from qualify import qualify
from site_release_package import FILENAME as SITE_RELEASE_RUNNER
from launcher import service_environment

REPOSITORY = 'mrnwebdesigns/MRN'
HELPER = '!gh auth git-credential'
CONFIG_KEYS = {'schema_version', 'state_root', 'qualified_packages', 'canonical_repo',
               'source_host', 'qualification', 'publish', 'report_failures'}
# A fresh failure for the same source vector blocks a retry for this long. The
# retention below leaves a failed job intact for at least the same window.
FAILURE_BACKOFF_SECONDS = 1800
JOB_NAME = re.compile(r'[0-9a-f]{20}-[0-9]+')
# Thinning keeps a job's text evidence, because release notes cite job paths,
# and removes the reproducible bytes: source clones, dependency trees, built
# payloads, packages and archives. Every published byte is also kept in the
# source-host depot and on the public GitHub release.
EVIDENCE_SUFFIXES = ('.json', '.log', '.txt', '.md')
PRUNED_TREES = ('node_modules', 'vendor')
# Any of these marks a job that reached a sealed, proposed or published phase.
RETAINED_MARKERS = ('SHA256SUMS.txt', 'publication.json', 'progress.json')
# Published jobs left intact besides the one the Fleet-ready index names.
PUBLISHED_KEEP = 3
PRUNE_LIMIT = 20


def config(path):
    path = Path(path)
    if path.is_symlink() or path.stat().st_uid != os.geteuid() or path.stat().st_mode & 0o022:
        raise ReleaseError('Controller configuration must be owner-controlled')
    value = read(path)
    if set(value) - CONFIG_KEYS or value.get('schema_version') != 1:
        raise ReleaseError('Unsupported source controller configuration')
    if value.get('source_host') != 'mrndev-stack-manager':
        raise ReleaseError('Source host must be the canonical Stack source owner')
    if not isinstance(value.get('publish'), bool) or not isinstance(value.get('report_failures'), bool):
        raise ReleaseError('Controller activation flags must be explicit booleans')
    for key in ('state_root', 'qualified_packages', 'canonical_repo'):
        directory = Path(value[key])
        if not directory.is_absolute() or directory.is_symlink():
            raise ReleaseError('Controller paths must be absolute regular directories')
    return value


def git_network(*arguments, cwd=None, timeout=600):
    # Use the same approved GitHub CLI account for discovery, source transfer,
    # source PRs and public release publication. No token extraction/fallback.
    return run(['git', '-c', 'credential.helper=', '-c', 'credential.helper=' + HELPER,
                *arguments], cwd=cwd, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}, timeout=timeout)


def clone(name, destination):
    name = repository_name(name)
    git_network('clone', '--no-tags',
                'https://github.com/mrnwebdesigns/' + name + '.git', destination)
    git(destination, 'config', 'user.name', 'MRN Fleet Source Publisher')
    git(destination, 'config', 'user.email', 'fleet-source@mrnwebdesigns.com')
    return clean_main(destination)


def remote_refs(names):
    result = {}
    for name in names:
        output = git_network('ls-remote', '--symref', 'https://github.com/mrnwebdesigns/' + name + '.git', 'HEAD')
        lines = output.splitlines()
        if (len(lines) != 2 or not lines[0].startswith('ref: refs/heads/')
                or not COMMIT.fullmatch(lines[1].split()[0])):
            raise ReleaseError('Cannot resolve accepted default branch: ' + name)
        if name == 'MRN' and lines[0] != 'ref: refs/heads/main\tHEAD':
            raise ReleaseError('MRN default branch differs from the accepted main contract')
        result[name] = lines[1].split()[0]
    return result


def assert_refs(selected):
    if remote_refs(selected) != selected:
        raise ReleaseError('superseded: accepted source changed; queue a fresh qualification')


def staged_gate(repo, settings, evidence):
    command = str(Path(settings['qualification']['qa_engine']).with_name('mrn-qa-commit'))
    with Path(evidence).open('w') as output:
        result = subprocess.run([command, 'run', '--project-root', str(repo)],
                                stdout=output, stderr=subprocess.STDOUT, timeout=1800,
                                check=False)
    if result.returncode:
        raise ReleaseError('Derived metadata staged-snapshot QA failed')


def gated_commit(repo, message, env, settings):
    """Commit through the pre-commit hook of the engine that wrote the staged proof.

    The global core.hooksPath names the canonical engine, which checks a proof
    against its own roots file and command. The job's proof comes from the
    job's accepted engine, so its own hook must check it.
    """
    hooks = Path(settings['qualification']['qa_engine']).parent.parent / 'hooks'
    git(repo, '-c', 'core.hooksPath=' + str(hooks), 'commit', '-m', message, env=env)


def commit(repo, message, epoch, settings, evidence):
    env = {**os.environ, 'GIT_AUTHOR_DATE': str(epoch) + ' +0000',
           'GIT_COMMITTER_DATE': str(epoch) + ' +0000'}
    git(repo, 'add', '--', 'stack/manifests/component-catalog.json',
        'stack/manifests/bootstrap-packages.lock.json', 'stack/manifests/stack-plugin-releases.json',
        'stack/manifests/optional-plugin-releases.json',
        'stack/manifests/release-locks', 'stack/BOOTSTRAP_RELEASE.md', 'stack/PLUGIN_CATALOG.md',
        'stack/STACK_VERSION.md', 'stack/CHANGELOG.md')
    if git(repo, 'diff', '--cached', '--name-only'):
        staged_gate(repo, settings, evidence)
        # Full source/runtime qualification and normal PR checks still precede
        # publication. The staged proof above is the normal commit gate.
        gated_commit(repo, message, env, settings)
    return git(repo, 'rev-parse', 'HEAD')


def prepare_registry(repo, standalone, job, registry_inputs=None):
    """Build every eligible standard plugin; retain immutable version records."""
    repo, standalone, job = Path(repo), Path(standalone), Path(job)
    path = repo / 'stack/manifests/stack-plugin-releases.json'
    registry = read(path)
    optional_path = repo / 'stack/manifests/optional-plugin-releases.json'
    optional = read(optional_path)
    packages = {row['slug']: row for row in read(
        repo / 'stack/manifests/bootstrap-packages.lock.json')['plugins']}
    source_rows = {row['slug']: row for row in roster(repo)}
    catalog = read(repo / 'stack/manifests/component-catalog.json')
    holds = read(Path(__file__).with_name('policy.json'))['held_defaults']
    for entry in catalog['components']:
        slug = entry['slug']
        if entry['runtime_type'] != 'standard-plugin' or slug not in source_rows or slug in holds:
            continue
        row = source_rows[slug]
        source = repo if row['repository'] == 'MRN' else standalone / row['repository']
        sha = git(source, 'rev-parse', 'HEAD')
        files = plugin_payload(row, repo, standalone)
        tree, count = lock_tool.bytes_tree_sha256(files.items())
        version = entry['version']
        main = slug + '/' + main_file(files, slug)
        matches = [r for r in registry['releases'] if r['slug'] == slug and r['version'] == version]
        if len(matches) > 1:
            raise ReleaseError('Ambiguous immutable plugin release version: ' + slug)
        if matches and matches[0]['tree']['sha256'] != tree:
            raise ReleaseError('An immutable plugin version cannot be rebound to new source: ' + slug)
        # Old optional records predate the cumulative registry. Preserve their
        # qualified ZIP envelope only after comparing it with accepted source.
        old = matches[0] if matches else next((r for r in optional['releases']
            if r['slug'] == slug and r['version'] == version), None)
        package = packages.get(slug)
        if package:
            if package['source']['type'] != 'git' or package['version'] != version:
                raise ReleaseError('Default package does not match accepted plugin source: ' + slug)
            origin = job / 'packages' / package['package']
        if old:
            legacy = Path(old['package']['path'])
            choices = [legacy] if legacy.is_absolute() else [repo / legacy, Path(registry_inputs or repo) / legacy]
            if package:
                choices.append(origin)
            origin = next((p for p in choices if p.is_file() and not p.is_symlink()
                           and file_hash(p) == old['package']['sha256']), choices[0])
        elif not package:
            origin = job / 'additional-packages' / (slug + '.zip')
            origin.parent.mkdir(parents=True, exist_ok=True)
            if slug == 'mrn-mainwp-operations-api':
                # Its validated component recipe is the Dashboard qualification
                # input. Preserve that exact ZIP envelope as well as its files.
                built = source / 'artifacts' / (slug + '-' + version + '-' + sha[:12] + '.zip')
                receipt = read(built.with_suffix('.manifest.json'))
                if built.is_symlink() or file_hash(built) != receipt['sha256']:
                    raise ReleaseError('MainWP qualified archive changed before registration')
                shutil.copyfile(built, origin)
            else:
                fleet.deterministic_zip(origin, {slug + '/' + k: v for k, v in files.items()})
        if (not origin.is_file() or origin.is_symlink()
                or package_files(origin, slug) != files
                or (old and file_hash(origin) != old['package']['sha256'])):
            raise ReleaseError('Qualified immutable plugin input is missing or differs: ' + slug)
        filename = (Path(old['package']['path']).name if matches else
                    slug + '-' + version + '-' + sha[:12] + '.zip')
        relative_artifact = (old['package']['path'] if matches else 'releases/stack-plugins/' + filename)
        artifact = repo / relative_artifact
        artifact.parent.mkdir(parents=True, exist_ok=True)
        if artifact.exists() and file_hash(artifact) != file_hash(origin):
            raise ReleaseError('Historical plugin artifact changed: ' + slug)
        if not artifact.exists():
            shutil.copyfile(origin, artifact)
        record = old if matches else {
            'slug': slug, 'version': version, 'runtime_type': 'standard-plugin',
            'target_tier': entry['target_tier'], 'current_distribution': entry['current_distribution'],
            'source': {'repository': 'mrnwebdesigns/' + row['repository'],
                       'path': entry['source']['path'], 'git_commit': sha},
            'package': {'path': relative_artifact, 'filename': filename,
                        'main_file': main, 'size_bytes': artifact.stat().st_size,
                        'sha256': file_hash(artifact)},
            'tree': {'hash_algorithm': 'sha256-tree-v1', 'sha256': tree, 'file_count': count},
            'update_policy': {'mode': 'upgrade-only', 'preserve_active_state': True,
                              'new_install': 'requires-separate-owner-authorization-and-plan'},
        }
        if not matches:
            registry['releases'].append(record)
        if entry['target_tier'] != 'platform-required':
            optional['releases'] = [r for r in optional['releases'] if r['slug'] != slug] + [record]
    for value, target in ((registry, path), (optional, optional_path)):
        value['catalog_updated'] = catalog['catalog_updated']
        write(target, value)


def propose(repo, job, metadata):
    branch = 'codex/fleet-promotion-' + release_identity(metadata['snapshot'])
    marker = 'MRN_FLEET_SOURCE_VECTOR=' + metadata['snapshot']['source_vector_sha256']
    head = git(repo, 'rev-parse', 'HEAD')
    existing = json.loads(run(['gh', 'pr', 'list', '--repo', REPOSITORY, '--head', branch,
                              '--state', 'all', '--json', 'number,state,body,headRefOid']))
    if existing:
        if len(existing) != 1 or marker not in existing[0]['body'] or existing[0]['headRefOid'] != head:
            raise ReleaseError('Promotion branch ownership/source identity differs')
        return existing[0]['number']
    git_network('push', 'origin', head + ':refs/heads/' + branch, cwd=repo)
    body = Path(job) / 'promotion-pr.md'
    body.write_text('Automatic cumulative Fleet source promotion from accepted merged source.\n\n'
                    + 'Qualification, deterministic rebuilds and distribution parity passed. '
                    + 'Publication and installed site adoption are separate states; this PR authorizes no site write.\n\n'
                    + '`' + marker + '`\n\n'
                    + 'Release: `' + metadata['release_id'] + '`. Evidence is retained in the private source release store.\n')
    url = run(['gh', 'pr', 'create', '--repo', REPOSITORY, '--base', 'main', '--head', branch,
               '--title', 'Automatic Fleet source promotion ' + metadata['release_id'], '--body-file', body])
    return int(url.rsplit('/', 1)[1])


def accept_proposal(repo, number, selected, *, timeout=1800):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        payload = json.loads(run(['gh', 'pr', 'view', str(number), '--repo', REPOSITORY,
                                  '--json', 'state,mergeCommit,headRefOid,mergeStateStatus,statusCheckRollup']))
        if payload['state'] == 'MERGED':
            return payload['mergeCommit']['oid']
        if payload['state'] != 'OPEN':
            raise ReleaseError('Promotion PR closed before acceptance')
        assert_refs(selected)
        checks = payload['statusCheckRollup']
        if checks and all(v.get('status') == 'COMPLETED' for v in checks):
            if any(v.get('conclusion') not in ('SUCCESS', 'SKIPPED', 'NEUTRAL') for v in checks):
                raise ReleaseError('Normal promotion PR checks failed')
            if not any(v.get('name') == 'Code gate' and v.get('conclusion') == 'SUCCESS' for v in checks):
                raise ReleaseError('Required Code gate proof is missing')
            run(['gh', 'pr', 'merge', str(number), '--repo', REPOSITORY, '--merge',
                 '--match-head-commit', payload['headRefOid']])
            continue
        time.sleep(20)
    raise ReleaseError('Promotion PR gates remain pending')


def remote_host(settings, operation, *arguments):
    command = ['ssh', '-o', 'BatchMode=yes', settings['source_host'], 'python3', '-', operation]
    # Every remote argument has a fixed lexical form; no shell text or secrets.
    for value in arguments:
        if not re.fullmatch(r'[a-zA-Z0-9.-]+', str(value)):
            raise ReleaseError('Unsafe source-host argument')
        command.append(str(value))
    result = subprocess.run(command, input=Path(__file__).with_name('host.py').read_text(),
                            text=True, capture_output=True, timeout=600, check=False)
    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ReleaseError('Source-host outcome unknown; re-read receipt before retry') from error
    if result.returncode:
        raise ReleaseError(payload.get('error', 'Source-host publication blocked'))
    return payload


def publish(settings, repo, job, built, qualified, metadata, merged):
    bootstrap = Path(built['bootstrap'])
    saved = remote_host(settings, 'receipt', metadata['release_id'])
    if saved['status'] == 'not_started':
        assert_refs({**metadata['snapshot']['refs'], 'MRN': merged})
    release = metadata['release_id']
    # Immutable depot paths are fixed under the exact source-owner home. No
    # WordPress site directories, secrets, provider settings or sudo routes.
    base = '/home/mrndev-stack-manager/stack-release-artifacts/' + release
    run(['ssh', '-o', 'BatchMode=yes', settings['source_host'],
         'mkdir', '-m', '700', '-p', base])
    transfer(settings, base, release, built['bootstrap_archive'], 'bootstrap.tar')
    manifest_sha = file_hash(bootstrap / 'bootstrap-bundle.json')
    archive_sha = file_hash(built['bootstrap_archive'])
    preflight = remote_host(settings, 'preflight-candidate', release, archive_sha, manifest_sha)
    # Private artifact distribution includes Fleet bytes and qualification. No
    # licensed bootstrap/Fleet payload is uploaded to the public GitHub repo.
    write(Path(job) / 'qualification.json', qualified)
    transfer(settings, base, release, built['fleet'], Path(built['fleet']).name)
    transfer(settings, base, release, built['optional_archive'], 'optional-plugins.tar')
    transfer(settings, base, release, built['site_release_runner'], SITE_RELEASE_RUNNER)
    transfer(settings, base, release, Path(job) / 'qualification.json', 'qualification.json')
    remote_host(settings, 'verify-artifact', release, Path(built['fleet']).name, file_hash(built['fleet']))
    remote_host(settings, 'verify-artifact', release, 'optional-plugins.tar', file_hash(built['optional_archive']))
    remote_host(settings, 'verify-artifact', release, SITE_RELEASE_RUNNER, qualified['site_release_runner_sha256'])
    remote_host(settings, 'verify-artifact', release, 'qualification.json', file_hash(Path(job) / 'qualification.json'))
    parent = next(v for v in read(Path(repo) / 'stack/manifests/stack-release.lock.json')['themes']
                  if v['slug'] == 'mrn-base-stack')
    public_zip = Path(job) / ('mrn-base-stack-' + parent['version'] + '.zip')
    shutil.copyfile(bootstrap / 'themes/mrn-base-stack.zip', public_zip)
    public_lock = Path(job) / 'stack-release.lock.json'
    shutil.copyfile(Path(repo) / 'stack/manifests/stack-release.lock.json', public_lock)
    public_files = [public_zip, public_lock]
    checksums = Path(job) / 'SHA256SUMS.txt'
    checksums.write_text(''.join(file_hash(v) + '  ' + v.name + '\n' for v in public_files))
    public_files.append(checksums)
    notes = Path(job) / 'release-notes.md'
    notes.write_text('Qualified automatic Fleet source release. Matching private Fleet/bootstrap '
                     'distributions passed readback. Site rollout remains explicitly initiated.\n\n'
                     'Parent: ' + parent['version'] + '. Source: ' + merged + '.\n')
    existing = subprocess.run(['gh', 'release', 'view', release, '--repo', REPOSITORY,
                               '--json', 'tagName,assets,isDraft'], text=True,
                              capture_output=True, check=False)
    if existing.returncode:
        run(['gh', 'release', 'create', release, *public_files, '--repo', REPOSITORY,
             '--target', merged, '--title', release, '--notes-file', notes, '--latest=false'])
    else:
        record = json.loads(existing.stdout)
        if record['isDraft'] or {v['name'] for v in record['assets']} != {p.name for p in public_files}:
            raise ReleaseError('Existing public release asset set differs')
    tag = run(['gh', 'api', 'repos/' + REPOSITORY + '/git/ref/tags/' + release])
    if json.loads(tag)['object']['sha'] != merged:
        raise ReleaseError('Public release tag differs from qualified merged source')
    destination = Path(job) / 'public-readback'
    destination.mkdir(exist_ok=True)
    run(['gh', 'release', 'download', release, '--repo', REPOSITORY, '--dir', destination,
         '--pattern', public_zip.name, '--pattern', public_lock.name, '--pattern', checksums.name,
         '--clobber'], timeout=600)
    for path in public_files:
        if file_hash(path) != file_hash(destination / path.name):
            raise ReleaseError('Public source artifact readback differs')
    if saved['status'] == 'not_started':
        assert_refs({**metadata['snapshot']['refs'], 'MRN': merged})
    receipt = remote_host(settings, 'publish', release, archive_sha, manifest_sha,
                          preflight['manifest_sha256'])
    if receipt['status'] != 'published_verified' or receipt['lock_sha256'] != built['proof']['lock_sha256']:
        raise ReleaseError('Hosted publication readback differs from qualified lock')
    run(['gh', 'release', 'edit', release, '--repo', REPOSITORY, '--latest'])
    write(Path(job) / 'publication.json', {'status': 'pass', 'hosted': receipt,
                                        'github_release': release,
                                        'public_checksums': {v.name: file_hash(v) for v in public_files},
                                        'site_writes': False})
    return receipt


def transfer(settings, base, release, source, filename):
    checksum = file_hash(source)
    # Repeating an interrupted transfer can change only its temporary file.
    # The host refuses replacing an immutable destination even after a crash.
    run(['scp', '-q', source, settings['source_host'] + ':' + base + '/' + filename
         + '.incoming-' + checksum], timeout=900)
    remote_host(settings, 'accept-artifact', release, filename, checksum)


def cache_registered_package(settings, artifact, package):
    """Retain immutable qualified inputs before their records can merge."""
    artifact = Path(artifact)
    if artifact.is_symlink() or file_hash(artifact) != package['sha256']:
        raise ReleaseError('Qualified plugin artifact differs from its immutable registration')
    registered = Path(package['path'])
    if registered.is_absolute():
        return
    relative(registered.as_posix())
    if registered.parts[:2] not in (('releases', 'stack-plugins'), ('releases', 'plugins')):
        raise ReleaseError('Registered plugin cache must stay in the ignored release store')
    canonical_repo = Path(settings['canonical_repo'])
    cached = canonical_repo / registered
    for parent in cached.parents:
        if parent == canonical_repo:
            break
        if parent.is_symlink():
            raise ReleaseError('Immutable plugin cache parents may not be symlinks')
    cached.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=cached.parent, prefix='.qualified-', delete=False) as stream:
        temporary = Path(stream.name)
    try:
        shutil.copyfile(artifact, temporary)
        if file_hash(temporary) != package['sha256']:
            raise ReleaseError('Qualified plugin artifact changed while caching')
        try:
            os.link(temporary, cached)
        except FileExistsError:
            if cached.is_symlink() or file_hash(cached) != package['sha256']:
                raise ReleaseError('Immutable local plugin cache differs; preserve and inspect it')
    finally:
        temporary.unlink()


def cache_qualified_packages(settings, repo, qualified):
    if qualified.get('status') != 'pass':
        raise ReleaseError('Only qualified package inputs may be retained')
    registry = read(Path(repo) / 'stack/manifests/stack-plugin-releases.json')
    for row in registry['releases']:
        artifact = Path(repo) / row['package']['path']
        if artifact.is_file():
            cache_registered_package(settings, artifact, row['package'])


def install_local_index(settings, repo, standalone, job, built, qualified, publication):
    """Owner-local immutable source map for the existing explicit Fleet command."""
    repo, standalone, job = Path(repo), Path(standalone), Path(job)
    catalog = read(repo / 'stack/manifests/component-catalog.json')
    registry = read(repo / 'stack/manifests/stack-plugin-releases.json')
    optional = read(repo / 'stack/manifests/optional-plugin-releases.json')
    eligible = {row['slug'] for row in roster(repo)}
    holds = qualified.get('held_defaults', {})
    # The tracked registry/history is retained exactly. The current qualified
    # input map must not expose a newer held version as an upgrade target.
    registry['releases'] = [row for row in registry['releases']
                            if row['slug'] not in holds or row['version'] == holds[row['slug']]['version']]
    for row in registry['releases']:
        name = repository_name(row['source']['repository'])
        mirror = standalone / name
        if mirror.is_dir():
            row['source']['path'] = str(mirror)
        artifact = repo / row['package']['path'] if not Path(row['package']['path']).is_absolute() else Path(row['package']['path'])
        if not artifact.is_file() and not Path(row['package']['path']).is_absolute():
            historical = Path(settings['canonical_repo']) / row['package']['path']
            if historical.is_file() and not historical.is_symlink() and file_hash(historical) == row['package']['sha256']:
                artifact.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(historical, artifact)
        if artifact.is_file():
            cache_registered_package(settings, artifact, row['package'])
            row['package']['path'] = str(artifact)
    records = {(row['slug'], row['version']): row for row in registry['releases']}
    optional['releases'] = [copy.deepcopy(records[(row['slug'], row['version'])])
        for row in optional['releases'] if row['slug'] in eligible
        and (row['slug'], row['version']) in records]
    for row in optional['releases']:
        # The current proof was run on these clean accepted mirrors. Preserve
        # immutable packaging provenance separately from the current source
        # checkpoint required by the existing optional-plan validator.
        mirror = standalone / repository_name(row['source']['repository'])
        row['packaging_source'] = copy.deepcopy(row['source'])
        row['source']['path'] = str(mirror)
        row['source']['git_commit'] = clean_main(mirror)
    control = job / 'published-control'
    write(control / 'component-catalog.json', catalog)
    write(control / 'stack-plugin-releases.json', registry)
    write(control / 'optional-plugin-releases.json', optional)
    write(control / 'qualification.json', qualified)
    write(control / 'publication.json', publication)
    index = {'schema_version': 1, 'status': 'fleet_ready', 'release_id': built['proof']['release_id'],
             'lock_sha256': built['proof']['lock_sha256'],
             'source_vector_sha256': qualified['source_vector_sha256'],
             'catalog_path': str(control / 'component-catalog.json'),
             'catalog_sha256': file_hash(control / 'component-catalog.json'),
             'registry_path': str(control / 'stack-plugin-releases.json'),
             'registry_sha256': file_hash(control / 'stack-plugin-releases.json'),
             'optional_registry_path': str(control / 'optional-plugin-releases.json'),
             'optional_registry_sha256': file_hash(control / 'optional-plugin-releases.json'),
             'qualification_path': str(control / 'qualification.json'),
             'qualification_sha256': file_hash(control / 'qualification.json'),
             'publication_path': str(control / 'publication.json'),
             'publication_sha256': file_hash(control / 'publication.json'),
             'artifact_root': str(repo), 'site_adoption_verified': False, 'site_writes': False}
    if 'site_release_runner' in built:
        index['site_release_runner'] = {'version': 1, 'path': str(built['site_release_runner']),
                                        'filename': SITE_RELEASE_RUNNER,
                                        'sha256': qualified['site_release_runner_sha256']}
    index['held_defaults'] = holds
    write(Path(settings['canonical_repo']) / 'releases/fleet-ready/current.json', index)
    return index


def paths(value):
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, dict):
        return {k: paths(v) for k, v in value.items()}
    if isinstance(value, list):
        return [paths(v) for v in value]
    return value


def seal(job, value):
    """Resume only checksum-bound completed phases; never repeat uncertain writes."""
    files = [Path(value['built'][key]) for key in ('fleet', 'bootstrap_archive', 'optional_archive')]
    if 'site_release_runner' in value['built']:
        files.append(Path(value['built']['site_release_runner']))
    files += [Path(value['built']['bootstrap']) / 'bootstrap-bundle.json',
              Path(value['repo']) / 'stack/manifests/stack-release.lock.json']
    value['sealed'] = {str(p): file_hash(p) for p in files}
    write(Path(job) / 'progress.json', paths(value))


def verify_seal(value):
    if not value.get('sealed'):
        raise ReleaseError('Completed source phase has no evidence seal')
    for name, checksum in value['sealed'].items():
        if not Path(name).is_file() or file_hash(name) != checksum:
            raise ReleaseError('Completed source phase evidence changed')
    proof, built = value['qualified'], value['built']
    if (proof.get('status') != 'pass' or proof['fleet_sha256'] != file_hash(built['fleet'])
            or proof['bootstrap_sha256'] != file_hash(built['bootstrap_archive'])
            or proof['optional_sha256'] != file_hash(built['optional_archive'])
            or proof['lock_sha256'] != built['proof']['lock_sha256']
            or ('site_release_runner' in built and
                proof.get('site_release_runner_sha256') != file_hash(built['site_release_runner']))):
        raise ReleaseError('Completed qualification binding differs')


def link_mirrors(repo, standalone):
    # These links belong only to the clean controller mirrors. They are ignored
    # by MRN; never point a QA run at the owner's mutable plugin checkout.
    for row in roster(repo):
        if row['repository'] != 'MRN':
            link = Path(repo) / 'plugins' / row['slug']
            link.parent.mkdir(exist_ok=True)
            target = standalone / row['repository'] / row['relative_source']
            existing = link.is_symlink() and link.resolve() == target.resolve()
            if (link.exists() or link.is_symlink()) and not existing:
                raise ReleaseError('Existing plugin source link is not the dedicated mirror: ' + row['slug'])
            # Exact tooling links are local clone state. Exclude only the new
            # untracked link; never suppress a tracked change or unknown file.
            exclude = Path(git(repo, 'rev-parse', '--git-path', 'info/exclude'))
            if not exclude.is_absolute():
                exclude = Path(repo) / exclude
            exclude.parent.mkdir(parents=True, exist_ok=True)
            with exclude.open('a') as stream:
                stream.write('\n/plugins/' + row['slug'] + '\n')
            if not existing:
                link.symlink_to(target, target_is_directory=True)


def dependencies(repo, standalone, settings):
    link_mirrors(repo, standalone)
    if (Path(repo) / 'composer.lock').exists():
        run([settings['qualification']['composer'], 'install', '--no-interaction', '--prefer-dist',
             '--no-progress'], cwd=repo, timeout=900)
    for name in sorted({row['repository'] for row in roster(repo) if row['repository'] != 'MRN'}):
        source = Path(standalone) / name
        if (source / 'composer.lock').is_file():
            run([settings['qualification']['composer'], 'install', '--no-interaction', '--prefer-dist',
                 '--no-progress'], cwd=source, timeout=900)
    for name in ('category-visibility', 'mrn-wp-control'):
        source = Path(standalone) / name
        if not source.is_dir():
            continue
        # These runtimes have no component lock; use the Stack's locked
        # development tools and WordPress/WP-CLI symbols for their analysis.
        vendor = source / 'vendor'
        target = Path(repo) / 'vendor'
        if not target.is_dir() or ((vendor.exists() or vendor.is_symlink())
                                  and vendor.resolve() != target.resolve()):
            raise ReleaseError(name + ' development tools differ from the locked Stack tools')
        if not vendor.is_symlink():
            vendor.symlink_to(target, target_is_directory=True)
        # The component ignores vendor directories; Git treats this tooling
        # symlink as a file. Exclude that exact untracked mirror link only.
        exclude = Path(git(source, 'rev-parse', '--git-path', 'info/exclude'))
        if not exclude.is_absolute():
            exclude = source / exclude
        exclude.parent.mkdir(parents=True, exist_ok=True)
        with exclude.open('a') as stream:
            stream.write('\n/vendor\n')
    engine = Path(repo).parent / 'MRN-qa-engine'
    git_network('clone', '--no-tags', 'https://github.com/mrnwebdesigns/MRN-qa-engine.git', engine)
    clean_main(engine)
    run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=engine, timeout=900)
    settings['qualification'] = {**settings['qualification'], 'qa_engine': str(engine / 'bin/mrn-qa'),
                                'qa_engine_root': str(engine)}


def referenced_jobs(settings):
    """Return (every job named by controller state or the Fleet index, the
    jobs the Fleet-ready index itself names)."""
    state = Path(settings['state_root'])
    if not settings.get('canonical_repo'):
        raise ValueError('Fleet index location is not configured')
    index = Path(settings['canonical_repo']) / 'releases/fleet-ready/current.json'
    pattern = re.compile(r'/jobs/(' + JOB_NAME.pattern + r')(?:/|$)')

    def names(value, found):
        if isinstance(value, dict):
            for item in value.values():
                names(item, found)
        elif isinstance(value, list):
            for item in value:
                names(item, found)
        elif isinstance(value, str):
            found.update(pattern.findall(value))
        return found

    referenced, indexed = set(), set()
    for record in (state / 'active.json', state / 'status.json', state / 'failure.json', index):
        if record.exists() or record.is_symlink():
            # An unreadable record fails closed: the caller thins nothing.
            found = names(read(record), set())
            referenced |= found
            if record == index:
                indexed = found
    return referenced, indexed


def tree_bytes(path):
    path = Path(path)
    if path.is_symlink() or not path.is_dir():
        return path.lstat().st_size
    total = 0
    for root, directories, files in os.walk(path):
        for name in directories + files:
            total += (Path(root) / name).lstat().st_size
    return total


def _remove_protected(function, path, error):
    # Clones can hold write-protected folders. Grant the owner write access to
    # the folder inside the tree being removed and retry once; rmtree never
    # follows symlinks, so this changes nothing outside the job.
    if not isinstance(error, PermissionError):
        raise error
    os.chmod(os.path.dirname(path), 0o700)
    if os.path.isdir(path) and not os.path.islink(path):
        os.chmod(path, 0o700)
    function(path)


def thin_job(job, now, kind):
    """Remove one job's reproducible bytes and keep its text evidence.

    repos/, node_modules/ and vendor/ go entirely, as do symlinks and every
    file that is not .json, .log, .txt or .md. Folders left empty go too.
    """
    job = Path(job)
    trees, files_removed, freed = [], 0, 0

    def remove(path):
        nonlocal freed
        freed += tree_bytes(path)
        if path.is_symlink() or not path.is_dir():
            path.unlink()
        else:
            shutil.rmtree(path, onexc=_remove_protected)

    repos = job / 'repos'
    if repos.exists() or repos.is_symlink():
        remove(repos)
        trees.append('repos')
    for root, directories, files in os.walk(job):
        base = Path(root)
        for name in sorted(directories):
            path = base / name
            # os.walk lists a link to a folder here; it is removed, not followed.
            if name in PRUNED_TREES or path.is_symlink():
                directories.remove(name)
                remove(path)
                trees.append(path.relative_to(job).as_posix())
        for name in sorted(files):
            path = base / name
            if path.is_symlink() or not name.lower().endswith(EVIDENCE_SUFFIXES):
                remove(path)
                files_removed += 1
    for root, _, _ in os.walk(job, topdown=False):
        base = Path(root)
        if base != job and not any(base.iterdir()):
            try:
                base.rmdir()
            except OSError:
                pass
    record = {'schema_version': 1, 'kind': kind, 'removed_trees': trees,
              'removed_files': files_removed, 'bytes_freed': freed,
              'kept': 'text evidence: ' + ', '.join(EVIDENCE_SUFFIXES),
              'pruned_at_utc': dt.datetime.fromtimestamp(now, dt.timezone.utc).isoformat(),
              'site_writes': False}
    write(job / 'pruned.json', record)
    return record


def checkout_only(job):
    """True for a job that holds nothing but its source checkout.

    once() writes selected-source.json, failure.json or a seal as soon as an
    attempt gets past checkout, so a job whose only entry is repos/ is a
    no-change exit or an interrupted checkout. It is never resumed and holds
    no evidence.
    """
    try:
        entries = list(Path(job).iterdir())
    except OSError:
        return False
    return (len(entries) == 1 and entries[0].name == 'repos'
            and entries[0].is_dir() and not entries[0].is_symlink())


def discard_checkout(job):
    """Remove a checkout-only job folder and return the bytes freed."""
    job = Path(job)
    freed = tree_bytes(job)
    shutil.rmtree(job, onexc=_remove_protected)
    return freed


def created(job):
    return int(Path(job).name.rsplit('-', 1)[1])


def present(path):
    return path.exists() or path.is_symlink()


def superseded_at(job):
    """When failure() retired this job before any publication, else None.

    failure() writes superseded.json only after the host receipt shows that
    publication never started, so the job wrote nothing remote. A job with
    any publication record is never treated as superseded here.
    """
    record = job / 'superseded.json'
    if (not record.is_file() or record.is_symlink()
            or present(job / 'publication.json') or present(job / 'SHA256SUMS.txt')):
        return None
    try:
        value = read(record)
        if (value.get('status') != 'blocked' or value.get('site_writes') is not False
                or not str(value.get('error', '')).startswith('superseded:')):
            return None
        return record.stat().st_mtime
    except (OSError, ValueError, AttributeError):
        return None


def interrupted(job):
    """True for an attempt stopped after source selection but before any
    failure record or seal. Only the job in active.json is ever resumed."""
    selected = job / 'selected-source.json'
    return (selected.is_file() and not selected.is_symlink()
            and not any(present(job / name) for name in
                        RETAINED_MARKERS + ('failure.json', 'superseded.json')))


def published(job):
    """True only for a job whose publication completed and verified."""
    try:
        return ((job / 'SHA256SUMS.txt').is_file()
                and not any((job / name).is_symlink() for name in ('publication.json', 'progress.json'))
                and read(job / 'publication.json').get('status') == 'pass'
                and read(job / 'progress.json').get('phase') == 'published')
    except (OSError, ValueError, AttributeError):
        return False


def retain_jobs(settings, now=None, limit=PRUNE_LIMIT, keep=PUBLISHED_KEEP):
    """Bound disk use by finished source jobs without touching a live one.

    No job named by active.json, status.json, failure.json or the Fleet-ready
    index is touched, nor a sealed or proposed job that neither reached
    `published` nor was retired as superseded before publication.
    A failed pre-publication attempt is thinned once its failure is older than
    the retry backoff. A published job is thinned once it is older than the
    `keep` newest other published jobs, and only while the Fleet-ready index
    names a job. Only the active job is ever resumed or seal-verified, and
    rollback sources are the current index, the source-host depot and on-site
    backups, so thinning an older published job cannot affect either.
    A checkout-only job (a no-change exit or an interrupted checkout) is
    removed outright once it is older than the same window. A superseded job
    (retired by failure() before publication started) and an interrupted
    attempt (selected source, but no failure record or seal) are thinned once
    older than the window. Neither wrote anything remote, and neither is in
    active.json, so neither is resumed.
    Order: checkout-only, failed, interrupted, superseded, then published,
    oldest first within each kind.
    """
    state = Path(settings['state_root'])
    jobs = state / 'jobs'
    now = time.time() if now is None else now
    summary = {'schema_version': 1, 'status': 'pass', 'pruned': [], 'bytes_freed': 0,
               'errors': [], 'remaining': 0, 'site_writes': False,
               'observed_at_utc': dt.datetime.fromtimestamp(now, dt.timezone.utc).isoformat()}
    if jobs.is_symlink() or not jobs.is_dir():
        return summary
    try:
        protected, indexed = referenced_jobs(settings)
    except (OSError, ValueError) as error:
        summary.update(status='skipped', errors=[{'error': 'Unreadable job reference: ' + str(error)}])
        write(state / 'retention.json', summary)
        return summary
    checkouts, failed, stopped, retired, finished = [], [], [], [], []
    for job in jobs.iterdir():
        marker = job / 'pruned.json'
        if (not JOB_NAME.fullmatch(job.name) or job.is_symlink() or not job.is_dir()
                or job.name in protected or marker.exists() or marker.is_symlink()):
            continue
        if checkout_only(job):
            if now - created(job) / 1e9 >= FAILURE_BACKOFF_SECONDS:
                checkouts.append(job)
            continue
        if any(present(job / name) for name in RETAINED_MARKERS):
            if published(job):
                finished.append(job)
            else:
                retired_at = superseded_at(job)
                if retired_at is not None and now - retired_at >= FAILURE_BACKOFF_SECONDS:
                    retired.append(job)
            continue
        failure = job / 'failure.json'
        if failure.is_file() and not failure.is_symlink():
            failed_at = failure.stat().st_mtime
            if now - failed_at >= FAILURE_BACKOFF_SECONDS:
                failed.append((failed_at, job.name, job))
        elif interrupted(job) and now - created(job) / 1e9 >= FAILURE_BACKOFF_SECONDS:
            stopped.append(job)
    finished.sort(key=created, reverse=True)
    older = sorted(finished[keep:], key=created) if indexed else []
    candidates = ([('checkout', job) for job in sorted(checkouts, key=created)]
                  + [('failed', job) for _, _, job in sorted(failed)]
                  + [('interrupted', job) for job in sorted(stopped, key=created)]
                  + [('superseded', job) for job in sorted(retired, key=created)]
                  + [('published', job) for job in older])
    for kind, job in candidates[:limit]:
        try:
            if kind == 'checkout':
                record = {'bytes_freed': discard_checkout(job)}
            else:
                record = thin_job(job, now, kind)
        except OSError as error:
            summary['errors'].append({'job': job.name, 'kind': kind, 'error': str(error)})
            continue
        summary['pruned'].append({'job': job.name, 'kind': kind})
        summary['bytes_freed'] += record['bytes_freed']
    summary['remaining'] = max(0, len(candidates) - limit)
    if summary['errors']:
        summary['status'] = 'partial'
    if candidates:
        write(state / 'retention.json', summary)
    return summary


def once(settings):
    os.umask(0o077)
    state = Path(settings['state_root'])
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    if state.stat().st_uid != os.geteuid() or state.stat().st_mode & 0o077:
        raise ReleaseError('Source controller state must be private and owner-controlled')
    lock = state / 'coordinator.lock'
    if lock.is_symlink():
        raise ReleaseError('Invalid coordinator lease')
    with lock.open('a') as lease:
        try:
            fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {'status': 'busy', 'site_writes': False}
        # Housekeeping runs under the lease so no attempt is created or resumed
        # meanwhile. It never blocks qualification; retention.json reports it.
        try:
            retain_jobs(settings)
        except OSError:
            pass
        active = state / 'active.json'
        if active.exists():
            progress_file = Path(read(active)['job']) / 'progress.json'
            if not progress_file.resolve().is_relative_to((state / 'jobs').resolve()):
                raise ReleaseError('Invalid active source job')
            progress = read(progress_file)
            verify_seal(progress)
            job = progress_file.parent
        else:
            catalog_checkout = state / 'discovery/MRN'
            if not catalog_checkout.exists():
                catalog_checkout.parent.mkdir(parents=True, exist_ok=True)
                clone('MRN', catalog_checkout)
            else:
                if git(catalog_checkout, 'status', '--porcelain'):
                    raise ReleaseError('Discovery mirror is dirty; preserve and inspect it')
                git_network('fetch', 'origin', 'main', cwd=catalog_checkout)
                git(catalog_checkout, 'checkout', '--detach', 'origin/main')
            names = sorted({'MRN', 'MRN-qa-engine'} | {row['repository'] for row in roster(catalog_checkout)})
            refs = remote_refs(names)
            previous = read(state / 'status.json') if (state / 'status.json').exists() else {}
            if previous.get('observed_refs') == refs and previous.get('status') in ('fleet_ready', 'no_change'):
                return previous
            # Failed qualification is safe to retry in a fresh attempt. Preserve
            # diagnostics and every prior candidate; a failed attempt never wrote.
            vector = digest(canonical(refs))
            failures = list((state / 'jobs').glob(vector[:20] + '-*/failure.json'))
            if failures and time.time() - max(p.stat().st_mtime for p in failures) < FAILURE_BACKOFF_SECONDS:
                return {'status': 'qualification_backoff', 'site_writes': False}
            job = state / 'jobs' / (vector[:20] + '-' + str(time.time_ns()))
            job.mkdir(parents=True)
            repo = job / 'repos/MRN'
            standalone = job / 'repos/MRN-plugins'
            standalone.mkdir(parents=True)
            try:
                clone('MRN', repo)
                for name in names:
                    if name not in ('MRN', 'MRN-qa-engine'):
                        clone(name, standalone / name)
                dependencies(repo, standalone, settings)
                policy = read(Path(__file__).with_name('policy.json'))
                selected = snapshot(repo, standalone, policy)
                if selected['refs'] != refs:
                    raise ReleaseError('superseded: source moved during checkout')
                if previous.get('material_sha256') == selected['material_sha256']:
                    value = {**previous, 'status': 'no_change', 'observed_refs': refs, 'site_writes': False}
                    write(state / 'status.json', value)
                    # Nothing references this fresh checkout. If removal
                    # fails, retention removes it once it leaves the window.
                    try:
                        discard_checkout(job)
                    except OSError:
                        pass
                    return value
                write(job / 'selected-source.json', selected)
                metadata = prepare_metadata(repo, standalone, policy, settings['qualified_packages'],
                                            job, selected, settings['canonical_repo'])
                prepare_registry(repo, standalone, job, settings['canonical_repo'])
                commit(repo, 'Reconcile cumulative Fleet source metadata ' + metadata['release_id'],
                       metadata['epoch'] + 1, settings, job / 'metadata-commit-qa.log')
                generate_lock(repo, standalone)
                env = {**os.environ, 'GIT_AUTHOR_DATE': str(metadata['epoch'] + 2) + ' +0000',
                       'GIT_COMMITTER_DATE': str(metadata['epoch'] + 2) + ' +0000'}
                git(repo, 'add', 'stack/manifests/stack-release.lock.json')
                staged_gate(repo, settings, job / 'lock-commit-qa.log')
                gated_commit(repo, 'Lock automatic Fleet source ' + metadata['release_id'], env, settings)
                built = build_all(repo, standalone, job, 'a')
                rebuilt = build_all(repo, standalone, job, 'b')
                deterministic(built, rebuilt)
                qualified = qualify(repo, standalone, built, settings['qualification'], job / 'evidence', selected)
                assert_refs(refs)
                progress = paths({'phase': 'qualified', 'metadata': metadata, 'qualified': qualified,
                                  'built': built, 'repo': repo, 'standalone': standalone})
                seal(job, progress)
                write(active, {'job': str(job)})
            except Exception as error:
                write(job / 'failure.json', {'error': str(error), 'site_writes': False})
                raise
        repo, standalone = Path(progress['repo']), Path(progress['standalone'])
        engine = repo.parent / 'MRN-qa-engine'
        settings['qualification'] = {**settings['qualification'], 'qa_engine': str(engine / 'bin/mrn-qa'),
                                    'qa_engine_root': str(engine)}
        metadata = progress['metadata']
        refs = metadata['snapshot']['refs']
        if 'MRN-qa-engine' not in refs and progress['phase'] != 'published':
            raise ReleaseError('superseded: qualification toolchain was not bound to accepted source')
        if 'site_release_runner' not in progress['built'] and progress['phase'] != 'published':
            raise ReleaseError('superseded: qualification did not include the Fleet site-release runner')
        if not settings['publish']:
            return {'status': 'qualified_rehearsal', 'job': str(job), 'site_writes': False}
        if progress['phase'] == 'qualified':
            assert_refs(refs)
            cache_qualified_packages(settings, repo, progress['qualified'])
            progress['pr'] = propose(repo, job, metadata)
            progress['phase'] = 'proposed'
            seal(job, progress)
        if progress['phase'] == 'proposed':
            progress['merged'] = accept_proposal(repo, progress['pr'], refs)
            progress['phase'] = 'merged'
            seal(job, progress)
        if progress['phase'] == 'merged':
            merged = progress['merged']
            assert_refs({**refs, 'MRN': merged})
            git_network('fetch', 'origin', 'main', cwd=repo)
            git(repo, 'checkout', '--detach', merged)
            clean_main(repo)
            report = promotion.evaluate_candidate(repo, metadata['previous_lock'],
                read(repo / 'stack/manifests/stack-release.lock.json'),
                read(repo / 'stack/manifests/component-catalog.json'), standalone)
            write(job / 'promotion.json', report)
            if report['status'] != 'pass':
                raise ReleaseError('Merged candidate reconciliation failed')
            # Final artifacts and evidence come from clean merged main. Retain
            # pre-merge proof; never overwrite a qualified candidate's bytes.
            selected = snapshot(repo, standalone, read(Path(__file__).with_name('policy.json')))
            attempt = job / ('merged-' + str(time.time_ns()))
            attempt.mkdir()
            (attempt / 'packages').symlink_to(job / 'packages', target_is_directory=True)
            built = build_all(repo, standalone, attempt, 'a')
            rebuilt = build_all(repo, standalone, attempt, 'b')
            deterministic(built, rebuilt)
            qualified = qualify(repo, standalone, built, settings['qualification'], attempt / 'evidence', selected)
            progress.update(phase='ready', built=paths(built), qualified=qualified)
            metadata['snapshot'] = selected
            seal(job, progress)
        if progress['phase'] == 'ready':
            publish(settings, repo, job, progress['built'], progress['qualified'], metadata, progress['merged'])
            progress['phase'] = 'published'
            seal(job, progress)
        publication = read(job / 'publication.json')
        install_local_index(settings, repo, standalone, job, progress['built'], progress['qualified'], publication)
        value = {'status': 'fleet_ready', 'release_id': metadata['release_id'],
                 'material_sha256': metadata['snapshot']['material_sha256'],
                 'observed_refs': metadata['snapshot']['refs'], 'pr': progress['pr'],
                 'job': str(job), 'lock_sha256': progress['built']['proof']['lock_sha256'],
                 'site_writes': False, 'site_adoption_verified': False}
        write(state / 'status.json', value)
        active.unlink()
        return value


def deterministic(first, second):
    keys = ('fleet', 'bootstrap_archive', 'optional_archive', 'site_release_runner')
    if any(key not in first or key not in second or file_hash(first[key]) != file_hash(second[key]) for key in keys):
        raise ReleaseError('Independent deterministic rebuilds differ')


def failure(settings, error):
    state = Path(settings['state_root'])
    status = {'status': 'blocked', 'error': str(error), 'site_writes': False,
              'observed_at_utc': dt.datetime.now(dt.timezone.utc).isoformat()}
    active = state / 'active.json'
    if active.exists():
        job = Path(read(active)['job'])
        status['evidence'] = str(job)
        if str(error).startswith('superseded:'):
            progress = read(job / 'progress.json')
            verify_seal(progress)
            # A superseded accepted snapshot is read-only. Never abandon an
            # unknown publication; its host receipt must be reconciled first.
            safe = progress['phase'] in ('qualified', 'merged')
            if progress['phase'] == 'proposed':
                proposal = json.loads(run(['gh', 'pr', 'view', str(progress['pr']), '--repo', REPOSITORY,
                    '--json', 'state,headRefOid,body']))
                marker = 'MRN_FLEET_SOURCE_VECTOR=' + progress['metadata']['snapshot']['source_vector_sha256']
                if (proposal['headRefOid'] != git(progress['repo'], 'rev-parse', 'HEAD')
                        or marker not in proposal['body']):
                    raise ReleaseError('Superseded promotion ownership differs; preserve it for review')
                if proposal['state'] == 'OPEN':
                    # Only the worker's exact obsolete proposal is closed. Its
                    # branch, artifacts and evidence remain recovery history.
                    run(['gh', 'pr', 'close', str(progress['pr']), '--repo', REPOSITORY])
                safe = True
            if progress['phase'] == 'ready':
                safe = remote_host(settings, 'receipt', progress['metadata']['release_id'])['status'] == 'not_started'
            if safe:
                write(job / 'superseded.json', status)
                active.unlink()
    write(state / 'failure.json', status)
    signature = digest(canonical({'error': status['error'], 'evidence': status.get('evidence', '')}))
    marker = state / 'last-failure-notification.json'
    previous = read(marker) if marker.exists() else {}
    if settings['report_failures'] and previous.get('signature') != signature:
        if sys.platform == 'darwin':
            message = 'Source release blocked: ' + status['error'] + '. Evidence: ' + str(state / 'failure.json')
            subprocess.run(['osascript', '-e', 'display notification ' + json.dumps(message)
                            + ' with title "MRN Fleet source"'], capture_output=True, check=False, timeout=20)
        write(marker, {'signature': signature, 'status': status})
    return status


def main():
    environment = service_environment(os.environ)
    os.environ.clear()
    os.environ.update(environment)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, required=True)
    args = parser.parse_args()
    settings = config(args.config)
    try:
        result = once(settings)
        print(json.dumps(result, sort_keys=True))
        return 0
    except (ReleaseError, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        # Persist actionable status. Logs/evidence remain private; source checks
        # do not generate a site approval request or attempt credential fallback.
        status = failure(settings, error)
        print(json.dumps(status, sort_keys=True))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
