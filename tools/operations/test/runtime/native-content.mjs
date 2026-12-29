// Disposable CI only: real gateway/Child content transport and HTML readback.
// Google, protected QA execution and remote backup creation are NOT exercised.
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, readdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import https from 'node:https';
import { digest, OpsError, requireWriteScope } from '../../src/contracts.mjs';
import { delegationCanonical } from '../../src/delegation.mjs';
import { ProtectedContentQa, contentQaPolicySchema } from '../../src/content-qa.mjs';
import { ContentWorkflow } from '../../src/content-workflow.mjs';
import { CodeWorkflow } from '../../src/code-workflow.mjs';
import { ProtectedCodeQa, codePolicySchema } from '../../src/code-qa.mjs';
import { responseEvidence } from '../../src/probe.mjs';
import { payload, toolNames } from '../../src/mainwp.mjs';

const origin = 'https://child.fixture.example.invalid';
function nativeBackupStart(value, siteId, seen) {
  assert.ok(value?.site_id === siteId && [origin, origin + '/'].includes(value.site_url)
    && /^[a-f0-9]{12}$/.test(value.nonce) && value.status === 'started' && !seen.has(value.nonce),
  'NATIVE_REAL_BACKUP_REQUIRED');
  return value;
}
function nativeRecoveryProjection(value, purpose = 'legacy-css-v1') {
  assert.deepEqual(Object.keys(value ?? {}).sort(), ['evidence_sha256', 'object_reference', 'provider', 'restore_reference']);
  assert.ok((value.provider === 'updraftplus' || value.provider === 'mainwp-native'
      && ['core-content-v1', 'content-management-v1'].includes(purpose))
    && ['evidence_sha256', 'object_reference', 'restore_reference'].every(key => /^[a-f0-9]{64}$/.test(value[key])),
  'NATIVE_AUTHENTICATED_RECOVERY_CLAIM_REQUIRED');
}
// Isolated protocol fixture only. ContentWorkflow binds the approved operation
// to its session. A local backup double cannot supply a delegated provider ID.
export function observeSyntheticBackup(session, site, issue) {
  const original = session.callTool.bind(session);
  session.callTool = async (request, schema, options) => {
    const { name } = request;
    if (![toolNames.backup, toolNames.backupStatus].includes(name)) return original(request, schema, options);
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    assert.ok(session.allowSync && session.action === 'content' && session.target.management === 'mainwp'
      && session.target.environment === 'development' && session.target.backup === 'updraft'
      && session.target.url === origin && site.site_url === origin && session.siteId === site.site_id
      && Number.isSafeInteger(site.site_id) && site.site_id > 0 && request.arguments.site_id === session.siteId);
    session.authorize();
    assert.equal(session.client.actor, session.actor);
    requireWriteScope(session.actor);
    const operation = session.contentOperation;
    assert.match(operation?.id ?? '', /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    assert.match(operation?.digest ?? '', /^[a-f0-9]{64}$/);
    assert.ok(await session.supports(name));
    await session.readResource({ uri: 'mainwp://status' });
    if (name === toolNames.backup) session.onMutation();
    const event = name === toolNames.backup ? 'fixture:synthetic-backup' : 'fixture:synthetic-backup-status';
    return session.guarded(event, () => issue(request, session.client, operation));
  };
  return session;
}

export function nativeFixture({ privateDirectory, certificate, runtimeCli }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  const site = JSON.parse(readFileSync(join(privateDirectory, 'native-site.json'), 'utf8'));
  const provider = JSON.parse(readFileSync(join(privateDirectory, 'native-content-policy.json'), 'utf8'));
  assert.equal(site.site_url, origin);
  assert.ok(Number.isSafeInteger(site.site_id) && site.site_id > 0);
  assert.equal(provider.profiles.length, 1);
  const profile = provider.profiles[0];
  assert.equal(profile.site_id, site.site_id); assert.equal(profile.site_url, origin);
  assert.equal(profile.parity_sha256, site.parity_sha256);
  assert.equal(site.selector, 'h1.wp-block-post-title');
  assert.equal(profile.selector, site.selector); assert.equal(profile.qa_path, site.qa_path);
  assert.deepEqual(profile.affected_paths, ['/native-child-fixture/']);
  assert.equal(profile.target.kind, 'post'); assert.equal(profile.target.post_type, 'page');
  assert.equal(profile.target.field, 'post_title');
  const key = createPrivateKey({ key: readFileSync(join(privateDirectory, 'native-content-qa.der')), type: 'pkcs8', format: 'der' });
  assert.equal(key.asymmetricKeyType, 'ed25519');
  const publicKeyBase64 = createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
  assert.deepEqual(provider.qa_keys, [{ id: 'disposable-content', public_key_base64: publicKeyBase64 }]);
  const policy = contentQaPolicySchema.parse({ version: 1, repository: 'mrnwebdesigns/mrn-code-qa-runner',
    workflowCommit: 'd'.repeat(40), actor: 'fixture[bot]', keyId: 'disposable-content', publicKeyBase64, engineCommit: 'e'.repeat(40),
    profiles: [{ siteUrl: origin, profile: profile.descriptor, targets: [{ target: profile.target, selector: profile.selector }] }] });
  const qa = new ProtectedContentQa(null, policy), stats = { qa: 0, backups: 0, publicReads: 0, executions: [] };
  // Exercise request reconstruction and signature validation with a synthetic
  // signer. This does not replace the separately tested protected runner.
  qa.dispatch = async (request, authorize) => {
    await authorize(); qa.qualifyRequest(request); stats.qa++;
    return { runId: stats.qa, url: `https://github.com/mrnwebdesigns/mrn-code-qa-runner/actions/runs/${stats.qa}` };
  };
  qa.receipt = async (ticket, request, authorize) => {
    await authorize();
    const issued = Math.floor(Date.now() / 1000);
    const claims = { schema: 1, issuer: 'mrn-qa-engine', audience: 'https://wpcontrol.mrndev.io', kind: 'content', result: 'Pass',
      mode: 'release', smoke_strict: true, issued_at: issued, expires_at: issued + 600,
      receipt_id: digest(`${ticket.runId}:1:${request.request_id}`).slice(0, 32), site_id: request.site_id, site_url: request.site_url,
      target: request.target, before_sha256: request.before_sha256, candidate_sha256: request.candidate_sha256,
      plan_digest: request.plan_digest, rollback_operation_id: request.rollback_operation_id, qa_report_sha256: 'f'.repeat(64),
      engine_commit: policy.engineCommit, runtime_url: request.runtime_url, runtime_context_sha256: request.profile.runtime_context_sha256,
      profile_sha256: request.profile.sha256, affected_paths: request.affected_paths, migration_artifact_sha256: request.migration_artifact.sha256 };
    const bytes = Buffer.from(delegationCanonical(claims));
    const envelope = { key_id: policy.keyId, payload_base64: bytes.toString('base64'),
      signature_base64: sign(null, Buffer.concat([Buffer.from('mrn-content-qa-v1:'), bytes]), key).toString('base64') };
    return { status: 'qualified', ...qa.verifyReceipt(envelope, request, ticket.runId) };
  };
  const backups = new Map();
  const issue = async (request, client, operation) => {
    await client.verifyStaff();
    let result;
    if (request.name === toolNames.backup) {
      assert.deepEqual(Object.keys(request.arguments), ['site_id']);
      // Protocol-only synthetic evidence. This branch neither creates a real
      // backup nor qualifies recovery; nativeWriteFixture below must do both.
      const php = `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!defined('WP_CLI')||!WP_CLI)throw new RuntimeException('Fixture only');`
        + `$s=json_decode(file_get_contents('/fixture-private/native-site.json'),true);`
        + `if($s['site_url']!=='${origin}'||$s['site_id']!==${site.site_id})throw new RuntimeException('Fixture target');`
        + `$method=new ReflectionMethod('MRN_MainWP_Content','record');$method->setAccessible(true);$plan=$method->invoke(null,'${operation.id}');`
        + `if(is_wp_error($plan)||$plan['review']['digest']!=='${operation.digest}'||$plan['review']['site_id']!==$s['site_id']||$plan['review']['site_url']!==$s['site_url'])throw new RuntimeException('Synthetic core operation mismatch');`
        + `if(!defined('MRN_WRITE_RECOVERY_FIXTURE_LIBRARY'))define('MRN_WRITE_RECOVERY_FIXTURE_LIBRARY',true);`
        + `require_once '/fixture-recovery-library.php';`
        + `$n=bin2hex(random_bytes(6));$r=bin2hex(random_bytes(24));$now=time();$v=$plan['review'];`
        + `$op=array_intersect_key($v,array_flip(array('site_id','site_url','operation_id','digest')))+array('purpose'=>'core-content-v1');`
        + `$proof=mrn_synthetic_write_recovery($op,array('snapshot_sha256'=>$v['before_sha256'],'artifact_sha256'=>$v['migration_artifact']['sha256']),$n,$now);`
        + `set_transient(MRN_MainWP_Operations_API::receipt_key($s['site_id'],$n),array('receipt_hash'=>hash('sha256',$r),'completed_at'=>$now,'write_recovery'=>$proof),300);`
        + `echo wp_json_encode(array('site_id'=>$s['site_id'],'nonce'=>$n,'receipt'=>$r));`;
      let receipt;
      try { receipt = JSON.parse(execFileSync(runtimeCli, ['eval', php], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] })); }
      catch { throw new Error('Disposable backup receipt could not be created; private output withheld'); }
      assert.ok(receipt.site_id === site.site_id && /^[a-f0-9]{12}$/.test(receipt.nonce) && /^[a-f0-9]{48}$/.test(receipt.receipt), 'Invalid disposable backup receipt; value withheld');
      backups.set(receipt.nonce, { ...receipt, subject: client.actor.subject, operation: operation.id, digest: operation.digest }); stats.backups++;
      result = { site_id: site.site_id, nonce: receipt.nonce, status: 'started' };
    } else {
      assert.deepEqual(Object.keys(request.arguments).sort(), ['nonce', 'site_id']);
      const receipt = backups.get(request.arguments.nonce); assert.equal(receipt?.subject, client.actor.subject);
      assert.equal(receipt.operation, operation.id); assert.equal(receipt.digest, operation.digest); assert.equal(receipt.site_id, site.site_id);
      result = { site_id: site.site_id, nonce: receipt.nonce, receipt: receipt.receipt, status: 'complete' };
    }
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  };
  const wrapClient = client => {
    const original = client.callTool.bind(client);
    client.callTool = async (request, schema, options) => {
      assert.ok(![toolNames.backup, toolNames.backupStatus].includes(request.name), 'No real backup in the synthetic fixture');
      const response = await original(request, schema, options);
      if (request.name === toolNames.contentExecute && stats.executions.length < 2) {
        const result = payload(response);
        // Bounded fixture diagnostics only: never log records, hashes,
        // receipts, identities or arbitrary upstream messages.
        stats.executions.push({
          state: ['completed', 'failed', 'uncertain'].includes(result.state) ? result.state : 'other',
          errorCode: [null, '', 'mrn_content_uncertain', 'mrn_content_profile', 'mrn_content_precondition'].includes(result.error_code) ? result.error_code : 'other',
          changed: result.changed === true, rollbackAvailable: result.rollback_available === true,
          candidateHashMatches: typeof result.current_sha256 === 'string' && result.current_sha256 === result.candidate_sha256,
        });
      }
      return response;
    };
    return client;
  };
  const address = readFileSync(join(privateDirectory, 'tls-ip'), 'utf8');
  assert.match(address, /^(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)[0-9.]+$/);
  const publicProbe = async (url, authorize, options = {}) => {
    await authorize(); const target = new URL(url);
    assert.equal(target.origin, origin); assert.equal(target.search, ''); assert.equal(target.hash, '');
    assert.ok(['/native-child-fixture/', '/wp-json/'].includes(target.pathname));
    const evidence = await new Promise((resolve, reject) => {
      const request = https.get(target, { ca: readFileSync(certificate), rejectUnauthorized: true,
        lookup: (_hostname, settings, done) => settings.all ? done(null, [{ address, family: 4 }]) : done(null, address, 4),
        headers: { 'Accept-Encoding': 'identity' } }, response => {
        const chunks = []; let bytes = 0;
        response.on('data', chunk => { bytes += chunk.length; if (bytes > 2 * 1024 * 1024) request.destroy(new Error('Fixture response limit')); else chunks.push(chunk); });
        response.on('error', reject);
        response.on('end', () => { try { resolve(responseEvidence(url, response.statusCode, Buffer.concat(chunks), {}, options)); } catch (error) { reject(error); } });
      });
      request.setTimeout(20000, () => request.destroy(new Error('Fixture readback timeout'))); request.on('error', reject);
    });
    await authorize(); stats.publicReads++; return evidence;
  };
  return { site, profile, stats, wrapClient, publicProbe,
    registry: { version: 1, websites: [{ id: 'native-content-fixture', name: 'Disposable native Child', environments: [{
      name: 'development', url: origin, management: 'mainwp', backup: 'updraft', sources: ['mainwp'],
      coordination: { exclusiveWriter: 'mrn-operations', evidenceRef: 'disposable-isolated-network', validUntil: new Date(Date.now() + 3600000).toISOString() },
    }] }] },
    configure(service) {
      const original = service.session.bind(service);
      service.session = async (...args) => observeSyntheticBackup(await original(...args), site, issue);
      service.contentWorkflow = new ContentWorkflow(service, { qa, delay: async () => {} });
    } };
}

