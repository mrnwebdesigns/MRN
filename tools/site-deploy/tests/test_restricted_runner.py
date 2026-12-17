import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[3]


class RestrictedRunnerContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workflow = ROOT / '.github/workflows/site-deploy-target.yml'
        steps = yaml.safe_load(workflow.read_text())['jobs']['deploy']['steps']
        cls.steps = {step.get('name', step.get('uses')): step for step in steps}

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.commands = self.root / 'bin'
        self.commands.mkdir()
        self.env = dict(os.environ, RUNNER_TEMP=str(self.root), PATH=f'{self.commands}:/usr/bin:/bin',
                        GITHUB_ENV=str(self.root / 'env'), GITHUB_PATH=str(self.root / 'path'),
                        DEPLOY_BACKUP_PROVIDER='kinsta', DEPLOY_KINSTA_MANUAL_BACKUP_APPROVAL='')
        for name in ('git', 'npm', 'ssh', 'ssh-keygen', 'sshpass', 'node', 'python3', 'php'):
            self.stub(name, 'exit 0')
        for name in ('sudo', 'apt', 'apt-get', 'pip', 'pip3'):
            self.stub(name, 'touch "$RUNNER_TEMP/mutating-command"; exit 99')
        self.stub('composer', "echo 'Composer version 2.7.1'")

    def stub(self, name, body):
        executable = self.commands / name
        executable.write_text(f'#!/bin/bash\n{body}\n')
        executable.chmod(0o755)

    def step(self, name, **overrides):
        result = subprocess.run(['/bin/bash', '-c', self.steps[name]['run']], cwd=self.root,
                                env=dict(self.env, **overrides), capture_output=True, text=True)
        self.assertFalse((self.root / 'mutating-command').exists())
        return result

    def test_hosted_only_setup_actions_and_early_self_hosted_check(self):
        expected = {
            'actions/setup-node@v4':
                "runner.environment == 'github-hosted' && (inputs.mode == 'deploy' || inputs.target == 'live')",
            'shivammathur/setup-php@v2': "runner.environment == 'github-hosted'",
            'actions/setup-python@v5': "runner.environment == 'github-hosted' && inputs.mode == 'deploy'",
            'Install native Kinsta SSH transport':
                "runner.environment == 'github-hosted' && vars.DEPLOY_BACKUP_PROVIDER == 'kinsta' && "
                "vars.DEPLOY_KINSTA_MANUAL_BACKUP_APPROVAL == ''",
        }
        for name, condition in expected.items():
            self.assertEqual(condition, self.steps[name]['if'])
        gate = 'Verify preprovisioned Live runner toolchain'
        self.assertEqual("runner.environment == 'self-hosted'", self.steps[gate]['if'])
        order = list(self.steps)
        for consumer in ('Check out pinned deployment tooling', 'Install browser QA dependencies',
                         'Configure pinned SSH identity', 'Preflight or deploy exact child-theme payload'):
            self.assertLess(order.index(gate), order.index(consumer))

    def test_native_runner_passes_and_only_exports_job_local_caches(self):
        result = self.step('Verify preprovisioned Live runner toolchain')
        self.assertEqual(0, result.returncode, result.stderr or result.stdout)
        exports = dict(line.split('=', 1) for line in (self.root / 'env').read_text().splitlines())
        self.assertEqual('true', exports.pop('PIP_REQUIRE_VIRTUALENV'))
        self.assertEqual({'COMPOSER_HOME', 'COMPOSER_CACHE_DIR', 'npm_config_cache', 'PIP_CACHE_DIR',
                          'PLAYWRIGHT_BROWSERS_PATH', 'MRN_WPCS_PROJECT'}, exports.keys())
        for location in exports.values():
            path = Path(location)
            self.assertTrue(path.is_dir())
            self.assertEqual(self.root, path.parent.parent)

    def test_incompatible_versions_fail_before_install(self):
        for name, diagnostic in [('node', 'Node.js 22'), ('python3', 'Python 3.11 or newer'), ('php', 'PHP 8.3'),
                                 ('composer', 'Composer 2')]:
            with self.subTest(tool=name):
                executable = self.commands / name
                original = executable.read_text()
                self.stub(name, "echo 'Composer version 1.10.27'" if name == 'composer' else 'exit 1')
                result = self.step('Verify preprovisioned Live runner toolchain')
                self.assertNotEqual(0, result.returncode)
                self.assertIn(diagnostic, result.stdout)
                self.assertFalse((self.root / 'env').exists())
                executable.write_text(original)

    def test_sshpass_is_required_for_native_transport_only(self):
        (self.commands / 'sshpass').unlink()
        # Keep the missing-tool test independent of the host's installed packages.
        for name in ('mktemp', 'mkdir'):
            (self.commands / name).symlink_to(f'/usr/bin/{name}')
        self.env['PATH'] = str(self.commands)
        result = self.step('Verify preprovisioned Live runner toolchain')
        self.assertNotEqual(0, result.returncode)
        self.assertIn('sshpass for native Kinsta SSH', result.stdout)
        self.assertFalse((self.root / 'env').exists())
        for overrides in ({'DEPLOY_KINSTA_MANUAL_BACKUP_APPROVAL': 'reviewed-exception'},
                          {'DEPLOY_BACKUP_PROVIDER': 'updraft'}):
            result = self.step('Verify preprovisioned Live runner toolchain', **overrides)
            self.assertEqual(0, result.returncode, result.stderr or result.stdout)

    def test_composer_enables_only_the_scoped_plugin_before_require(self):
        install = self.root / 'mrn-deploy-tools/tools/site-deploy/install-qa-python.sh'
        install.parent.mkdir(parents=True)
        install.write_text('exit 0\n')
        project = self.root / 'wpcs'
        project.mkdir()
        self.stub('composer', '''
echo "$PWD:$*" >> "$RUNNER_TEMP/composer-commands"
if [[ "$*" == 'config bin-dir --absolute' || "$*" == 'global config bin-dir --absolute' ]]; then
  echo "$PWD/vendor/bin"
fi
''')
        result = self.step('Install source QA dependencies', RUNNER_KIND='self-hosted', MRN_WPCS_PROJECT=str(project))
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual({'name': 'mrn/site-qa', 'type': 'project'}, json.loads((project / 'composer.json').read_text()))
        log = self.root / 'composer-commands'
        configure, install_packages, bin_dir = log.read_text().splitlines()
        plugin = 'dealerdirect/phpcodesniffer-composer-installer'
        self.assertEqual(f'{project}:config --no-plugins allow-plugins.{plugin} true', configure)
        self.assertEqual(f'{project}:require --no-interaction --no-progress squizlabs/php_codesniffer:^3.13 '
                         f'wp-coding-standards/wpcs:^3.0 {plugin}:^1.1', install_packages)
        self.assertEqual(f'{project}:config bin-dir --absolute', bin_dir)
        self.assertEqual(f'{project}/vendor/bin\n', (self.root / 'path').read_text())

        log.unlink()
        result = self.step('Install source QA dependencies', RUNNER_KIND='github-hosted')
        self.assertEqual(0, result.returncode, result.stderr)
        commands = log.read_text().splitlines()
        self.assertEqual(3, len(commands))
        for command in commands:
            self.assertTrue(command.startswith(f'{self.root}:global '), command)
