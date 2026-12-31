import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { contentQaFixture } from './fixtures/content.mjs';

function fixture(t, modes = []) {
  const root = mkdtempSync(join(tmpdir(), 'mrn-config-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = JSON.parse(readFileSync(new URL('../config/service.example.json', import.meta.url), 'utf8'));
  delete config.recoveryEvidencePath;
  config.policyPath = join(root, 'permissions.json');
  config.stateDir = join(root, 'not-created');
  writeFileSync(config.policyPath, JSON.stringify({ version: 1, members: [] }));
  const content = contentQaFixture().policy;
  const code = { ...content, profiles: [{ siteUrl: 'https://example.test/', paths: ['wp-content/themes/fixture/style.css'],
    runtimeUrl: 'https://runtime.invalid', source: { mode: 'unversioned' } }] };
  config.auth.verifiedEmailClaims = true;
  config.auth.googleWorkspace = { connectionId: 'con_fixture' };
  config.delegation = { keyId: 'fixture', privateKeyPath: join(root, 'unread-identity-key') };
  if (modes.length) {
    config.github = { appId: '1', installationId: 1, privateKeyPath: join(root, 'unread-app-key'), repositories: { [code.repository]: 1 } };
  }
  for (const mode of modes) {
    const field = mode === 'content' ? 'contentEdits' : mode;
    config[field] = { policyPath: join(root, `${mode}.json`) };
    writeFileSync(config[field].policyPath, JSON.stringify(mode === 'content' ? content : code));
  }
  const file = join(root, 'service.json');
  const save = () => writeFileSync(file, JSON.stringify(config));
  save();
  const run = (entry = 'check-config.mjs') => {
    save();
    return spawnSync(process.execPath, [fileURLToPath(new URL(`../src/${entry}`, import.meta.url))], {
      env: { ...process.env, MRN_OPERATIONS_CONFIG: file }, encoding: 'utf8', timeout: 10000,
    });
  };
  return { config, code, content, file, save, run };
}

for (const modes of [[], ['code'], ['content'], ['code', 'content']]) {
  test(`configuration preflight validates ${modes.join(' and ') || 'read-only team'} policies without credentials or runtime writes`, t => {
    const f = fixture(t, modes), result = f.run();
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout), loaded = loadConfig(f.file);
    assert.equal(report.valid, true); assert.equal(report.hostingVerified, false);
    assert.equal(report.privateContentAccessConfigured, false); assert.equal(loaded.config.contentAccess, false);
    assert.equal(report.codeProfiles, modes.includes('code') ? 1 : 0);
    assert.equal(report.contentProfiles, modes.includes('content') ? 1 : 0);
    assert.deepEqual(loaded.workflowPolicies.code, modes.includes('code') ? f.code : null);
    assert.deepEqual(loaded.workflowPolicies.content, modes.includes('content') ? f.content : null);
    assert.equal(existsSync(f.config.stateDir), false);
    assert.doesNotMatch(result.stdout + result.stderr, /example\.test|runtime\.invalid|publicKeyBase64|unread-app-key/);
  });
}

test('private callback configuration reuses Google and content authority without reading keys or opening state', t => {
  const f = fixture(t, ['content']); f.config.contentAccess = true;
  const result = f.run(); assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.privateContentAccessConfigured, true); assert.equal(report.hostingVerified, false);
  assert.equal(loadConfig(f.file).config.contentAccess, true);
  assert.equal(existsSync(f.config.stateDir), false);
});

test('checksum withholding is opt-in and limited to the read-only launch', t => {
  const f = fixture(t);
  assert.equal(loadConfig(f.file).config.readOnlyCodeInspection, true);
  f.config.readOnlyCodeInspection = false;
  f.save();
  assert.throws(() => loadConfig(f.file), /withheld only on the read-only or editorial surface/);
  f.config.readOnlySurface = true;
  f.save();
  assert.equal(loadConfig(f.file).config.readOnlyCodeInspection, false);
});

test('read-only launch configuration rejects writes, raw REST and private worker setup before opening state', t => {
  const f = fixture(t); f.config.readOnlySurface = true; f.save();
  assert.equal(loadConfig(f.file).config.readOnlySurface, true);
  assert.equal(f.run('main.mjs').status, 1, 'Missing Safe Mode must prevent startup.');
  assert.equal(existsSync(f.config.stateDir), false);
  for (const [key, value] of Object.entries({ writesEnabled: true, content: { restKeyEnv: 'FIXTURE_REST_TOKEN' }, contentAccess: true })) {
    f.config[key] = value; f.save(); assert.throws(() => loadConfig(f.file)); delete f.config[key];
  }
  delete f.config.delegation; f.save(); assert.throws(() => loadConfig(f.file));
});