export async function checkNativeContent({ fixture, token, call, toolResult, pass, service, network, store, report, fixtureOption }) {
  const alice = await token('111111', { scope: 'mrn:operations mrn:operations:write' });
  const bob = await token('222222', { scope: 'mrn:operations mrn:operations:write' });
  const tools = (bearer, name, args = {}) => call(bearer, 'tools/call', { name, arguments: args,
    _meta: { email: 'forged@example.invalid', subject: 'auth0|forged' } });
  const invoke = async (name, args) => toolResult(await tools(alice, name, args));
  const settle = async id => { await service.jobs.get(id); return invoke('get_operation', { operationId: id }); };
  const expectError = (result, code) => { assert.equal(result.status, 200); assert.equal(result.body.result.isError, true);
    assert.equal(JSON.parse(result.body.result.content[0].text).error.code, code); };
  const directory = await invoke('list_websites');
  assert.ok(directory.sources.some(s => s.source === 'mainwp' && s.sites === 1 && s.status === 'discovered'));
  assert.equal(directory.websites.length, 1);
  const input = { website: origin, environment: 'development', target: fixture.profile.target };
  const readOnly = await token('111111');
  const structured = toolResult(await tools(readOnly, 'read_website_content', { website: origin, environment: 'development', kind: 'pages',
    recordId: fixture.profile.target.post_id }));
  assert.equal(structured.site.id, fixture.site.site_id); assert.equal(structured.fields.post_title, 'Original lifecycle title');
  assert.equal(structured.capabilities.acfReadable, true); assert.equal(structured.capabilities.acfQualified, false);
  assert.ok(Array.isArray(structured.acf.definitions)); assert.match(structured.snapshotSha256, /^[a-f0-9]{64}$/);
  pass('Existing gateway read tool obtains the complete typed record through individual Google delegation and native MainWP');
  const listed = toolResult(await tools(readOnly, 'search_website_content', { website: origin, environment: 'development', kind: 'pages',
    search: 'Original lifecycle title', maximum: 1, page: 1, statuses: ['publish'] }));
  assert.equal(listed.site.id, fixture.site.site_id); assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].id, fixture.profile.target.post_id); assert.equal(listed.items[0].status, 'publish');
  const managementReads = network().filter(row => ['mrn-mainwp/read-content-record-v1', 'mrn-mainwp/list-content-records-v1'].includes(row.ability));
  assert.equal(managementReads.length, 2);
  assert.ok(managementReads.every(row => row.subject === 'google-oauth2|111111' && row.status === 200));
  pass('Existing gateway search tool preserves exact native site, status and pagination with no separate REST credential');
  const before = await invoke('inspect_content_record', input);
  assert.equal(before.site.id, fixture.site.site_id); assert.equal(before.snapshot.post_title, 'Original lifecycle title');
  assert.deepEqual(before.policy.profile, fixture.profile.descriptor);
  pass('Exact native Child discovery, sync, semantic snapshot and bound target policy cross HTTP and MCP');
  const proposal = await invoke('prepare_content_edit', { ...input, expectedSnapshotSha256: before.snapshot_sha256,
    newValue: 'Gateway native title', reason: 'Disposable gateway lifecycle', requestKey: 'native-content-edit' });
  const prepared = await settle(proposal.id);
  assert.equal(prepared.status, 'prepared', JSON.stringify(prepared.error));
  assert.equal(prepared.preview.before, before.snapshot.post_title); assert.equal(prepared.preview.after, 'Gateway native title');
  assert.equal((await invoke('inspect_content_record', input)).snapshot_sha256, before.snapshot_sha256);
  assert.equal(fixture.stats.backups, 0);
  pass('Preparation preserves the actual Child and returns the exact signed-QA-fixture preview');
  expectError(await tools(alice, 'execute_operation', { operationId: prepared.id }), 'APPROVAL_REQUIRED');
  expectError(await tools(bob, 'execute_operation', { operationId: prepared.id }), 'CONTENT_OPERATOR');
  expectError(await tools(alice, 'approve_operation', { operationId: prepared.id, planDigest: '0'.repeat(64) }), 'PLAN_CHANGED');
  fixtureOption('111111');
  assert.equal((await tools(alice, 'execute_operation', { operationId: prepared.id })).status, 401);
  fixtureOption(''); assert.equal(fixture.stats.backups, 0);
  pass('Missing approval, changed digest, another operator and suspended identity cannot start native execution');
  const execute = async op => {
    const approved = await invoke('approve_operation', { operationId: op.id, planDigest: op.planDigest }); assert.equal(approved.status, 'approved');
    await invoke('execute_operation', { operationId: op.id }); const completed = await settle(op.id);
    if (completed.status !== 'verified') process.stderr.write(JSON.stringify({ nativeExecution: fixture.stats.executions }) + '\n');
    assert.equal(completed.status, 'verified', JSON.stringify(completed.error));
    assert.equal(completed.result.contentSnapshotVerified, true); assert.equal(completed.result.publicHtmlContentVerified, true);
    assert.equal(completed.result.liveBrowserVerified, false);
    return completed;
  };
  const completed = await execute(prepared);
  assert.equal((await invoke('execute_operation', { operationId: completed.id })).status, 'verified');
  assert.equal(fixture.stats.backups, 1);
  const changed = await invoke('inspect_content_record', input); assert.equal(changed.snapshot.post_title, prepared.preview.after);
  const status = await invoke('get_operation', { operationId: completed.id, refreshProvider: true });
  assert.equal(status.providerStatus.state, 'completed');
  pass('Approved delegated mutation matches the native Child snapshot, actual public HTML and retained provider status');
  const rollback = await invoke('prepare_rollback', { operationId: completed.id, requestKey: 'native-content-rollback' });
  const reverse = await settle(rollback.id); assert.equal(reverse.status, 'prepared', JSON.stringify(reverse.error));
  assert.equal(reverse.preview.after, before.snapshot.post_title); await execute(reverse);
  const restored = await invoke('inspect_content_record', input);
  assert.deepEqual(restored.snapshot, before.snapshot); assert.equal(restored.snapshot_sha256, before.snapshot_sha256);
  assert.equal(fixture.stats.qa, 2); assert.equal(fixture.stats.backups, 2); assert.equal(fixture.stats.publicReads, 4);
  for (const event of ['fixture:synthetic-backup', 'fixture:synthetic-backup-status']) {
    const local = store.db.prepare('SELECT subject FROM audit WHERE event=? AND outcome=?').all(event, 'returned');
    assert.equal(local.length, 2); assert.ok(local.every(row => row.subject === 'google-oauth2|111111'));
  }
  pass('Separate rollback approval, fresh synthetic QA and backup receipts restore the exact native record and HTML');
  const contentCalls = network().filter(row => /mrn-mainwp\/(?:prepare|approve|execute)-content-/.test(row.ability || ''));
  assert.ok(contentCalls.length >= 6); assert.ok(contentCalls.every(row => row.subject === 'google-oauth2|111111' && row.status === 200));
  assert.equal(contentCalls.filter(row => row.ability === 'mrn-mainwp/execute-content-change-v1').length, 2);
  const audit = store.db.prepare('SELECT subject,identity FROM audit WHERE event=? AND outcome=?').all('content:prepare', 'prepared');
  assert.equal(audit.length, 2); assert.ok(audit.every(row => row.subject === 'google-oauth2|111111' && JSON.parse(row.identity).googleSubject === '111111'));
  pass('Actual backend content calls and gateway audit retain the verified individual, never caller identity hints');
  Object.assign(report, { contentWriteVerified: true, scope: 'disposable-native-child-only', liveGoogleVerified: false,
    protectedQaVerified: false, productionQaVerified: false, remoteBackupVerified: false,
    syntheticInputs: ['OAuth', 'Google Directory', 'QA signer and reports', 'remote backup creation'],
    contentRollbackVerified: true, publicHtmlVerified: true, structuredManagementReadsVerified: true,
    managementReadOnlyScopeVerified: true, managementWritesVerified: false, nativeChecks: 8 });
}

