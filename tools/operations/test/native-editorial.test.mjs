// Offline composition boundaries only; this is never native acceptance evidence.
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { checkNativeEditorial, editorialFailure, editorialSeedProfile, editorialStaticFailures, editorialSupervisorFailure, editorialParityFailure } from './runtime/native-editorial.mjs';
import { nativeProfileCapturePhp, nativeProfileStatPhp } from './runtime/native-content.mjs';
import { nativeEditorialParityProjectionPhp, editorialRuntimeDifference } from './runtime/native-editorial.mjs';
import { digest } from '../src/contracts.mjs';
import { delegationCanonical } from '../src/delegation.mjs';
function fixture({ mutate = false } = {}) {
  const calls = []; let prepared = 0, fingerprints = 0;
  const snapshot = { post_title: 'Owned title', post_content: '<p>Owned body.</p>' };
  return { calls, input: {
    fixture: { runtimeProvider: {}, profiles: ['post_title', 'post_content'].map(field => ({ target: { field } })),
      stats: { qa: 2, backups: 0, claims: 0, evidence: [] },
      fingerprint() { fingerprints++; return mutate && fingerprints % 2 === 0 ? 'changed' : 'original'; }, auditRequests(rows) { return rows.length; } },
    token: async sub => sub,
    async call(person, method, params) {
      calls.push({ person, method, name: params.name });
      if (params.name === 'approve_operation' && person === '222222') return { body: { result: { isError: true } } };
      assert.ok(!['execute_operation', 'approve_operation'].includes(params.name), 'Preview crossed approval/execution boundary');
      const values = { inspect_content_record: { snapshot, snapshot_sha256: 'a'.repeat(64) },
        prepare_content_edit: { id: String(++prepared) }, get_operation: { id: params.arguments.operationId, status: 'prepared', planDigest: 'b'.repeat(64) } };
      return values[params.name];
    }, toolResult: value => value, pass() {}, service: { jobs: { async get() {} } }, store: {}, report: {}, network: () => [] } };
}
async function preview(body) {
  const previous = process.env.MRN_EDITORIAL_PREVIEW_ONLY; process.env.MRN_EDITORIAL_PREVIEW_ONLY = '1';
  try { return await body(); } finally { if (previous === undefined) delete process.env.MRN_EDITORIAL_PREVIEW_ONLY; else process.env.MRN_EDITORIAL_PREVIEW_ONLY = previous; }
}
test('keyless preview composition never approves, executes or starts a backup', async () => preview(async () => {
  const f = fixture(); await checkNativeEditorial(f.input);
  assert.equal(f.input.report.contentWriteVerified, false);
  assert.equal(f.input.report.childPostAndMetadataUnchanged, true);
  assert.ok(f.calls.every(x => x.name !== 'execute_operation' && (x.name !== 'approve_operation' || x.person === '222222')));
}));
test('preview refuses changed target metadata instead of declaring a read-only pass', async () => preview(async () => {
  await assert.rejects(checkNativeEditorial(fixture({ mutate: true }).input), /EDITORIAL_PREVIEW_MUTATED_POST_OR_META/);
}));
test('captured renderer options cannot include credential or authentication surfaces', () => {
  const source = Object.fromEntries(['content-acf.php', 'content-fields.php', 'content-records.php'].map(x => [`child/${x}`, 'a'.repeat(64)]));
  for (const name of ['api_key', 'client_secret', 'cookie', 'cron', 'license_key', 'session', 'password'])
    assert.throws(() => nativeProfileCapturePhp(1, source, [name]));
  assert.ok(nativeProfileCapturePhp(1, source, ['blogname']).includes('Owned Child only'));
});

test('private fixture diagnostics expose only a closed classification', () => {
  const error = { status: 255, stderr: 'RuntimeException: Unrepresentable fixture metadata; password=must-never-appear', stdout: 'private-profile', cmd: 'private-command-arguments' };
  const result = editorialFailure(error, 'capture-profile');
  assert.equal(result.reason, 'Unrepresentable fixture metadata');
  assert.ok(!/must-never-appear|private-profile|private-command-arguments/.test(JSON.stringify(result)));
});

test('actual file reads preserve attestation while changed mode, size and hardlinks refuse', () => {
  const result = execFileSync('php', ['-r', `$same=${nativeProfileStatPhp};
$f=tempnam(sys_get_temp_dir(),'mrn-read-stat-');$link=$f.'.link';
try {file_put_contents($f,'owned fixture');touch($f,2,1);clearstatcache(true,$f);$before=lstat($f);
$bytes=file_get_contents($f);clearstatcache(true,$f);$after=lstat($f);
if(!$same($before,$after)||$bytes!=='owned fixture')throw new RuntimeException('Read-only file refused');
chmod($f,0644);clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Mode change accepted');
$before=lstat($f);file_put_contents($f,'different fixture bytes');clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Size change accepted');
$before=lstat($f);link($f,$link);clearstatcache(true,$f);if($same($before,lstat($f)))throw new RuntimeException('Hardlink change accepted');
echo 'PASS';}finally{if(file_exists($link))unlink($link);unlink($f);}`], { encoding: 'utf8' });
  assert.equal(result, 'PASS');
});

