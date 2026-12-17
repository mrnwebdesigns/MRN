from pathlib import Path
import unittest

import yaml


class QADependencyContract(unittest.TestCase):
    def test_browser_qa_jobs_pin_the_qualified_runner(self):
        root = Path(__file__).resolve().parents[3]
        for workflow, job in [('site-deploy-target.yml', 'deploy'), ('site-deploy-ci.yml', 'contract')]:
            with self.subTest(workflow=workflow):
                data = yaml.load((root / '.github/workflows' / workflow).read_text(), Loader=yaml.BaseLoader)
                configuration = data['jobs'][job]
                if job == 'contract':
                    self.assertEqual('ubuntu-24.04', configuration['runs-on'])
                    continue
                runner = configuration['runs-on']
                self.assertIn("|| 'ubuntu-24.04'", runner)
                self.assertIn("inputs.target == 'live'", runner)
                self.assertIn('github.event.repository.private == true', runner)
                self.assertIn("vars.MRN_LIVE_FIXED_EGRESS_RUNNER == 'true'", runner)
                self.assertIn('["self-hosted","linux","x64","mrn-live-fixed-egress"]', runner)
                guard = configuration['steps'][0]
                self.assertEqual('Validate request', guard['name'])
                self.assertIn("runner.environment", guard['env']['RUNNER_KIND'])
                self.assertIn('"$RUNNER_KIND" != self-hosted', guard['run'])
                self.assertIn('exit 1', guard['run'])

    def test_both_qa_jobs_use_shared_isolated_installer_before_acceptance(self):
        root = Path(__file__).resolve().parents[3]
        for workflow, job in [('site-source-qa.yml', 'qa'), ('site-deploy-target.yml', 'deploy')]:
            with self.subTest(workflow=workflow):
                data = yaml.load((root / '.github/workflows' / workflow).read_text(), Loader=yaml.BaseLoader)
                steps = data['jobs'][job]['steps']
                install = next(i for i, step in enumerate(steps) if step.get('name') == 'Install source QA dependencies')
                acceptance = 'Run runtime QA' if job == 'deploy' else 'MRN source acceptance'
                accept = next(i for i, step in enumerate(steps) if step.get('name') == acceptance)
                self.assertLess(install, accept)
                self.assertIn('bash "$RUNNER_TEMP/mrn-deploy-tools/tools/site-deploy/install-qa-python.sh"', steps[install]['run'])
                self.assertNotIn('pip install semgrep', steps[install]['run'])
                self.assertTrue(any(step.get('uses') == 'actions/setup-python@v5' for step in steps[:install]))