// Additional release workflow gate. Unlike the inherited protocol fixture, this
// invokes the actual keyless runner/QA Engine before a fixture signer may issue.
// Reviewed forward/inverse policy inputs are never reconstructed from candidates.
export function validateNativeWriteInputs(site, input, runnerLock) {
  assert.ok(input.schema === 1 && site.site_url === origin && input.site_url === origin && input.site_id === site.site_id
    && Number.isSafeInteger(input.post_id) && input.post_id > 0 && Array.isArray(input.acf_path) && input.acf_path.length > 0
    && input.acf_selector === '.mrn-native-acf-copy' && /^wp-content\/themes\/[A-Za-z0-9_-]+\/mrn-native-code-fixture\.css$/.test(input.css_path),
  'NATIVE_WRITE_FIXTURE_INVALID: require the owned native field and active-theme CSS fixture');
  const runtime = input.management_profile_context.runtime;
  assert.ok(/^[A-Za-z0-9_-]+$/.test(runtime.stylesheet)
    && input.css_path === `wp-content/themes/${runtime.stylesheet}/mrn-native-code-fixture.css`, 'NATIVE_CSS_ACTIVE_THEME_REQUIRED');
  assert.ok(runtime.wordpress === runnerLock.wordpress_version && runtime.php_minor === runnerLock.php_minor,
    'NATIVE_QA_RUNTIME_MISMATCH: independently qualify matching WordPress/PHP fixture images; never relabel parity');
  return runtime;
}

// Fixed owned-Child read, never caller PHP or a generic source export. Licensed
// dependency bytes remain in private supervisor memory/profile files only.
// Reading a dependency may update atime. Preserve every material lstat attribute.
// This matches the existing native content-parity reader's read-only attestation.
export const nativeProfileStatPhp = String.raw`static function($before,$after){
if(!is_array($before)||!is_array($after))return false;
foreach(array('dev','ino','mode','nlink','uid','gid','rdev','size','mtime','ctime','blksize','blocks')as$key)if(!array_key_exists($key,$before)||!array_key_exists($key,$after)||$before[$key]!==$after[$key])return false;
return true;}`;
// get_post_meta(id) returns raw serialized cache values. The profile seeds
// through update_post_meta, whose input must be typed and correctly slashed.
// Refuse objects/references or any value the unchanged WP API cannot reproduce.
export const nativeProfileMetadataPhp = String.raw`static function($raw){
if(!is_string($raw))throw new RuntimeException('Unrepresentable fixture metadata');
$value=$raw;
if(is_serialized($raw)){
 if(preg_match('/(?:^|[;{}])[OCERr]:[0-9]+/',$raw))throw new RuntimeException('Unrepresentable fixture metadata');
 set_error_handler(static function(){throw new RuntimeException('Unrepresentable fixture metadata');});
 try{$value=unserialize($raw,array('allowed_classes'=>false,'max_depth'=>16));}finally{restore_error_handler();}
}
$input=wp_slash($value);
if(maybe_serialize(wp_unslash($input))!==$raw)throw new RuntimeException('Unrepresentable fixture metadata');
return $input;
}`;

// Exact vendor public trust bundle only; never a credential-file allowance.
export const nativeProfilePublicCertificatePhp = String.raw`static function($path,$bytes){
if($path!=='wp-content/plugins/wp-seopress-pro/vendor/grpc/grpc/etc/roots.pem'||!is_string($bytes)||strlen($bytes)!==264440||hash('sha256',$bytes)!=='96143344c4ae109588125b2c41d5daf654a5fafc6e23fac37f7ba3d29da7e776'||strpos($bytes,'PRIVATE KEY')!==false||!function_exists('openssl_x509_read'))return false;
if(preg_match_all('/-----BEGIN ([A-Z ]+)-----/',$bytes,$types)!==130||array_values(array_unique($types[1]))!==array('CERTIFICATE')||preg_match_all('/-----BEGIN CERTIFICATE-----\\s+.*?-----END CERTIFICATE-----/s',$bytes,$certificates)!==130)return false;
foreach($certificates[0]as$certificate)if(false===openssl_x509_read($certificate))return false;
return true;
}`;

export function nativeProfileCapturePhp(siteId, providerSource, renderOptions = []) {
  assert.ok(Array.isArray(renderOptions) && renderOptions.length <= 20 && renderOptions.every(x => /^[A-Za-z0-9_]{1,100}$/.test(x) && !/secret|password|credential|token|auth|salt|cron|transient|api_?key|license|cookie|session/i.test(x)));
  assert.ok(Number.isSafeInteger(siteId) && siteId > 0);
  const adapters = Object.fromEntries(['content-acf.php', 'content-fields.php', 'content-records.php'].map(name => {
    const key = name === 'content-records.php' && Object.hasOwn(providerSource ?? {}, 'child/content-write-records.php') ? 'child/content-write-records.php' : `child/${name}`;
    const hash = providerSource?.[key]; assert.match(hash || '', /^[a-f0-9]{64}$/); return [name, hash];
  }));
  return String.raw`
if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!defined('WP_CLI')||!WP_CLI||wp_get_environment_type()!=='local'||untrailingslashit(home_url())!=='https://child.fixture.example.invalid')throw new RuntimeException('Owned Child only');
$same_stat=__MRN_PROFILE_STAT__;$profile_meta=__MRN_PROFILE_METADATA__;$public_ca_enabled=__MRN_PUBLIC_CA_ENABLED__;$public_ca=__MRN_PUBLIC_CA__;
wp_set_current_user(1);$i=json_decode(file_get_contents('/fixture-private/child-info.json'),true);
if(($i['url']??null)!==untrailingslashit(home_url())||!is_int($i['post_id']??null)||get_post_field('post_name',$i['post_id'])!=='native-child-fixture'||get_option('blogname')!=='MRN QA')throw new RuntimeException('Owned profile dataset required');
foreach(json_decode(base64_decode('__MRN_ADAPTER_PINS__',true),true)as$name=>$sha){$path='/tmp/mrn-'.$name;if(!is_file($path)||is_link($path)||hash_file('sha256',$path)!==$sha)throw new RuntimeException('Exact provider adapter source required');}
$mrn_content_acf=require '/tmp/mrn-content-acf.php';$mrn_content_fields=require '/tmp/mrn-content-fields.php';$adapter=require '/tmp/mrn-content-records.php';
$read=$adapter(array('mode'=>'read','site_id'=>__MRN_SITE_ID__,'site_url'=>untrailingslashit(home_url()),'post_type'=>'page','post_id'=>$i['post_id']));
if(($read['success']??false)!==true)throw new RuntimeException('Independent profile read failed');
$pages=array();foreach(array('sample-page','native-child-fixture')as$slug){$p=get_page_by_path($slug,OBJECT,'page');if(!$p||$p->post_status!=='publish'||$p->post_password!==''||$p->post_excerpt!==''||strlen($p->post_title)>256||strlen($p->post_content)>32768)throw new RuntimeException('Unrepresentable fixture record');$meta=array();foreach(get_post_meta($p->ID)as$key=>$values){if(!preg_match('/^_?[A-Za-z0-9_]{1,128}$/D',$key)||preg_match('/password|secret|credential|token|license/i',$key)||count($values)!==1||count($meta)>=100)throw new RuntimeException('Unrepresentable fixture metadata');$meta[$key]=$profile_meta($values[0]);}$pages[]=array('slug'=>$slug,'title'=>$p->post_title,'content'=>$p->post_content,'meta'=>(object)$meta);}
$stylesheet=get_stylesheet();$template=get_template();$plugins=get_option('active_plugins',array());if(!preg_match('/^[a-z0-9_-]{1,64}$/D',$stylesheet)||!preg_match('/^[a-z0-9_-]{1,64}$/D',$template)||!is_array($plugins)||count($plugins)>25||count($plugins)!==count(array_unique($plugins)))throw new RuntimeException('Unrepresentable activation');
$roots=array('wp-content/themes/'.$stylesheet.'/','wp-content/themes/'.$template.'/','wp-content/mu-plugins/');foreach($plugins as$plugin){if(!is_string($plugin)||!preg_match('/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.php$/D',$plugin))throw new RuntimeException('Unrepresentable plugin');$roots[]='wp-content/plugins/'.explode('/',$plugin)[0].'/';}$roots=array_values(array_unique($roots));sort($roots,SORT_STRING);
$files=array();$total=0;foreach($roots as$root){$directory=ABSPATH.$root;if(is_link($directory)||!is_dir($directory)||realpath($directory)!==rtrim($directory,'/'))throw new RuntimeException('Unsafe dependency root');foreach(new RecursiveIteratorIterator(new RecursiveDirectoryIterator($directory,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::SELF_FIRST)as$entry){if($entry->isLink())throw new RuntimeException('Symlink dependency');if($entry->isDir())continue;if(!$entry->isFile()||$entry->getSize()>8388608||count($files)>=5000)throw new RuntimeException('Dependency bounds');$path=substr($entry->getPathname(),strlen(ABSPATH));$is_public_ca=$public_ca_enabled&&$path==='wp-content/plugins/wp-seopress-pro/vendor/grpc/grpc/etc/roots.pem';if(!preg_match('/^[A-Za-z0-9_][A-Za-z0-9_.\/@-]{0,511}$/D',$path)||strpos($path,'..')!==false||strpos($path,'//')!==false||(preg_match('/\/(?:\.env(?:\.|$)|\.git(?:\/|$)|\.npmrc$)|\.(?:pem|key)$/i',$path)&&!$is_public_ca))throw new RuntimeException('Unsafe dependency file');$s=lstat($entry->getPathname());if($s['nlink']!==1)throw new RuntimeException('Hardlinked dependency');$bytes=file_get_contents($entry->getPathname());clearstatcache(true,$entry->getPathname());$after=lstat($entry->getPathname());if(!$same_stat($s,$after)){$diff=array();foreach(array('dev','ino','mode','nlink','uid','gid','rdev','size','atime','mtime','ctime','blksize','blocks')as$key)if(($s[$key]??null)!==($after[$key]??null))$diff[]=$key;throw new RuntimeException('Dependency stat changed: '.implode(',',$diff));}if($bytes===false||strlen($bytes)>8388608||strlen($bytes)!==$s['size']||($total+=strlen($bytes))>46137344)throw new RuntimeException('Dependency changed or exceeded bounds');if($is_public_ca&&!$public_ca($path,$bytes))throw new RuntimeException('Unsafe dependency file');$files[$path]=array('path'=>$path,'content_base64'=>base64_encode($bytes));}}
ksort($files,SORT_STRING);$edit='wp-content/themes/'.$stylesheet.'/';$dependencies=array_values(array_filter($roots,static function($r)use($edit){return$r!==$edit;}));
$selected_options=array('blogdescription'=>get_option('blogdescription'));foreach(json_decode(base64_decode('__MRN_RENDER_OPTIONS__',true),true)as$name)$selected_options[$name]=get_option($name);
$profile=array('schema'=>2,'active_theme'=>$stylesheet,'parent_theme'=>$template,'active_plugins'=>$plugins,'dependency_roots'=>$dependencies,'fixtures'=>array('options'=>$selected_options,'pages'=>$pages),'covered_paths'=>array($i['qa_path'],$i['css_path']),'checks'=>array(array('path'=>'/','required_text'=>array('Skip to content')),array('path'=>'/sample-page/','required_text'=>array('Sample Page')),array('path'=>'/native-child-fixture/','required_text'=>array($read['snapshot']['core']['post_title']))),'files'=>array_values($files));
echo wp_json_encode(array('schema'=>1,'site_url'=>untrailingslashit(home_url()),'post_id'=>$i['post_id'],'qa_path'=>$i['qa_path'],'css_path'=>$i['css_path'],'read'=>$read,'profile'=>$profile));
`.replace('__MRN_PROFILE_STAT__', nativeProfileStatPhp).replace('__MRN_PROFILE_METADATA__', nativeProfileMetadataPhp).replace('__MRN_PUBLIC_CA__', nativeProfilePublicCertificatePhp).replace('__MRN_PUBLIC_CA_ENABLED__', String(renderOptions.includes('seopress_toggle') && providerSource?.['child/content-seopress-compat.php'] === '83893849e4beb91b1bfba40cbff529b20c6377a12abcbf31e64c1f23b7c21684')).replace('__MRN_SITE_ID__', String(siteId)).replace('__MRN_ADAPTER_PINS__', Buffer.from(JSON.stringify(adapters)).toString('base64')).replace('__MRN_RENDER_OPTIONS__', Buffer.from(JSON.stringify(renderOptions)).toString('base64'));
}

