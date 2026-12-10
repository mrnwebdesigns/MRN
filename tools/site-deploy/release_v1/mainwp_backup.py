"""MainWP Dashboard-only database snapshots for an enrolled v1 deployment."""

import json
from pathlib import Path
import re
import subprocess
import time

from .proof import Blocked


class MainWPDeploymentBackups:
    """Compose with a trusted release adapter using a protected Dashboard command."""

    deployment_backup_storage = 'mainwp-dashboard-local'

    def __init__(self, adapter, target, site_id, command, *, clock=time.time,
                 monotonic=time.monotonic, sleep=time.sleep, timeout=300):
        if (target.environment == 'local' or type(site_id) is not int or site_id < 1
                or not command or not Path(command[0]).is_absolute()
                or type(timeout) is not int or not 1 <= timeout <= 900):
            raise ValueError('MainWP backups require a shared target and a protected Dashboard command')
        self.adapter, self.target, self.site_id, self.command = adapter, target, site_id, tuple(command)
        self.clock, self.monotonic, self.sleep, self.timeout = clock, monotonic, sleep, timeout

    def __getattr__(self, name):
        return getattr(self.adapter, name)

    def call(self, action, request, challenge, purpose, snapshot=None, fence=None):
        if (request.target != self.target or not re.fullmatch(r'[a-f0-9]{32}', challenge or '')
                or purpose not in ('deploy', 'rollback')):
            raise Blocked('MainWP backup scope must match the exact release target and challenge')
        query = {'action': action, 'site_id': self.site_id, 'origin': self.target.origin,
                 'deployment_id': request.deployment_id, 'challenge': challenge, 'purpose': purpose,
                 'snapshot_id': snapshot}
        try:
            result = subprocess.run(self.command, input=json.dumps(query), capture_output=True, text=True,
                                    timeout=30, pass_fds=() if fence is None else (fence,))
            output = json.loads(result.stdout)
        except (OSError, subprocess.TimeoutExpired, ValueError) as error:
            raise Blocked('MainWP deployment backup command failed; inspect the protected Dashboard log') from error
        if (result.returncode or not isinstance(output, dict)
                or any(output.get(key) != query[key] for key in
                       ('site_id', 'origin', 'deployment_id', 'challenge', 'purpose'))):
            raise Blocked('MainWP did not return a receipt for this exact deployment backup request')
        return output

    def backup(self, request, challenge, purpose, fence):
        deadline = self.monotonic() + self.timeout
        output = self.call('start', request, challenge, purpose, fence=fence)
        while output.get('status') == 'pending' and self.monotonic() < deadline:
            self.sleep(min(3, max(0, deadline - self.monotonic())))
            output = self.call('inspect', request, challenge, purpose, fence=fence)
        if not self.complete(output):
            raise Blocked('MainWP did not verify a readable local-only database snapshot')
        return {'nonce': str(output['snapshot_id']), 'challenge': challenge, 'target': vars(self.target),
                'database_verified': True, 'dashboard_local_verified': True, 'remote_verified': False,
                'verified_at': self.clock()}

    @staticmethod
    def complete(output):
        return (output.get('status') == 'complete' and type(output.get('snapshot_id')) is int
                and output['snapshot_id'] > 0)

    def verify_backup(self, request, backup):
        if backup.get('target') != vars(self.target) or backup.get('dashboard_local_verified') is not True:
            return False
        snapshot = self.snapshot_id(backup)
        output = self.call('inspect', request, backup['challenge'], backup['purpose'], snapshot)
        return self.complete(output) and output['snapshot_id'] == snapshot

    def delete_deployment_backup(self, request, backup, fence):
        if backup.get('target') != vars(self.target) or backup.get('dashboard_local_verified') is not True:
            return False
        snapshot = self.snapshot_id(backup)
        output = self.call('delete', request, backup['challenge'], backup['purpose'], snapshot, fence)
        return output.get('status') == 'deleted' and output.get('snapshot_id') == snapshot

    @staticmethod
    def snapshot_id(backup):
        nonce = backup.get('nonce')
        if not isinstance(nonce, str) or not re.fullmatch(r'[1-9][0-9]{0,17}', nonce):
            raise Blocked('Invalid MainWP deployment snapshot ID')
        return int(nonce)

    def quiescent(self, request, intents, current):
        if self.adapter.quiescent(request, intents, current) is not True:
            return False
        for intent in intents.values():
            if 'backup_challenge' in intent:
                result = self.call('inspect', request, intent['backup_challenge'], intent['backup_purpose'])
                if result.get('status') not in ('missing', 'idle', 'complete', 'failed'):
                    return False
        return True

    def recover_backup_intent(self, request, intent):
        result = self.call('inspect', request, intent['backup_challenge'], intent['backup_purpose'])
        return result.get('status') in ('missing', 'idle', 'complete')