test('pinned core defaults need no seed override and cannot silently drift', () => {
  const options = { WPLANG: false, blog_charset: 'UTF-8', blogname: 'MRN QA', html_type: 'text/html',
    permalink_structure: '/%postname%/', show_on_front: 'posts', blogdescription: '',
    mainwp_child_changes_logs_enabled: '0', mainwp_child_recent_custom_cpt_ids_limit: '100' };
  const source = { fixtures: { options } };
  const result = editorialSeedProfile(source);
  assert.deepEqual(Object.keys(result.fixtures.options).sort(), ['blogdescription', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit']);
  assert.equal(Object.keys(source.fixtures.options).length, 9);
  for (const key of ['WPLANG', 'blog_charset', 'blogname', 'html_type', 'permalink_structure', 'show_on_front'])
    assert.throws(() => editorialSeedProfile({ fixtures: { options: { ...options, [key]: 'drift' } } }), /EDITORIAL_PINNED_DEFAULT/);
});

test('static failure diagnostics retain failed gate counts without raw notes', () => {
  const rows = editorialStaticFailures('| WordPress best practices | Ran | Fail | /private/source.php | A total of 11 errors and 0 warnings; credential=must-never-appear |\n| PHPCS | Ran | Pass | private | private note |');
  assert.deepEqual(rows, [{ tool: 'WordPress best practices', counts: [11, 0] }]);
  assert.ok(!/must-never-appear|private|credential/.test(JSON.stringify(rows)));
});

test('worker supervisor diagnostics reject arbitrary payloads and stage names', () => {
  const row={stage:'docker-seed',exitCode:255,processCode:null,reason:'php-fatal'};
  assert.deepEqual(editorialSupervisorFailure(row),row);
  for(const value of [{...row,stderr:'private'}, {...row,stage:'/private/path'}, {...row,reason:'credential=secret'}, {...row,exitCode:'255'}, {...row,processCode:'private'}, null])
    assert.equal(editorialSupervisorFailure(value),null);
});

test('parity diagnostic reports only changed sections of complete hashed inventories', () => {
  const fields=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',...['WPLANG','blog_charset','blogdescription','blogname','html_type','mainwp_child_changes_logs_enabled','mainwp_child_recent_custom_cpt_ids_limit','permalink_structure','show_on_front'].map(key=>'render_options:'+key)];
  const source=Object.fromEntries(fields.map(key=>[key,'a'.repeat(64)]));
  assert.deepEqual(editorialParityFailure(source,{...source,target_meta:'b'.repeat(64)}),{changedSections:['target_meta']});
  for(const value of [{...source,extra:'private'}, {...source,target_meta:'raw private data'}, {}, null]) assert.equal(editorialParityFailure(source,value),null);
});

test('actual PHP parity projection preserves canonical hashes without returning values', () => {
  const manifest={schema:1,php_extensions:[{name:'Core',version:'8.2.0'}],render_options:[{key:'WPLANG',present:true,value:{z:'private-value',a:[]}}],target_meta:[{key:'owned',values:[{b:'second',a:'first'}]}]};
  const input=Buffer.from(JSON.stringify({success:true,sha256:'c'.repeat(64),manifest})).toString('base64');
  const php=`function wp_json_encode($x,$flags=0){return json_encode($x,$flags);}$v=json_decode(base64_decode('${input}'),true);`+nativeEditorialParityProjectionPhp;
  const actual=JSON.parse(execFileSync('php',['-r',php],{encoding:'utf8'}));
  const expected=Object.fromEntries([...Object.entries(manifest),...manifest.render_options.map(v=>['render_options:'+v.key,v])].map(([key,value])=>[key,digest(delegationCanonical(value))]));
  assert.deepEqual(actual,{success:true,sha256:'c'.repeat(64),sections:expected,runtime:{extensions:['Core'],languagePresent:true}});
  assert.ok(!JSON.stringify(actual).includes('private-value'));
});

test('runtime difference diagnostics accept only bounded extension names and presence booleans',()=>{
  const before={extensions:['Core','fixture-handler'],languagePresent:true},after={extensions:['Core'],languagePresent:false};
  assert.deepEqual(editorialRuntimeDifference(before,after),{sourceOnlyExtensions:['fixture-handler'],isolatedOnlyExtensions:[],sourceLanguagePresent:true,isolatedLanguagePresent:false});
  for(const value of [{...after,extra:'private'}, {...after,languagePresent:'private'}, {...after,extensions:['secret=value']}, null]) assert.equal(editorialRuntimeDifference(before,value),null);
});
