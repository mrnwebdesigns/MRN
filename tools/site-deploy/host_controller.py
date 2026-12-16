#!/usr/bin/env python3
"""Backup-gated child-theme activation using explicitly selected provider adapters.

Run with a trusted JSON plan on stdin, from a private, checksum-verified tool
directory. Tool transfer and code writes require verified backups. Automatic
native Kinsta rollback in the original job rechecks that transaction's snapshot.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import traceback
from urllib.parse import urlsplit, urljoin

from atomic_store import Store, durable_replace, inventory
from host_paths import activation_environment, cloudpanel_dev_url, qualify_provider
from cache_policy import WORDPRESS_CACHE_PROBE, canonical_pages, head, verify_cloudpanel_origin, verify_uncached_html
from deploy import check, digest, http_check
from public_http import diagnostics, PublicHTTPError
import urllib.error
from deployment_request import check_order
from verify_public_assets import Assets, fetch, verify as verify_public

TOOLS = Path(__file__).resolve().parent


def wp(root, code, extra_env=None, skip_themes=True, stdin=None):
    # Recovery backups must also work if the selected theme cannot bootstrap.
    result = subprocess.run(['wp', '--path=' + root] + (['--skip-themes'] if skip_themes else []) + ['eval', code],
                            input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True,
                            env={**os.environ, 'WP_CLI_PHP_ARGS': '-d memory_limit=512M', **(extra_env or {})})
    lines = [line[11:] for line in result.stdout.splitlines() if line.startswith('MRN_RESULT=')]
    if result.returncode or len(lines) != 1:
        raise RuntimeError('WP-CLI identity/backup operation failed; inspect the private host log')
    return json.loads(lines[0])


def backup(root, operation):
    label = 'mrn-' + operation + '-' + str(int(time.time()))
    code = (TOOLS / 'backup.php').read_text()[5:]
    receipt = wp(root, code, {'MRN_BACKUP_LABEL': label})
    if receipt.get('valid') is not True or receipt.get('label') != label:
        raise ValueError('Fresh remote database backup was not verified')
    return receipt


def identity(plan):
    activation_environment(plan['environment'], plan.get('host_provider', 'cloudpanel'))
    if plan.get('host_provider', 'cloudpanel') == 'cloudpanel':
        cloudpanel_dev_url(plan['url'])
    canonical_pages(plan['url'], plan['pages'])
    check(plan['repository'], r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', 'repository')
    check(plan['root'], r'/[A-Za-z0-9_./-]+', 'WordPress root')
    result = wp(plan['root'], WORDPRESS_CACHE_PROBE + '''
echo 'MRN_RESULT=' . wp_json_encode($cache + array(
    'url'=>untrailingslashit(get_option('home')), 'siteurl'=>untrailingslashit(site_url()),
    'slug'=>get_stylesheet(), 'template'=>get_template(),
    'root'=>realpath(ABSPATH), 'content'=>realpath(WP_CONTENT_DIR),
    'environment_type'=>wp_get_environment_type()
));
''')
    if any(result.get(key) != plan[key] for key in ('url', 'slug', 'template')):
        raise ValueError('Fresh WordPress identity differs from the approved target')
    if plan['slug'] == plan['template']:
        raise ValueError('Only a child theme may be deployed')
    paths = qualify_provider(plan, result)
    plan.update(root=paths['root'], state_dir=paths['state_dir'])
    plan['_protected_state_root'] = paths['protected_state_root']
    if paths['provider'] == 'cloudpanel':
        origin = verify_cloudpanel_origin(Path.home() / '.varnish-cache/settings.json', result)
    else:
        origin = html_cache(plan, 'inspect')
        plan['_html_scope'] = origin['urls']
    binding = {key: plan[key] for key in ('repository', 'environment', 'url', 'root', 'template', 'slug')}
    return result, binding, origin


def html_cache(plan, action):
    request = {'url': plan['url'], 'provider': plan.get('host_provider', 'cloudpanel'),
               'action': action, 'urls': plan.get('_html_scope', plan['pages'])}
    code = (TOOLS / 'kinsta_html_cache.php').read_text()[5:] + '\n' + (TOOLS / 'html_cache.php').read_text()[5:]
    # A large site's exact URL scope can exceed Linux's per-environment-string
    # limit (128 KiB). Keep the bounded request on stdin, not in argv or env.
    return wp(plan['root'], code,
              {'MRN_HTML_CACHE_STDIN': '1'}, skip_themes=action != 'inspect', stdin=json.dumps(request))


def verify_cached_public(plan):
    results = []
    for page in plan['pages']:
        for phase in ('first', 'warm'):
            headers = head(page)
            if 'text/html' not in headers.get('content-type', '').lower():
                raise ValueError('Public cache verification expected HTML')
            results.append({'url': page, 'phase': phase, 'headers': headers})
    return {'status': 'public-html-verified', 'pages': results}


def legacy_assets(plan):
    assets = {}
    prefix = '/wp-content/themes/' + plan['slug'] + '/'
    for page in plan['pages']:
        parser = Assets()
        parser.feed(fetch(page, {'text/html'}).decode())
        for raw in parser.urls:
            url = urljoin(page, raw)
            parsed = urlsplit(url)
            if parsed.netloc != urlsplit(plan['url']).netloc or not parsed.path.startswith(prefix):
                continue
            if not re.search(r'\.(css|js|mjs)$', parsed.path):
                continue
            types = {'text/css'} if parsed.path.endswith('.css') else {'text/javascript', 'application/javascript'}
            assets[url] = {'sha256': hashlib.sha256(fetch(url, types)).hexdigest(), 'types': sorted(types)}
    if not assets:
        # A materialized migration may already serve build-owned immutable
        # assets without a private release pointer. Verify its existing public
        # manifest before adoption, then preserve those exact URLs on rollback.
        path = Path(plan['root']) / 'wp-content/themes' / plan['slug'] / 'mrn-assets.json'
        if not path.is_file() or path.is_symlink():
            raise ValueError('No legacy child assets found for adoption comparison')
        manifest = json.loads(path.read_text())
        generation = check(manifest.get('generation', ''), r'[a-f0-9]{64}', 'migrated asset generation')
        expected_path = 'mrn-assets/' + plan['slug'] + '/' + generation
        if (manifest.get('schema') != 1 or manifest.get('scope') != 'child-theme'
                or manifest.get('slug') != plan['slug'] or manifest.get('public_path') != expected_path):
            raise ValueError('Migrated asset manifest does not belong to this child theme')

        def same_origin_fetch(url, types):
            if urlsplit(url).netloc != urlsplit(plan['url']).netloc:
                raise ValueError('Migrated asset verification requires the exact site origin')
            return fetch(url, types)

        proof = verify_public(manifest, plan['pages'], fetcher=same_origin_fetch)
        for page in proof['pages']:
            for url, checksum in page['assets'].items():
                suffix = urlsplit(url).path
                if re.search(r'\.(css|js|mjs)$', suffix):
                    types = {'text/css'} if suffix.endswith('.css') else {'text/javascript', 'application/javascript'}
                    assets[url] = {'sha256': checksum, 'types': sorted(types)}
        if not assets:
            raise ValueError('No verified migrated child assets found for adoption comparison')
    return assets


def verify_legacy_assets(assets):
    for url, expected in assets.items():
        if hashlib.sha256(fetch(url, set(expected['types']))).hexdigest() != expected['sha256']:
            raise ValueError('Previously published asset URL changed content: ' + url)


def bind_imported_staging(plan, store, binding, guard):
    """Enroll an exact, already migrated private release without re-adoption."""
    if (plan.get('environment') != 'staging' or plan.get('host_provider') != 'kinsta'
            or plan.get('backup_provider') != 'kinsta' or plan.get('adopt')
            or plan.get('deployment_order') or not plan.get('expected_current')
            or plan.get('exercise_rollback') is not True):
        raise ValueError('Imported release enrollment is restricted to manual native Kinsta staging')
    check(plan['bind_imported_source'], r'[0-9a-f]{40}', 'imported source SHA')
    reviewed_tree = check(plan.get('bind_imported_public_tree', ''), r'[a-f0-9]{64}', 'reviewed imported public tree')
    store.require_lock()
    if store.pointer() != plan['expected_current']:
        raise ValueError('Imported staging pointer changed before enrollment')
    metadata = store.release(plan['expected_current']['release_id'])
    if metadata.get('source_sha') != plan['bind_imported_source'] or not metadata.get('public_path'):
        raise ValueError('Imported staging release differs from the reviewed source')
    check(metadata['public_path'], r'mrn-assets/' + store.slug + r'/[a-f0-9]{64}', 'imported public path')
    if metadata['public_path'] != plan['expected_current'].get('public_path'):
        raise ValueError('Imported staging asset pointer differs from its release')
    public_files = inventory(store.public_theme)
    if digest(public_files) != reviewed_tree:
        raise ValueError('Imported staging public theme differs from the reviewed tree')
    adoption_path = store.state / 'adoption.json'
    if adoption_path.exists():
        store.verify_public_snapshot()
    else:
        relative_state = os.path.relpath(str(store.state), str(store.content_root.parent))
        bootstrap = (TOOLS / 'release-bootstrap.php').read_text().replace('__MRN_STATE_RELATIVE__', relative_state).encode()
        # The reviewed manual migration used an absolute path for this one
        # assignment. Accept only that exact historical bootstrap, bound to
        # this same store; every other byte must still match the canonical code.
        canonical_root = ("$mrn_release_state_root = realpath( ABSPATH . '" + relative_state + "' );\n"
                          "if ( false === $mrn_release_state_root ) {\n"
                          "\tthrow new RuntimeException( 'MRN private release storage is unavailable.' );\n}\n"
                          "$mrn_release_pointer = $mrn_release_state_root . '/current.json';")
        absolute_root = ("$mrn_release_state_root = '" + str(store.state) + "';\n"
                         "$mrn_release_pointer    = $mrn_release_state_root . '/current.json';")
        historical = bootstrap.decode().replace(canonical_root, absolute_root).encode()
        recognized = {hashlib.sha256(code).hexdigest() for code in (bootstrap, historical)}
        if public_files.get('functions.php') not in recognized:
            raise ValueError('Imported staging loader is not the verified bootstrap for this private store')
    if inventory(store.content_root / metadata['public_path']) != metadata.get('static_files'):
        raise ValueError('Imported staging public assets have drifted')
    path = store.state / 'site.json'
    if path.exists():
        raise ValueError('Imported staging release already has a target binding')
    receipt = guard('bind-imported-staging')
    if not adoption_path.exists():
        record = {'schema': 1, 'slug': store.slug, 'legacy_release_id': plan['expected_current']['release_id'],
                  'public_files': public_files, 'bootstrap_sha256': public_files['functions.php'],
                  'imported': True, 'source_sha': plan['bind_imported_source']}
        durable_replace(adoption_path, (json.dumps(record, sort_keys=True) + '\n').encode())
    durable_replace(path, (json.dumps(binding, sort_keys=True) + '\n').encode())
    return {'operation': 'bind-imported-staging', 'backup': receipt}


def public_check(plan, store, pointer, native_backup=None, delivery_cache=None):
    receipt = {'release_id': pointer['release_id']}
    if plan.get('host_provider') == 'kinsta' and native_backup is None:
        raise ValueError('Native Kinsta identity is required for edge invalidation')
    if plan.get('host_provider') == 'wpengine' and delivery_cache is None:
        raise ValueError('WP Engine API identity is required for delivery-cache invalidation')
    uncached = plan.get('host_provider', 'cloudpanel') == 'cloudpanel'
    if uncached:
        receipt['cache'] = verify_uncached_html(plan['url'], plan['pages'])
        for page in plan['pages']:
            if head(page).get('x-mrn-site-release') != pointer['release_id']:
                raise ValueError('Public PHP response did not select the released code: ' + page)
    else:
        receipt['cache'] = html_cache(plan, 'refresh')
        if plan.get('host_provider') == 'wpengine':
            receipt['cache']['delivery'] = delivery_cache.refresh_delivery(plan['url'])
        if plan.get('host_provider') == 'kinsta':
            receipt['cache']['edge'] = native_backup.refresh_edge_html(plan['url'], plan['pages'])
    http_check(plan['url'] + '/wp-json/', rest=True)
    deadline = time.monotonic() + (0 if uncached else 120)
    attempts = 0
    while True:
        attempts += 1
        try:
            if not uncached:
                receipt['cache'].update(verify_cached_public(plan))
            if pointer['public_path']:
                manifest = json.loads((store.releases / pointer['release_id'] / 'theme/mrn-assets.json').read_text())
                receipt['assets'] = verify_public(manifest, plan['pages'])
            else:
                receipt['assets'] = legacy_assets(plan)
            break
        except Exception as error:
            # open_public already exhausted the bounded 429 policy. Restarting
            # the entire page/asset batch would amplify the rate limit.
            if isinstance(error, PublicHTTPError) and diagnostics(error).get('http_status') == 429:
                raise
            if time.monotonic() >= deadline:
                raise
            time.sleep(5)
    receipt['public_verification_attempts'] = attempts
    store.release(pointer['release_id'])
    store.verify_public_snapshot()
    return receipt


def private_job_receipt(store, job_dir):
    jobs = store.state / 'jobs'
    if (job_dir is None or job_dir.parent != jobs or not re.fullmatch(r'[0-9]+', job_dir.name)
            or job_dir.resolve() != job_dir or not job_dir.is_dir()
            or job_dir.stat().st_mode & 0o077 or job_dir.stat().st_uid != os.geteuid()):
        raise ValueError('Transaction evidence requires the original private deployment job')
    return job_dir / 'activation-receipt.json'


def transaction_backup(store, job_dir, plan, binding, current, previous_order):
    path = private_job_receipt(store, job_dir)
    if (str(job_dir) != plan['transaction_job'] or path.is_symlink() or not path.is_file()
            or path.stat().st_mode & 0o077 or path.stat().st_uid != os.geteuid()):
        raise ValueError('Original private activation receipt is unavailable')
    original = json.loads(path.read_text())
    order = plan.get('deployment_order')
    if (not order or order != previous_order or order != original.get('deployment_order')
            or original.get('status') != 'public-verified' or original.get('host_provider') != 'kinsta'
            or any(original.get(key) != value for key, value in binding.items())
            or original.get('current') != current
            or (original.get('previous') or {}).get('release_id') != plan.get('rollback_to')
            or any(original.get(key) != plan.get(key) for key in ('source_sha', 'artifact_sha256'))):
        raise ValueError('Rollback does not match the original target, attempt and release pointers')
    original_pages = list(dict.fromkeys(row['url'] for row in original['activation']['cache']['pages']))
    if plan['pages'] != original_pages:
        raise ValueError('Rollback URL scope differs from the original activation')
    backups = [row['backup'] for row in original['steps'] if row['operation'] == 'activate']
    if len(backups) != 1 or backups[0].get('provider') != 'kinsta':
        raise ValueError('Original deployment has no verified native activation snapshot')
    return backups[0]


def execute(plan, native_backup=None, delivery_cache=None, *, job_dir=None):
    if plan.get('host_provider') == 'wpengine':
        if delivery_cache is None:
            raise ValueError('WP Engine API identity is required before writes')
        delivery_cache.identity(dict(plan, host=plan['ssh_host'], user=plan['ssh_user']))
    promotion = plan.get('promote_kinsta_staging')
    if promotion is not None:
        from promoted_store import validate, native_source, require_doster_workflow
        validate(plan, promotion)
        require_doster_workflow(plan,promotion)
        if plan.get('exercise_rollback') is not True:
            raise ValueError('Promoted Live qualification requires rollback verification')
    if plan.get('bind_imported_source') and (plan.get('environment') != 'staging' or plan.get('host_provider') != 'kinsta'):
        raise ValueError('Imported release enrollment is restricted to native Kinsta staging')
    if plan.get('host_provider') == 'kinsta':
        if native_backup is None:
            raise ValueError('Native Kinsta backup identity is required')
        native_backup.identity({'url': plan['url'], 'root': plan['root'], 'host': plan['ssh_host'],
                                'port': plan['ssh_port'], 'user': plan['ssh_user'], 'environment': plan['environment']})
        if promotion is not None:
            native_source(native_backup, promotion, plan)

    def prove(pointer):
        if plan.get('host_provider') == 'wpengine':
            return public_check(plan, store, pointer, native_backup, delivery_cache)
        return public_check(plan, store, pointer, native_backup)

    native_receipt = plan.get('native_backup_receipt', {})
    same_transaction = 'transaction_job' in plan

    def guard(operation):
        if plan.get('host_provider') == 'kinsta':
            return native_backup.verify_transaction_backup(native_receipt, operation)
        return backup(plan['root'], operation)

    result, binding, origin = identity(plan)
    if promotion is not None and result.get('environment_type') != 'production':
        raise ValueError('Promoted Live qualification requires WordPress production mode')
    store = Store(plan['state_dir'], Path(result['content']) / 'themes' / plan['slug'], result['content'], plan['slug'],
                  protected_state_root=plan.get('_protected_state_root'))
    receipt = {'schema': 1, **binding, 'status': 'in-progress', 'host_provider': plan.get('host_provider', 'cloudpanel'), 'origin_cache': origin, 'steps': []}
    with store.locked_store():
        binding_path = store.state / 'site.json'
        if binding_path.exists() and json.loads(binding_path.read_text()) != binding:
            raise ValueError('Private release storage belongs to a different target')
        order_path = store.state / 'deployment-order.json'
        previous_order = json.loads(order_path.read_text()) if order_path.exists() else None
        order = plan.get('deployment_order')
        check_order(order, previous_order, rollback=bool(plan.get('rollback_to')))
        if order and order['event'] in ('push', 'workflow_run') and plan['environment'] != 'dev' and not order.get('release_intent'):
            raise ValueError('Automatic deployment is Dev-only')
        if order and order.get('release_intent') and plan['environment'] not in (('dev', 'live') if order['release_intent']['target'] == 'both' else (order['release_intent']['target'],)):
            raise ValueError('Release intent does not authorize this environment')
        if order and (order['repository'] != plan['repository'] or (not plan.get('rollback_to') and order['source_sha'] != plan['source_sha'])):
            raise ValueError('Deployment sequence does not match this source/target')
        receipt.update(deployment_order=order, source_sha=plan.get('source_sha'),
                       artifact_sha256=plan.get('artifact_sha256'))
        before = store.pointer()
        if before != plan.get('expected_current'):
            raise ValueError('Active release differs from the reviewed plan')
        if same_transaction:
            if (plan.get('host_provider') != 'kinsta' or not plan.get('rollback_to') or native_receipt
                    or promotion is not None or plan.get('exercise_rollback')):
                raise ValueError('Snapshot reuse requires a receipt-bound native code rollback')
            native_receipt = transaction_backup(store, job_dir, plan, binding, before, previous_order)
            receipt['action'] = 'same-transaction-code-rollback'
        try:
            if plan.get('host_provider', 'cloudpanel') == 'cloudpanel':
                verify_uncached_html(plan['url'], plan['pages'])
            old_assets = legacy_assets(plan) if promotion is None and (before is None or before['public_path'] is None) else {}
        except Exception as error:
            receipt.update(status='preflight-failed', phase='public-preflight', current=before,
                           diagnostics=failure_receipt(error)['diagnostics'], activation_attempted=False)
            receipt_path = store.state / ('receipt-' + str(time.time_ns()) + '.json')
            durable_replace(receipt_path, (json.dumps(receipt, indent=2) + '\n').encode())
            return receipt
        adopted = False
        try:
            if promotion is not None:
                from promoted_store import import_store
                receipt['promotion'] = import_store(plan, store, binding, guard, TOOLS / 'release-bootstrap.php')
                before = store.pointer()
                receipt['imported'] = prove(before)
            elif before is None:
                if not plan.get('adopt') or digest(inventory(store.public_theme)) != plan['baseline']:
                    raise ValueError('First adoption requires the exact reviewed legacy tree')
                receipt['steps'].append({'operation': 'adopt', 'backup': guard('adopt')})
                durable_replace(binding_path, (json.dumps(binding, sort_keys=True) + '\n').encode())
                adopted = True
                before = store.adopt(plan['baseline'], TOOLS / 'release-bootstrap.php')
                receipt['legacy'] = prove(before)
                verify_legacy_assets(old_assets)
            elif not binding_path.exists():
                if not plan.get('bind_imported_source'):
                    raise ValueError('Missing verified target binding')
                receipt['steps'].append(bind_imported_staging(plan, store, binding, guard))
            if plan.get('rollback_to'):
                selected_id = check(plan['rollback_to'], r'[a-f0-9]{64}', 'rollback release')
            else:
                receipt['steps'].append({'operation': 'stage', 'backup': guard('stage')})
                if order:
                    # Persist after verified backup, before staging/activation.
                    # Even a failed newer run prevents an older queued run from winning.
                    durable_replace(order_path, (json.dumps(order, sort_keys=True) + '\n').encode())
                installed = store.stage(plan['archive'], plan['artifact_sha256'], plan['source_sha'], plan['source_path'])
                selected_id = installed['release_id']
            operation = 'rollback' if same_transaction else 'activate'
            receipt['steps'].append({'operation': operation, 'backup': guard(operation)})
            selected = store.select(selected_id, before)
            receipt['activation'] = prove(selected)
            verify_legacy_assets(old_assets)
            if plan.get('exercise_rollback'):
                receipt['steps'].append({'operation': 'rollback-test', 'backup': guard('rollback')})
                restored = store.select(before['release_id'], selected)
                receipt['rollback'] = prove(restored)
                verify_legacy_assets(old_assets)
                receipt['steps'].append({'operation': 'reactivate', 'backup': guard('reactivate')})
                selected = store.select(selected_id, restored)
                receipt['reactivation'] = prove(selected)
                verify_legacy_assets(old_assets)
            receipt.update(status='public-verified', current=selected, previous=before,
                           legacy_asset_urls_preserved=sorted(old_assets), runtime_qa_required=True)
            if (job_dir is not None and order and not plan.get('rollback_to')
                    and native_receipt.get('provider') == 'kinsta'):
                durable_replace(private_job_receipt(store, job_dir), (json.dumps(receipt, indent=2) + '\n').encode())
        except Exception as error:
            receipt.update(status='failed', error=str(error), diagnostics=failure_receipt(error)['diagnostics'])
            if before is None and adopted:
                before = store.pointer()
            if same_transaction:
                # A cache/proof failure after restoration cannot justify
                # reactivating the release which just failed acceptance.
                receipt.update(current=store.pointer(), previous=before)
            if before is not None and not same_transaction:
                try:
                    receipt['steps'].append({'operation': 'recover', 'backup': guard('recover')})
                    current = store.pointer()
                    if current != before:
                        store.select(before['release_id'], current)
                    receipt['recovery'] = prove(before)
                except Exception as recovery_error:
                    receipt['recovery_error'] = str(recovery_error)
                    receipt['recovery_diagnostics'] = failure_receipt(recovery_error)['diagnostics']
                    if adopted:
                        # First-adoption compatibility failure: restore the exact
                        # original public functions.php, without touching assets.
                        receipt['steps'].append({'operation': 'unadopt', 'backup': guard('unadopt')})
                        original = store.releases / before['release_id'] / 'theme/functions.php'
                        durable_replace(store.public_theme / 'functions.php', original.read_bytes(), 0o644)
                        stamp = str(int(time.time() * 1000000000))
                        for name in ('current.json', 'adoption.json', 'site.json'):
                            path = store.state / name
                            if path.exists():
                                os.rename(path, store.state / (name + '.failed-' + stamp))
                        if plan.get('host_provider', 'cloudpanel') != 'cloudpanel':
                            receipt['recovery_cache'] = html_cache(plan, 'refresh')
                        for page in plan['pages']:
                            http_check(page)
                        verify_legacy_assets(old_assets)
                        receipt['recovery'] = {'status': 'original-public-bootstrap-restored'}
            if promotion is not None and (store.state / 'promotion.json').exists():
                try:
                    from promoted_store import restore_import
                    receipt['promotion_recovery'] = restore_import(plan, store, guard)
                    receipt['recovery_cache'] = html_cache(plan, 'refresh')
                    for page in plan['pages']:
                        http_check(page)
                except Exception as recovery_error:
                    receipt['promotion_recovery_error'] = str(recovery_error)
                    receipt['promotion_recovery_diagnostics'] = failure_receipt(recovery_error)['diagnostics']
            # The receipt must survive failure; the runner treats this status as
            # a failed operation and does not enable deployment readiness.
        receipt_path = store.state / ('receipt-' + str(int(time.time() * 1000000000)) + '.json')
        durable_replace(receipt_path, (json.dumps(receipt, indent=2) + '\n').encode())
    return receipt


def failure_receipt(error):
    """Keep diagnostic evidence when recovery itself fails; never echo a plan.

    Exception messages, source lines and locals can contain credentials. Retain
    only exception classes, errno, source locations and safe filesystem paths.
    The unknown outcome still requires inspection; it never permits a retry.
    """
    failures, seen = [], set()
    while error is not None and id(error) not in seen and len(failures) < 8:
        seen.add(id(error))
        row = {'type': type(error).__name__, 'frames': [
            {'file': Path(frame.filename).name, 'line': frame.lineno, 'function': frame.name}
            for frame in traceback.extract_tb(error.__traceback__)]}
        from wpengine import ProviderThrottle
        if isinstance(error, ProviderThrottle):
            row['provider'] = {'name': 'wpengine', 'http_status': 429, 'retry_not_before': error.retry_not_before}
        if isinstance(error, (PublicHTTPError, urllib.error.HTTPError)):
            row['http'] = diagnostics(error)
        if isinstance(error, OSError):
            row['errno'] = error.errno
            filename = getattr(error, 'filename', None)
            if isinstance(filename, str) and re.fullmatch(r'/[A-Za-z0-9_./-]+', filename):
                row['path'] = filename
        failures.append(row)
        error = error.__cause__ or error.__context__
    return {'schema': 1, 'status': 'requires-inspection', 'diagnostics': failures}


if __name__ == '__main__':
    try:
        request = json.load(sys.stdin)
        native = request.pop('native', None)
        adapter = None
        if native:
            from kinsta import adapter as kinsta_adapter
            adapter = kinsta_adapter(native['token'], native['site_id'], native['environment_id'],
                                     native.get('manual_approval', ''), request['plan']['repository'])
            del native
        delivery = request.pop('wpengine', None)
        delivery_adapter = None
        if delivery:
            from wpengine import WPEngine
            delivery_adapter = WPEngine(delivery['username'], delivery['password'], delivery['install_id'])
            del delivery
        response = execute(request['plan'], adapter, delivery_adapter, job_dir=Path(__file__).absolute().parent)
    except Exception as error:
        response = failure_receipt(error)
    print('MRN_RESULT=' + json.dumps(response), flush=True)
    sys.exit(0 if response['status'] == 'public-verified' else 1)