export function validateNativeProfileCapture(capture, input, request, kind) {
  assert.ok(['content', 'code'].includes(kind), 'NATIVE_PROFILE_CAPTURE_KIND');
  assert.deepEqual(Object.keys(capture).sort(), ['css_path', 'post_id', 'profile', 'qa_path', 'read', 'schema', 'site_url']);
  assert.ok(capture.schema === 1 && capture.site_url === origin && capture.post_id === input.post_id && capture.css_path === input.css_path,
    'NATIVE_PROFILE_CAPTURE_TARGET');
  assert.ok(capture.read.success === true && capture.read.snapshot_sha256 === digest(capture.read.snapshot), 'NATIVE_PROFILE_CAPTURE_READ');
  assert.equal(digest(capture.read.snapshot.runtime), digest(input.management_profile_context.runtime), 'NATIVE_PROFILE_CAPTURE_RUNTIME');
  assert.equal(digest(capture.read.snapshot.acf_definitions), digest(input.management_profile_context.acf_definitions), 'NATIVE_PROFILE_CAPTURE_FIELDS');
  assert.equal(capture.read.snapshot.core.post_excerpt, '', 'NATIVE_PROFILE_EXCERPT_UNREPRESENTABLE');
  assert.equal(capture.qa_path, `wp-content/themes/${capture.profile.active_theme}/index.php`, 'NATIVE_PROFILE_RENDERER');
  if (kind === 'content') {
    assert.equal(digest(capture.read), digest(request.read), 'NATIVE_PROFILE_CAPTURE_STALE');
    assert.equal(digest(request.preview.acf_patches[0].path), digest(input.acf_path), 'NATIVE_PROFILE_CAPTURE_PATH');
  } else {
    assert.equal(request.path, input.css_path, 'NATIVE_PROFILE_CAPTURE_PATH');
    const file = capture.profile.files.find(entry => entry.path === input.css_path);
    assert.ok(file && digest(Buffer.from(file.content_base64, 'base64')) === request.expected_sha256, 'NATIVE_PROFILE_CAPTURE_STALE');
  }
  return capture;
}
export async function nativeWriteFixture({ privateDirectory, certificate, runtimeCli }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Native write fixtures require the existing disposable CI harness');
  assert.ok(typeof process.env.MRN_GATEWAY_WRITE_RUNNER_SOURCE === 'string' && isAbsolute(process.env.MRN_GATEWAY_WRITE_RUNNER_SOURCE),
    'NATIVE_QA_RUNNER_INPUT_REQUIRED: provide the existing pinned runner checkout');
  const runnerRoot = resolve(process.env.MRN_GATEWAY_WRITE_RUNNER_SOURCE);
  const source = JSON.parse(readFileSync(new URL('./sources.json', import.meta.url)));
  assert.equal(execFileSync('git', ['-C', runnerRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), source.runner.commit,
    'NATIVE_QA_RUNNER_PIN: the reviewed runner checkout must match the source lock');
  assert.equal(execFileSync('git', ['-C', runnerRoot, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim(), '',
    'NATIVE_QA_RUNNER_DIRTY: qualify committed runner source');
  const site = JSON.parse(readFileSync(join(privateDirectory, 'native-site.json')));
  const input = JSON.parse(readFileSync(join(privateDirectory, 'native-write-fixture.json')));
  const runnerLock = JSON.parse(readFileSync(join(runnerRoot, 'runtime/lock.json')));
  const runtime = validateNativeWriteInputs(site, input, runnerLock);
  assert.ok(['0', '1'].includes(process.env.MRN_NATIVE_PREPARE_FIXTURE ?? '0'), 'NATIVE_FIXTURE_PREPARATION_FLAG');
  const prepareFixture = process.env.MRN_NATIVE_PREPARE_FIXTURE === '1';
  assert.equal(process.platform, 'linux', 'NATIVE_QA_LINUX_REQUIRED: use the existing keyless Linux isolator');
  try { execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 10000 }); }
  catch { throw new Error('NATIVE_QA_DOCKER_REQUIRED: no local or production runtime fallback'); }
  // Optional FILE inputs refer only to explicit existing operator-owned fixture
  // policies. A random fixture directory cannot be pre-populated by guessing.
  // IDs, native parity and forward/candidate baselines still need independent
  // qualification after the fixture exists. The separate explicit preparation
  // mode below measures owned test inputs; this default path remains strict.
  const privatePolicy = (name, expected, explicitFile) => {
    assert.match(expected || '', /^[a-f0-9]{64}$/, 'NATIVE_QA_POLICY_HASH_REQUIRED: reviewed private fixture policies need explicit checksums');
    assert.ok(explicitFile === undefined || isAbsolute(explicitFile), 'NATIVE_QA_POLICY_PATH: use an explicit absolute existing private file');
    const file = explicitFile === undefined ? join(privateDirectory, name) : resolve(explicitFile), stat = lstatSync(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.size <= 262144
      && stat.uid === process.getuid() && (stat.mode & 0o077) === 0, 'NATIVE_QA_POLICY_CUSTODY: use an owner-only regular fixture policy');
    const bytes = readFileSync(file); assert.ok(digest(bytes) === expected, 'NATIVE_QA_POLICY_CHANGED');
    return { file, bytes, value: JSON.parse(bytes) };
  };
  const forward = prepareFixture ? null : privatePolicy('native-content-forward-policy.json', process.env.MRN_NATIVE_CONTENT_FORWARD_POLICY_SHA256, process.env.MRN_NATIVE_CONTENT_FORWARD_POLICY_FILE);
  const inverse = prepareFixture ? null : privatePolicy('native-content-inverse-policy.json', process.env.MRN_NATIVE_CONTENT_INVERSE_POLICY_SHA256, process.env.MRN_NATIVE_CONTENT_INVERSE_POLICY_FILE);
  const codeOwner = prepareFixture ? null : privatePolicy('native-code-policy.json', process.env.MRN_NATIVE_CODE_POLICY_SHA256, process.env.MRN_NATIVE_CODE_POLICY_FILE);
  const target = { kind: 'wordpress-content', post_type: 'page', post_id: input.post_id };
  const actor = 'native-fixture[bot]';
  const enrolled = owner => {
    assert.ok(owner.schema === 1 && owner.enabled === true && owner.repository === 'mrnwebdesigns/mrn-code-qa-runner'
      && owner.actors?.includes(actor), 'NATIVE_QA_POLICY_UNQUALIFIED');
    const found = owner.profiles.filter(p => p.site_id === site.site_id && p.site_url === origin && digest(p.target) === digest(target));
    assert.equal(found.length, 1, 'NATIVE_ACF_PROFILE_REQUIRED: qualify one exact owner-reviewed field renderer');
    const p = found[0];
    assert.ok(p.adapter === 'content-management-v1' && digest(p.acf_path) === digest(input.acf_path)
      && p.selector === input.acf_selector && digest(p.provider_source) === digest(input.management_profile_context.source)
      && p.wordpress_version === runtime.wordpress && p.php_minor === runtime.php_minor,
    'NATIVE_ACF_PROFILE_MISMATCH');
    assert.ok(p.descriptor.sha256 === digest(input.management_profile_context)
      && p.descriptor.runtime_context_sha256 === p.descriptor.sha256, 'NATIVE_ACF_DESCRIPTOR_MISMATCH');
    return p;
  };
  const contextHash = digest(input.management_profile_context);
  const profile = prepareFixture ? { descriptor: { sha256: contextHash, runtime_context_sha256: contextHash, runtime_url: 'https://mrn-qa.internal:9443' } } : enrolled(forward.value);
  let codeSite = { runtime_url: 'https://mrn-qa.internal:9443' };
  if (!prepareFixture) {
    const inverseProfile = enrolled(inverse.value);
    assert.ok(digest(profile.descriptor) === digest(inverseProfile.descriptor)
      && profile.runtime_profile_sha256 !== inverseProfile.runtime_profile_sha256 && profile.parity_sha256 !== inverseProfile.parity_sha256,
    'NATIVE_ACF_INVERSE_PROFILE_REQUIRED: inverse QA needs an independently qualified current-value baseline');
    assert.ok(codeOwner.value.schema === 1 && codeOwner.value.enabled === true && codeOwner.value.actors?.includes(actor), 'NATIVE_CSS_POLICY_UNQUALIFIED');
    const codeSites = codeOwner.value.sites.filter(p => p.site_id === site.site_id && p.site_url === origin + '/');
    assert.equal(codeSites.length, 1, 'NATIVE_CSS_PROFILE_REQUIRED'); codeSite = codeSites[0];
    assert.ok(codeSite.source.mode === 'unversioned' && codeSite.runtime_url === 'https://mrn-qa.internal:9443'
      && codeSite.wordpress_version === runtime.wordpress && codeSite.php_minor === runtime.php_minor
      && codeSite.roots.some(root => input.css_path.startsWith(root)) && typeof codeSite.rollback_profile === 'string'
      && codeSite.rollback_profile_sha256 !== codeSite.profile_sha256, 'NATIVE_CSS_INVERSE_PROFILE_REQUIRED');
  }
  const providerPolicy = JSON.parse(readFileSync(join(privateDirectory, 'native-content-policy.json')));
  assert.equal(providerPolicy.qa_keys.length, 1, 'NATIVE_FIXTURE_SIGNER_REQUIRED');
  const keyId = providerPolicy.qa_keys[0].id, publicKeyBase64 = providerPolicy.qa_keys[0].public_key_base64;
  const contentPolicy = contentQaPolicySchema.parse({ version: 1, repository: 'mrnwebdesigns/mrn-code-qa-runner', workflowCommit: source.runner.commit,
    actor, keyId, publicKeyBase64, engineCommit: runnerLock.engine_commit,
    profiles: [{ siteUrl: origin, profile: profile.descriptor, targets: [{ target, selector: input.acf_selector,
      acfPath: input.acf_path, providerSource: input.management_profile_context.source }] }] });
  const codePolicy = codePolicySchema.parse({ version: 1, repository: 'mrnwebdesigns/mrn-code-qa-runner', workflowCommit: source.runner.commit,
    actor, keyId, publicKeyBase64, engineCommit: runnerLock.engine_commit,
    profiles: [{ siteUrl: origin + '/', paths: [input.css_path], runtimeUrl: codeSite.runtime_url, source: { mode: 'unversioned' } }] });
  const stats = { qa: 0, contentQa: 0, codeQa: 0, backups: 0, publicReads: 0 };
  let configuredService, previousCodePolicy;
  const cli = php => {
    try { return execFileSync(runtimeCli, ['eval', php], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { throw new Error('NATIVE_FIXTURE_STATE_UNAVAILABLE: private CLI output withheld'); }
  };
  const guard = `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!defined('WP_CLI')||!WP_CLI||home_url()!=='https://wpcontrol.mrndev.io')throw new RuntimeException('Disposable Dashboard only');`;
  const qaWorker = async (kind, request, policy, { captureParity = false, outputId = request.request_id } = {}) => {
    assert.match(outputId, /^[a-f0-9]{32}$/); assert.ok(!captureParity || kind === 'content');
    const requestB64 = Buffer.from(JSON.stringify(request)).toString('base64');
    const output = join(privateDirectory, `${captureParity ? 'native-parity' : 'native-engine'}-${outputId}`);
    const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'TMPDIR'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
    // Worker memory/environment never receives backend credentials or signer
    // keys. Its result comes only from the existing actual isolation function.
    await new Promise((done, reject) => {
      let passed = false;
      const worker = new Worker(`const {parentPort,workerData:d}=require('node:worker_threads');(async()=>{const fs=require('node:fs'),url=require('node:url'),crypto=require('node:crypto');const bytes=fs.readFileSync(d.policy);if(crypto.createHash('sha256').update(bytes).digest('hex')!==d.policySha)throw Error('NATIVE_QA_POLICY_CHANGED');const policy=JSON.parse(bytes);const m=await import(url.pathToFileURL(d.root+'/src/'+(d.kind==='content'?'content-isolate.mjs':'isolate.mjs')).href);const options={root:d.root,requestB64:d.request,policy,output:d.output,fixture:true,captureParity:d.captureParity,api:{async source(){return {mode:'unversioned'};}}};const result=await (d.kind==='content'?m.contentQA(options):m.isolatedQA(options));const expected=d.captureParity?'Measured':'Pass';if(result.result!==expected)throw Error('QA_ENGINE_FAILED');parentPort.postMessage({result:expected});})().catch(e=>{parentPort.postMessage({result:'Blocked',code:/^[A-Z0-9_]+$/.test(e.message)?e.message:'NATIVE_QA_FAILED'});process.exitCode=1;});`,
        { eval: true, workerData: { root: runnerRoot, kind, request: requestB64, policy: policy.file, policySha: digest(policy.bytes), output, captureParity }, env, stdout: true, stderr: true });
      worker.stdout.resume(); worker.stderr.resume();
      worker.on('message', value => { passed = value?.result === (captureParity ? 'Measured' : 'Pass'); });
      worker.on('error', () => reject(new Error('NATIVE_QA_WORKER_FAILED: no fixture receipt was issued')));
      worker.on('exit', code => code === 0 && passed ? done() : reject(new OpsError('NATIVE_QA_ENGINE_FAILED', 'Actual isolated QA did not pass; no fixture receipt was issued.')));
    });
    assert.ok(readFileSync(policy.file).equals(policy.bytes), 'NATIVE_QA_POLICY_CHANGED');
    return { requestB64, output };
  };
  const preparedFiles = [], baselineProfiles = {};
  let measurementEnvelope;
  const preparePolicy = async (kind, request) => {
    assert.ok(prepareFixture && process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux', 'NATIVE_FIXTURE_PREPARATION_CONTEXT');
    assert.match(request.request_id, /^[a-f0-9]{32}$/);
    const childCli = join(privateDirectory, 'wp-child-fixture-cli'), custody = lstatSync(childCli);
    assert.ok(custody.isFile() && !custody.isSymbolicLink() && custody.nlink === 1 && custody.uid === process.getuid()
      && (custody.mode & 0o077) === 0, 'NATIVE_PROFILE_CAPTURE_CUSTODY');
    let capture;
    try { capture = JSON.parse(execFileSync(childCli, ['eval', nativeProfileCapturePhp(site.site_id, input.management_profile_context.source)],
      { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })); }
    catch { throw new Error('NATIVE_PROFILE_CAPTURE_FAILED: fixed owned source read failed; private output withheld'); }
    validateNativeProfileCapture(capture, input, request, kind);
    const profileModule = await import(pathToFileURL(join(runnerRoot, 'src/profiles.mjs')));
    profileModule.profileFiles(capture.profile, [`wp-content/themes/${runtime.stylesheet}/`]);
    const profileBytes = Buffer.from(delegationCanonical(capture.profile)), profileSha = digest(profileBytes);
    assert.ok(profileBytes.length <= 64 * 1024 * 1024, 'NATIVE_PROFILE_CAPTURE_SIZE');
    const profilePath = `profiles/native-write-${request.request_id}.json`, absolute = join(runnerRoot, profilePath);
    writeFileSync(absolute, profileBytes, { flag: 'wx', mode: 0o600 }); preparedFiles.push({ file: absolute, sha: profileSha });
    const renderOptions = ['WPLANG', 'blog_charset', 'blogdescription', 'blogname', 'html_type', 'permalink_structure', 'show_on_front'];
    const measuredProfile = { site_id: site.site_id, site_url: origin, target, descriptor: profile.descriptor,
      stable_selector: { post_type: 'page', post_path: 'native-child-fixture' }, affected_paths: ['/native-child-fixture/'],
      runtime_profile: profilePath, runtime_profile_sha256: profileSha, qa_path: capture.qa_path, selector: input.acf_selector,
      wordpress_version: runtime.wordpress, php_minor: runtime.php_minor, parity_sha256: '0'.repeat(64), render_options: renderOptions,
      adapter: 'content-management-v1', acf_path: input.acf_path, provider_source: input.management_profile_context.source };
    const repositoryId = JSON.parse(readFileSync(join(runnerRoot, 'test/fixture-policy.json'))).repository_id;
    const owner = { schema: 1, enabled: true, repository: 'mrnwebdesigns/mrn-code-qa-runner', repository_id: repositoryId,
      actors: [actor], key_id: keyId, profiles: [measuredProfile] };
    const privateOwner = (name, value) => {
      const file = join(privateDirectory, `${name}-${request.request_id}.json`), bytes = Buffer.from(delegationCanonical(value));
      assert.ok(bytes.length <= 262144, 'NATIVE_QA_POLICY_SIZE'); writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
      return { file, bytes, value };
    };
    if (kind === 'content' && !request.review.rollback_operation_id) measurementEnvelope = structuredClone(request);
    const captureRequest = kind === 'content' ? request : measurementEnvelope;
    assert.ok(captureRequest, 'NATIVE_CSS_PROFILE_CAPTURE_REQUIRES_ORIGINAL_CONTENT_OBSERVATION');
    // CSS uses the earlier authentic content envelope solely to address the
    // fixed unsigned HTTP measurer. Current fields must independently match;
    // no mutation request is forged and this capture cannot issue a receipt.
    if (kind !== 'content') for (const key of ['core', 'acf_definitions', 'acf_values', 'runtime'])
      assert.equal(digest(capture.read.snapshot[key]), digest(captureRequest.read.snapshot[key]), 'NATIVE_PROFILE_CAPTURE_STALE');
    const nativeParity = () => {
      const command = guard + `$n=json_decode(file_get_contents('/fixture-private/native-site.json'),true);$i=json_decode(file_get_contents('/fixture-private/child-info.json'),true);`
        + `if(($n['site_id']??null)!==${site.site_id}||($i['post_id']??null)!==${input.post_id})throw new RuntimeException('Owned target');`
        + `$s=MRN_MainWP_Operations_API::get_website(${site.site_id});if(is_wp_error($s)||untrailingslashit($s->url)!=='${origin}')throw new RuntimeException('Owned site');`
        + `$template=php_strip_whitespace(WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/child/content-parity.php');`
        + `$options=json_decode(base64_decode('${Buffer.from(JSON.stringify(renderOptions)).toString('base64')}',true),true);`
        + `$code='$measure=(static function(){'.substr($template,5).'})();$v=$measure('.(int)$i['post_id'].','.var_export($options,true).');echo wp_json_encode(array("success"=>$v["success"],"sha256"=>$v["sha256"]??null));';`
        + `$ref=wp_generate_uuid4();$r=MRN_MainWP_Code_Transport::fetch($s,array('action'=>'run_snippet_v2','request'=>wp_json_encode(array('protocol_version'=>2,'request_ref'=>$ref,'slug'=>'mrn_native_parity_capture','type'=>'R','code'=>$code))));`
        + `$v=!is_wp_error($r)?json_decode($r['output']??'',true):null;if(is_wp_error($r)||($r['request_ref']??null)!==$ref||($r['status']??null)!=='succeeded'||!empty($r['output_truncated'])||($v['success']??false)!==true||!preg_match('/^[a-f0-9]{64}$/D',$v['sha256']??''))throw new RuntimeException('Independent native HTTP parity');echo $v['sha256'];`;
      const hash = cli(command).trim(); assert.match(hash, /^[a-f0-9]{64}$/, 'NATIVE_PROFILE_HTTP_CAPTURE'); return hash;
    };
    const nativeBefore = nativeParity(), measured = await qaWorker('content', captureRequest, privateOwner('native-measure', owner), { captureParity: true, outputId: request.request_id });
    assert.deepEqual(readdirSync(measured.output), ['parity.json'], 'NATIVE_UNSIGNED_MEASUREMENT_ONLY');
    const parityModule = await import(pathToFileURL(join(runnerRoot, 'src/content-parity.mjs')));
    const parityFile = join(measured.output, 'parity.json'), parityStat = lstatSync(parityFile);
    assert.ok(parityStat.isFile() && !parityStat.isSymbolicLink() && parityStat.nlink === 1 && parityStat.uid === process.getuid()
      && (parityStat.mode & 0o077) === 0 && parityStat.size <= parityModule.parityContract.caps.canonical_manifest_bytes + 1024, 'NATIVE_PROFILE_PARITY_CUSTODY');
    const parity = JSON.parse(readFileSync(parityFile));
    assert.ok(parity.schema === 1 && parity.context === 'http' && parity.php_sapi === 'cli-server'
      && parityModule.parityHash(parity.manifest) === parity.sha256, 'NATIVE_PROFILE_PARITY_MEASUREMENT');
    assert.equal(parity.sha256, nativeBefore, 'NATIVE_PROFILE_DEPENDENCY_MISMATCH');
    assert.equal(nativeParity(), nativeBefore, 'NATIVE_PROFILE_NATIVE_STATE_CHANGED');
    measuredProfile.parity_sha256 = parity.sha256;
    if (kind === 'content') {
      if (request.review.rollback_operation_id) {
        assert.ok(baselineProfiles.content && baselineProfiles.content.operation === request.review.rollback_operation_id
          && baselineProfiles.content.sha !== profileSha && baselineProfiles.content.parity !== parity.sha256, 'NATIVE_ACF_INVERSE_PROFILE_REQUIRED');
      } else baselineProfiles.content = { operation: request.review.operation_id, sha: profileSha, parity: parity.sha256 };
      return privateOwner('native-content-owner', owner);
    }
    const code = { site_id: site.site_id, site_url: origin + '/', runtime_url: 'https://mrn-qa.internal:9443',
      roots: [`wp-content/themes/${runtime.stylesheet}/`], source: { mode: 'unversioned' }, wordpress_version: runtime.wordpress,
      php_minor: runtime.php_minor, profile: profilePath, profile_sha256: profileSha };
    if (request.rollback_operation_id) {
      const prior = baselineProfiles.code;
      assert.ok(prior && prior.sha !== profileSha && prior.candidate === request.expected_sha256, 'NATIVE_CSS_INVERSE_PROFILE_REQUIRED');
      Object.assign(code, { profile: prior.path, profile_sha256: prior.sha, rollback_profile: profilePath, rollback_profile_sha256: profileSha });
    } else baselineProfiles.code = { path: profilePath, sha: profileSha, candidate: request.new_sha256 };
    return privateOwner('native-code-owner', { schema: 1, enabled: true, repository: owner.repository, repository_id: repositoryId,
      actors: [actor], key_id: keyId, sites: [code] });
  };
  const contexts = new Map();
  const fixtureApi = (context, owner, kind) => ({ async source() { return { mode: 'unversioned' }; }, async get(path) {
    const base = `/repos/${owner.repository}`, run = Number(context.run_id), workflow = `.github/workflows/${kind === 'content' ? 'content-qa.yml' : 'code-qa.yml'}`;
    if (path === `${base}/actions/runs/${run}`) return { repository: { id: owner.repository_id, full_name: owner.repository }, head_repository: { id: owner.repository_id },
      event: 'workflow_dispatch', head_branch: 'main', head_sha: context.sha, run_attempt: 1, path: workflow, workflow_id: 1,
      actor: { login: actor }, triggering_actor: { login: actor }, status: 'completed' };
    if (path === `${base}/actions/workflows/1`) return { path: workflow, state: 'active' };
    if (path === `${base}/git/ref/heads/main`) return { object: { sha: context.sha } };
    if (path === `${base}/actions/runs/${run}/attempts/1/jobs?per_page=100`) return { jobs: [{ name: 'qualification', status: 'completed', conclusion: 'success', steps: [{ name: 'Run isolated QA Engine', conclusion: 'success' }] }] };
    if (path === `${base}/actions/runs/${run}/artifacts?per_page=100`) return { artifacts: [{ id: run, name: `qualification-${run}-1`, expired: false, size_in_bytes: 1, workflow_run: { id: run, head_sha: context.sha } }] };
    throw new Error('NATIVE_FIXTURE_PROVENANCE_PATH');
  } });
  const actualQa = (instance, kind) => {
    instance.dispatch = async (request, authorize) => {
      await authorize(); instance.qualifyRequest(request);
      const selected = prepareFixture ? await preparePolicy(kind, request) : kind === 'content' ? (request.review.rollback_operation_id ? inverse : forward) : codeOwner;
      assert.ok(readFileSync(selected.file).equals(selected.bytes), 'NATIVE_QA_POLICY_CHANGED');
      const result = await qaWorker(kind, request, selected); await authorize();
      const runId = ++stats.qa; stats[kind === 'content' ? 'contentQa' : 'codeQa']++;
      contexts.set(request.request_id, { ...result, selected, runId });
      return { runId, url: `https://github.com/${instance.policy.repository}/actions/runs/${runId}` };
    };
    instance.receipt = async (ticket, request, authorize) => {
      await authorize(); const run = contexts.get(request.request_id);
      assert.ok(run && run.runId === ticket.runId, 'NATIVE_ACTUAL_QA_REQUIRED');
      // Match the existing workflow's selected artifact members. Supervisor
      // diagnostics stay in the original output; the strict issuer still sees
      // exactly its three bounded, independently copied data files.
      const selectedNames = kind === 'content' ? ['qa.md', 'qualification.json', 'request.json'] : ['qa.md', 'qualification.json', 'candidate.bin'];
      if (!run.receiptDirectory) {
        run.receiptDirectory = join(privateDirectory, `native-receipt-${request.request_id}`);
        mkdirSync(run.receiptDirectory, { mode: 0o700 });
        for (const name of selectedNames) {
          const original = join(run.output, name), stat = lstatSync(original);
          const maximum = name === 'qa.md' ? 1048576 : name === 'qualification.json' ? 16384 : kind === 'content' ? 48000 : 32768;
          assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.uid === process.getuid() && stat.size <= maximum,
            'NATIVE_QA_ARTIFACT_CUSTODY');
          const bytes = readFileSync(original), staged = join(run.receiptDirectory, name);
          writeFileSync(staged, bytes, { flag: 'wx', mode: 0o600 });
          assert.ok(readFileSync(staged).equals(bytes) && readFileSync(original).equals(bytes), 'NATIVE_QA_ARTIFACT_CHANGED');
        }
        const retainedRoot = process.env.MRN_GATEWAY_NATIVE_QA_EVIDENCE;
        assert.ok(typeof retainedRoot === 'string' && isAbsolute(retainedRoot)
          && resolve(retainedRoot) !== resolve(privateDirectory)
          && !resolve(retainedRoot).startsWith(resolve(privateDirectory) + '/'), 'NATIVE_QA_RETAINED_PATH_REQUIRED');
        // Only these two bounded, non-secret engine outputs leave private
        // fixture custody. Licensed profiles, requests and signer files stay.
        for (let parent = resolve(retainedRoot, '..'); ; parent = resolve(parent, '..')) {
          const info = lstatSync(parent); assert.ok(info.isDirectory() && !info.isSymbolicLink(), 'NATIVE_QA_RETAINED_PARENT');
          if (resolve(parent, '..') === parent) break;
        }
        try { mkdirSync(retainedRoot, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
        const info = lstatSync(retainedRoot);
        assert.ok(info.isDirectory() && !info.isSymbolicLink() && info.uid === process.getuid() && (info.mode & 0o077) === 0,
          'NATIVE_QA_RETAINED_CUSTODY');
        const inverse = kind === 'content' ? Boolean(request.review.rollback_operation_id) : ['rollback', 'rollback_source_review'].includes(request.kind);
        const label = `${kind === 'content' ? 'acf' : 'css'}-${inverse ? 'inverse' : 'forward'}`;
        const retained = join(retainedRoot, label); mkdirSync(retained, { mode: 0o700 });
        for (const name of ['qa.md', 'qualification.json']) {
          const bytes = readFileSync(join(run.receiptDirectory, name));
          writeFileSync(join(retained, name), bytes, { flag: 'wx', mode: 0o600 });
          assert.ok(readFileSync(join(retained, name)).equals(bytes), 'NATIVE_QA_RETAINED_CHANGED');
        }
      }
      const module = await import(pathToFileURL(join(runnerRoot, 'src', kind === 'content' ? 'content-sign.mjs' : 'sign.mjs')));
      const context = { run_id: String(ticket.runId), run_attempt: '1', repository: instance.policy.repository, ref: 'refs/heads/main', sha: source.runner.commit };
      // Only a disposable signer is opened, after actual QA and artifact checks.
      const keyPem = createPrivateKey({ key: readFileSync(join(privateDirectory, 'native-content-qa.der')), format: 'der', type: 'pkcs8' }).export({ format: 'pem', type: 'pkcs8' });
      const options = { root: runnerRoot, requestB64: run.requestB64, policy: run.selected.value, lock: runnerLock, context,
        directory: run.receiptDirectory, api: fixtureApi(context, run.selected.value, kind), keyPem, keyId };
      const envelope = await (kind === 'content' ? module.issueContent(options) : module.issue(options));
      await authorize();
      if (kind === 'content') {
        const reportSha256 = digest(readFileSync(join(run.receiptDirectory, 'qa.md')));
        const verified = instance.verifyReceipt(envelope, request, ticket.runId, reportSha256);
        assert.equal(verified.claims.qa_report_sha256, reportSha256, 'NATIVE_QA_ARTIFACT_MISMATCH');
        return { status: 'qualified', ...verified, reportSha256 };
      }
      return { status: 'qualified', ...instance.verifyReceipt(envelope, request, ticket.runId) };
    };
    return instance;
  };
  const contentQa = actualQa(new ProtectedContentQa(null, contentPolicy), 'content');
  const codeQa = actualQa(new ProtectedCodeQa(null, codePolicy), 'code');
  const backups = new Map();
  let recoveryClaims = 0;
  const wrapClient = client => {
    const original = client.callTool.bind(client);
    client.callTool = async (request, schema, options) => {
      if ([toolNames.contentExecute, toolNames.editExecute, toolNames.codeExecute].includes(request.name)) {
        const result = await original(request, schema, options);
        payload(result); // A transport/provider refusal cannot count as recovery.
        const matches = [...backups.values()].filter(value => value.operationId === request.arguments.operation_id);
        assert.equal(matches.length, 1, 'NATIVE_RECOVERY_BACKUP_BINDING');
        const retained = matches[0];
        const expected = request.name === toolNames.codeExecute ? client.codeOperation : client.contentOperation;
        assert.equal(expected?.id, retained.operationId, 'NATIVE_RECOVERY_OPERATION_SESSION');
        assert.match(expected?.digest ?? '', /^[a-f0-9]{64}$/, 'NATIVE_RECOVERY_OPERATION_DIGEST');
        const ledger = request.name === toolNames.contentExecute ? 'MRN_MainWP_Content' :
          request.name === toolNames.editExecute ? 'MRN_MainWP_Content_Management' : null;
        if (ledger) cli(guard + `$m=new ReflectionMethod('${ledger}','${request.name === toolNames.contentExecute ? 'record' : 'load'}');$m->setAccessible(true);$p=$m->invoke(null,'${request.name === toolNames.contentExecute ? '' : 'mrn_content_edit_plan_'}${retained.operationId}');`
          + `if(is_wp_error($p)||($p['review']['digest']??null)!=='${expected.digest}')throw new RuntimeException('Provider operation digest mismatch');`);
        const projection = JSON.parse(cli(guard
          + `$key='mrn_write_recovery_used_'.hash('sha256','${site.site_id}:${retained.nonce}');$v=get_option($key);`
          + `if(!is_array($v)||($v['operation_id']??null)!=='${retained.operationId}')throw new RuntimeException('Recovery claim required');`
          + `echo wp_json_encode($v['recovery']??null);`));
        nativeRecoveryProjection(projection, request.name === toolNames.contentExecute ? 'core-content-v1'
          : request.name === toolNames.editExecute ? 'content-management-v1' : 'legacy-css-v1');
        assert.equal(retained.subject, client.actor.subject);
        recoveryClaims++;
        return result;
      }
      if (![toolNames.backup, toolNames.backupStatus].includes(request.name)) return original(request, schema, options);
      await client.verifyStaff(); requireWriteScope(client.actor); assert.equal(request.arguments.site_id, site.site_id);
      if (request.name === toolNames.backup) {
        const running = configuredService.store.history({ url: origin }, 'operation').filter(op => op.status === 'running' && op.requestedBy === client.actor.subject);
        assert.equal(running.length, 1, 'NATIVE_RECOVERY_OPERATION_UNAVAILABLE');
        const p = running[0].plan.provider;
        assert.ok([origin, origin + '/'].includes(p.site_url), 'NATIVE_RECOVERY_EXACT_SITE_REQUIRED');
        // Exercise the actual authenticated, provider-selected backup start/status.
        // The provider obtains operation-bound proof through the real Web
        // producer before execution; no handwritten receipt file is consumed.
        const result = await original(request, schema, options), started = nativeBackupStart(payload(result), site.site_id, backups);
        backups.set(started.nonce, { nonce: started.nonce, operationId: p.operation_id, subject: client.actor.subject });
        stats.backups++;
        return result;
      }
      const retained = backups.get(request.arguments.nonce); assert.equal(retained?.subject, client.actor.subject);
      const result = await original(request, schema, options), status = payload(result);
      assert.equal(status.site_id, site.site_id); assert.equal(status.nonce, retained.nonce);
      return result;
    };
    return client;
  };
  const address = readFileSync(join(privateDirectory, 'tls-ip'), 'utf8'); assert.match(address, /^(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)[0-9.]+$/);
  const publicProbe = async (url, authorize, options = {}) => {
    await authorize(); const parsed = new URL(url); assert.equal(parsed.origin, origin);
    assert.ok(!parsed.search && !parsed.hash && ['/', '/native-child-fixture/', '/wp-json/'].includes(parsed.pathname));
    const result = await new Promise((done, reject) => {
      const request = https.get(parsed, { ca: readFileSync(certificate), rejectUnauthorized: true,
        lookup: (_hostname, settings, callback) => settings.all ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4), headers: { 'Accept-Encoding': 'identity' } }, response => {
        const chunks = []; let bytes = 0;
        response.on('data', chunk => { bytes += chunk.length; if (bytes > 2097152) request.destroy(new Error('Native response limit')); else chunks.push(chunk); });
        response.on('error', reject); response.on('end', () => { try { done(responseEvidence(url, response.statusCode, Buffer.concat(chunks), {}, options)); } catch (error) { reject(error); } });
      });
      request.setTimeout(20000, () => request.destroy(new Error('Native readback timeout'))); request.on('error', reject);
    });
    await authorize(); stats.publicReads++; return result;
  };
  return { site, input, target, profile, stats, publicProbe, wrapClient, recoveryClaims: () => recoveryClaims,
    registry: { version: 1, websites: [{ id: 'native-write-fixture', name: 'Owned native write fixture', environments: [{ name: 'development', url: origin,
      management: 'mainwp', backup: 'updraft', sources: ['mainwp'], coordination: { exclusiveWriter: 'mrn-operations', evidenceRef: 'owned-disposable-network', validUntil: new Date(Date.now() + 3600000).toISOString() } }] }] },
    configure(service) {
      configuredService = service;
      const setup = guard + `$fixture=json_decode(file_get_contents('/fixture-private/native-write-fixture.json'),true);`
        + `if(($fixture['site_url']??null)!=='${origin}'||($fixture['site_id']??null)!==${site.site_id})throw new RuntimeException('Fixture target');`
        + `$old=get_option('mrn_mainwp_code_policy');echo base64_encode(wp_json_encode($old));$p=MRN_MainWP_Code_Identity::policy();$p['enabled']=true;$p['setup_complete']=true;$p['independent_approval']=false;`
        + `$p['sites']=array(array('site_id'=>${site.site_id},'site_url'=>'${origin}/','roots'=>array('wp-content/themes/${runtime.stylesheet}/'),'source'=>array('mode'=>'unversioned'),'qa_runtime_url'=>'https://mrn-qa.internal:9443'));`
        + `$p['qa_keys']=array(array('id'=>'${keyId}','public_key_base64'=>'${publicKeyBase64}'));if(MRN_MainWP_Code_Evidence::policy($p)!==true)throw new RuntimeException('Fixture code policy');`
        + `$p['signature']=hash_hmac('sha256','mrn-code-policy:'.wp_json_encode($p),MRN_MainWP_Code_Identity::key('authentication'));update_option('mrn_mainwp_code_policy',$p,false);`;
      previousCodePolicy = cli(setup).trim(); assert.match(previousCodePolicy, /^[A-Za-z0-9+/]+={0,2}$/, 'NATIVE_POLICY_CUSTODY');
      service.contentWorkflow = new ContentWorkflow(service, { qa: contentQa });
      service.codeWorkflow = new CodeWorkflow(service, { source: null, qa: codeQa });
    },
    async close() {
      try { if (previousCodePolicy) cli(guard + `$p=json_decode(base64_decode('${previousCodePolicy}',true),true);update_option('mrn_mainwp_code_policy',$p,false);`); }
      finally { for (const item of preparedFiles) { assert.equal(digest(readFileSync(item.file)), item.sha, 'NATIVE_PROFILE_CHANGED'); unlinkSync(item.file); } }
    },
  };
}

export async function checkNativeWriteWorkflows({ fixture, token, call, toolResult, pass, service, network, store, report, fixtureOption }) {
  const alice = await token('111111', { scope: 'mrn:operations mrn:operations:write' });
  const bob = await token('222222', { scope: 'mrn:operations mrn:operations:write' });
  const readOnly = await token('111111');
  const tools = (bearer, name, args) => call(bearer, 'tools/call', { name, arguments: args,
    _meta: { subject: 'auth0|forged', email: 'outsider@example.invalid' } });
  const invoke = async (name, args = {}) => toolResult(await tools(alice, name, args));
  const settle = async id => { await service.jobs.get(id); return invoke('get_operation', { operationId: id }); };
  const rejected = (response, code) => {
    assert.equal(response.status, 200); assert.equal(response.body.result.isError, true);
    assert.equal(JSON.parse(response.body.result.content[0].text).error.code, code);
  };
  const aliceSites = await invoke('list_websites'), bobSites = toolResult(await tools(bob, 'list_websites', {}));
  assert.deepEqual(aliceSites.websites, bobSites.websites); assert.equal(aliceSites.websites.length, 1);
  pass('Two approved active members obtain equal native portfolio access with separate Google identities');
  const contentInput = { website: origin, environment: 'development', target: fixture.target };
  const before = await invoke('inspect_content_record', contentInput);
  const leaf = snapshot => fixture.input.acf_path.reduce((value, part) => value[part], snapshot.acf_values);
  assert.equal(leaf(before.snapshot), fixture.input.acf_original);
  const contentArgs = { ...contentInput, expectedSnapshotSha256: before.snapshot_sha256,
    acfPatch: { path: fixture.input.acf_path, value: fixture.input.acf_candidate }, reason: 'Owned actual QA scalar workflow', requestKey: 'native-acf-forward' };
  rejected(await tools(readOnly, 'prepare_content_edit', contentArgs), 'INSUFFICIENT_SCOPE');
  assert.equal(fixture.stats.qa, 0); assert.equal(fixture.stats.backups, 0);
  const prepared = await settle((await invoke('prepare_content_edit', contentArgs)).id);
  assert.equal(prepared.status, 'prepared', JSON.stringify(prepared.error));
  assert.equal(prepared.preview.before, fixture.input.acf_original); assert.equal(prepared.preview.after, fixture.input.acf_candidate);
  assert.equal((await invoke('inspect_content_record', contentInput)).snapshot_sha256, before.snapshot_sha256);
  assert.equal(fixture.stats.contentQa, 1); assert.equal(fixture.stats.backups, 0);
  pass('Native ACF preparation preserves the complete record and uses actual isolated QA plus its purpose-separated fixture receipt');
  const execute = async (op, kind) => {
    rejected(await tools(alice, 'execute_operation', { operationId: op.id }), 'APPROVAL_REQUIRED');
    rejected(await tools(bob, 'execute_operation', { operationId: op.id }), kind === 'content' ? 'CONTENT_OPERATOR' : 'CODE_OPERATOR');
    rejected(await tools(alice, 'approve_operation', { operationId: op.id, planDigest: '0'.repeat(64) }), 'PLAN_CHANGED');
    fixtureOption('111111'); assert.equal((await tools(alice, 'execute_operation', { operationId: op.id })).status, 401); fixtureOption('');
    const approved = await invoke('approve_operation', { operationId: op.id, planDigest: op.planDigest }); assert.equal(approved.status, 'approved');
    await invoke('execute_operation', { operationId: op.id }); const completed = await settle(op.id);
    assert.equal(completed.status, 'verified', JSON.stringify(completed.error));
    assert.equal(completed.requestedBy, 'google-oauth2|111111'); assert.equal(completed.approvedBy, completed.requestedBy); assert.equal(completed.executedBy, completed.requestedBy);
    assert.equal((await invoke('execute_operation', { operationId: op.id })).status, 'verified');
    return completed;
  };
  const complete = await execute(prepared, 'content');
  assert.equal(complete.result.contentSnapshotVerified, true); assert.equal(complete.result.unrelatedMetadataVerified, true);
  assert.equal(complete.result.publicHtmlContentVerified, true); assert.equal(complete.result.liveBrowserVerified, false);
  const installed = await invoke('inspect_content_record', contentInput);
  const expected = structuredClone(before.snapshot.acf_values); let cursor = expected;
  for (const part of fixture.input.acf_path.slice(0, -1)) cursor = cursor[part]; cursor[fixture.input.acf_path.at(-1)] = fixture.input.acf_candidate;
  assert.deepEqual(installed.snapshot.acf_values, expected); assert.deepEqual(installed.snapshot.core, before.snapshot.core);
  assert.equal(installed.snapshot.unrelated_meta_sha256, before.snapshot.unrelated_meta_sha256);
  const contentStatus = await invoke('get_operation', { operationId: complete.id, refreshProvider: true }); assert.equal(contentStatus.providerStatus.state, 'completed');
  pass('Confirmed ACF edit crosses real gateway/MCP/MainWP, enforces provider-owned recovery and independently verifies full data and rendered value');
  const inverse = await settle((await invoke('prepare_rollback', { operationId: complete.id, requestKey: 'native-acf-inverse' })).id);
  assert.equal(inverse.status, 'prepared', JSON.stringify(inverse.error)); assert.equal(inverse.preview.after, fixture.input.acf_original);
  const inverseDone = await execute(inverse, 'content'); assert.equal(inverseDone.result.rollbackAvailable, false);
  const restored = await invoke('inspect_content_record', contentInput);
  assert.deepEqual(restored.snapshot.acf_values, before.snapshot.acf_values); assert.deepEqual(restored.snapshot.core, before.snapshot.core);
  assert.deepEqual(restored.snapshot.acf_definitions, before.snapshot.acf_definitions); assert.equal(restored.snapshot.unrelated_meta_sha256, before.snapshot.unrelated_meta_sha256);
  assert.equal(fixture.stats.contentQa, 2);
  pass('Guarded ACF inverse uses separately qualified current-value QA and preserves unrelated/disabled field data');
  const cssInput = { website: origin, environment: 'development', path: fixture.input.css_path };
  const cssBefore = await invoke('inspect_website_code', cssInput);
  assert.equal(cssBefore.sha256, fixture.input.css_sha256); assert.equal(typeof cssBefore.content, 'string');
  const childCli = join(process.argv[2], 'wp-child-fixture-cli');
  const metadata = () => {
    let value;
    const php = `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!defined('WP_CLI')||!WP_CLI||untrailingslashit(home_url())!=='${origin}')throw new RuntimeException('Owned Child only');`
      + `$i=json_decode(file_get_contents('/fixture-private/child-info.json'),true);$p=ABSPATH.$i['css_path'];clearstatcache(true,$p);$s=lstat($p);if(is_link($p)||!is_array($s)||$s['nlink']!==1)throw new RuntimeException('Exact CSS inode');`
      + `echo wp_json_encode(array('sha256'=>hash_file('sha256',$p),'metadata'=>array('mode'=>$s['mode']&0777,'uid'=>$s['uid'],'gid'=>$s['gid'])));`;
    try { value = JSON.parse(execFileSync(childCli, ['eval', php], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] })); }
    catch { throw new Error('NATIVE_CSS_METADATA_UNAVAILABLE: private Child CLI output withheld'); }
    assert.deepEqual(value.metadata, fixture.input.css_metadata); return value;
  };
  assert.equal(metadata().sha256, cssBefore.sha256);
  const candidate = '/* Owned actual QA legacy CSS. */\n.mrn-native-acf-copy { color: rgb(36, 36, 36); }\n';
  const cssArgs = { ...cssInput, expectedSha256: cssBefore.sha256, content: candidate, reason: 'Owned actual QA legacy CSS workflow', requestKey: 'native-css-forward' };
  rejected(await tools(readOnly, 'prepare_code_edit', cssArgs), 'INSUFFICIENT_SCOPE');
  const cssPlan = await settle((await invoke('prepare_code_edit', cssArgs)).id); assert.equal(cssPlan.status, 'prepared', JSON.stringify(cssPlan.error));
  assert.equal((await invoke('inspect_website_code', cssInput)).sha256, cssBefore.sha256); assert.equal(fixture.stats.codeQa, 1);
  const cssDone = await execute(cssPlan, 'code');
  assert.equal(cssDone.result.sha256, digest(candidate)); assert.equal(cssDone.result.publicVerified, true);
  const cssInstalled = await invoke('inspect_website_code', cssInput); assert.equal(cssInstalled.content, candidate); assert.equal(metadata().sha256, digest(candidate));
  pass('Legacy CSS uses the same approval/execution lifecycle, actual QA, server-owned recovery and independent byte/inode metadata readback');
  const cssInverse = await settle((await invoke('prepare_rollback', { operationId: cssDone.id, requestKey: 'native-css-inverse' })).id);
  assert.equal(cssInverse.status, 'prepared', JSON.stringify(cssInverse.error)); await execute(cssInverse, 'code');
  const cssRestored = await invoke('inspect_website_code', cssInput); assert.equal(cssRestored.content, cssBefore.content); assert.equal(cssRestored.sha256, cssBefore.sha256);
  assert.equal(metadata().sha256, cssBefore.sha256); assert.equal(fixture.stats.codeQa, 2); assert.equal(fixture.stats.qa, 4); assert.equal(fixture.stats.backups, 4);
  pass('A separately QA-qualified approved CSS inverse restores exact bytes, mode, owner and group without overwriting unrelated state');
  const writes = network().filter(row => ['mrn-mainwp/execute-content-edit-v1', 'mrn-mainwp/execute-code-change-v1'].includes(row.ability));
  assert.equal(writes.length, 4); assert.ok(writes.every(row => row.subject === 'google-oauth2|111111' && row.status === 200));
  const audit = store.db.prepare('SELECT subject,identity FROM audit WHERE event=? AND outcome=?').all('execute', 'verified');
  assert.equal(audit.length, 4); assert.ok(audit.every(row => row.subject === 'google-oauth2|111111' && JSON.parse(row.identity).googleSubject === '111111'));
  assert.equal(fixture.recoveryClaims(), 4, 'NATIVE_FOUR_AUTHENTICATED_RECOVERY_CLAIMS_REQUIRED');
  Object.assign(report, { scope: 'owned-disposable-native-write-workflows', contentWriteVerified: true, managementWritesVerified: true, codeWriteVerified: true,
    contentRollbackVerified: true, codeRollbackVerified: true, cssMetadataVerified: true, qaEngineVerified: true, actualQaRuns: 4,
    operationRecoveryGateVerified: true, recoveryClaimsVerified: 4, protectedQaVerified: false, remoteBackupVerified: true, liveGoogleVerified: false,
    syntheticInputs: ['OAuth and Google Directory', 'GitHub provenance and ephemeral QA signer'], productionCredentials: false });
}

// Reproducible offline input checks; never asserts CI or opens a runtime.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url && process.argv[2] === '--check-write-preflight') {
  const start = { site_id: 1, site_url: origin, nonce: '012345abcdef', status: 'started' };
  nativeBackupStart(start, 1, new Map());
  for (const change of [{ site_id: 2 }, { site_url: 'https://client.example' }, { nonce: 'not-updraft' }, { status: 'complete' }]) {
    assert.throws(() => nativeBackupStart({ ...start, ...change }, 1, new Map()));
  }
  assert.throws(() => nativeBackupStart(start, 1, new Map([[start.nonce, true]])));
  const proof = { provider: 'updraftplus', evidence_sha256: 'a'.repeat(64), object_reference: 'b'.repeat(64), restore_reference: 'c'.repeat(64) };
  nativeRecoveryProjection(proof);
  const nativeProof = { ...proof, provider: 'mainwp-native' };
  for (const purpose of ['core-content-v1', 'content-management-v1']) nativeRecoveryProjection(nativeProof, purpose);
  for (const purpose of ['legacy-css-v1', 'plugin-install', 'unknown']) assert.throws(() => nativeRecoveryProjection(nativeProof, purpose));
  assert.throws(() => nativeRecoveryProjection(nativeProof));
  for (const change of [{ provider: 'fixture' }, { object_reference: 'not-a-hash' }, { restore_reference: null }, { secret: 'never-projected' }]) {
    assert.throws(() => nativeRecoveryProjection({ ...proof, ...change }));
  }
  const site = { site_id: 1, site_url: origin }, lock = { wordpress_version: '6.9.4', php_minor: '8.3' };
  const input = { schema: 1, site_id: 1, site_url: origin, post_id: 7, acf_path: ['field_owned', 'field_copy'],
    acf_selector: '.mrn-native-acf-copy', css_path: 'wp-content/themes/owned/mrn-native-code-fixture.css',
    management_profile_context: { runtime: { wordpress: '6.9.4', php_minor: '8.3', stylesheet: 'owned' } } };
  assert.equal(validateNativeWriteInputs(site, input, lock).stylesheet, 'owned');
  for (const change of [{ site_url: 'https://client.example' }, { site_id: 2 }, { acf_path: [] },
    { css_path: 'wp-content/themes/other/mrn-native-code-fixture.css' }, { css_path: 'wp-content/themes/owned/../secret.css' }]) {
    assert.throws(() => validateNativeWriteInputs(site, { ...input, ...change }, lock));
  }
  assert.throws(() => validateNativeWriteInputs(site, input, { wordpress_version: '7.1.3', php_minor: '8.2' }), /NATIVE_QA_RUNTIME_MISMATCH/);
  const capturedInput = structuredClone(input); capturedInput.management_profile_context.acf_definitions = [];
  const snapshot = { core: { post_excerpt: '' }, runtime: input.management_profile_context.runtime, acf_definitions: [], acf_values: {} };
  const read = { success: true, snapshot, snapshot_sha256: digest(snapshot) };
  const capture = { schema: 1, site_url: origin, post_id: 7, css_path: input.css_path, qa_path: 'wp-content/themes/owned/index.php',
    read, profile: { active_theme: 'owned', files: [{ path: input.css_path, content_base64: Buffer.from('owned baseline').toString('base64') }] } };
  const contentRequest = { read, preview: { acf_patches: [{ path: input.acf_path }] } };
  validateNativeProfileCapture(capture, capturedInput, contentRequest, 'content');
  validateNativeProfileCapture(capture, capturedInput, { path: input.css_path, expected_sha256: digest('owned baseline') }, 'code');
  for (const mutate of [value => { value.site_url = 'https://client.example.org'; }, value => { value.post_id = 8; },
    value => { value.read.snapshot_sha256 = '0'.repeat(64); }, value => { value.qa_path = 'wp-content/themes/other/index.php'; },
    value => { value.read.snapshot.core.post_excerpt = 'Not representable'; value.read.snapshot_sha256 = digest(value.read.snapshot); },
    value => { value.extra = true; }]) {
    const changed = structuredClone(capture); mutate(changed);
    assert.throws(() => validateNativeProfileCapture(changed, capturedInput, contentRequest, 'content'));
  }
  assert.throws(() => validateNativeProfileCapture(capture, capturedInput, { path: input.css_path, expected_sha256: '0'.repeat(64) }, 'code'), /NATIVE_PROFILE_CAPTURE_STALE/);
  assert.throws(() => nativeProfileCapturePhp(1, {})); assert.throws(() => nativeProfileCapturePhp(0, {}));
  if (process.env.GITHUB_ACTIONS !== 'true') await assert.rejects(() => nativeWriteFixture({ privateDirectory: '/not-opened',
    certificate: '/not-opened', runtimeCli: '/not-opened' }), /existing disposable CI harness/);
  process.stdout.write('PASS native write preflight: owned inputs, target/path denials and actual runtime mismatch; no runtime, signer or credentials opened.\n');
}
