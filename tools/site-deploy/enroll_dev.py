#!/usr/bin/env python3
"""Resumable, operator-owned CloudPanel Dev deployment enrollment.

Bootstrap only queues new sites. Operators can explicitly adopt a reviewed
existing site and repository, then arm automatic Dev after qualification.
"""
import argparse
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from datetime import datetime, timezone

from deploy import allowed, digest
from enrollment_github import GitHub
from cache_policy import WORDPRESS_CACHE_PROBE, head, verify_cloudpanel_origin, verify_uncached_html
from deploy import http_check

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS.parents[1] / 'stack/scripts'))
from bootstrap_readiness import update as update_readiness
ACCOUNT = 'mrnwebdesigns.1password.com'
CLOUDPANEL_DATABASE = Path('/home/clp/htdocs/app/data/db.sq3')


def check(value, pattern, label):
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise ValueError('Invalid ' + label)
    return value


def private_path(path, directory=False):
    """Configuration/state must be operator-owned, never writable by a site."""
    path = Path(path)
    if path.is_symlink():
        raise ValueError('Symlinked enrollment path')
    info = path.stat()
    if info.st_uid != os.geteuid() or info.st_mode & 0o022:
        raise ValueError('Enrollment path must be operator-owned and not group/world writable')
    if directory != stat.S_ISDIR(info.st_mode):
        raise ValueError('Unexpected enrollment path type')
    return path