for (const failure of ['no-content', 'no-google', 'wrong-origin', 'non-boolean']) {
  test(`private callback ${failure} is rejected before startup creates state`, t => {
    const f = fixture(t, ['content']); f.config.contentAccess = true;
    if (failure === 'no-content') { delete f.config.contentEdits; delete f.config.github; }
    if (failure === 'no-google') { delete f.config.delegation; delete f.config.auth.googleWorkspace; }
    if (failure === 'wrong-origin') f.config.auth.audience = f.config.publicUrl = 'https://other.example.invalid/mcp';
    if (failure === 'non-boolean') f.config.contentAccess = 'true';
    for (const entry of ['check-config.mjs', 'main.mjs']) {
      const result = f.run(entry); assert.equal(result.status, 1); assert.equal(result.stdout, '');
      assert.equal(existsSync(f.config.stateDir), false);
      assert.doesNotMatch(result.stderr, /unread-identity-key|other\.example\.invalid/);
    }
  });
}

for (const field of ['code', 'contentEdits']) {
  for (const failure of ['missing', 'invalid-json', 'invalid-schema', 'wrong-policy']) {
    test(`preflight and startup reject ${field} ${failure} before creating state`, t => {
      const f = fixture(t, ['code', 'content']);
      const sentinel = 'PRIVATE-CONFIG-SENTINEL';
      if (failure === 'missing') f.config[field].policyPath += sentinel;
      else writeFileSync(f.config[field].policyPath, failure === 'invalid-json' ? sentinel
        : JSON.stringify(failure === 'wrong-policy' ? (field === 'code' ? f.content : f.code) : { ...f[field === 'code' ? 'code' : 'content'], profiles: sentinel }));
      for (const entry of ['check-config.mjs', 'main.mjs']) {
        const result = f.run(entry);
        assert.equal(result.status, 1); assert.equal(result.stdout, '');
        assert.doesNotMatch(result.stderr, new RegExp(`${sentinel}|example\\.test|publicKeyBase64`));
        assert.equal(existsSync(f.config.stateDir), false);
      }
      assert.throws(() => loadConfig(f.file));
    });
  }
}

test('configured QA repositories require explicit central App repository pins', t => {
  for (const mode of ['code', 'content']) {
    const f = fixture(t, [mode]);
    f.config.github.repositories = { 'mrnwebdesigns/unrelated': 2 };
    assert.equal(f.run().status, 1);
    assert.throws(() => loadConfig(f.file), { code: 'GITHUB_CONFIG' });
  }
});

test('Git profiles require a central source repository pin; snapshot profiles need no source repository', t => {
  const f = fixture(t, ['code']);
  assert.equal(f.run().status, 0);
  f.code.profiles[0].source = { mode: 'git', repository: 'https://github.com/mrnwebdesigns/company-fixture',
    branch: 'main', paths: { 'wp-content/themes/fixture/': 'theme/' } };
  writeFileSync(f.config.code.policyPath, JSON.stringify(f.code));
  assert.equal(f.run().status, 1);
  assert.throws(() => loadConfig(f.file), { code: 'GITHUB_CONFIG' });
  f.config.github.repositories['mrnwebdesigns/company-fixture'] = 2;
  assert.equal(f.run().status, 0);
});


test('Google delegated configuration selects approved-team policy; legacy grants cannot authorize a person', t => {
  const f = fixture(t, ['code']);
  const person = { subject: 'google-oauth2|123456789', googleSubject: '123456789', identityProvider: 'google-oauth2',
    googleConnection: 'con_fixture', hostedDomain: 'mrnwebdesigns.com', verifiedEmail: 'member@mrnwebdesigns.com', expiresAt: Date.now() + 60000 };
  writeFileSync(f.config.policyPath, JSON.stringify({ version: 1, members: [], emailDomains: [{ domain: 'mrnwebdesigns.com', enabled: true,
    portfolio: { sources: ['mainwp'], actions: ['read', 'content', 'code'] } }] }));
  const loaded = loadConfig(f.file);
  assert.equal(loaded.registry.approvedTeam, true);
  assert.throws(() => loaded.registry.member(person), { code: 'FORBIDDEN' });
  writeFileSync(f.config.policyPath, JSON.stringify({ version: 1, members: [{ subject: person.subject, enabled: true }] }));
  assert.equal(loaded.registry.member(person).enabled, true);
  writeFileSync(f.config.policyPath, JSON.stringify({ version: 1, members: [{ subject: 'auth0|email-identity', enabled: true }] }));
  assert.throws(() => loadConfig(f.file), { code: 'AUTH_CONFIG' });
});


