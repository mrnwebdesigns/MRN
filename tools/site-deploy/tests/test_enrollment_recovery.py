"""Failed first qualification retains evidence and cannot silently arm Dev."""
import base64
from copy import deepcopy
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[1]))
import enroll_dev as enrollment
from test_dev_enrollment import FakeGitHub, site, SHA, PILOT


class QualificationRecovery(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.site = site(self.root / 'site')
        self.gh = FakeGitHub(); self.gh.current = SHA
        self.gh.prefix = '/repos/' + self.site['repository']
        self.state = {'site':self.site,'stage':'qualification-dispatched','binding':'binding',
                      'source_sha':SHA,'tooling_ref':'c'*40,'baseline':'b'*64}
        self.config = {'tooling_ref':'d'*40}
        self.e = enrollment.Enrollment(self.config,self.root,self.state,self.gh,{})
        self.run = {'id':99,'event':'workflow_dispatch','display_title':'MRN Dev qualification binding',
                    'status':'completed','conclusion':'failure'}
        self.gh.deployments = [self.run]
        self.pointer = {'schema':1,'release_id':'e'*64}
        self.receipt = {'status':'public-verified','source_sha':SHA,'repository':self.site['repository'],
                        'environment':'dev','url':self.site['url'],'slug':self.site['slug'],
                        'current':self.pointer,'previous':{'schema':1,'release_id':'f'*64},
                        'transfer_backup':{'valid':True},
                        'deployment_order':{'run_id':'99','event':'workflow_dispatch'},
                        'steps':[{'operation':op,'backup':{'valid':True}} for op in
                                 ('adopt','stage','activate','rollback-test','reactivate')]}
        self.source = {self.site['source_path']+'/style.css':base64.b64encode(b'/*\nVersion: 1.1.0\n*/').decode()}
        enrollment.save(self.root/'source.json',self.source)
        self.original = (self.root/'source.json').read_bytes()
        def request(method,path,**kwargs):
            return {'value':'0'} if path.endswith('/DEPLOY_READY') else {'value':SHA} if path.endswith('/DEPLOY_ENROLLMENT_SOURCE_SHA') else None
        self.patches = [patch.object(self.gh,'request',side_effect=request,create=True),
                        patch.object(self.gh,'deployment_evidence',return_value=(self.receipt,[],{'outcome':'failure'}),create=True),
                        patch.object(enrollment,'command',return_value=json.dumps(self.pointer)),
                        patch.object(enrollment,'source_qa')]
        self.mocks = [p.start() for p in self.patches]
    def tearDown(self):
        for p in reversed(self.patches):p.stop()
        self.temp.cleanup()
    def test_explicit_recovery_keeps_failed_evidence_and_retries_publish_safely(self):
        self.e.recover_qualification()
        self.assertEqual('recover-source',self.state['stage'])
        self.assertEqual(self.original,(self.root/'source.json').read_bytes())
        self.assertEqual('e'*64,self.state['recovery_prior_release'])
        retained = json.loads((self.root/('recovery-'+self.state['recovery_id']+'.json')).read_text())
        self.assertEqual('c'*40,retained['state']['tooling_ref'])
        self.assertEqual(self.receipt,retained['receipt'])
        self.e.tick()
        self.assertEqual('recover-publish',self.state['stage'])
        self.gh.publish_timeout = True
        with self.assertRaises(RuntimeError):self.e.tick()
        self.assertEqual('recover-publish',self.state['stage'])
        self.e.tick()
        self.assertEqual('wait-install-signal',self.state['stage'])
        self.assertEqual(PILOT,self.gh.variables['DEPLOY_ENROLLMENT_SOURCE_SHA'])
        self.assertEqual('e'*64,self.gh.variables['DEPLOY_ENROLLMENT_PRIOR_RELEASE'])
        self.assertNotIn('DEPLOY_READY',self.gh.variables)
        self.assertNotIn('MRN_AUTO_DEV_AFTER',self.gh.variables)
        self.assertEqual(1,len([c for c in self.gh.calls if isinstance(c,tuple) and c[0]=='commit']))
    def test_ordinary_resume_cannot_repair_or_repeat_failed_qualification(self):
        self.gh.proof_error = 'failed'
        with self.assertRaises(ValueError):self.e.tick()
        self.assertEqual('qualification-dispatched',self.state['stage'])
        self.assertEqual(0,self.gh.dispatch_count)
        self.assertFalse(list(self.root.glob('recovery-*.json')))
    def test_recovery_rejects_foreign_receipts_missing_backups_and_runtime_drift(self):
        original = deepcopy(self.receipt)
        for change in ({'source_sha':PILOT},{'url':'https://foreign.mrndev.io'},{'environment':'live'},
                       {'transfer_backup':{'valid':False}},{'steps':[]},
                       {'deployment_order':{'run_id':'98','event':'workflow_dispatch'}}):
            self.receipt.clear();self.receipt.update({**deepcopy(original),**change})
            with self.subTest(change=change),self.assertRaises(ValueError):self.e.recover_qualification()
            self.mocks[3].assert_not_called()
        self.receipt.clear();self.receipt.update(original)
        self.mocks[2].return_value=json.dumps({'schema':1,'release_id':'1'*64})
        with self.assertRaises(ValueError):self.e.recover_qualification()
        self.mocks[3].assert_not_called()
    def test_unknown_running_successful_or_armed_runs_are_not_recoverable(self):
        for status,conclusion in [('in_progress',''),('completed','success'),('completed','cancelled')]:
            self.run.update(status=status,conclusion=conclusion)
            with self.subTest(status=status,conclusion=conclusion),self.assertRaises(ValueError):self.e.recover_qualification()
        self.run.update(status='completed',conclusion='failure')
        self.mocks[0].side_effect=None;self.mocks[0].return_value={'value':'1'}
        with self.assertRaisesRegex(ValueError,'disarmed'):self.e.recover_qualification()
        self.mocks[3].assert_not_called()
    def test_source_qa_failure_keeps_original_state_and_evidence(self):
        self.mocks[3].side_effect=ValueError('source QA failed')
        with self.assertRaises(ValueError):self.e.recover_qualification()
        self.assertEqual('qualification-dispatched',self.state['stage'])
        self.assertEqual(self.original,(self.root/'source.json').read_bytes())
        self.assertEqual([],self.gh.calls)

    def preflight_receipt(self):
        self.receipt.clear()
        self.receipt.update(status='requires-inspection', transfer_backup={'valid':True},
                            private_job=self.site['state_dir']+'/jobs/123',
                            diagnostics=[{'type':'HTTPError','frames':[{'file':'cache_policy.py','function':'verify_uncached_html'}]}])
        self.mocks[2].return_value = json.dumps({'job_present':True,'adoption_evidence':[],'releases':[]})

    def startup_failure(self):
        self.state['stage'] = 'wait-install-signal'
        self.run.update(event='workflow_run', conclusion='startup_failure', head_sha=SHA)
        original = self.mocks[0].side_effect
        self.resources = {'jobs':{'total_count':0,'jobs':[]}, 'artifacts':{'total_count':0,'artifacts':[]}}
        def request(method, path, **kwargs):
            for name, result in self.resources.items():
                if path.endswith('/'+name+'?per_page=1'): return result
            return original(method, path, **kwargs)
        self.mocks[0].side_effect = request
        self.mocks[2].return_value = json.dumps({'adoption_evidence':[], 'releases':[]})

    def test_startup_recovery_preserves_failed_run_without_dispatch_or_runtime_write(self):
        self.startup_failure()
        with patch.object(enrollment, 'snapshot', return_value=({},'b'*64)):
            self.e.recover_startup(99)
        self.assertEqual('recover-source', self.state['stage'])
        self.assertEqual(self.original, (self.root/'source.json').read_bytes())
        self.assertEqual([], self.gh.calls)
        self.mocks[1].assert_not_called()
        retained = json.loads((self.root/('recovery-'+self.state['recovery_id']+'.json')).read_text())
        self.assertEqual('startup_failure', retained['failed_run']['conclusion'])

    def test_startup_recovery_rejects_jobs_artifacts_and_foreign_or_started_runs(self):
        self.startup_failure()
        for resource in self.resources:
            self.resources[resource] = {'total_count':1,resource:[{'id':123}]}
            with self.assertRaisesRegex(ValueError, 'jobs or artifacts'): self.e.recover_startup(99)
            self.resources[resource] = {'total_count':0,resource:[]}
        for change in ({'head_sha':PILOT}, {'event':'workflow_dispatch'}, {'conclusion':'failure'}, {'status':'in_progress'}):
            previous = dict(self.run); self.run.update(change)
            with self.subTest(change=change), self.assertRaises(ValueError): self.e.recover_startup(99)
            self.run.clear();self.run.update(previous)
        with self.assertRaises(ValueError): self.e.recover_startup(98)
        self.mocks[3].assert_not_called()

    def test_startup_recovery_rejects_changed_runtime_or_source_qa_failure(self):
        self.startup_failure()
        with patch.object(enrollment, 'snapshot', return_value=({},'f'*64)):
            with self.assertRaisesRegex(ValueError, 'Runtime'): self.e.recover_startup(99)
        self.mocks[3].side_effect = ValueError('source QA failed')
        with patch.object(enrollment, 'snapshot', return_value=({},'b'*64)):
            with self.assertRaisesRegex(ValueError, 'source QA'): self.e.recover_startup(99)
        self.assertEqual('wait-install-signal', self.state['stage'])
        self.assertFalse(list(self.root.glob('recovery-*.json')))

    def test_preflight_recovery_requires_exact_failed_run_and_preserves_original_source(self):
        self.preflight_receipt()
        with patch.object(enrollment, 'snapshot', return_value=({},'b'*64)), patch.object(enrollment, 'http_check'), \
             patch.object(enrollment, 'verify_uncached_html', return_value={'status':'uncached-html-verified'}):
            self.e.recover_preflight(99)
        self.assertEqual('recover-source', self.state['stage'])
        self.assertEqual('', self.state['recovery_prior_release'])
        self.assertEqual(self.original, (self.root/'source.json').read_bytes())
        self.assertEqual(0, self.gh.dispatch_count)

    def browser_setup_failure(self):
        self.state['setup_backup'] = {'valid': True}
        self.run.update(run_attempt=1, head_sha=SHA, path='.github/workflows/site-deploy.yml')
        self.job = {'id': 123, 'name': 'deploy / dev / deploy', 'head_sha': SHA, 'run_attempt': 1,
                    'status': 'completed', 'conclusion': 'failure', 'steps': [
                        {'name': 'Install browser QA dependencies', 'number': 15,
                         'status': 'completed', 'conclusion': 'failure'},
                        {'name': 'Configure pinned SSH identity', 'number': 20,
                         'status': 'completed', 'conclusion': 'skipped'},
                        {'name': 'Preflight or deploy exact child-theme payload', 'number': 22,
                         'status': 'completed', 'conclusion': 'skipped'},
                    ]}
        self.jobs = {'total_count': 1, 'jobs': [self.job]}
        original = self.mocks[0].side_effect

        def request(method, path, **kwargs):
            if path.endswith('/99/attempts/1/jobs?per_page=100'):
                return self.jobs
            return original(method, path, **kwargs)

        self.mocks[0].side_effect = request
        self.mocks[1].side_effect = ValueError('No target receipt')
        self.mocks[2].return_value = json.dumps({'jobs': [], 'adoption_evidence': [], 'releases': []})

    def test_preflight_recovery_accepts_browser_setup_failure_before_site_access(self):
        self.browser_setup_failure()
        with patch.object(enrollment, 'snapshot', return_value=({}, 'b'*64)), \
             patch.object(enrollment, 'http_check'), \
             patch.object(enrollment, 'verify_uncached_html', return_value={'status': 'uncached-html-verified'}):
            self.e.recover_preflight(99)
        self.assertEqual('recover-source', self.state['stage'])
        self.assertEqual(self.original, (self.root/'source.json').read_bytes())
        self.assertEqual([], self.gh.calls)
        self.mocks[1].assert_not_called()
        retained = json.loads((self.root/('recovery-'+self.state['recovery_id']+'.json')).read_text())
        self.assertEqual(self.job, retained['runner_job'])
        self.assertEqual('before-site-access', retained['recovery_type'])

    def test_preflight_recovery_requires_both_site_steps_skipped_on_first_attempt(self):
        self.browser_setup_failure()
        for step in self.job['steps'][1:]:
            step['conclusion'] = 'success'
            with self.subTest(step=step['name']), self.assertRaisesRegex(ValueError, 'No target receipt'):
                self.e.recover_preflight(99)
            step['conclusion'] = 'skipped'
        self.run['run_attempt'] = 2
        with self.assertRaisesRegex(ValueError, 'No target receipt'):
            self.e.recover_preflight(99)
        self.mocks[3].assert_not_called()

    def test_browser_setup_recovery_requires_new_tooling_backup_and_no_target_jobs(self):
        self.browser_setup_failure()
        previous = self.state['tooling_ref']
        self.state['tooling_ref'] = self.config['tooling_ref']
        with self.assertRaisesRegex(ValueError, 'new accepted tooling'):
            self.e.recover_preflight(99)
        self.state['tooling_ref'] = previous

        self.state['setup_backup'] = {'valid': False}
        with self.assertRaisesRegex(ValueError, 'enrollment backup'):
            self.e.recover_preflight(99)
        self.state['setup_backup']['valid'] = True
        self.mocks[2].return_value = json.dumps({'jobs': ['123'], 'adoption_evidence': [], 'releases': []})
        with self.assertRaisesRegex(ValueError, 'unexpected deployment evidence'):
            self.e.recover_preflight(99)
        self.assertEqual('qualification-dispatched', self.state['stage'])
        self.mocks[3].assert_not_called()

    def test_preflight_recovery_rejects_changed_runtime_unknown_run_or_foreign_job(self):
        self.preflight_receipt()
        with patch.object(enrollment, 'snapshot', return_value=({},'b'*64)), patch.object(enrollment, 'http_check') as http:
            with self.assertRaises(ValueError): self.e.recover_preflight(98)
            self.receipt['private_job']='/home/foreign/jobs/123'
            with self.assertRaises(ValueError): self.e.recover_preflight(99)
            self.receipt['private_job']=self.site['state_dir']+'/jobs/123'
            self.mocks[2].return_value=json.dumps({'job_present':True,'adoption_evidence':['adoption.json'],'releases':[]})
            with self.assertRaises(ValueError): self.e.recover_preflight(99)
            http.assert_not_called()
        self.assertEqual('qualification-dispatched', self.state['stage'])

    def test_preflight_recovery_keeps_disarmed_state_when_public_preconditions_fail(self):
        self.preflight_receipt()
        with patch.object(enrollment, 'snapshot', return_value=({},'b'*64)), patch.object(enrollment, 'http_check', side_effect=ValueError('TLS not ready')):
            with self.assertRaises(ValueError): self.e.recover_preflight(99)
        self.assertEqual('qualification-dispatched', self.state['stage'])
        self.assertEqual([], self.gh.calls)
        self.mocks[3].assert_not_called()
