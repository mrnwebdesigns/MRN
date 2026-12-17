#!/usr/bin/env python3
"""Transfer trusted release tooling after backup, then run the qualified host controller."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import time

from deploy import Target, check, config, digest, verify_identity, verify_state_privacy, verify_git_privacy, qualification_request, qualification_target
from deployment_request import check_order, github_order, require_current_push
from verify_release import verify
from host_paths import activation_environment, cloudpanel_dev_url

TOOLS = Path(__file__).resolve().parent
HOST_FILES = ('host_controller.py', 'atomic_store.py', 'cache_policy.py', 'deploy.py', 'public_http.py',
              'verify_release.py', 'verify_public_assets.py', 'backup.php', 'release-bootstrap.php',
              'host_paths.py', 'html_cache.php', 'kinsta.py', 'wpengine.py', 'kinsta_html_cache.php',
              'deployment_request.py', 'release_request.py', 'resolve_source.py', 'promoted_store.py')


def transfer_backup(target):
    label = 'mrn-tool-transfer-' + str(int(time.time()))
    if target.native_backup:
        return target.native_backup.backup(label)
    code = (TOOLS / 'backup.php').read_text().removeprefix('<?php')
    # Target.php normally loads the active theme. This pre-transfer backup must
    # remain available for rollback after a theme bootstrap failure.
    command = shlex.join(['env', 'WP_CLI_PHP_ARGS=-d memory_limit=512M', 'MRN_BACKUP_LABEL=' + label, 'wp', '--path=' + target.c['root'],
                          '--skip-themes', 'eval', code])
    output = target.shell(command + '\n')
    receipts = [json.loads(line[11:]) for line in output.splitlines() if line.startswith('MRN_RESULT=')]
    if len(receipts) != 1 or receipts[0].get('valid') is not True or receipts[0].get('label') != label:
        raise ValueError('Tool transfer requires a fresh verified remote backup')
    return receipts[0]


def run(plan, c, record_write=None):
    # First adoption is an explicit qualification operation. Routine deployments
    # require the readiness switch plus the exact existing release pointer.
    native = c.get('host_provider') == 'kinsta' and c['backup_provider'] == 'kinsta'
    importing = bool(plan.get('bind_imported_source'))
    promotion = plan.get('promote_kinsta_staging')
    activation_environment(plan['environment'], c.get('host_provider', 'cloudpanel'))
    if c.get('host_provider', 'cloudpanel') == 'cloudpanel':
        cloudpanel_dev_url(c['url'])
    c = dict(c, environment=plan['environment'])
    if plan.get('bind_imported_source') and (not native or plan['environment'] != 'staging'):
        raise ValueError('Imported release enrollment is restricted to native Kinsta staging')
    if native and not c.get('native_transaction_backup_approved'):
        raise ValueError('Native transaction backup policy requires explicit owner approval')
    if c['backup_provider'] != 'updraft' and not native:
        raise ValueError('No qualified activation adapter for this backup provider')
    qualifying = False
    if plan.get('qualification'):
        qualifying = qualification_request(argparse.Namespace(sha=plan['source_sha'], mode='deploy', environment=plan['environment']), c, os.environ)
        if not qualifying:
            raise ValueError('Qualification plan requires authorized manual qualification')
    # Readiness disarms forward deployment, not restoration of a retained release.
    # Receipt provenance, exact current pointer and ordering still bind rollback.
    if not plan.get('adopt') and not qualifying and not importing and promotion is None and not plan.get('rollback_to') and not c.get('ready'):
        raise ValueError('DEPLOY_READY must be enabled after qualification')
    if not plan.get('rollback_to'):
        verify(plan['archive'], plan['artifact_sha256'], plan['source_sha'], plan['source_path'], plan['slug'])
    if promotion is not None:
        from promoted_store import validate, source_artifact, require_doster_workflow
        validate(dict(c, **plan), promotion)
        require_doster_workflow(dict(c,**plan),promotion)
        source_artifact(plan, promotion)
    target = Target(c)
    # Recovery must not execute a potentially broken active child theme. The
    # pointer and raw public identity remain readable with theme loading skipped.
    before = target.inspect(plan['slug'], skip_themes=True)
    if importing and (before.get('target_binding_exists') or before.get('deployment_order')
                      or not before.get('state') or plan.get('exercise_rollback') is not True):
        raise ValueError('Imported staging qualification requires an unbound private release and a rollback exercise')
    verify_identity(c, before, plan['slug'], require_ready=promotion is None)
    if promotion is not None:
        from promoted_store import preflight
        preflight(target, dict(c, **plan), promotion, before)
    verify_state_privacy(c, before)
    if before['git']:
        verify_git_privacy(c, before)
    if before['state'] != plan.get('expected_current'):
        raise ValueError('Target changed before backup and transfer')
    if qualifying:
        qualification_target(c, before)
    if plan.get('adopt') and digest(before['files']) != plan['baseline']:
        raise ValueError('Target differs from reviewed adoption baseline')
    order = plan.get('deployment_order')
    check_order(order, before.get('deployment_order'), rollback=bool(plan.get('rollback_to')))
    if not plan.get('rollback_to'):
        require_current_push(order, os.environ)
    if 'transaction_job' in plan:
        original_job = plan['transaction_job']
        if (not native or c.get('manual_backup_approval') or not plan.get('rollback_to')
                or os.environ.get('GITHUB_ACTIONS') != 'true'
                or github_order(os.environ, plan['source_sha'], plan['environment'], 'deploy') != order):
            raise ValueError('Snapshot reuse requires native Kinsta and the original GitHub deployment attempt')
        check(original_job, re.escape(c['state_dir']) + r'/jobs/[0-9]+', 'original private job path')
        remote_plan = host_plan(plan, c)
        return invoke_controller(target, original_job, remote_plan, None, record_write)

    if record_write:
        record_write('backup-requested')
    backup = transfer_backup(target)
    if record_write:
        record_write('backup-verified')
    job = c['state_dir'] + '/jobs/' + str(time.time_ns())
    check(job, r'/[A-Za-z0-9_./-]+', 'private job path')
    target.shell('umask 077\nmkdir -p ' + shlex.quote(job) + '\n')
    transfers = []
    for name in HOST_FILES:
        data = (TOOLS / name).read_bytes()
        encoded = base64.b64encode(data).decode()
        path = job + '/' + name
        script = "import base64,hashlib,pathlib; b=base64.b64decode(" + repr(encoded) + "); "
        script += "assert hashlib.sha256(b).hexdigest()==" + repr(hashlib.sha256(data).hexdigest()) + "; "
        script += "p=pathlib.Path(" + repr(path) + "); p.open('xb').write(b)"
        transfers.append('python3 -c ' + shlex.quote(script))
    target.shell('umask 077\n' + '\n'.join(transfers) + '\n')
    remote_plan = host_plan(plan, c)
    if not plan.get('rollback_to'):
        # No shell interpolation of payload or credentials. Host key checking is
        # inherited from the verified site-owner Target connection.
        remote_archive = job + '/release.tar'
        encoded_archive = base64.b64encode(Path(plan['archive']).read_bytes()).decode()
        target.shell('umask 077\nbase64 -d > ' + shlex.quote(remote_archive) +
                     " <<'MRN_RELEASE_PAYLOAD'\n" + encoded_archive + '\nMRN_RELEASE_PAYLOAD\n')
        remote_plan['archive'] = remote_archive
        if promotion is not None:
            original_archive = job + '/promoted-source.tar'
            encoded_original = base64.b64encode(Path(plan['promoted_source_archive']).read_bytes()).decode()
            target.shell('umask 077\nbase64 -d > ' + shlex.quote(original_archive) +
                         " <<'MRN_PROMOTED_SOURCE'\n" + encoded_original + '\nMRN_PROMOTED_SOURCE\n')
            remote_plan['promoted_source_archive'] = original_archive
    return invoke_controller(target, job, remote_plan, backup, record_write)


def host_plan(plan, config):
    return {**plan, **{key: config[key] for key in ('url', 'root', 'template', 'state_dir', 'backup_provider')},
            'host_provider': config.get('host_provider', 'cloudpanel'),
            **{'ssh_' + key: config[key] for key in ('host', 'user', 'port')}}


def invoke_controller(target, job, remote_plan, backup, record_write):
    envelope = {'plan': remote_plan}
    if target.c.get('host_provider') == 'wpengine':
        envelope['wpengine'] = {'username': target.delivery_cache.username,
                                'password': target.delivery_cache.password,
                                'install_id': target.delivery_cache.install_id}
    if target.native_backup is not None:
        if backup is not None:
            remote_plan['native_backup_receipt'] = backup
        envelope['native'] = {'token': target.native_backup.token, 'site_id': target.native_backup.site_id,
                              'environment_id': target.native_backup.environment_id,
                              'manual_approval': target.c.get('manual_backup_approval', '')}
    if not remote_plan.get('rollback_to'):
        require_current_push(remote_plan.get('deployment_order'), os.environ)
    if record_write:
        record_write('controller-requested')
    process = target.controller(job + '/host_controller.py', envelope)
    receipts = [json.loads(line[11:]) for line in process.stdout.splitlines() if line.startswith('MRN_RESULT=')]
    if len(receipts) != 1:
        raise RuntimeError('Host controller failed without a receipt; inspect the retained private job ' + job)
    receipt = {**receipts[0], 'private_job': job}
    if backup is not None:
        receipt['transfer_backup'] = backup
    receipt['request_binding'] = {key: remote_plan.get(key) for key in
        ('repository', 'environment', 'url', 'root', 'slug', 'source_sha', 'expected_current', 'deployment_order')}
    if record_write and receipt['status'] == 'public-verified':
        record_write('activation-verified')
    return receipt


def rollback_plan(previous, settings, environ):
    if previous.get('status') != 'public-verified' or not previous.get('previous'):
        raise ValueError('No verified previous release is available for rollback')
    pages = list(dict.fromkeys(row['url'] for row in previous['activation']['cache']['pages']))
    plan = {key: previous[key] for key in ('repository', 'environment', 'slug')}
    plan.update(expected_current=previous['current'], rollback_to=previous['previous']['release_id'], pages=pages)
    if environ.get('GITHUB_ACTIONS') != 'true':
        return plan
    order = github_order(environ, previous['source_sha'], previous['environment'], 'deploy')
    if order != previous.get('deployment_order'):
        raise ValueError('Automatic rollback must belong to the original deployment attempt')
    plan['deployment_order'] = order
    if (settings.get('host_provider') == 'kinsta' and settings['backup_provider'] == 'kinsta'
            and not settings.get('manual_backup_approval')):
        plan.update(transaction_job=previous['private_job'], source_sha=previous['source_sha'],
                    artifact_sha256=previous['artifact_sha256'])
    return plan


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--plan')
    source.add_argument('--rollback-receipt')
    parser.add_argument('--receipt', required=True)
    args = parser.parse_args()
    settings = config(os.environ)
    if args.rollback_receipt:
        previous = json.loads(Path(args.rollback_receipt).read_text())
        plan = rollback_plan(previous, settings, os.environ)
    else:
        plan = json.loads(Path(args.plan).read_text())
        if 'transaction_job' in plan:
            raise ValueError('Snapshot reuse requires a rollback receipt')
    receipt = run(plan, settings)
    Path(args.receipt).write_text(json.dumps(receipt, indent=2) + '\n')
    print(json.dumps({key: receipt.get(key) for key in ('status', 'current', 'previous', 'error', 'recovery')}))
    raise SystemExit(0 if receipt['status'] == 'public-verified' else 1)