test('hosted read-only configuration cannot opt out of approved active Google admission', t => {
  const f = fixture(t);
  delete f.config.auth.googleWorkspace; delete f.config.delegation;
  f.config.writesEnabled = false; f.save();
  assert.throws(() => loadConfig(f.file), { code: 'AUTH_CONFIG' });
  for (const entry of ['check-config.mjs', 'main.mjs']) {
    const result = f.run(entry);
    assert.equal(result.status, 1); assert.equal(result.stdout, '');
    assert.equal(existsSync(f.config.stateDir), false);
  }
});

test('content approval repository is explicitly pinned before state or credentials are opened', t => {
  const f = fixture(t, ['content']);
  f.content.approval = { repository: 'mrnwebdesigns/MRN', repositoryId: 1202407760, workflowPath: '.github/workflows/content-qa-approval.yml',
    workflowSha256: 'b'.repeat(64), environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900 };
  writeFileSync(f.config.contentEdits.policyPath, JSON.stringify(f.content));
  assert.throws(() => loadConfig(f.file), { code: 'GITHUB_CONFIG' });
  f.config.github.repositories['mrnwebdesigns/MRN'] = 1; f.save();
  assert.throws(() => loadConfig(f.file), { code: 'GITHUB_CONFIG' });
  f.config.github.repositories['mrnwebdesigns/MRN'] = 1202407760; f.save();
  assert.equal(loadConfig(f.file).workflowPolicies.content.approval.repositoryId, 1202407760);
  assert.equal(existsSync(f.config.stateDir), false);
  for (const change of [{ reviewerId: 1 }, { maxAgeSeconds: 901 }, { environment: 'other' }, { unknown: true }]) {
    writeFileSync(f.config.contentEdits.policyPath, JSON.stringify({ ...f.content, approval: { ...f.content.approval, ...change } }));
    assert.throws(() => loadConfig(f.file));
  }
});

test('editorial publication validates protected content-only configuration without opening credentials or state', t => {
  const f=fixture(t,['content']);Object.assign(f.config,{editorialSurface:true,readOnlyCodeInspection:false});
  delete f.config.qa;
  f.content.approval={repository:'mrnwebdesigns/MRN',repositoryId:1202407760,workflowPath:'.github/workflows/content-qa-approval.yml',
    workflowSha256:'5ebfcc3b2ff8198620536e07cb197f78772dda76771c77f9b965828e2839c389',
    environment:'mrn-content-approval',reviewerId:310626530,maxAgeSeconds:900};
  f.config.github.repositories['mrnwebdesigns/MRN']=1202407760;
  writeFileSync(f.config.contentEdits.policyPath,JSON.stringify(f.content));
  f.save();const loaded=loadConfig(f.file);assert.equal(loaded.config.editorialSurface,true);
  f.config.auth.googleWorkspace.admitActiveStaff = 'mrnwebdesigns.com'; f.save();
  assert.deepEqual(loadConfig(f.file).registry.workspaceStaff.actions, ['read', 'content']);
  delete f.config.auth.googleWorkspace.admitActiveStaff;

  assert.equal(loaded.config.writesEnabled,false);assert.equal(existsSync(f.config.stateDir),false);
  const mutations=[
    c=>{c.readOnlySurface=true;},c=>{c.readOnlyCodeInspection=true;},c=>{delete c.contentEdits;},
    c=>{delete c.github;},c=>{delete c.delegation;},c=>{delete c.auth.googleWorkspace;},
    c=>{c.contentAccess=true;},c=>{c.content={restKeyEnv:'UNREAD_REST_KEY'};},
    c=>{c.code={policyPath:f.config.contentEdits.policyPath};},
    c=>{c.qa={executable:'/unread/qa'};},c=>{c.emailAudit={enginePath:'/unread/engine',engineSha256:'a'.repeat(64)};},
  ];
  const original=structuredClone(f.config);
  for(const mutate of mutations){f.config=Object.assign(f.config,structuredClone(original));mutate(f.config);f.save();
    assert.throws(()=>loadConfig(f.file));assert.equal(existsSync(f.config.stateDir),false);
    for(const key of Object.keys(f.config))delete f.config[key];Object.assign(f.config,structuredClone(original));
  }
  f.save();
  const originalApproval=structuredClone(f.content.approval);
  delete f.content.approval;writeFileSync(f.config.contentEdits.policyPath,JSON.stringify(f.content));
  assert.throws(()=>loadConfig(f.file),{code:'CONTENT_APPROVAL_POLICY'});
  f.content.approval={...originalApproval,mode:'owner-authorized-fixture',workflowPath:'.github/workflows/native-fixture-approval.yml',
    workflowRef:'codex/enhanced-mcp-workflows',workflowSha256:'c80fb3dc53bcadc93e9e574f120e7547350e838bd50a2fcb0455bb9638a51b32',
    environment:'mrn-native-fixture-approval',reviewerId:273106862,parentRunId:1,parentCommit:'a'.repeat(40)};
  writeFileSync(f.config.contentEdits.policyPath,JSON.stringify(f.content));
  assert.throws(()=>loadConfig(f.file),{code:'CONTENT_APPROVAL_POLICY'});
  assert.equal(existsSync(f.config.stateDir),false);

});

