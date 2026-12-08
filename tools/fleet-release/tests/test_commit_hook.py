"""Job commits run the pre-commit hook of the job's own QA engine; isolated git, no network or sites."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import coordinator


def hook(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('#!/bin/sh\n' + body + '\n')
    path.chmod(0o755)


class JobCommitHook(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        base = Path(self.temporary.name)
        # The owner's global core.hooksPath names the canonical engine, whose hook
        # rejects a proof written by the job's engine (roots file and command differ).
        canonical = base / 'canonical-engine/hooks/pre-commit'
        hook(canonical, 'echo canonical >> "' + str(base / 'ran') + '"; exit 1')
        self.engine = base / 'job/repos/MRN-qa-engine'
        hook(self.engine / 'hooks/pre-commit', 'echo job-engine >> "' + str(base / 'ran') + '"; exit 0')
        (self.engine / 'bin').mkdir()
        global_config = base / 'gitconfig'
        global_config.write_text('[core]\n\thooksPath = ' + str(canonical.parent) + '\n'
                                 '[user]\n\tname = Fleet test\n\temail = fleet@example.invalid\n')
        self.env = mock.patch.dict(os.environ, {'GIT_CONFIG_GLOBAL': str(global_config),
                                                'GIT_CONFIG_NOSYSTEM': '1'})
        self.env.start()
        self.repo = base / 'job/repos/MRN'
        self.repo.mkdir(parents=True)
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        (self.repo / 'file.txt').write_text('staged\n')
        subprocess.run(['git', '-C', str(self.repo), 'add', 'file.txt'], check=True)
        self.ran = base / 'ran'
        self.settings = {'qualification': {'qa_engine': str(self.engine / 'bin/mrn-qa')}}

    def tearDown(self):
        self.env.stop()
        self.temporary.cleanup()

    def test_job_engine_hook_checks_the_commit(self):
        coordinator.gated_commit(self.repo, 'Job commit', dict(os.environ), self.settings)
        self.assertEqual(self.ran.read_text(), 'job-engine\n')
        self.assertEqual(coordinator.git(self.repo, 'log', '-1', '--format=%s'), 'Job commit')

    def test_job_engine_hook_still_blocks(self):
        hook(self.engine / 'hooks/pre-commit', 'exit 1')
        with self.assertRaises(coordinator.ReleaseError):
            coordinator.gated_commit(self.repo, 'Job commit', dict(os.environ), self.settings)
        self.assertNotEqual(subprocess.run(['git', '-C', str(self.repo), 'rev-parse', '--verify', '-q', 'HEAD'],
                                           capture_output=True).returncode, 0)


if __name__ == '__main__':
    unittest.main()