def save(path, value):
    path = Path(path)
    fd, name = tempfile.mkstemp(prefix='.enrollment-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as output:
            json.dump(value, output, indent=2, sort_keys=True)
            output.write('\n'); output.flush(); os.fsync(output.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def command(argv, **kwargs):
    result = subprocess.run(argv, capture_output=True, timeout=kwargs.pop('timeout', 120), **kwargs)
    if result.returncode:
        # WordPress/credential subprocess output can contain secrets.
        raise RuntimeError('Enrollment subprocess failed: ' + Path(argv[0]).name + '; output withheld')
    return result.stdout


def load_config(path):
    config = json.loads(private_path(path).read_text())
    if config.get('schema') != 1 or config.get('enabled') is not True:
        raise ValueError('Dev enrollment is not enabled in the operator configuration')
    if config.get('github_owner') != 'mrnwebdesigns':
        raise ValueError('Enrollment is restricted to the MRN GitHub owner')
    if config.get('github_owner_type') not in ('User', 'Organization'):
        raise ValueError('Explicit GitHub owner type is required')
    check(config.get('tooling_ref'), r'[0-9a-f]{40}', 'immutable tooling revision')
    check(config.get('ssh_host'), r'[A-Za-z0-9][A-Za-z0-9.-]*', 'SSH hostname')
    if not isinstance(config.get('ssh_port'), int) or not 1 <= config['ssh_port'] <= 65535:
        raise ValueError('Invalid SSH port')
    for key in ('state_root', 'sites_root', 'known_hosts_file', 'qa_bin'):
        if not Path(config.get(key, '')).is_absolute():
            raise ValueError('Absolute operator path required: ' + key)
    if not config.get('credential_command') or not all(isinstance(v, str) for v in config['credential_command']):
        raise ValueError('Operator credential command required')
    validate_developer_access(config)
    root = Path(config['state_root'])
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    private_path(root, directory=True)
    if root.stat().st_mode & 0o077:
        raise ValueError('Enrollment state must be private (0700)')
    # Run only this reviewed tool checkout; a branch name or dirty tree is not a pin.
    repo = TOOLS.parents[1]
    if command(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip() != config['tooling_ref']:
        raise ValueError('Enrollment tooling checkout does not match its configured immutable revision')
    if command(['git', '-C', str(repo), 'status', '--porcelain', '--untracked-files=no'], text=True).strip():
        raise ValueError('Enrollment tooling checkout has local edits')
    return config


def validate_developer_access(config):
    teams, users = config.get('team_slugs', []), config.get('collaborators', [])
    for values in (teams, users):
        if not isinstance(values, list) or any(not isinstance(v, str) or not re.fullmatch(r'[a-z0-9][a-z0-9-]*', v) for v in values):
            raise ValueError('Developer access must be explicit GitHub team slugs or collaborator logins')
        if len(values) != len(set(values)):
            raise ValueError('Duplicate developer access entry')
    if not teams and not users:
        raise ValueError('At least one approved developer team or collaborator is required')
    if config['github_owner_type'] == 'User' and teams:
        raise ValueError('GitHub user accounts use collaborators, not organization teams')


def site_process_env():
    # Website code and its source scanners must never inherit the credential
    # service's token or GitHub administration environment.
    return {key: os.environ[key] for key in ('PATH', 'LANG', 'LC_ALL', 'TMPDIR') if key in os.environ}


def wp(site, code):
    argv = ['sudo', '-u', site['user'], '--', 'env', 'WP_CLI_PHP_ARGS=-d memory_limit=512M',
            'wp', '--path=' + site['root'], '--skip-themes', 'eval', code]
    output = command(argv, text=True, timeout=300, env=site_process_env())
    rows = [line[11:] for line in output.splitlines() if line.startswith('MRN_RESULT=')]
    if len(rows) != 1:
        raise ValueError('WordPress did not return one identity/backup receipt')
    return json.loads(rows[0])


def identify(root, config):
    root = Path(root)
    sites = Path(config['sites_root']).resolve()
    if not root.is_absolute() or root.is_symlink() or root.resolve() != root:
        raise ValueError('WordPress root must be an absolute physical path')
    relative = root.relative_to(sites).parts
    if len(relative) != 3 or relative[1] != 'htdocs':
        raise ValueError('Expected a CloudPanel /home/<owner>/htdocs/<domain> site')
    user, _, domain = relative
    check(user, r'[a-z_][a-z0-9_-]*', 'CloudPanel owner')
    check(domain, r'[a-z0-9][a-z0-9-]*\.mrndev\.io', 'Dev domain')
    account = pwd.getpwnam(user)
    if account.pw_uid == 0 or root.stat().st_uid != account.pw_uid or Path(account.pw_dir) != sites / user:
        raise ValueError('CloudPanel owner or home differs from the intended site')
    site = {'root': str(root), 'user': user, 'uid': account.pw_uid, 'gid': account.pw_gid,
            'home': account.pw_dir, 'url': 'https://' + domain, 'domain': domain}
    identity = wp(site, "echo 'MRN_RESULT=' . wp_json_encode(array('url'=>untrailingslashit(home_url()), 'environment'=>wp_get_environment_type(), 'slug'=>get_stylesheet(), 'template'=>get_template(), 'root'=>realpath(ABSPATH)));" )
    if identity['url'] != site['url'] or identity['root'] != site['root'] or identity['environment'] != 'development':
        raise ValueError('Fresh WordPress identity is not this exact development environment')
    for key in ('slug', 'template'):
        site[key] = check(identity[key], r'[a-z0-9_-]+', 'theme identity')
    if site['slug'] == site['template']:
        raise ValueError('Dev enrollment requires an active child theme')
    site['source_path'] = 'public/wp-content/themes/' + site['slug']
    site['repository'] = config['github_owner'] + '/' + domain.removesuffix('.mrndev.io') + '-site'
    site['state_dir'] = str(sites / user / '.mrn-site-deploy' / 'dev')
    return site


def credentials(config, site, repository_only=False):
    request = {'account': ACCOUNT, 'domain': site['domain'],
               'site_user': site['user'], 'repository': site['repository']}
    if repository_only:
        request['repository_only'] = True
    result = command(config['credential_command'], input=json.dumps(request), text=True)
    data = json.loads(result)
    required = ('github_token',) if repository_only else (
        'github_token', 'qa_engine_token', 'deploy_private_key', 'deployment_notification_token')
    if data.get('account') != ACCOUNT or any(not data.get(key) for key in required):
        raise ValueError('MRN business credential lookup is incomplete')
    if repository_only:
        return data
    # Canonical operator-verified host keys, never ssh-keyscan trust-on-first-use.
    known_hosts = private_path(config['known_hosts_file'])
    data['known_hosts'] = known_hosts.read_text()
    if not data['known_hosts'].strip():
        raise ValueError('Pinned SSH host keys are missing')
    return data


def runtime_prepare(site, secrets):
    """Every first runtime setup write follows the shared verified backup gate."""
    code = (TOOLS / 'backup.php').read_text().removeprefix('<?php')
    label = 'mrn-dev-enrollment-' + str(time.time_ns())
    backup = wp(site, "putenv('MRN_BACKUP_LABEL=" + label + "');\n" + code)
    if backup.get('valid') is not True or backup.get('label') != label:
        raise ValueError('Enrollment requires a fresh verified remote database backup')
    with tempfile.TemporaryDirectory(prefix='mrn-enrollment-key-') as temporary:
        key = Path(temporary) / 'identity'
        key.write_text(secrets['deploy_private_key'] + '\n'); key.chmod(0o600)
        public = command(['ssh-keygen', '-y', '-P', '', '-f', str(key)], text=True).strip()
    if not re.fullmatch(r'(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d+) [A-Za-z0-9+/=]+', public):
        raise ValueError('Unsupported deployment identity')
    # Run all site-owned filesystem writes as the site user. Even if that user
    # replaces a directory between checks, this cannot become a root write.
    setup = r"""
import json, os, pathlib, sys
request = json.load(sys.stdin)
home = pathlib.Path(request['home'])
if home.resolve() != home or home.stat().st_uid != os.geteuid():
    raise SystemExit('Wrong site home')
for path in (home / '.ssh', home / '.mrn-site-deploy', pathlib.Path(request['state_dir'])):
    if path.is_symlink() or (path.exists() and (path.stat().st_uid != os.geteuid() or not path.is_dir())):
        raise SystemExit('Unsafe site-private path')
    path.mkdir(mode=0o700, exist_ok=True)
    path.chmod(0o700)
keys = home / '.ssh/authorized_keys'
if keys.is_symlink() or (keys.exists() and (not keys.is_file() or keys.stat().st_uid != os.geteuid() or keys.stat().st_nlink != 1)):
    raise SystemExit('Unsafe authorized_keys')
existing = keys.read_text() if keys.exists() else ''
public = request['public']
parts = public.split()
# A key already carrying restrictions stays restricted. Do not add an
# unrestricted duplicate merely because its line starts with options.
present = any(any(words[i:i+2] == parts for i in range(len(words)-1))
              for words in (line.split() for line in existing.splitlines()))
if not present:
    fd = os.open(keys, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'w') as stream:
        stream.write('\n' + public + ' mrn-dev-enrollment\n')
    keys.chmod(0o600)
"""
    command(['sudo', '-u', site['user'], '--', 'python3', '-c', setup],
            input=json.dumps({'home': site['home'], 'state_dir': site['state_dir'], 'public': public}), text=True, env=site_process_env())
    return backup


def capture_child(site):
    root = Path(site['root']) / 'wp-content/themes' / site['slug']
    if root.is_symlink() or root.resolve() != root:
        raise ValueError('Enrollment refuses a deployed loader or symlinked child; reconcile existing deployment first')
    files, baseline = {}, {}
    total = 0
    for path in sorted(root.rglob('*')):
        relative = path.relative_to(root).as_posix()
        if any(ord(character) < 32 for character in relative):
            raise ValueError('Control character in child source filename')
        if not allowed(relative):
            continue
        if path.is_symlink() or (path.is_file() and path.stat().st_nlink != 1):
            raise ValueError('Child source contains symlinks or hard links')
        if not path.is_file():
            continue
        data = path.read_bytes(); total += len(data)
        if total > 32 * 1024 * 1024 or len(files) >= 2000:
            raise ValueError('Child snapshot exceeds automatic enrollment limit')
        baseline[relative] = hashlib.sha256(data).hexdigest()
        files[site['source_path'] + '/' + relative] = data
    functions = site['source_path'] + '/functions.php'
    if functions not in files or site['source_path'] + '/style.css' not in files:
        raise ValueError('Child functions.php and style.css are required')
    if any(name in baseline for name in ('mrn-assets.json', 'mrn-release.json', 'mrn-release-assets.php')):
        raise ValueError('Immutable deployment output is not editable source')
    return files, digest(baseline)


def snapshot(site):
    files, baseline = capture_child(site)
    return opt_in_assets(site, files), baseline


def opt_in_assets(site, files):
    files = dict(files)
    functions = site['source_path'] + '/functions.php'
    if b'mrn-release-assets.php' not in files[functions]:
        original = files[functions]
        if not original.startswith(b'<?php'):
            raise ValueError('Unexpected child PHP entry point')
        optin = b"\n// The trusted MRN build supplies the immutable asset adapter.\nif ( is_file( __DIR__ . '/mrn-release-assets.php' ) ) {\n\trequire_once __DIR__ . '/mrn-release-assets.php';\n}\n"
        header = re.match(rb'<\?php\s*/\*\*.*?\*/', original, re.DOTALL)
        insertion = header.end() if header else 5
        files[functions] = original[:insertion] + (b'\n' if header else b'') + optin + original[insertion:]
    return files


def verify_cloudpanel_site_id(site, site_id):
    with closing(sqlite3.connect(CLOUDPANEL_DATABASE.as_uri() + '?mode=ro', uri=True)) as database:
        rows = database.execute(
            'SELECT id, domain_name, user, root_directory FROM site WHERE id = ? OR domain_name = ?',
            (site_id, site['domain'])).fetchall()
    if rows != [(site_id, site['domain'], site['user'], site['domain'])]:
        raise ValueError('CloudPanel inventory does not match the reviewed Dev site ID, owner and root')


def adoption_preflight(site, allow_prepared=False):
    result = wp(site, WORDPRESS_CACHE_PROBE + """
global $updraftplus;
$services = array_values(array_filter((array) get_option('updraft_service', array())));
$theme = get_stylesheet_directory();
echo 'MRN_RESULT=' . wp_json_encode($cache + array(
    'siteurl'=>untrailingslashit(site_url()),
    'theme'=>realpath($theme), 'writable'=>is_writable($theme),
    'backup_ready'=>is_object($updraftplus) && is_callable(array($updraftplus, 'backupnow_database'))
        && !empty($services) && !in_array('none', $services, true)));
""")
    theme = Path(site['root']) / 'wp-content/themes' / site['slug']
    if result.get('siteurl') != site['url'] or result.get('theme') != str(theme) or result.get('writable') is not True:
        raise ValueError('Existing Dev requires an exact WordPress site URL and a writable physical child theme')
    if result.get('backup_ready') is not True:
        raise ValueError('Existing Dev requires a configured remote Updraft database backup')
    command(['sudo', '-u', site['user'], '--', 'python3', '-c', '''
import pathlib, subprocess, sys
theme, state = map(pathlib.Path, sys.argv[1:3])
repo = subprocess.run(['git', '-C', str(theme), 'rev-parse', '--show-toplevel'], capture_output=True)
if (repo.returncode == 0 or (theme / '.git').is_symlink() or (theme / '.git').exists()
        or state.resolve() != state or (state.exists() and
            (sys.argv[3] != 'True' or not state.is_dir() or any(state.iterdir())))):
    raise SystemExit('Existing deployment evidence')
''', str(theme), site['state_dir'], str(allow_prepared)], env=site_process_env())
    verify_cloudpanel_origin(Path(site['home']) / '.varnish-cache/settings.json', result)
    http_check(site['url'] + '/wp-json/', rest=True)
    return verify_uncached_html(site['url'], [site['url'] + '/'])


def adoption_files(site, config, tree):
    deployed, baseline = capture_child(site)
    prefix = site['source_path'] + '/'
    tracked = {name: row for name, row in tree.items()
               if name.startswith(prefix) and allowed(name[len(prefix):]) and row.get('type') != 'tree'}
    if tracked.keys() != deployed.keys() or any(
            row.get('type') != 'blob' or row.get('mode') != '100644'
            or row.get('sha') != hashlib.sha1(b'blob %d\0' % len(deployed[name]) + deployed[name]).hexdigest()
            for name, row in tracked.items()):
        raise ValueError('Installed child tree differs from the exact existing Git commit; reconcile in Git before adoption')
    if any(name.startswith('.github/workflows/') or name == 'scripts/content/migrations.json' for name in tree):
        raise ValueError('Existing workflows or content migrations require separate adoption review')
    files = source_files(site, config, opt_in_assets(site, deployed), adopting=True)
    additions = set(files) - set(deployed)
    if additions & tree.keys() or any(
            tree.get(str(parent), {}).get('type', 'tree') != 'tree'
            for name in additions for parent in Path(name).parents):
        raise ValueError('Existing tracked paths collide with the generated Dev deployment files')
    return files, baseline


def handoff(site):
    return (f"# Deploy this website\n\nDev: {site['url']}\nRepository: https://github.com/{site['repository']}\n\n"
            "Use your existing Git app. Pull first, commit your child-theme changes, and push main.\n"
            "QA must pass before the same commit is built, backed up and deployed to Dev.\n"
            "CSS/JS versions and minified files are generated automatically; do not flush all caches.\n"
            "For a deliberate Dev request, create and push a new deploy-dev-<date>-<number> tag.\n"
            "Wait for Deploy site, then check the Dev URL. A green MRN source push is only a signal.\n\n"
            "Live and Both are disabled. Databases, uploads, parent themes and shared plugins are outside this deployment.\n"
            "Do not upload theme changes directly to the server. GitHub CLI is not required.\n\n"
            "Deployment setup verification: pending.\n").encode()


def source_files(site, config, files, adopting=False):
    files = release_metadata(site, files)
    wrapper = (TOOLS / 'site-deploy.yml.template').read_text().replace('TOOLING_SHA', config['tooling_ref'])
    wrapper = wrapper.replace('SOURCE_PATH', site['source_path']).replace('THEME_SLUG', site['slug']).replace('live_enabled: true', 'live_enabled: false')
    if adopting:
        wrapper = wrapper.replace('options: [dev, staging, live, both]', 'options: [dev]')
        wrapper = wrapper.replace('  deploy:\n', "  deploy:\n    if: ${{ !inputs.target || inputs.target == 'dev' }}\n")
    result = {**files, '.github/workflows/site-deploy.yml': wrapper.encode(),
            '.github/workflows/site-push.yml': (TOOLS / 'site-push.yml.template').read_bytes(),
            '.github/workflows/site-deploy-failure.yml': (TOOLS / 'site-deploy-failure.yml.template').read_text().replace('TOOLING_SHA', config['tooling_ref']).encode(),
            'DEPLOYMENT.md': handoff(site), '.mrn-qa.env': b'MRN_QA_SAMPLE_PATH=/\n'}
    if not adopting:
        result.update({'.gitignore': b'.DS_Store\n.env*\nnode_modules/\nvendor/\n',
                       'README.md': ('# ' + site['domain'] + '\n\nSite-owned child-theme source. See DEPLOYMENT.md.\n').encode()})
    return result


def release_metadata(site, files):
    """Complete a new child scaffold without replacing authored release notes."""
    files = dict(files)
    readme = site['source_path'] + '/readme.txt'
    if readme not in files:
        style = files[site['source_path'] + '/style.css'].decode('utf-8')
        version = re.search(r'^\s*Version:\s*([0-9][A-Za-z0-9.+-]*)\s*$', style, re.MULTILINE)
        if not version:
            raise ValueError('Child theme requires a valid Version header before enrollment')
        files[readme] = (f"=== {site['slug']} ===\nStable tag: {version[1]}\n\n"
                        "Site-owned child theme. Deployment instructions are in DEPLOYMENT.md.\n").encode()
    return files


def source_qa(config, files, destination):
    # Only theme files plus trusted generated top-level files are materialized.
    destination.mkdir(mode=0o700, exist_ok=True)
    for name, content in files.items():
        path = destination / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(content)
    command(['git', 'init', '--initial-branch=main', str(destination)], text=True)
    command(['git', '-C', str(destination), 'add', '.'], text=True)
    result = subprocess.run([config['qa_bin'], 'run', '--project-root', str(destination), '--run-api', 'static',
        '--run-smoke', 'never', '--run-accessibility', 'never', '--run-performance', 'never', '--run-cwv', 'never',
        '--run-phpcbf', 'never', '--output-file', str(destination.with_suffix('.qa.md'))],
        capture_output=True, timeout=900, env={**site_process_env(), 'HOME': str(destination.parent), 'MRN_QA_PROJECT_KIND': 'generic',
            'MRN_QA_CODE_ANALYSIS_SCOPE': 'all', 'MRN_QA_STACK_ROOT': str(TOOLS.parents[1])})
    destination.with_suffix('.qa.log').write_bytes(result.stdout + result.stderr)
    if result.returncode:
        raise ValueError('Initial child source failed MRN QA; no source was published')


def timestamp():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


class Enrollment:
    def __init__(self, config, directory, state, github, secret_values):
        self.config, self.directory, self.state = config, directory, state
        self.github, self.secrets = github, secret_values
        self.site = state['site']

    def persist(self, **values):
        self.state.update(values, updated_at=timestamp())
        save(self.directory / 'state.json', self.state)

    def signal(self, sha):
        runs = [row for row in self.github.runs('site-push.yml', sha)
                if row.get('event') == 'push' and row.get('head_branch') == 'main' and row.get('head_sha') == sha]
        if len(runs) > 1:
            raise ValueError('Ambiguous source signal; inspect enrollment')
        if not runs or runs[0].get('status') != 'completed':
            return None
        if runs[0].get('conclusion') != 'success':
            raise ValueError('Source signal failed')
        return runs[0]

    def qualification_runs(self):
        return [row for row in self.github.runs('site-deploy.yml', self.state['source_sha'])
                if row.get('event') == 'workflow_dispatch'
                and row.get('display_title') == 'MRN Dev qualification ' + self.state['binding']]

    def reconcile_adoption_proof(self, previous_tooling_ref, run_id):
        s, gh, site = self.state, self.github, self.site
        if (not s.get('adoption') or s['stage'] != 'qualification-dispatched'
                or s['tooling_ref'] != previous_tooling_ref or previous_tooling_ref == self.config['tooling_ref']
                or gh.head() != s['source_sha']):
            raise ValueError('Proof reconciliation requires the unchanged existing-site qualification and prior tooling pin')
        gh.verify_dev_policy()
        for name, value in (('DEPLOY_READY', '0'), ('DEPLOY_ENROLLMENT_SOURCE_SHA', s['source_sha'])):
            if gh.request('GET', gh.prefix + '/environments/dev/variables/' + name).get('value') != value:
                raise ValueError('Proof reconciliation requires disarmed Dev and its original authorization')
        for name in ('MRN_AUTO_DEV_AFTER', 'MRN_RELEASE_REQUESTS_AFTER'):
            if gh.request('GET', gh.prefix + '/actions/variables/' + name, missing=True) is not None:
                raise ValueError('Proof reconciliation requires absent automatic deployment cutoffs')
        runs = self.qualification_runs()
        if (len(runs) != 1 or str(runs[0].get('id')) != run_id
                or runs[0].get('html_url') != s.get('qualification_run')
                or runs[0].get('conclusion') != 'success'):
            raise ValueError('Proof reconciliation requires the one recorded successful qualification run')
        proof = gh.proof(runs[0], s['source_sha'], site['url'], site['slug'], qualification=True,
                         prior_release=s.get('recovery_prior_release'), cloudpanel=True)
        if not proof:
            raise ValueError('Recorded qualification is not complete')
        verify_uncached_html(site['url'], [site['url'] + '/'])
        if head(site['url'] + '/').get('x-mrn-site-release') != proof['release_id']:
            raise ValueError('The qualification release is no longer selected publicly')
        save(self.directory / 'qualification.json', proof)
        self.persist(stage='arm-dev', qualification_run=proof['run_url'], tooling_ref=self.config['tooling_ref'],
                     proof_reconciled_from=previous_tooling_ref)

    def recover_qualification(self):
        """Explicit operator repair only; ordinary scanner retries cannot enter."""
        s, gh, site = self.state, self.github, self.site
        if s['stage'] != 'qualification-dispatched' or gh.head() != s['source_sha']:
            raise ValueError('Recovery requires the unchanged failed first-qualification source')
        runs = [row for row in gh.runs('site-deploy.yml', s['source_sha'])
                if row.get('event') == 'workflow_dispatch' and row.get('display_title') == 'MRN Dev qualification ' + s['binding']]
        if len(runs) != 1 or runs[0].get('status') != 'completed' or runs[0].get('conclusion') != 'failure':
            raise ValueError('Recovery requires one completed failed qualification, never an unknown outcome')
        run = runs[0]
        for name, expected in (('DEPLOY_READY', '0'), ('DEPLOY_ENROLLMENT_SOURCE_SHA', s['source_sha'])):
            actual = gh.request('GET', gh.prefix + '/environments/dev/variables/' + name)
            if actual.get('value') != expected:
                raise ValueError('Recovery requires Dev to remain disarmed for the failed qualification')
        for name in ('MRN_AUTO_DEV_AFTER', 'MRN_RELEASE_REQUESTS_AFTER'):
            actual = gh.request('GET', gh.prefix + '/actions/variables/' + name, missing=True)
            if actual and actual.get('value'):
                raise ValueError('Recovery cannot change an armed deployment consumer')
        receipt, browser, runtime = gh.deployment_evidence(run, s['source_sha'])
        if (receipt.get('status') != 'public-verified' or receipt.get('source_sha') != s['source_sha']
                or any(receipt.get(key) != value for key, value in {
                    'repository':site['repository'], 'environment':'dev', 'url':site['url'], 'slug':site['slug']}.items())
                or receipt.get('transfer_backup', {}).get('valid') is not True):
            raise ValueError('Failed qualification lacks a verified exact-site activation receipt')
        order = receipt.get('deployment_order', {})
        if str(order.get('run_id')) != str(run['id']) or order.get('event') != 'workflow_dispatch':
            raise ValueError('Recovery receipt does not belong to the failed qualification run')
        required = {'stage', 'activate', 'rollback-test', 'reactivate'}
        if not s.get('recovery_prior_release'):
            required.add('adopt')
        backups = {row['operation']:row.get('backup', {}).get('valid') for row in receipt.get('steps', [])}
        if any(backups.get(key) is not True for key in required):
            raise ValueError('Recovery requires the retained adoption and rollback backup evidence')
        # Read as the site owner; operator credentials are never inherited.
        pointer = json.loads(command(['sudo', '-u', site['user'], '--', 'cat', site['state_dir'] + '/current.json'],
                                     text=True, env=site_process_env()))
        if pointer not in (receipt.get('current'), receipt.get('previous')) or pointer.get('schema') != 1:
            raise ValueError('Runtime changed since failed qualification; recovery requires inspection')
        prior = check(pointer.get('release_id'), r'[0-9a-f]{64}', 'retained recovery release')
        files = {key:base64.b64decode(value) for key,value in json.loads((self.directory / 'source.json').read_text()).items()}
        files = source_files(site, self.config, files, adopting=bool(s.get('adoption')))
        source_qa(self.config, files, self.directory / ('recovery-source-' + str(time.time_ns())))
        recovery_id = str(time.time_ns())
        save(self.directory / ('recovery-' + recovery_id + '.json'), {
            'state':dict(s), 'failed_run':run, 'receipt':receipt, 'browser':browser, 'runtime':runtime, 'pointer':pointer})
        save(self.directory / ('recovery-' + recovery_id + '-source.json'), {
            key:base64.b64encode(value).decode() for key,value in files.items()})
        self.persist(stage='recover-source', recovery_id=recovery_id, recovery_prior_release=prior,
                     tooling_ref=self.config['tooling_ref'])

    def recover_startup(self, failed_run):
        """Repair a rejected workflow before any qualification job could start."""
        s, gh, site = self.state, self.github, self.site
        if s['stage'] != 'wait-install-signal' or gh.head() != s['source_sha']:
            raise ValueError('Startup recovery requires unchanged pre-qualification source')
        runs = gh.runs('site-deploy.yml', s['source_sha'])
        if len(runs) != 1:
            raise ValueError('Exactly one rejected startup is required')
        run = runs[0]
        if (str(run.get('id')) != str(failed_run) or run.get('head_sha') != s['source_sha']
                or run.get('event') != 'workflow_run' or run.get('status') != 'completed'
                or run.get('conclusion') != 'startup_failure'):
            raise ValueError('Known workflow startup failure is required')
        for resource in ('jobs', 'artifacts'):
            result = gh.request('GET', gh.prefix + '/actions/runs/' + str(failed_run) + '/' + resource + '?per_page=1')
            if result.get('total_count') != 0 or result.get(resource) != []:
                raise ValueError('Startup recovery cannot replace a run with jobs or artifacts')
        for name, expected in (('DEPLOY_READY', '0'), ('DEPLOY_ENROLLMENT_SOURCE_SHA', s['source_sha'])):
            if gh.request('GET', gh.prefix + '/environments/dev/variables/' + name).get('value') != expected:
                raise ValueError('Startup recovery requires Dev to remain disarmed')
        for name in ('MRN_AUTO_DEV_AFTER', 'MRN_RELEASE_REQUESTS_AFTER'):
            value = gh.request('GET', gh.prefix + '/actions/variables/' + name, missing=True)
            if value and value.get('value'):
                raise ValueError('Startup recovery cannot change an armed consumer')
        code = """import pathlib,json,sys
p=pathlib.Path(sys.argv[1])
print(json.dumps({'adoption_evidence':sorted(x.name for x in p.iterdir() if x.name.startswith(('current.json','adoption.json','site.json','deployment-order.json'))),
 'releases':sorted(x.name for x in (p/'releases').iterdir()) if (p/'releases').exists() else []}))"""
        observed = json.loads(command(['sudo', '-u', site['user'], '--', 'python3', '-c', code,
                                      site['state_dir']], text=True, env=site_process_env()))
        if observed != {'adoption_evidence':[], 'releases':[]} or snapshot(site)[1] != s['baseline']:
            raise ValueError('Runtime has adoption evidence or differs from its accepted baseline')
        files = {k:base64.b64decode(v) for k,v in json.loads((self.directory/'source.json').read_text()).items()}
        files = source_files(site, self.config, files, adopting=bool(s.get('adoption')))
        source_qa(self.config, files, self.directory / ('startup-recovery-source-' + str(time.time_ns())))
        recovery_id = str(time.time_ns())
        save(self.directory / ('recovery-' + recovery_id + '.json'), {
            'state':dict(s), 'failed_run':run, 'observed':observed, 'recovery_type':'before-workflow-start'})
        save(self.directory / ('recovery-' + recovery_id + '-source.json'), {k:base64.b64encode(v).decode() for k,v in files.items()})
        self.persist(stage='recover-source', recovery_id=recovery_id, recovery_prior_release='',
                     tooling_ref=self.config['tooling_ref'])

    def runner_setup_failure(self, run):
        """Identify the first-attempt Chromium setup failure before any site access."""
        if (run.get('run_attempt') != 1 or run.get('head_sha') != self.state['source_sha']
                or run.get('path') != '.github/workflows/site-deploy.yml'):
            return None
        result = self.github.request('GET', self.github.prefix + '/actions/runs/' + str(run['id'])
                                     + '/attempts/1/jobs?per_page=100')
        jobs = result.get('jobs', [])
        if len(jobs) != result.get('total_count'):
            return None
        dev = [job for job in jobs if job.get('name') == 'deploy / dev / deploy']
        if len(dev) != 1 or dev[0].get('conclusion') != 'failure':
            return None
        job = dev[0]
        for item in jobs:
            if (item.get('status') != 'completed' or item.get('head_sha') != self.state['source_sha']
                    or item.get('run_attempt') != 1 or (item is not job and item.get('conclusion') not in ('success', 'skipped'))
                    or (item.get('name', '').startswith('deploy / live') and item.get('conclusion') != 'skipped')):
                return None
        steps = job.get('steps', [])
        failed = [step for step in steps if step.get('conclusion') == 'failure']
        if len(failed) != 1 or failed[0].get('name') != 'Install browser QA dependencies':
            return None
        predecessor = failed[0].get('number')
        if not isinstance(predecessor, int):
            return None
        for name in ('Configure pinned SSH identity', 'Preflight or deploy exact child-theme payload'):
            matches = [step for step in steps if step.get('name') == name]
            if (len(matches) != 1 or matches[0].get('status') != 'completed'
                    or matches[0].get('conclusion') != 'skipped'
                    or not isinstance(matches[0].get('number'), int)
                    or matches[0]['number'] <= predecessor):
                return None
        return job

    def recover_preflight(self, failed_run):
        """Explicit recovery before first adoption or target access."""
        s, gh, site = self.state, self.github, self.site
        if s['stage'] != 'qualification-dispatched' or gh.head() != s['source_sha']:
            raise ValueError('Preflight recovery requires unchanged first-qualification source')
        runs = [r for r in gh.runs('site-deploy.yml', s['source_sha'])
                if r.get('event') == 'workflow_dispatch' and r.get('display_title') == 'MRN Dev qualification ' + s['binding']]
        if (len(runs) != 1 or str(runs[0]['id']) != str(failed_run)
                or runs[0].get('status') != 'completed' or runs[0].get('conclusion') != 'failure'):
            raise ValueError('Exactly one known failed qualification is required')
        run = runs[0]
        for name, expected in (('DEPLOY_READY', '0'), ('DEPLOY_ENROLLMENT_SOURCE_SHA', s['source_sha'])):
            if gh.request('GET', gh.prefix + '/environments/dev/variables/' + name).get('value') != expected:
                raise ValueError('Preflight recovery requires Dev to remain disarmed')
        for name in ('MRN_AUTO_DEV_AFTER', 'MRN_RELEASE_REQUESTS_AFTER'):
            value = gh.request('GET', gh.prefix + '/actions/variables/' + name, missing=True)
            if value and value.get('value'):
                raise ValueError('Preflight recovery cannot change an armed consumer')
        runner_job = self.runner_setup_failure(run)
        private_job = ''
        recovery_type = 'before-first-adoption'
        if runner_job is not None:
            if s['tooling_ref'] == self.config['tooling_ref']:
                raise ValueError('Runner setup recovery requires a new accepted tooling revision')
            if s.get('adoption') or s.get('setup_backup', {}).get('valid') is not True:
                raise ValueError('Runner setup recovery requires a verified new-site enrollment backup')
            evidence = {'runner_job': runner_job}
            recovery_type = 'before-site-access'
        else:
            receipt, browser, runtime = gh.deployment_evidence(run, s['source_sha'], allow_incomplete=True)
            if receipt.get('transfer_backup', {}).get('valid') is not True:
                raise ValueError('Failed qualification lacks its verified tool-transfer backup')
            private_job = receipt.get('private_job', '')
            if not re.fullmatch(re.escape(site['state_dir']) + r'/jobs/[0-9]+', private_job):
                raise ValueError('Failed job does not belong to the exact enrolled site')
            legacy = receipt.get('status') == 'requires-inspection' and any(
                row.get('type') == 'HTTPError' and
                any(f.get('file') == 'cache_policy.py' and f.get('function') == 'verify_uncached_html' for f in row.get('frames', []))
                for row in receipt.get('diagnostics', []))
            if not legacy:
                if (receipt.get('status') != 'preflight-failed' or receipt.get('activation_attempted') is not False
                        or receipt.get('steps') != [] or receipt.get('current') is not None
                        or any(receipt.get(k) != v for k,v in {'repository':site['repository'], 'url':site['url'],
                            'environment':'dev', 'slug':site['slug'], 'source_sha':s['source_sha']}.items())
                        or str(receipt.get('deployment_order', {}).get('run_id')) != str(failed_run)):
                    raise ValueError('Receipt does not establish a failure before activation')
            evidence = {'receipt':receipt, 'browser':browser, 'runtime':runtime}
        code = '''import json,pathlib,sys
p=pathlib.Path(sys.argv[1]);job=sys.argv[2]
result={
 'adoption_evidence':sorted(x.name for x in p.iterdir() if x.name.startswith(('current.json','adoption.json','site.json','deployment-order.json'))),
 'releases':sorted(x.name for x in (p/'releases').iterdir()) if (p/'releases').exists() else []}
if job:
    target=pathlib.Path(job)
    result['job_present']=target.is_dir() and not target.is_symlink()
else:
    jobs=p/'jobs'
    result['jobs']=['unexpected symlink'] if jobs.is_symlink() else sorted(x.name for x in jobs.iterdir()) if jobs.exists() else []
print(json.dumps(result))'''
        observed = json.loads(command(['sudo', '-u', site['user'], '--', 'python3', '-c', code,
                                      site['state_dir'], private_job], text=True, env=site_process_env()))
        expected = {'adoption_evidence':[], 'releases':[]}
        expected.update({'jobs':[]} if runner_job is not None else {'job_present':True})
        if observed != expected or snapshot(site)[1] != s['baseline']:
            raise ValueError('Runtime has unexpected deployment evidence or differs from its accepted baseline')
        http_check(site['url'] + '/')
        http_check(site['url'] + '/wp-json/', rest=True)
        public = verify_uncached_html(site['url'], [site['url'] + '/'])
        files = {k:base64.b64decode(v) for k,v in json.loads((self.directory/'source.json').read_text()).items()}
        files = source_files(site, self.config, files, adopting=bool(s.get('adoption')))
        source_qa(self.config, files, self.directory / ('preflight-recovery-source-' + str(time.time_ns())))
        recovery_id = str(time.time_ns())
        save(self.directory / ('recovery-' + recovery_id + '.json'), {
            'state':dict(s), 'failed_run':run, **evidence, 'observed':observed,
            'public_preflight':public, 'recovery_type':recovery_type})
        save(self.directory / ('recovery-' + recovery_id + '-source.json'), {k:base64.b64encode(v).decode() for k,v in files.items()})
        self.persist(stage='recover-source', recovery_id=recovery_id, recovery_prior_release='',
                     tooling_ref=self.config['tooling_ref'])

    def readiness(self):
        root = self.config.get('onboarding_state_root')
        if not root:
            return
        s = self.state
        status = 'failed' if s.get('last_error') else 'ready' if s['stage'] == 'ready' else 'pending'
        update_readiness(root, self.site['root'], s['stage'], status, detail=s.get('last_error', ''),
                         run_url=s.get('deployment_run') or s.get('qualification_run', ''),
                         notify=not s.get('adoption') and status in ('failed', 'ready'),
                         config=self.config.get('notifications', {}))

    def tick(self, arm=False):
        s, site, gh = self.state, self.site, self.github
        stage = s['stage']
        adoption = s.get('adoption')
        if arm and (not adoption or stage != 'arm-dev'):
            raise ValueError('Explicit Dev arming requires a completed existing-site qualification')
        if stage == 'recover-source':
            files = {key:base64.b64decode(value) for key,value in json.loads(
                (self.directory / ('recovery-' + s['recovery_id'] + '-source.json')).read_text()).items()}
            if gh.head() != s['source_sha']:
                raise ValueError('Source advanced during recovery')
            sha = gh.make_commit(s['source_sha'], files, 'Repair generated enrollment source and requalify Dev')
            self.persist(stage='recover-publish', recovery_base=s['source_sha'], source_sha=sha)
        elif stage == 'recover-publish':
            gh.publish(s['recovery_base'], s['source_sha'])
            gh.variable('DEPLOY_ENROLLMENT_PRIOR_RELEASE', s['recovery_prior_release'], 'dev')
            gh.variable('DEPLOY_ENROLLMENT_SOURCE_SHA', s['source_sha'], 'dev')
            self.persist(stage='wait-install-signal')
        elif stage == 'queued':
            if adoption:
                tree = gh.adoption_tree(adoption['repository_id'], adoption['source_sha'])
                files, baseline = adoption_files(site, self.config, tree)
                preflight = adoption_preflight(site)
                save(self.directory / 'adoption-preflight.json', preflight)
            else:
                files, baseline = snapshot(site)
                files = source_files(site, self.config, files)
            source_qa(self.config, files, self.directory / ('source-' + str(time.time_ns())))
            # Persist immutable input bytes for retries; no resnapshot of changed code.
            save(self.directory / 'source.json', {key: base64.b64encode(value).decode() for key, value in files.items()})
            self.persist(stage='source-accepted', baseline=baseline)
        elif stage == 'source-accepted':
            if adoption:
                base = adoption['source_sha']
                gh.adoption_tree(adoption['repository_id'], base)
                if capture_child(site)[1] != s['baseline']:
                    raise ValueError('Installed child changed since existing-site source acceptance')
            else:
                gh.ensure_repository(s['binding'])
                base = gh.head()
            files = {key: base64.b64decode(value) for key, value in json.loads((self.directory / 'source.json').read_text()).items()}
            message = 'Adopt existing site into shared MRN Dev deployment' if adoption else 'Initialize site source and shared MRN Dev deployment'
            sha = gh.make_commit(base, files, message)
            self.persist(stage='publish-source', base=base, source_sha=sha)
        elif stage == 'publish-source':
            if adoption and gh.head() != s['source_sha']:
                gh.adoption_tree(adoption['repository_id'], s['base'])
                if capture_child(site)[1] != s['baseline']:
                    raise ValueError('Installed child changed before publication of existing-site deployment source')
            gh.publish(s['base'], s['source_sha'])
            self.persist(stage='prepare-target')
        elif stage == 'prepare-target':
            if gh.head() != s['source_sha'] or snapshot(site)[1] != s['baseline']:
                raise ValueError('Source or Dev changed during enrollment; reconcile before continuing')
            if adoption:
                adoption_preflight(site, allow_prepared=True)
                endpoint = self.config['ssh_host']
                if self.config['ssh_port'] != 22:
                    endpoint = '[' + endpoint + ']:' + str(self.config['ssh_port'])
                command(['ssh-keygen', '-F', endpoint, '-f', self.config['known_hosts_file']], env=site_process_env())
            backup = s.get('setup_backup') or runtime_prepare(site, self.secrets)
            if adoption and not s.get('setup_backup'):
                self.persist(setup_backup=backup)
            variables = {'DEPLOY_HOST': self.config['ssh_host'], 'DEPLOY_PORT': self.config['ssh_port'],
                'DEPLOY_USER': site['user'], 'DEPLOY_ROOT': site['root'], 'DEPLOY_URL': site['url'],
                'DEPLOY_TEMPLATE': site['template'], 'DEPLOY_STATE_DIR': site['state_dir'],
                'DEPLOY_VERIFY_PAGES': json.dumps([site['url'] + '/']),
                'DEPLOY_TRANSPORT': 'rsync', 'DEPLOY_HOST_PROVIDER': 'cloudpanel', 'DEPLOY_BACKUP_PROVIDER': 'updraft',
                'DEPLOY_BASELINE_TREE': s['baseline'], 'DEPLOY_READY': '0', 'DEPLOY_ENROLLMENT_SOURCE_SHA': s['source_sha'],
                'DEPLOY_ENROLLMENT_PRIOR_RELEASE': ''}
            secrets = {'DEPLOY_SSH_PRIVATE_KEY': self.secrets['deploy_private_key'],
                'DEPLOY_SSH_KNOWN_HOSTS': self.secrets['known_hosts'], 'MRN_QA_ENGINE_TOKEN': self.secrets['qa_engine_token'],
                'MRN_DEPLOY_NOTIFY_POSTMARK_TOKEN': self.secrets['deployment_notification_token']}
            gh.configure(variables, secrets)
            self.persist(stage='wait-install-signal', setup_backup=backup)
        elif stage == 'wait-install-signal':
            signal = self.signal(s['source_sha'])
            if signal:
                if adoption:
                    gh.verify_dev_policy()
                # Save before dispatch: an unknown HTTP outcome must not cause a second deployment.
                self.persist(stage='qualification-dispatched', install_signal=signal['id'], dispatched_at=timestamp())
                gh.dispatch(s['binding'])
        elif stage == 'qualification-dispatched':
            runs = self.qualification_runs()
            if len(runs) > 1:
                raise ValueError('Multiple qualification runs; inspect before retrying')
            if not runs:
                age = datetime.now(timezone.utc) - datetime.fromisoformat(s['dispatched_at'].replace('Z', '+00:00'))
                if age.total_seconds() > 900:
                    raise ValueError('Qualification dispatch outcome is unknown; do not blindly dispatch again')
                return
            self.persist(qualification_run=runs[0].get('html_url', ''))
            proof = gh.proof(runs[0], s['source_sha'], site['url'], site['slug'], qualification=True,
                             prior_release=s.get('recovery_prior_release'), cloudpanel=bool(adoption))
            if proof:
                save(self.directory / 'qualification.json', proof)
                self.persist(stage='arm-dev', qualification_run=proof['run_url'])
        elif stage == 'arm-dev':
            if adoption and not arm:
                return
            if gh.head() != s['source_sha']:
                raise ValueError('main advanced before arming Dev')
            if adoption:
                gh.verify_dev_policy()
                proof = json.loads(private_path(self.directory / 'qualification.json').read_text())
                if proof.get('source_sha') != s['source_sha'] or proof.get('run_url') != s['qualification_run']:
                    raise ValueError('Retained qualification does not match the reviewed Dev source')
            # Installation signal is known; choose a later second so its delayed callbacks stay ineligible.
            signal = self.signal(s['source_sha'])
            if not signal or timestamp() <= signal['created_at']:
                return
            cutoff = s.get('activation_cutoff') or timestamp()
            self.persist(activation_cutoff=cutoff)
            gh.variable('DEPLOY_ENROLLMENT_SOURCE_SHA', '', 'dev')
            gh.variable('DEPLOY_ENROLLMENT_PRIOR_RELEASE', '', 'dev')
            gh.variable('DEPLOY_READY', '1', 'dev')
            gh.variable('MRN_AUTO_DEV_AFTER', cutoff)
            gh.variable('MRN_RELEASE_REQUESTS_AFTER', cutoff)
            self.persist(stage='create-pilot')
        elif stage == 'create-pilot':
            # Later than cutoff; docs-only commit proves ordinary push automation with identical theme bytes.
            if timestamp() <= s['activation_cutoff']:
                return
            content = handoff(site).replace(b'Deployment setup verification: pending.',
                ('First deployment and rollback verified: ' + s['qualification_run'] + '\nAutomation is enabled. Check the latest Deploy site run for release acceptance.').encode())
            sha = gh.make_commit(s['source_sha'], {'DEPLOYMENT.md': content}, 'Verify automatic Dev deployment from an ordinary main push')
            self.persist(stage='publish-pilot', pilot_sha=sha)
        elif stage == 'publish-pilot':
            gh.publish(s['source_sha'], s['pilot_sha'])
            self.persist(stage='verify-push')
        elif stage == 'verify-push':
            signal = self.signal(s['pilot_sha'])
            if not signal:
                return
            runs = [row for row in gh.runs('site-deploy.yml', s['pilot_sha'])
                    if row.get('event') == 'workflow_run' and row.get('created_at', '') >= signal['created_at']]
            if not runs:
                return
            if len(runs) != 1:
                raise ValueError('Ambiguous automatic deployment runs; inspect evidence')
            proof = gh.proof(runs[0], s['pilot_sha'], site['url'], site['slug'],
                             signal_number=signal['run_number'], cloudpanel=bool(adoption))
            if proof:
                if gh.head() != s['pilot_sha']:
                    raise ValueError('main advanced during push verification')
                save(self.directory / 'automatic-push.json', proof)
                self.persist(stage='grant-access', deployed_sha=s['pilot_sha'], deployment_run=proof['run_url'])
        elif stage == 'grant-access':
            if gh.head() != s['pilot_sha']:
                raise ValueError('main changed before developer handoff')
            teams = [] if adoption else self.config.get('team_slugs', [])
            collaborators = [adoption['collaborator']] if adoption else self.config.get('collaborators', [])
            if gh.grant_access(teams, collaborators):
                self.persist(stage='ready', access_pending=False)
            else:
                self.persist(access_pending=True)
        elif stage != 'ready':
            raise ValueError('Unknown enrollment stage')



def initial_source(config_path, root, *, publish):
    """Publish the verified child theme using the source-only enrollment stages."""
    config = load_config(config_path)
    site = identify(root, config)
    binding = hashlib.sha256(root.encode()).hexdigest()[:24]
    parent = Path(config['state_root']) / 'initial-source'
    if publish:
        parent.mkdir(mode=0o700, exist_ok=True)
    private_path(parent, directory=True)
    if parent.stat().st_mode & 0o077:
        raise ValueError('Initial source state must be private')
    directory = parent / binding
    if publish:
        directory.mkdir(mode=0o700, exist_ok=True)
    private_path(directory, directory=True)
    if directory.stat().st_mode & 0o077:
        raise ValueError('Initial source enrollment must be private')
    path = directory / 'state.json'
    with os.fdopen(os.open(directory / 'lock', os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR, 0o600), 'r+') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if path.exists() or path.is_symlink():
            state = json.loads(private_path(path).read_text())
        elif publish:
            state = {'schema': 1, 'site': site, 'binding': binding, 'tooling_ref': config['tooling_ref'],
                     'stage': 'queued'}
            save(path, state)
        else:
            raise ValueError('Initial source enrollment is missing')
        if state.get('site') != site or state.get('tooling_ref') != config['tooling_ref']:
            raise ValueError('Initial source enrollment differs from the inspected site')
        secrets = credentials(config, site, repository_only=True)
        gh = GitHub(secrets['github_token'], site['repository'], config['github_owner_type'])
        flow = Enrollment(config, directory, state, gh, secrets)
        if publish:
            for expected in ('queued', 'source-accepted', 'publish-source'):
                if state['stage'] == expected:
                    flow.tick()
        if state['stage'] != 'prepare-target' or snapshot(site)[1] != state['baseline'] or gh.head() != state['source_sha']:
            raise ValueError('Initial source and the installed child theme could not be verified')
        repo = gh.request('GET', gh.prefix)
        if (repo.get('full_name') != site['repository'] or repo.get('private') is not True
                or repo.get('default_branch') != 'main' or repo.get('description') != 'MRN Dev enrollment ' + binding
                or type(repo.get('id')) is not int or repo['id'] < 1):
            raise ValueError('Initial source repository does not match the approved private repository')
        return {'repository': site['repository'], 'repository_id': repo['id'],
                'commit': state['source_sha'], 'baseline': state['baseline']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', required=True)
    parser.add_argument('--site-path', required=True)
    parser.add_argument('--enqueue', action='store_true', help='Only after successful new-site bootstrap')
    parser.add_argument('--adopt-existing', action='store_true', help='Operator-only: record a reviewed existing CloudPanel Dev site and GitHub repository')
    parser.add_argument('--cloudpanel-site-id', type=int)
    parser.add_argument('--repository', help='Exact existing owner/repository')
    parser.add_argument('--repository-id', type=int)
    parser.add_argument('--source-sha', help='Exact existing main commit approved as the installed child baseline')
    parser.add_argument('--collaborator', help='One preapproved developer login for the existing site')
    parser.add_argument('--resume', action='store_true', help='Advance a post-bootstrap enrollment by one stage')
    parser.add_argument('--resume-adoption', action='store_true', help='Operator-only: advance an existing-site adoption by one stage')
    parser.add_argument('--arm-dev', action='store_true', help='Explicitly arm qualified existing-site Dev deployment')
    parser.add_argument('--reconcile-adoption-proof', action='store_true', help='Read back a recorded successful qualification using corrected tooling')
    parser.add_argument('--previous-tooling-ref', help='Prior enrollment tooling SHA for proof reconciliation')
    parser.add_argument('--qualification-run', help='Exact recorded successful run for proof reconciliation')
    parser.add_argument('--recover-qualification', action='store_true', help='Operator-only repair after inspecting a failed qualification; preserve all evidence')
    parser.add_argument('--recover-preflight', action='store_true', help='Operator-only recovery before first adoption')
    parser.add_argument('--recover-startup', action='store_true', help='Operator-only recovery of a rejected workflow with no jobs')
    parser.add_argument('--failed-run', help='Exact failed GitHub run required for preflight recovery')
    args = parser.parse_args()
    if sum((args.enqueue, args.adopt_existing, args.resume, args.resume_adoption, args.arm_dev, args.reconcile_adoption_proof,
            args.recover_qualification, args.recover_preflight, args.recover_startup)) != 1:
        parser.error('Choose one enrollment or explicit recovery operation')
    if args.reconcile_adoption_proof:
        check(args.previous_tooling_ref, r'[0-9a-f]{40}', 'previous tooling SHA')
        check(args.qualification_run, r'[1-9][0-9]*', 'qualification run ID')
    elif args.previous_tooling_ref or args.qualification_run:
        parser.error('Proof reconciliation arguments require --reconcile-adoption-proof')
    if (args.recover_preflight or args.recover_startup) and not re.fullmatch(r'[0-9]+', args.failed_run or ''):
        parser.error('Recovery requires --failed-run with the inspected run ID')
    config = load_config(args.config)
    adoption = None
    if args.adopt_existing:
        if not (args.cloudpanel_site_id and args.cloudpanel_site_id > 0 and args.repository_id and args.repository_id > 0):
            parser.error('Existing-site adoption requires positive CloudPanel and GitHub repository IDs')
        repository = check(args.repository, r'mrnwebdesigns/[a-zA-Z0-9][a-zA-Z0-9._-]*', 'existing GitHub repository')
        collaborator = check(args.collaborator, r'[a-z0-9][a-z0-9-]*', 'existing-site collaborator')
        if collaborator not in config.get('collaborators', []):
            parser.error('Existing-site collaborator must be approved in the operator configuration')
        adoption = {'site_id': args.cloudpanel_site_id, 'repository_id': args.repository_id,
                    'source_sha': check(args.source_sha, r'[0-9a-f]{40}', 'existing main SHA'),
                    'repository': repository, 'collaborator': collaborator}
    elif any(value is not None for value in (args.cloudpanel_site_id, args.repository, args.repository_id,
                                              args.source_sha, args.collaborator)):
        parser.error('Existing-site identity options require --adopt-existing')
    binding = hashlib.sha256(args.site_path.encode()).hexdigest()[:24]
    directory = Path(config['state_root']) / binding
    if not directory.exists() and not (args.enqueue or args.adopt_existing):
        print(json.dumps({'status': 'not-enrolled', 'action': 'none'})); return
    directory.mkdir(mode=0o700, exist_ok=True)
    private_path(directory, directory=True)
    lock = directory / 'lock'
    if lock.is_symlink():
        raise ValueError('Symlinked enrollment lock')
    with lock.open('a') as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({'status': 'running'})); return
        state_path = directory / 'state.json'
        site = identify(args.site_path, config)
        if state_path.exists():
            state = json.loads(private_path(state_path).read_text())
            recorded = state.get('adoption')
            if ((args.adopt_existing and adoption != recorded) or ((args.enqueue or args.resume) and recorded)
                    or (args.resume_adoption and not recorded)):
                raise ValueError('Recorded enrollment mode or reviewed adoption identity differs')
            adoption = recorded
            if adoption:
                site['repository'] = adoption['repository']
                verify_cloudpanel_site_id(site, adoption['site_id'])
            if state['site'] != site or (state['tooling_ref'] != config['tooling_ref'] and state['stage'] != 'ready'
                    and not (args.recover_qualification or args.recover_preflight or args.recover_startup or args.reconcile_adoption_proof)):
                raise ValueError('Enrollment identity or tooling changed; operator review required')
        else:
            if not (args.enqueue or args.adopt_existing):
                print(json.dumps({'status': 'not-enrolled', 'action': 'none'})); return
            if adoption:
                verify_cloudpanel_site_id(site, adoption['site_id'])
                site['repository'] = adoption['repository']
            state = {'schema': 1, 'binding': binding, 'site': site, 'tooling_ref': config['tooling_ref'],
                     'stage': 'queued', 'created_at': timestamp()}
            if adoption:
                state['adoption'] = adoption
            save(state_path, state)
        if args.arm_dev and (not adoption or state['stage'] != 'arm-dev'):
            raise ValueError('Explicit Dev arming requires a completed existing-site qualification')
        if (args.resume or args.resume_adoption or args.arm_dev or args.reconcile_adoption_proof or args.recover_qualification
                or args.recover_preflight or args.recover_startup) and state['stage'] != 'ready':
            secrets = credentials(config, site, repository_only=bool(adoption and state['stage'] != 'prepare-target'))
            enrollment = Enrollment(config, directory, state,
                GitHub(secrets['github_token'], site['repository'], config['github_owner_type']), secrets)
            try:
                if adoption:
                    enrollment.github.adoption_repository(adoption['repository_id'])
                if args.reconcile_adoption_proof:
                    enrollment.reconcile_adoption_proof(args.previous_tooling_ref, args.qualification_run)
                elif args.recover_startup:
                    enrollment.recover_startup(args.failed_run)
                elif args.recover_preflight:
                    enrollment.recover_preflight(args.failed_run)
                elif args.recover_qualification:
                    enrollment.recover_qualification()
                else:
                    enrollment.tick(arm=args.arm_dev)
                state.pop('last_error', None)
                save(state_path, state)
                enrollment.readiness()
            except (ValueError, RuntimeError) as error:
                # Messages are generated by this controller, never provider/subprocess response bodies.
                enrollment.persist(last_error=str(error))
                enrollment.readiness()
                raise
        print(json.dumps({'status': state['stage'], 'repository': 'https://github.com/' + site['repository'],
                          'dev_url': site['url'], 'source_sha': state.get('deployed_sha'),
                          'qualification_run': state.get('qualification_run'),
                          'deployment_run': state.get('deployment_run'),
                          'access_pending': state.get('access_pending', False), 'evidence': str(directory)}))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, RuntimeError, OSError, KeyError, sqlite3.Error, subprocess.TimeoutExpired) as error:
        if isinstance(error, (ValueError, RuntimeError)):
            print('Dev enrollment stopped: ' + str(error), file=sys.stderr)
        else:
            print('Dev enrollment stopped: configuration, identity or process unavailable; inspect operator state', file=sys.stderr)
        sys.exit(1)