test('active Workspace admission is an explicit delegated catalog opt-in without legacy domain fallback', t => {
  const f = fixture(t);
  const google = f.config.auth.googleWorkspace;
  google.admitActiveStaff = 'mrnwebdesigns.com';
  f.save(); assert.throws(() => loadConfig(f.file));
  f.config.readOnlySurface = true;
  f.save(); assert.throws(() => loadConfig(f.file));
  f.config.readOnlyCodeInspection = false;
  f.save(); assert.equal(loadConfig(f.file).registry.workspaceStaff.connectionId, google.connectionId);
  for (const domain of [true, '*', 'sub.mrnwebdesigns.com', 'other.invalid']) {
    google.admitActiveStaff = domain;
    f.save(); assert.throws(() => loadConfig(f.file));
  }
  google.admitActiveStaff = 'mrnwebdesigns.com'; f.save();
  const enabled = { subject: 'google-oauth2|123', enabled: true };
  for (const diff of [{ emailDomains: [{ domain: 'mrnwebdesigns.com', enabled: true,
    portfolio: { sources: ['mainwp'], actions: ['read'] } }] }, { members: [enabled, { ...enabled, enabled: false }] },
    { members: [{ subject: 'auth0|invalid', enabled: true }] }]) {
    writeFileSync(f.config.policyPath, JSON.stringify({ version: 1, members: [], ...diff }));
    assert.throws(() => loadConfig(f.file));
  }
  assert.equal(existsSync(f.config.stateDir), false);
});

test('team request configuration isolates CSS profiles and retains the content approval route', t => {
  const f = fixture(t, ['content', 'code']);
  f.config.teamCssRequests = f.config.code;
  delete f.config.code;
  delete f.config.qa;
  Object.assign(f.config, { editorialSurface: true, readOnlyCodeInspection: false, teamEditorial: true });
  f.config.auth.googleWorkspace.admitActiveStaff = 'mrnwebdesigns.com';
  f.content.approval = { repository: 'mrnwebdesigns/MRN', repositoryId: 1202407760, workflowPath: '.github/workflows/content-qa-approval.yml',
    workflowSha256: '5ebfcc3b2ff8198620536e07cb197f78772dda76771c77f9b965828e2839c389',
    environment: 'mrn-content-approval', reviewerId: 310626530, maxAgeSeconds: 900 };
  f.config.github.repositories['mrnwebdesigns/MRN'] = 1202407760;
  writeFileSync(f.config.contentEdits.policyPath, JSON.stringify(f.content));
  f.save();
  const loaded = loadConfig(f.file);
  assert.equal(loaded.workflowPolicies.code, null);
  assert.deepEqual(loaded.workflowPolicies.css, f.code);
  assert.deepEqual(loaded.registry.workspaceStaff.actions, ['read', 'content', 'code']);
  assert.equal(loaded.config.writesEnabled, false);
  const site = f.code.profiles[0];
  for (const paths of [[...site.paths, ...site.paths], ['wp-content/themes/demo/script.js'], ['wp-content/plugins/plugin/style.css']]) {
    writeFileSync(f.config.teamCssRequests.policyPath, JSON.stringify({ ...f.code, profiles: [{ ...site, paths }] }));
    assert.throws(() => loadConfig(f.file));
  }
  const repo = 'mrnwebdesigns/demo';
  const source = { mode: 'git', repository: 'https://github.com/' + repo, branch: 'main', paths: { 'wp-content/themes/fixture/': '' } };
  writeFileSync(f.config.teamCssRequests.policyPath, JSON.stringify({ ...f.code, profiles: [{ ...site, source }] }));
  assert.throws(() => loadConfig(f.file), { code: 'GITHUB_CONFIG' });
  f.config.github.repositories[repo] = 901; f.save();
  assert.equal(loadConfig(f.file).workflowPolicies.css.profiles[0].source.mode, 'git');
  for (const extra of [{ code: f.config.teamCssRequests }, { editorialSurface: false }, { readOnlyCodeInspection: true },
    { readOnlySurface: true }, { contentAccess: true }, { teamCssRequests: { ...f.config.teamCssRequests, merge: true } }]) {
    writeFileSync(f.file, JSON.stringify({ ...f.config, ...extra }));
    assert.throws(() => loadConfig(f.file));
  }
  assert.equal(existsSync(f.config.stateDir), false);
});
