"""Native code-only releases over the protected SiteGround runner job route."""

from copy import deepcopy
import fcntl
from hashlib import file_digest
import os
from pathlib import Path

from .artifact import canonical, match, sha256
from .mainwp_backup import MainWPDeploymentBackups
from .proof import Blocked


class SiteGroundCodeAdapter(MainWPDeploymentBackups):
    """Bind the controller, native DB provider and existing sealed runner jobs.

    The protected runner integration supplies prepare, execute, holds_job and
    quiescent. Only the enrolled worker calls at_write under its writer lease.
    """

    def __init__(self, adapter, runner, target, site_id, checkpoint_command, journal, **settings):
        super().__init__(adapter, target, site_id, checkpoint_command, **settings)
        self.runner, self.journal = runner, journal

    def preflight(self, request, code, manifest, urls):
        if request.target != self.target or manifest['migrations']:
            raise Blocked('The native SiteGround runner only qualifies code-only releases for its exact target')
        self.check_code(code, manifest['code_sha256'])
        return self.adapter.preflight(request, code, manifest, urls)

    def gate(self, request, backup, purpose):
        """Check the exact receipt and its remaining authority without I/O."""
        if (request.target != self.target or not isinstance(backup, dict)
                or backup.get('purpose') != purpose or not self.matches_backup(request, backup)
                or backup.get('database_verified') is not True or backup.get('remote_verified') is not False
                or type(backup.get('issued_at')) is not int or type(backup.get('expires_at')) is not int
                or type(backup.get('verified_at')) not in (int, float)
                or not 0 < backup['issued_at'] <= backup['verified_at'] <= self.clock() < backup['expires_at']
                or backup['expires_at'] - backup['issued_at'] != 900):
            raise Blocked('The exact native SiteGround backup lease is unavailable')
        match(backup.get('challenge'), r'[a-f0-9]{32}', 'backup challenge')

    def intent(self, request, purpose, expected, release, backup):
        if purpose not in ('deploy', 'rollback'):
            raise Blocked('Unsupported SiteGround code operation')
        self.gate(request, backup, purpose)
        return {
            'schema': 'mrn.siteground-native-code-job/v1',
            'target': vars(self.target).copy(),
            'site_id': self.site_id,
            'deployment_id': request.deployment_id,
            'plan_sha256': request.plan_sha256(),
            'source_sha': request.source_sha,
            'artifact_sha256': request.artifact_sha256,
            'purpose': purpose,
            'expected_release': match(expected, r'[a-f0-9]{64}', 'expected release'),
            'release': match(release, r'[a-f0-9]{64}', 'requested release'),
            'snapshot_id': self.snapshot_id(backup),
            'challenge': backup['challenge'],
            'issued_at': backup['issued_at'],
            'expires_at': backup['expires_at'],
        }

    @staticmethod
    def check_code(code, expected):
        path = Path(code)
        if not path.is_absolute() or path.resolve() != path or not path.is_file():
            raise Blocked('The sealed SiteGround code archive is unavailable')
        with path.open('rb') as source:
            if file_digest(source, 'sha256').hexdigest() != expected:
                raise Blocked('The sealed SiteGround code archive changed')

    @staticmethod
    def check_job(job, intent):
        if (not isinstance(job, dict) or set(job) != {'id', 'manifest_sha256', 'intent_sha256'}
                or job['intent_sha256'] != sha256(canonical(intent))):
            raise Blocked('The sealed SiteGround job does not match this intent')
        match(job['id'], r'[A-Za-z0-9][A-Za-z0-9_.-]{0,127}', 'runner job ID')
        match(job['manifest_sha256'], r'[a-f0-9]{64}', 'runner manifest checksum')

    def at_write(self, job, intent, request, backup, code, fence, write):
        """Run inside the protected worker, immediately before its atomic write."""
        if not isinstance(intent, dict):
            raise Blocked('Invalid sealed SiteGround code intent')
        expected = self.intent(request, intent.get('purpose'), intent.get('expected_release'), intent.get('release'),
                               backup)
        if canonical(intent) != canonical(expected) or self.adapter.identify() != request.target:
            raise Blocked('The SiteGround runner has a different protected target or intent')
        self.check_job(job, expected)
        if self.runner.holds_job(job, expected, fence) is not True:
            raise Blocked('The SiteGround runner lacks the exact approved job and writer lease')
        if self.verify_backup(request, backup) is not True or self.adapter.current() != expected['expected_release']:
            raise Blocked('The SiteGround checkpoint or active release changed before the write')
        if expected['purpose'] == 'deploy':
            self.check_code(code, expected['release'])
        elif code is not None:
            raise Blocked('SiteGround rollback must use the retained release')
        if self.runner.holds_job(job, expected, fence) is not True:
            raise Blocked('The SiteGround job lost its writer lease during verification')
        self.gate(request, backup, expected['purpose'])
        write(expected, code, fence)
        if self.adapter.current() != expected['release']:
            raise Blocked('The SiteGround writer did not verify the exact resulting release')
        return {**job, 'status': 'complete', 'observed_release': expected['release']}

    def job_path(self, request):
        return self.journal.root / ('siteground-jobs-' + request.deployment_id + '.json')

    def job_history(self, request):
        path = self.job_path(request)
        record = self.journal.read(path)
        if record is None:
            return {'plan_sha256': request.plan_sha256(), 'attempts': []}
        if record.get('plan_sha256') != request.plan_sha256() or not isinstance(record.get('attempts'), list):
            raise Blocked('The SiteGround runner journal belongs to a different deployment request')
        return record

    def submit(self, request, purpose, current, release, code, backup, fence):
        try:
            actual = os.fstat(fence)
            expected = (self.journal.root / 'writer.lock').stat(follow_symlinks=False)
            if not os.path.samestat(actual, expected):
                raise OSError('different writer lock')
            fcntl.flock(fence, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except (OSError, TypeError, ValueError) as error:
            raise Blocked('The SiteGround runner job requires the release journal writer fence') from error

        intent = self.intent(request, purpose, current, release, backup)
        intent_sha = sha256(canonical(intent))
        record = self.job_history(request)
        attempts = record['attempts']
        if attempts and self.runner.quiescent(request, {}, current, deepcopy(attempts)) is not True:
            raise Blocked('Reconcile the earlier SiteGround runner job before attempting a new write')

        job = self.runner.prepare(intent, code, fence)
        self.check_job(job, intent)
        if (job['intent_sha256'] != intent_sha
                or any(row['job']['id'] == job['id'] for row in attempts)):
            raise Blocked('The SiteGround runner reused a job or changed the approved intent')

        attempt = {'job': job.copy(), 'intent': deepcopy(intent), 'state': 'pending'}
        attempts.append(attempt)
        self.journal.save(record, self.job_path(request))
        self.gate(request, backup, purpose)
        result = self.runner.execute(job, intent, request, backup, code, fence)
        receipt = {**attempt['job'], 'status': 'complete', 'observed_release': release}
        if result != receipt:
            raise Blocked('The SiteGround job outcome is unverified; reconcile the exact job')
        if self.adapter.identify() != request.target or self.adapter.current() != release:
            raise Blocked('Independent SiteGround release readback differs from the job result')
        attempt.update(state='complete', receipt=receipt)
        self.journal.save(record, self.job_path(request))

    def activate(self, request, code, manifest, current, backup, fence):
        if manifest['migrations']:
            raise Blocked('Content migrations still require their qualified remote gate')
        self.check_code(code, manifest['code_sha256'])
        self.submit(request, 'deploy', current, manifest['code_sha256'], code, backup, fence)

    def migrate(self, request, row, root, files, fingerprint, backup, fence):
        raise Blocked('Content migrations still require their qualified remote gate')

    def rollback(self, request, prior, current, backup, fence):
        self.submit(request, 'rollback', current, prior, None, backup, fence)

    def quiescent(self, request, intents, current):
        attempts = self.job_history(request)['attempts']
        return (self.runner.quiescent(request, intents, current, attempts) is True
                and super().quiescent(request, intents, current))
