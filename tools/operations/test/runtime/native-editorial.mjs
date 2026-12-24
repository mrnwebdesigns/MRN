// Owned disposable MCP composition with native MainWP recovery.
// Keyless fixture QA and real protected QA are explicitly separate modes.
// OAuth/Directory identities remain synthetic; no live client is qualified.
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, unlinkSync, lstatSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import https from 'node:https';
import { digest } from '../../src/contracts.mjs';
import { delegationCanonical } from '../../src/delegation.mjs';
import { ProtectedContentQa, contentQaPolicySchema, managementBrowserEvidence } from '../../src/content-qa.mjs';
import { ContentWorkflow } from '../../src/content-workflow.mjs';
import { responseEvidence } from '../../src/probe.mjs';
import { payload, toolNames } from '../../src/mainwp.mjs';
import { acfScalar } from '../../src/content.mjs';
import { nativeProfileCapturePhp } from './native-content.mjs';
import seopressSupervisor from './native-seopress-supervisor.cjs';
import { seopressProviderCommit, seopressFixtureTableNames, seopressNativeBackupSchemaProof, seopressPublicToggle, seopressRuntimeSources, nativeSeopressPreflightPhp, qualifySeopressPreflight, qualifySeopressWarmup, qualifySeopressOperationalChanges, createSeopressRecoveryObserver, seopressRecoveryBinding, captureSeopressEnrollment, recordSeopressForward } from './native-seopress.mjs';
import { nativeProtectedQa, nativeProtectedSigner, nativeProtectedProducer, nativeProtectedAcfEnrollment, stageNativeProtectedAcfProfile, nativeProtectedSeopressEnrollment, stageNativeProtectedSeopressProfile, nativeProtectedSeopressRuntimeRunner, nativeProtectedAcfRuntimeRunner, nativeAcfProviderCommit, nativeAcfReleaseStamp } from './native-protected-editorial.mjs';
export const nativeEditorialParityProjectionPhp = `if(($v["success"]??false)!==true){echo wp_json_encode(array("success"=>false,"stage"=>in_array($v["stage"]??null,array("input","activation","core","extensions","roots","render_options","metadata","encoding"),true)?$v["stage"]:"withheld"));return;}$c=static function($x)use(&$c){if(is_array($x)){if(array_keys($x)!==range(0,count($x)-1))ksort($x,SORT_STRING);foreach($x as&$y)$y=$c($y);}return $x;};$h=array();foreach(($v["manifest"]??array())as$k=>$x)$h[$k]=hash("sha256",wp_json_encode($c($x),JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_LINE_TERMINATORS));foreach(($v["manifest"]["render_options"]??array())as$x)$h["render_options:".$x["key"]]=hash("sha256",wp_json_encode($c($x),JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_LINE_TERMINATORS));$meta=array();foreach(($v["manifest"]["target_meta"]??array())as$x)$meta[hash("sha256",wp_json_encode($x["key"],JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_LINE_TERMINATORS))]=array("sha256"=>hash("sha256",wp_json_encode($c($x),JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_LINE_TERMINATORS)),"types"=>array_column($x["values"],"type"));echo wp_json_encode(array("success"=>$v["success"],"sha256"=>$v["sha256"]??null,"sections"=>$h,"metadata"=>(object)$meta,"runtime"=>array("extensions"=>array_column($v["manifest"]["php_extensions"],"name"),"languagePresent"=>array_values(array_filter($v["manifest"]["render_options"],static function($x){return $x["key"]==="WPLANG";}))[0]["present"])));`;
const origin = 'https://child.fixture.example.invalid';
const options = ['WPLANG', 'blog_charset', 'blogdescription', 'blogname', 'html_type', 'mainwp_child_changes_logs_enabled', 'mainwp_child_recent_custom_cpt_ids_limit', 'permalink_structure', 'show_on_front'];
const guard = `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||!defined('WP_CLI')||!WP_CLI||wp_get_environment_type()!=='local'||home_url()!=='https://wpcontrol.mrndev.io')throw new RuntimeException('Owned Dashboard only');wp_set_current_user(1);`;

/** Fixture configuration only; cannot activate a shipping service or grant consent. */
export function nativeEditorialPublication(service, previewOnly) {
  assert.equal(typeof previewOnly, 'boolean');
  assert.notEqual(service.readOnlySurface, true);
  assert.equal(service.registry?.approvedTeam, true);
  assert.equal(typeof service.verifyStaff, 'function');
  assert.ok(service.contentWorkflow && !service.codeWorkflow);
  service.editorialSurface = true;
  service.readOnlyCodeInspection = false;
  if (previewOnly) service.writesEnabled = false;
}

/** Match observed MCP receipts to the actual SQLite row and independent provider log. */
export function nativeEditorialReadReceipt({ name, response, store, requests, auditRequests, auditPortfolioRequests }) {
  assert.ok(['list_websites','read_website_details','search_website_content','read_website_content',
    'inspect_website','get_operation','website_history'].includes(name));
  assert.equal(response.status, 200);
  const result = response.body.result;
  assert.ok(result && result.isError !== true);
  const receipt = result._meta?.['mrn/auditReceipt'];
  assert.match(receipt ?? '', /^mrn-read:[1-9][0-9]*$/);
  const row = store.db.prepare('SELECT * FROM audit WHERE seq=?').get(Number(receipt.split(':')[1]));
  assert.ok(row);
  assert.equal(row.subject, 'google-oauth2|111111');
  assert.equal(row.event, 'readonly:' + name);
  assert.equal(row.outcome, 'returned');
  const identity = JSON.parse(row.identity);
  assert.equal(identity.googleSubject, '111111');
  assert.equal(identity.email, 'alice@mrnwebdesigns.com');
  assert.equal(identity.provider, 'google-oauth2');
  const ids = identity.providerReadIds ?? [];
  assert.ok(Array.isArray(ids) && ids.length <= 100);
  assert.equal(new Set(ids).size, ids.length);
  const observed = ids.map(id => {
    assert.match(id, /^[a-f0-9-]{36}$/);
    const matches = requests.filter(r => r.requestId === id && r.status === 200);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].subject, row.subject);
    assert.ok(matches[0].path.endsWith('/read-delegated-operation-v1/run'));
    return matches[0];
  });
  // Native portfolio discovery has an exact empty target set. Site reads must
  // retain the separate observer's exact-child binding; never waive that check.
  const portfolio = observed.filter(r => r.ability === 'mainwp/get-sites-basic-v1');
  const targeted = observed.filter(r => r.ability !== 'mainwp/get-sites-basic-v1');
  if (portfolio.length) {
    assert.equal(typeof auditPortfolioRequests, 'function');
    assert.equal(auditPortfolioRequests(portfolio), portfolio.length);
  }
  if (targeted.length) assert.equal(auditRequests(targeted), targeted.length);
  const data = JSON.parse(result.content[0].text);
  if (data && !Array.isArray(data) && typeof data === 'object') assert.equal(data.auditReceipt, receipt);
  return { tool: name, receipt, providerReadCount: ids.length, independentProviderAudits: observed.length };
}

/** Only this native portfolio read may prove an exactly empty audit target set. */
export function nativeEditorialPortfolioAuditPhp(requests) {
  assert.ok(Array.isArray(requests) && requests.length > 0 && requests.length <= 1000);
  const input = requests.map(x => ({ requestId: x.requestId, ability: x.ability, subject: x.subject }));
  for (const x of input) {
    assert.match(x.requestId ?? '', /^[a-f0-9-]{36}$/);
    assert.equal(x.ability, 'mainwp/get-sites-basic-v1');
    assert.equal(x.subject, 'google-oauth2|111111');
  }
  return `$rows=json_decode(base64_decode('${Buffer.from(JSON.stringify(input)).toString('base64')}',true),true);$n=0;foreach($rows as$r){$a=get_option('mrn_delegation_audit_'.$r['requestId']);if(!is_array($a)||($a['actor']['oauth_subject']??null)!==$r['subject']||($a['ability']??null)!==$r['ability']||($a['state']??null)!=='returned'||!isset($a['targets'])||$a['targets']!==array())throw new RuntimeException('Independent portfolio delegation audit mismatch');++$n;}echo wp_json_encode(array('matched'=>$n));`;
}

async function checkNativeEditorialReads({ fixture, owner, toolResult, store, network, report }) {
  const before = fixture.fingerprint(), rows = [];
  const transportCheckpoints=[];if(fixture.seopress)report.seopressReadTransportCheckpoints=transportCheckpoints;
  const read = async (name, args = {}) => {
    const response = await owner('tools/call', { name, arguments: args });
    const data = toolResult(response);
    rows.push(nativeEditorialReadReceipt({ name, response, store, requests: network(),
      auditRequests: fixture.auditRequests, auditPortfolioRequests: fixture.auditPortfolioRequests }));
    if(fixture.seopress){const journal=fixture.readSeopressOperationalJournal();
      const checkpoint={tool:name,child:journal.child.slice(fixture.seopress.operationalJournal.child.length),
        dashboard:journal.dashboard.slice(fixture.seopress.operationalJournal.dashboard.length)};
      assert.ok(Buffer.byteLength(JSON.stringify(checkpoint))<=65536,'SEOPRESS_TRANSPORT_CHECKPOINT_BUDGET');transportCheckpoints.push(checkpoint);}

    return data;
  };
  const target = { website: origin, environment: 'development' };
  await read('list_websites');
  await read('read_website_details', { ...target, section: 'plugins' });
  await read('search_website_content', { ...target, kind: 'pages', search: 'Original', maximum: 10 });
  // The accepted keyless provider exposes this complete combined contract,
  // rather than the newer optional core-only reader. No fallback is attempted.
  await read('read_website_content', { ...target, kind: 'pages',
    recordId: fixture.profiles[0].target.post_id, view: 'core_and_acf' });
  const inspection = await read('inspect_website', target);
  assert.match(inspection.id, /^[a-f0-9-]{36}$/);
  await read('get_operation', { operationId: inspection.id });
  await read('website_history', target);
  assert.equal(fixture.fingerprint(), before, 'EDITORIAL_READS_MUTATED_POST_OR_META');
  assert.equal(rows.length, 7);
  return { result: 'PASS', tools: rows, requesterAndProviderAuditsMatched: true,
    childPostAndMetadataUnchanged: true, liveGoogleVerified: false };
}

export async function nativeEditorialFixture({ privateDirectory, certificate, runtimeCli, protectedQa = null, protectedKey = null }) {
  assert.equal(process.env.GITHUB_ACTIONS, 'true'); assert.equal(process.platform, 'linux');
  assert.equal(process.env.GITHUB_REPOSITORY, 'mrnwebdesigns/MRN');
  assert.equal(process.env.GITHUB_REF, 'refs/heads/codex/enhanced-mcp-workflows');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  const hostedRunId = Number(process.env.GITHUB_RUN_ID);
  assert.ok(Number.isSafeInteger(hostedRunId) && hostedRunId > 0);
  const acf = process.env.MRN_DISPOSABLE_EDITORIAL_ACF === '1';
  const seopress = process.env.MRN_DISPOSABLE_EDITORIAL_SEOPRESS === '1';
  const renderOptions = seopress ? [...options, 'seopress_toggle'].sort() : options;
  const ssh = process.env.MRN_DISPOSABLE_CONTENT_SSH === '1';
  if (seopress) assert.ok(!acf && !ssh, 'SEOPRESS_FIXTURE_SEPARATE_TRANSPORT');
  if (seopress && process.env.MRN_EDITORIAL_PREVIEW_ONLY !== '1') assert.ok(protectedQa || protectedKey, 'SEOPRESS_PROTECTED_EXECUTION_REQUIRED');
  const seopressExpectedTables = seopressFixtureTableNames(Boolean(seopress && (protectedQa || protectedKey) && process.env.MRN_EDITORIAL_PREVIEW_ONLY !== '1'));
  if (protectedQa || protectedKey) { assert.ok(!(protectedQa&&protectedKey)); assert.equal(ssh, false); assert.equal(process.env.MRN_EDITORIAL_PREVIEW_ONLY, '0'); }
  const sshPreflight = ssh ? JSON.parse(readFileSync(join(privateDirectory,'ssh-preflight.json'))) : null;
  if(ssh){assert.equal(sshPreflight.result,'PASS');assert.equal(sshPreflight.internal_network,true);assert.equal(sshPreflight.public_listener,false);assert.equal(sshPreflight.production_credentials,false);}
  const root = resolve(process.env.MRN_GATEWAY_RUNNER_SOURCE);
  const source = JSON.parse(readFileSync(new URL('./sources.json', import.meta.url)));
  const sourceCompatibility = JSON.parse(readFileSync(new URL(protectedQa||protectedKey ? './protected-editorial-sources.json' : './editorial-sources.json', import.meta.url)));
  const compatible = seopress ? seopressRuntimeSources(sourceCompatibility, JSON.parse(readFileSync(new URL('./seopress-editorial-sources.json', import.meta.url)))) : structuredClone(sourceCompatibility);
  if(seopress&&(protectedQa||protectedKey)) compatible.runner=nativeProtectedSeopressRuntimeRunner();
  const currentAcf=acf && Boolean(protectedQa || protectedKey);
  if(currentAcf) {
    assert.equal(sourceCompatibility.provider.commit,'41b71ccf2aaed993af8f2d1e83453a9008b4d642','NATIVE_ACF_ORIGINAL_PROVIDER');
    compatible.provider.commit=nativeAcfProviderCommit;
    compatible.runner=nativeProtectedAcfRuntimeRunner();
  }
  assert.equal(compatible.runner.repository, source.runner.repository);
  assert.equal(execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), compatible.runner.commit);
  assert.equal(execFileSync('git', ['-C', root, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim(), '');
  const lock = JSON.parse(readFileSync(join(root, 'runtime/lock.json')));
  if(protectedKey) protectedQa=await nativeProtectedProducer(protectedKey,root,compatible.runner.commit,lock,{acf,seopress});
  const contracts = await import(pathToFileURL(join(root, 'src/content-contracts.mjs')));
  const site = JSON.parse(readFileSync(join(privateDirectory, 'native-site.json')));
  assert.equal(site.site_url, origin);
  const privateExec = (command, args, settings, stage = 'dashboard-cli') => {
    try { return execFileSync(command, args, settings); }
    catch (error) {
      process.stderr.write(JSON.stringify(editorialFailure(error, stage)) + '\n');
      throw new Error('EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED');
    }
  };
  const cli = (php, stage = 'dashboard-cli') => privateExec(runtimeCli, ['eval', guard + php], { encoding: 'utf8', maxBuffer: 1048576, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }, stage);
  const runtimeProvider = JSON.parse(cli(`$r=json_decode(file_get_contents(WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/release-source.json'),true);echo wp_json_encode(array('commit'=>$r['source_commit']));`));
  const currentSourceProof = seopress || currentAcf ? JSON.parse(cli(`$v=MRN_MainWP_Content_Source::verify('${seopress ? seopressProviderCommit : nativeAcfProviderCommit}');if(is_wp_error($v))throw new RuntimeException('Exact installed package source refused');echo wp_json_encode(array('result'=>'PASS','sourceCommit'=>$v['source_commit'],'runtimeFiles'=>count($v['files']),'releaseStampSha256'=>hash_file('sha256',WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/release-source.json')));`)) : null;
  if (seopress || currentAcf) { assert.equal(currentSourceProof.runtimeFiles, 73); assert.equal(currentSourceProof.result, 'PASS'); }
  if (currentAcf) assert.equal(currentSourceProof.releaseStampSha256,nativeAcfReleaseStamp,'NATIVE_ACF_RELEASE_STAMP');
  const pinned = compatible;
  assert.equal(runtimeProvider.commit, pinned.provider.commit, 'EDITORIAL_PROVIDER_SOURCE_MISMATCH');
  if (compatible.providerFixture) {
    // Validate the real published WordPress schemas before any QA or backup.
    const schemaProof = JSON.parse(cli(`$counts=array('nativeAccepted'=>0,'legacyAccepted'=>0,'unknownRejected'=>0,'missingRequiredRejected'=>0);$samples=array('mrn-mainwp/start-database-backup-v1'=>array('site_id'=>1,'site_url'=>'https://child.fixture.example.invalid','nonce'=>'0123456789ab','status'=>'started','files'=>false,'database'=>true,'sent_remote'=>false),'mrn-mainwp/get-database-backup-status-v1'=>array('site_id'=>1,'nonce'=>'0123456789ab','status'=>'running','message'=>'Native database backup is running.','receipt'=>'','receipt_ttl'=>0));foreach($samples as$name=>$sample){$ability=wp_get_ability($name);if(!$ability)throw new RuntimeException('Native backup ability missing');$schema=$ability->get_output_schema();foreach(array('mainwp-native','kinsta',null,'unapproved')as$provider){$data=$sample;if(null!==$provider)$data['provider']=$provider;$valid=true===rest_validate_value_from_schema($data,$schema,'native-backup-preflight');if('mainwp-native'===$provider)$counts['nativeAccepted']+=(int)$valid;elseif('unapproved'===$provider)$counts['unknownRejected']+=(int)!$valid;else$counts['legacyAccepted']+=(int)$valid;}unset($sample['site_id']);$counts['missingRequiredRejected']+=(int)is_wp_error(rest_validate_value_from_schema($sample,$schema,'native-backup-preflight'));}echo wp_json_encode($counts);`));
    assert.deepEqual(schemaProof, { nativeAccepted: 2, legacyAccepted: 4, unknownRejected: 2, missingRequiredRejected: 2 },
      'EDITORIAL_NATIVE_BACKUP_SCHEMA_PREFLIGHT');
  }
  const providerSource = JSON.parse(cli(`$r=json_decode(file_get_contents(WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/release-source.json'),true);$r['files']['release-source.json']=hash_file('sha256',WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/release-source.json');echo wp_json_encode($r['files']);`));
  const childCli = join(privateDirectory, 'wp-child-fixture-cli');
  assert.equal(lstatSync(childCli).mode & 0o077, 0);
  const address = readFileSync(join(privateDirectory, 'tls-ip'), 'utf8').trim();
  const publicProbe = async (url, authorize, settings = {}) => {
    await authorize(); const u = new URL(url); assert.equal(u.origin, origin); assert.ok(!u.search && !u.hash && ['/', '/native-child-fixture/', '/wp-json/'].includes(u.pathname));
    const result = await new Promise((done, reject) => {
      const req = https.get(u, { ca: readFileSync(certificate), rejectUnauthorized: true, agent: false,
        lookup: (_h, o, cb) => o.all ? cb(null, [{ address, family: 4 }]) : cb(null, address, 4) }, res => {
        let n = 0; const chunks = []; res.on('data', b => { n += b.length; if (n > 2097152) req.destroy(new Error('EDITORIAL_READ_SIZE')); else chunks.push(b); });
        res.on('end', () => done(responseEvidence(url, res.statusCode, Buffer.concat(chunks), {}, settings))); res.on('error', reject);
      }); req.on('error', reject); req.setTimeout(20000, () => req.destroy(new Error('EDITORIAL_READ_TIMEOUT')));
    }); await authorize(); return result;
  };
  const captureSource = () => JSON.parse(privateExec(childCli, ['eval', nativeProfileCapturePhp(site.site_id, providerSource, renderOptions)],
    { encoding: 'utf8', maxBuffer: 64 * 1048576, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }, 'capture-profile'));
  const operationalJournal = () => JSON.parse(cli("if(!class_exists('MRN_Seopress_Operational_Observer'))throw new RuntimeException('Observer absent');echo wp_json_encode(MRN_Seopress_Operational_Observer::snapshot());"));
  const localFrame = () => ({...JSON.parse(privateExec(childCli,['eval',"require '/tmp/mrn-seopress-preflight.php';echo wp_json_encode(mrn_seopress_fixture_snapshot());"],{encoding:'utf8',maxBuffer:1048576,timeout:60000,stdio:['ignore','pipe','pipe']},'seopress-local-snapshot')),operationalJournal:operationalJournal()});
  const coldIdentity = seopress ? (()=>{const c=captureSource();c.profile.checks.find(x=>x.path==='/native-child-fixture/').required_text=['MRN isolated QA'];c.profile.covered_paths=[c.qa_path];return {sha256:digest(Buffer.from(delegationCanonical(editorialSeedProfile(c.profile)))),files:c.profile.files.length};})() : null;
  let seopressWarmup = null;
  if(seopress){const cold=localFrame();const response=await publicProbe(origin,async()=>assert.equal(seopress,true));assert.equal(response.status,200);seopressWarmup=qualifySeopressWarmup(cold,localFrame(),seopressExpectedTables);}
  const capture = captureSource();
  if (acf) {
    assert.equal(capture.read.snapshot.runtime.acf, '6.8.7');
    const result = JSON.parse(privateExec(childCli, ['eval', `$f='/tmp/mrn-content-parity.php';if(!is_file($f)||is_link($f)||hash_file('sha256',$f)!=='${providerSource['child/content-parity.php']}')throw new RuntimeException('Exact provider adapter source required');$m=require $f;$v=$m(${capture.post_id},json_decode(base64_decode('${Buffer.from(JSON.stringify(renderOptions)).toString('base64')}',true),true));echo wp_json_encode(array('success'=>$v['success']??false,'stage'=>$v['stage']??null));`],
      { encoding:'utf8', maxBuffer:16384, timeout:60000, stdio:['ignore','pipe','pipe'] }, 'capture-profile'));
    if(result.success!==true){process.stderr.write(JSON.stringify({editorialParityPreflight:{success:false,stage:['input','activation','core','extensions','roots','render_options','metadata','encoding'].includes(result.stage)?result.stage:'withheld'}})+'\n');throw new Error('EDITORIAL_PARITY_PREFLIGHT_REFUSED');}
  }
  let seopressQualification = null, verifySeopressNoMutation = null, observeSeopressOptions = null;
  if (seopress) {
    seopressPublicToggle(capture.profile.fixtures.options.seopress_toggle);
    const baseline = JSON.parse(readFileSync(join(privateDirectory, 'seopress-baseline.json')));
    assert.deepEqual(seopressFixtureTableNames(Boolean(seopressNativeBackupSchemaProof(baseline.native_backup_schema))),seopressExpectedTables);
    const sha = digest(readFileSync(new URL('./seopress-native-preflight.php', import.meta.url)));
    const readFactory = () => JSON.parse(cli(nativeSeopressPreflightPhp({ siteId: site.site_id, postId: capture.post_id, preflightSha256: sha, renderOptions })));
    const readFrame = (initialNativeSchema = false) => {const returned=readFactory();const qualified=qualifySeopressPreflight(returned,baseline,providerSource,initialNativeSchema);const journal=operationalJournal();return {...qualified,operationalJournal:journal};};
    seopressQualification = readFrame(true);
    observeSeopressOptions=readFrame;
    process.stdout.write(JSON.stringify({seopressNativeFactoryPreflight:{result:'PASS',
      providerCommit:seopressQualification.providerCommit,exactNativeRecoveryPins:seopressQualification.exactNativeRecoveryPins,
      requestPath:seopressQualification.actualContext.requestPath,isAdmin:seopressQualification.actualContext.is_admin,doingAjax:seopressQualification.actualContext.doing_ajax,
      wpCli:seopressQualification.actualContext.wp_cli,restRequest:seopressQualification.actualContext.rest_request,
      pluginsLoaded:seopressQualification.actualContext.plugins_loaded,init:seopressQualification.actualContext.init,adminInit:seopressQualification.actualContext.admin_init,
      callbacksSha256:digest(seopressQualification.actualContext.callbacks),
      tableNames:seopressQualification.tableNames,tableFingerprints:seopressQualification.tableFingerprints,
      allTablesUnchanged:seopressQualification.allTablesUnchanged,closuresInvoked:false,protectedEditingQualified:seopressQualification.protectedEditingQualified,
      targetKeywordRows:seopressQualification.targetKeywordRows,unrelatedKeywordRows:seopressQualification.unrelatedKeywordRows,
      baselineSha256:seopressQualification.baselineSha256,providerSourceMapSha256:seopressQualification.providerSourceMapSha256}})+'\n');
    verifySeopressNoMutation = retainFrame => {
      const after = readFrame();
      retainFrame(after);
      return {...qualifySeopressOperationalChanges(seopressQualification,after,site.site_id,false,seopressExpectedTables),
        backupsStarted:stats.backups,protectedExecutionQualified:false};
    };
  }
  assert.equal(capture.site_url, origin); assert.equal(capture.read.success, true);
  assert.equal(capture.read.snapshot.runtime.wordpress, lock.wordpress_version);
  assert.equal(capture.read.snapshot.runtime.php_minor, lock.php_minor);
  capture.profile.checks.find(x => x.path === '/native-child-fixture/').required_text = ['MRN isolated QA'];
  // This composition qualifies core DB content, never legacy file mutation.
  capture.profile.covered_paths = [capture.qa_path];
  const profilePath = protectedQa ? (acf?'profiles/native-acf-child.json':seopress?'profiles/native-editorial-seopress-child.json':'profiles/native-editorial-child.json') : 'profiles/native-editorial-owned.json', profileFile = join(root, profilePath);
  const profileBytes = Buffer.from(delegationCanonical(editorialSeedProfile(capture.profile)));
  if(seopress){seopressWarmup.profileComparison={beforeSha256:coldIdentity.sha256,afterSha256:digest(profileBytes),unchanged:coldIdentity.sha256===digest(profileBytes),beforeFileCount:coldIdentity.files,afterFileCount:capture.profile.files.length,historicalUnqualifiedSha256:'12546f7577ddc340d9eb7dfbcf59659c8c0ff57d966bfb45b7da15d5b1701de1'};assert.equal(capture.profile.files.length,4234);}
  if (protectedQa && seopress) {
    await stageNativeProtectedSeopressProfile(root,process.env.MRN_DISPOSABLE_SEOPRESS_FREE_ARCHIVE,process.env.MRN_DISPOSABLE_SEOPRESS_PRO_ARCHIVE,profileBytes);
  } else if (protectedQa && acf) {
    await stageNativeProtectedAcfProfile(root,process.env.MRN_DISPOSABLE_ACF_PRO_ARCHIVE,profileBytes);
  } else if (protectedQa) {
    const stat=lstatSync(profileFile);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size<=48*1048576);
    assert.ok(readFileSync(profileFile).equals(profileBytes),'NATIVE_PROTECTED_RENDERER_DRIFT');
  } else writeFileSync(profileFile, profileBytes, { flag: 'wx', mode: 0o600 });
  const measureParity = (diagnostic = false) => JSON.parse(cli(`$s=MRN_MainWP_Operations_API::get_website(${site.site_id});$t=php_strip_whitespace(WP_PLUGIN_DIR.'/mrn-mainwp-operations-api/child/content-parity.php');$o=json_decode(base64_decode('${Buffer.from(JSON.stringify(renderOptions)).toString('base64')}',true),true);$code='$f=(static function(){'.substr($t,5).'})();$v=$f(${capture.post_id},'.var_export($o,true).');'.base64_decode('${Buffer.from(nativeEditorialParityProjectionPhp).toString('base64')}',true).'';$ref=wp_generate_uuid4();$r=MRN_MainWP_Code_Transport::fetch($s,array('action'=>'run_snippet_v2','request'=>wp_json_encode(array('protocol_version'=>2,'request_ref'=>$ref,'slug'=>'mrn_editorial_parity','type'=>'R','code'=>$code))));if(is_wp_error($r)||($r['request_ref']??null)!==$ref||($r['status']??null)!=='succeeded'||!empty($r['output_truncated'])){$d=array('status'=>is_array($r)&&in_array($r['status']??null,array('succeeded','failed'),true)?$r['status']:'other','reference_matches'=>is_array($r)&&($r['request_ref']??null)===$ref,'truncated'=>is_array($r)&&!empty($r['output_truncated']),'output_bytes'=>is_array($r)&&is_string($r['output']??null)?strlen($r['output']):0,'provider_error'=>is_wp_error($r)&&in_array($r->get_error_code(),array('mrn_code_signing_guard','mrn_mainwp_connection_missing','mrn_mainwp_child_exception','mrn_mainwp_child_response','mrn_mainwp_child_error'),true)?$r->get_error_code():null);fwrite(STDERR,wp_json_encode(array('editorialParityTransport'=>$d))."\n");throw new RuntimeException('Signed parity refused');}$v=json_decode($r['output'],true);if(($v['success']??false)!==true){if(${diagnostic ? 'true' : 'false'}){echo wp_json_encode(array('success'=>false,'stage'=>in_array($v['stage']??null,array('input','activation','core','extensions','roots','render_options','metadata','encoding'),true)?$v['stage']:'withheld'));return;}fwrite(STDERR,wp_json_encode(array('editorialParityMeasurement'=>array('stage'=>in_array($v['stage']??null,array('input','activation','core','extensions','roots','render_options','metadata','encoding'),true)?$v['stage']:'withheld')))."\n");throw new RuntimeException('Parity unavailable');}echo wp_json_encode($v);`).trim());
  let parityMeasurement = measureParity();
  if(ssh){
    const measured=JSON.parse(readFileSync(join(privateDirectory,'ssh-parity.json')));
    if(measured.sha256!==parityMeasurement.sha256)process.stderr.write(JSON.stringify({editorialSshParityDifference:{sections:editorialParityFailure(parityMeasurement.sections,measured.sections,seopress),runtime:editorialRuntimeDifference(parityMeasurement.runtime,measured.runtime)}})+'\n');
  }
  const parity = parityMeasurement.sha256;
  assert.ok(editorialParityFailure(parityMeasurement.sections, parityMeasurement.sections,seopress));
  assert.match(parity, /^[a-f0-9]{64}$/);
  const profiles = acf ? [editorialManagementProfile({ site, capture, providerSource, lock, profilePath, profileBytes, parity })] : ['post_title', 'post_content'].map(field => {
    const p = { site_id: site.site_id, site_url: origin, target: { kind: 'post', post_type: 'page', post_id: capture.post_id, field },
      stable_selector: { post_type: 'page', post_path: 'native-child-fixture' }, affected_paths: ['/native-child-fixture/'],
      runtime_profile: profilePath, runtime_profile_sha256: digest(profileBytes), qa_path: capture.qa_path,
      selector: field === 'post_title' ? '.qa-title' : '.qa-content', wordpress_version: lock.wordpress_version, php_minor: lock.php_minor,
      parity_sha256: parity, render_options: renderOptions };
    p.descriptor = { id: `native-editorial-${field}`, sha256: contracts.contentHash(contracts.profileContext(p)),
      runtime_url: 'https://mrn-qa.internal:9443', runtime_context_sha256: contracts.contentHash(contracts.runtimeContext(p)),
      ownership: 'wordpress-post', covered_fields: [field], requires_render_assertions: true };
    return p;
  });
  if(protectedQa&&acf)assert.deepEqual(profiles,(await nativeProtectedAcfEnrollment(root)).profiles,'NATIVE_PROTECTED_ENROLLMENT_MISMATCH');
  if(protectedQa&&seopress)assert.deepEqual(profiles,(await nativeProtectedSeopressEnrollment(root)).profiles,'NATIVE_PROTECTED_ENROLLMENT_MISMATCH');
  const seopressCapture = seopress && process.env.MRN_EDITORIAL_PREVIEW_ONLY === '1'
    ? captureSeopressEnrollment({ profiles, profile: JSON.parse(profileBytes), profileBytes, providerSource,
      runtimeRunner: compatible.runner, gatewayCommit: process.env.GITHUB_SHA, sourceProof: currentSourceProof }) : null;
  let keyId, publicKeyBase64;
  if(protectedQa) ({keyId, publicKeyBase64}=nativeProtectedSigner);
  else {
    const publicFile=join(privateDirectory,'native-content-qa-public.json');
    assert.equal(lstatSync(publicFile).mode&0o077,0);
    ({id:keyId,public_key_base64:publicKeyBase64}=JSON.parse(readFileSync(publicFile)));
    assert.equal(keyId,'disposable-editorial-only');
    assert.equal(Buffer.from(publicKeyBase64,'base64').length,32);
  }
  const enrollment = { enabled: true, profiles: acf ? [] : profiles, qa_keys: [{ id: keyId, public_key_base64: publicKeyBase64 }] };
  cli(`$p=json_decode(base64_decode('${Buffer.from(JSON.stringify(enrollment)).toString('base64')}',true),true);$p['signature']=hash_hmac('sha256',MRN_MainWP_Content::json($p),MRN_MainWP_Code_Identity::key('content-policy'));update_option('mrn_mainwp_content_policy',$p,false);if(count(MRN_MainWP_Content::policy()['profiles']??array())!==${acf ? 0 : 2})throw new RuntimeException('Closed fixture policy refused');`);
  if (acf) {
    const p = profiles[0];
    const management = { enabled: true, profiles: [{ site_id: site.site_id, site_url: origin, target: p.target, runtime_context_sha256: p.descriptor.runtime_context_sha256, core_fields: [], acf_fields: [p.acf_path[0]] }] };
    cli(`$p=json_decode(base64_decode('${Buffer.from(JSON.stringify(management)).toString('base64')}',true),true);$p['signature']=hash_hmac('sha256',MRN_MainWP_Content_Management::json($p),MRN_MainWP_Code_Identity::key('content-management-policy'));update_option('mrn_mainwp_content_management_policy',$p,false);`);
  }
  const qaPolicy = contentQaPolicySchema.parse({ version: 1, repository: 'mrnwebdesigns/mrn-code-qa-runner', workflowCommit: compatible.runner.commit,
    actor: 'native-fixture[bot]', keyId, publicKeyBase64, engineCommit: lock.engine_commit,
    profiles: profiles.map(p => ({ siteUrl: origin, profile: p.descriptor, targets: [{ target: p.target, selector: p.selector, ...(acf ? { acfPath: p.acf_path, providerSource: p.provider_source } : {}) }] })) });
  const stats={qa:0,backups:0,claims:0,evidence:[]},runs=new Map();
  const qa=protectedQa ? nativeProtectedQa(protectedQa,{profiles,runnerCommit:compatible.runner.commit,engineCommit:lock.engine_commit,stats,
    ownerContext:{parentRunId:hostedRunId,parentCommit:process.env.GITHUB_SHA},seopress})
    : new ProtectedContentQa(null,qaPolicy);
  const owner = { schema: 1, enabled: true, repository: 'mrnwebdesigns/mrn-code-qa-runner', repository_id: 1416143362,
    actors: ['native-fixture[bot]'], profiles };
  const privateProfiles = protectedQa&&!acf&&!seopress ? [] : [{ path: profileFile, sha256: digest(profileBytes) }];
  if (!protectedQa) {
  qa.dispatch = async (request, authorize) => {
    await authorize(); qa.qualifyRequest(request);
    if (acf) {
      assert.equal(request.kind, 'content-management');
      const measured = captureSource();
      assert.equal(digest(measured.read), digest(request.read), 'ACF_SOURCE_BASELINE_MISMATCH');
      parityMeasurement = measureParity();
      const bytes = Buffer.from(delegationCanonical(editorialSeedProfile(measured.profile)));
      assert.ok(bytes.length <= 64 * 1048576);
      const path = `profiles/native-editorial-${request.request_id}.json`, file = join(root, path);
      writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
      privateProfiles.push({ path: file, sha256: digest(bytes) });
      const fresh = editorialManagementProfile({ site, capture: measured, providerSource, lock, profilePath: path, profileBytes: bytes, parity: parityMeasurement.sha256 });
      assert.equal(digest(fresh.descriptor), digest(profiles[0].descriptor));
      Object.assign(profiles[0], fresh);
    }
    const output = join(privateDirectory, `editorial-qa-${request.request_id}`);
    const env = Object.fromEntries(['PATH', 'HOME', 'LANG', 'TMPDIR'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
    await new Promise((done, reject) => {
      let passed = false;
      const observerPath=seopress&&process.env.MRN_EDITORIAL_PREVIEW_ONLY==='1'?fileURLToPath(new URL('./native-seopress-supervisor.cjs',import.meta.url)):null;
      const worker = new Worker(`const{parentPort,workerData:d}=require('node:worker_threads');let observer=null;(async()=>{if(d.observerPath){const fs=require('node:fs'),crypto=require('node:crypto');if(crypto.createHash('sha256').update(fs.readFileSync(d.observerPath)).digest('hex')!==d.observerSha)throw Error('EDITORIAL_SUPERVISOR_OBSERVER_SOURCE');observer=require(d.observerPath).install(d.observerAuthority);}const m=await import(require('node:url').pathToFileURL(d.root+'/src/content-isolate.mjs'));const r=await m.contentQA({root:d.root,requestB64:d.request,policy:d.policy,output:d.output,fixture:true});if(r.result!=='Pass')throw Error('EDITORIAL_QA_FAILED');parentPort.postMessage({passed:true});})().catch(e=>{parentPort.postMessage({code:/^[A-Z0-9_]+$/.test(e.message)?e.message:'EDITORIAL_QA_FAILED',supervisor:e.supervisor,commandDiagnostic:observer?.diagnostic()??null,parity:e.parity,parityMeta:e.parityMeta,parityRuntime:e.parityRuntime});process.exitCode=1;}).finally(()=>observer?.restore());`,
        { eval: true, env, workerData: { root, request: Buffer.from(JSON.stringify(request)).toString('base64'), policy: owner, output,observerPath,observerSha:observerPath?digest(readFileSync(observerPath)):null,observerAuthority:observerPath?{runnerRoot:root,runnerCommit:compatible.runner.commit,providerCommit:seopressProviderCommit,mode:'preview-only',scenario:'seopress-10.3-no-external-indexing'}:null }, stdout: true, stderr: true });
      worker.stdout.resume(); worker.stderr.resume();
      worker.on('message', m => { if (m.passed) passed = true; else process.stderr.write(JSON.stringify({ editorialQaFailure: m.code, supervisor: editorialSupervisorFailure(m.supervisor), commandDiagnostic:seopressSupervisor.sanitizeDiagnostic(m.commandDiagnostic), parity: editorialParityFailure(parityMeasurement.sections, m.parity,seopress), metadata: editorialMetadataDifference(parityMeasurement.metadata, m.parityMeta, Object.keys(capture.profile.fixtures.pages.find(x=>x.slug==='native-child-fixture').meta)), runtime: editorialRuntimeDifference(parityMeasurement.runtime,m.parityRuntime) }) + '\n'); });
      worker.on('error', () => reject(new Error('EDITORIAL_QA_FAILED')));
      worker.on('exit', code => {
        if (code === 0 && passed) return done();
        for (const label of ['static-qa.md','qa.md']) {
          const file = join(output, label);
          if (existsSync(file)) {
            const stat = lstatSync(file);
            if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 1048576)
              process.stderr.write(JSON.stringify({ editorialReport: label==='qa.md'?'release':'static', editorialStaticFailures: editorialStaticFailures(readFileSync(file, 'utf8')) }) + '\n');
          }
        }
        reject(new Error('EDITORIAL_QA_FAILED'));
      });
    });
    await authorize();
    const report = readFileSync(join(output, 'qa.md')), evidence = JSON.parse(readFileSync(join(output, 'qualification.json')));
    const view = acf ? request.review : request;
    const p = profiles.find(x => digest(x.target) === digest(view.target));
    contracts.contentClaims(request, evidence, report, lock.engine_commit, p);
    const retainedRoot = resolve(process.env.MRN_GATEWAY_NATIVE_QA_EVIDENCE);
    assert.ok(!retainedRoot.startsWith(resolve(privateDirectory) + '/'));
    mkdirSync(retainedRoot, { recursive: true, mode: 0o700 });
    assert.equal(lstatSync(retainedRoot).mode & 0o077, 0);
    const label = `${acf ? 'acf-text' : view.target.field}-${view.rollback_operation_id ? 'inverse' : 'forward'}`;
    const retained = join(retainedRoot, label); mkdirSync(retained, { mode: 0o700 });
    const evidenceBytes = readFileSync(join(output, 'qualification.json'));
    assert.ok(report.length <= 1048576 && evidenceBytes.length <= 16384);
    writeFileSync(join(retained, 'qa.md'), report, { flag: 'wx', mode: 0o600 });
    writeFileSync(join(retained, 'qualification.json'), evidenceBytes, { flag: 'wx', mode: 0o600 });
    stats.evidence.push({ field: acf ? 'acf-text' : view.target.field, inverse: Boolean(view.rollback_operation_id), reportSha256: digest(report), lifecycleSha256: evidence.native_lifecycle.sha256 });
    stats.qa++;
    if (seopressCapture) recordSeopressForward(seopressCapture, request, { parentRunId: hostedRunId,
      reportSha256: digest(report), qualificationSha256: digest(evidenceBytes), lifecycleSha256: evidence.native_lifecycle.sha256 });
    const runId = hostedRunId;
    runs.set(request.request_id, { runId, output, report, evidence, evidenceSha: digest(evidenceBytes), p });
    return { runId, url: `https://github.com/mrnwebdesigns/MRN/actions/runs/${runId}` };
  };
  qa.receipt = async (ticket, request, authorize) => {
    await authorize(); const run = runs.get(request.request_id); assert.equal(run?.runId, ticket.runId);
    assert.ok(readFileSync(join(run.output, 'qa.md')).equals(run.report));
    assert.equal(digest(readFileSync(join(run.output, 'qualification.json'))), run.evidenceSha);
    const issued = Math.floor(Date.now() / 1000);
    const claims = { ...contracts.contentClaims(request, run.evidence, run.report, lock.engine_commit, run.p), issued_at: issued,
      expires_at: issued + 600, receipt_id: digest(`${run.runId}:1:${request.request_id}`).slice(0, 32) };
    // Open the ephemeral fixture signer only after actual keyless QA and evidence validation.
    const keyFile = join(privateDirectory, 'native-content-qa.der');
    assert.equal(lstatSync(keyFile).mode & 0o077, 0);
    const key = createPrivateKey({ key: readFileSync(keyFile), type: 'pkcs8', format: 'der' });
    assert.equal(createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64'), publicKeyBase64);
    const bytes = Buffer.from(delegationCanonical(claims));
    const envelope = { key_id: keyId, payload_base64: bytes.toString('base64'), signature_base64: sign(null, Buffer.concat([Buffer.from(acf ? 'mrn-content-management-qa-v1:' : 'mrn-content-qa-v1:'), bytes]), key).toString('base64') };
    return { status: 'qualified', ...qa.verifyReceipt(envelope, request, ticket.runId, digest(run.report)), ...(acf ? managementBrowserEvidence(run.report, request, run.evidence) : {}) };
  };
  }
  const seopressRecoveryBaseline = seopress && process.env.MRN_EDITORIAL_PREVIEW_ONLY !== '1'
    ? JSON.parse(readFileSync(join(privateDirectory, 'seopress-baseline.json'))) : null;
  const seopressRecovery = seopressRecoveryBaseline ? createSeopressRecoveryObserver({ site,
    baseline: seopressRecoveryBaseline, privateDirectory, runtimeCli, cli, privateExec,
    tableCount: seopressQualification.tableNames.length }) : null;
  const seopressProgress = seopressRecovery ? (operation, actor, nonce, snapshotSha256) => nativeSeopressTaskProgressWitness({
    bind: () => ({ ...seopressRecoveryBinding(site, seopressRecoveryBaseline, operation, actor), nonce, snapshot_sha256: snapshotSha256 }),
    cli, operationId: operation.id, nonce,
  }) : null;
  const seopressBeforeBackup = seopressRecovery ? () => {
    const sha = digest(readFileSync(new URL('./seopress-native-task-progress.php', import.meta.url)));
    assert.equal(cli(`$p='/tmp/mrn-seopress-native-task-progress.php';$s=lstat($p);if(!is_array($s)||!is_file($p)||is_link($p)||$s['uid']!==0||$s['nlink']!==1||($s['mode']&0777)!==0644||hash_file('sha256',$p)!=='${sha}'||!class_exists('MRN_Seopress_Native_Task_Progress',false)||(new ReflectionClass('MRN_Seopress_Native_Task_Progress'))->getFileName()!==$p||MRN_Seopress_Native_Task_Progress::install()!==true)throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED');echo 'PASS';`), 'PASS');
  } : null;
  // The temporary read-only diagnostic is retired; the approved protected case
  // must exercise its original common guarded forward/inverse workflow.
  const seopressParityDiagnostic = null;
  const observeRecovery = nativeEditorialRecoveryObserver({ site, acf, stats, cli, seopress: seopressRecovery, seopressProgress, seopressBeforeBackup, seopressQueryDiagnostic: Boolean(seopressRecovery && protectedQa) });

  return { site, profiles, acf, stats, ssh, sshPreflight, seopressParityDiagnostic, seopress: seopressQualification, seopressWarmup, seopressCapture, verifySeopressNoMutation, observeSeopressOptions, readSeopressOperationalJournal:operationalJournal, sourcePins: sourceCompatibility, protectedQa: Boolean(protectedQa), verifySshAudit: requests => {
    if(!ssh)return null;
    const ids=requests.map(x=>x.requestId);
    const rows=JSON.parse(cli(nativeEditorialSshAuditPhp(site.site_id)));
    assert.ok(rows.length>0);assert.ok(rows.every(x=>ids.includes(x.requestId)));
    if(process.env.MRN_EDITORIAL_PREVIEW_ONLY==='1')assert.ok(rows.every(x=>!['apply','recover'].includes(x.mode)));
    return {matched:rows.length,exactSite:true,individualGoogleAttribution:true,wordpressExecutionIdentityVerified:true,sourceEdits:rows.filter(x=>x.mode==='apply').length,pairedParityChecks:rows.filter(x=>x.pairedParityVerified===true).length};
  }, wrapClient: client => client, publicProbe, runtimeProvider, runtimeRunner: compatible.runner,
    rawState: () => JSON.parse(privateExec(childCli, ['eval', `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||wp_get_environment_type()!=='local'||untrailingslashit(home_url())!=='${origin}')throw new RuntimeException('Owned Child only');global $wpdb;$p=$wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->posts} WHERE ID=%d",${capture.post_id}),ARRAY_A);$m=$wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->postmeta} WHERE post_id=%d ORDER BY meta_id",${capture.post_id}),ARRAY_A);echo wp_json_encode(array('posts'=>$p,'metadata'=>$m));`], { encoding: 'utf8', maxBuffer: 1048576, stdio: ['ignore', 'pipe', 'pipe'] })),
    auditPortfolioRequests: requests => {
      const result = JSON.parse(cli(nativeEditorialPortfolioAuditPhp(requests)));
      assert.equal(result.matched, requests.length); return result.matched;
    },
    auditRequests: requests => {
      assert.ok(requests.length > 0 && requests.length <= 1000);
      const input = requests.map(x => ({ requestId: x.requestId, ability: x.ability, subject: x.subject }));
      for (const x of input) assert.match(x.requestId ?? '', /^[a-f0-9-]{36}$/);
      const result = JSON.parse(cli(`$rows=json_decode(base64_decode('${Buffer.from(JSON.stringify(input)).toString('base64')}',true),true);$n=0;foreach($rows as$r){$a=get_option('mrn_delegation_audit_'.$r['requestId']);if(!is_array($a)||($a['actor']['oauth_subject']??null)!==$r['subject']||($a['ability']??null)!==$r['ability']||($a['state']??null)!=='returned'||!isset($a['targets'][${site.site_id}]))throw new RuntimeException('Independent delegation audit mismatch');++$n;}echo wp_json_encode(array('matched'=>$n));`));
      assert.equal(result.matched, input.length); return result.matched;
    },
    fingerprint: () => privateExec(childCli, ['eval', `if(getenv('MRN_DISPOSABLE_API_FIXTURE')!=='1'||wp_get_environment_type()!=='local'||untrailingslashit(home_url())!=='${origin}')throw new RuntimeException('Owned Child only');global $wpdb;$p=$wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->posts} WHERE ID=%d",${capture.post_id}),ARRAY_A);$m=$wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->postmeta} WHERE post_id=%d ORDER BY meta_id",${capture.post_id}),ARRAY_A);echo hash('sha256',wp_json_encode(array($p,$m)));`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
    registry: { version: 1, websites: [{ id: 'native-editorial-fixture', name: 'Owned editorial fixture', environments: [{ name: 'development', url: origin, management: 'mainwp', backup: protectedQa || (!acf && !ssh) ? 'mainwp-native' : 'updraft', sources: ['mainwp'], coordination: { exclusiveWriter: 'mrn-operations', evidenceRef: 'owned-disposable-network', validUntil: new Date(Date.now() + 3600000).toISOString() } }] }] },
    configure(service) {
      service.contentWorkflow = new ContentWorkflow(service, { qa });
      if (protectedQa || (!acf && !ssh)) nativeEditorialPublication(service, process.env.MRN_EDITORIAL_PREVIEW_ONLY === '1');
      const original = service.session.bind(service);
      service.session = async (...args) => observeRecovery(await original(...args));
    },
    async close() { seopressRecovery?.close(); if(ssh){const failures=JSON.parse(cli(`global $wpdb;$keys=$wpdb->get_col("SELECT option_name FROM {$wpdb->options} WHERE LEFT(option_name,22)='mrn_content_ssh_audit_'");$out=array();foreach($keys as$key){$a=get_option($key);if(($a['state']??null)!=='returned'||isset($a['child_error_code']))$out[]=array_intersect_key($a,array_flip(array('mode','adapter','state','failure_stage','exit_code','child_error_code')));}echo wp_json_encode($out);`));if(failures.length)process.stderr.write(JSON.stringify({editorialSshFailure:failures})+'\n');} for (const file of privateProfiles) { assert.equal(digest(readFileSync(file.path)), file.sha256); unlinkSync(file.path); } } };
}


/** Exact private fixture input only; no new ability, receipt or cron executor. */
export function nativeSeopressTaskProgressPhp(input) {
  assert.deepEqual(Object.keys(input).sort(), ['digest','google_subject_sha256','nonce','oauth_subject_sha256','operation_id','sentinel_id','site_id','site_url','snapshot_sha256','target_id']);
  assert.ok(Number.isSafeInteger(input.site_id) && input.site_id > 0);
  assert.equal(input.site_url, origin);
  for (const name of ['target_id','sentinel_id']) assert.ok(Number.isSafeInteger(input[name]) && input[name] > 0);
  assert.notEqual(input.target_id, input.sentinel_id);
  assert.match(input.operation_id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.match(input.nonce, /^[a-f0-9]{12}$/);
  for (const name of ['digest','google_subject_sha256','oauth_subject_sha256','snapshot_sha256']) assert.match(input[name], /^[a-f0-9]{64}$/);
  const sha = digest(readFileSync(new URL('./seopress-native-task-progress.php', import.meta.url)));
  return `$p='/tmp/mrn-seopress-native-task-progress.php';$s=lstat($p);if(!is_array($s)||!is_file($p)||is_link($p)||$s['uid']!==0||$s['nlink']!==1||($s['mode']&0777)!==0644||hash_file('sha256',$p)!=='${sha}')throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_SOURCE_REFUSED');require_once $p;if(!class_exists('MRN_Seopress_Native_Task_Progress',false))throw new RuntimeException('SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED');echo wp_json_encode(MRN_Seopress_Native_Task_Progress::progress(json_decode(base64_decode('${Buffer.from(JSON.stringify(input)).toString('base64')}',true),true)));`;
}

// Observe only the fixed fixture driver boundary; never expose its output or
// change the original invocation, proof assertions, return value or failure.
export function nativeSeopressTaskProgressWitness({ bind, cli, operationId, nonce,
  emit = record => process.stderr.write(JSON.stringify({ seopressTaskProgressWitness: record }) + '\n') }) {
  let phase = 'binding', raw, proof, parsed = false;
  const type = value => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const predicate = (value, expected) => ({ type: type(value), matches: value === expected });
  const observe = (error, failed) => {
    try {
      const classes = ['Error','AssertionError','SyntaxError','TypeError','RangeError','ReferenceError','AggregateError'];
      const codes = ['ERR_ASSERTION','ENOENT','EACCES','ETIMEDOUT','ENOBUFS','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'];
      const exceptionCode = !failed ? null : codes.includes(error?.code) ? error.code
        : error?.message === 'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED' ? 'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED' : 'withheld';
      const frame = failed && typeof error?.stack === 'string' && error.stack.length <= 65536
        ? error.stack.split('\n').find(line => line.includes(import.meta.url + ':')) : null;
      const sourceLine = frame ? Number(/:([0-9]{1,4}):[0-9]{1,4}\)?$/.exec(frame)?.[1] ?? 0) || null : null;
      emit({ schema: 1, phase, result: failed ? 'FAIL' : 'PASS',
        stdoutBytes: typeof raw === 'string' ? Buffer.byteLength(raw, 'utf8') : null,
        stdoutSha256: typeof raw === 'string' ? digest(raw) : null,
        jsonType: parsed ? type(proof) : 'unparsed',
        predicates: {
          backupReceiptIssued: predicate(proof?.backup_receipt_issued, false),
          protectedEditQualified: predicate(proof?.protected_edit_qualified, false),
          operationSha256: predicate(proof?.operation_sha256, digest(operationId)),
          nonceSha256: predicate(proof?.nonce_sha256, digest(nonce)),
        },
        exceptionClass: !failed ? null : classes.includes(error?.name) ? error.name : 'withheld',
        exceptionCode, sourceFile: sourceLine === null ? null : 'native-editorial.mjs', sourceLine });
    } catch { /* Observability cannot replace the original result or failure. */ }
  };
  try {
    const binding = bind();
    phase = 'driver-build';
    const php = nativeSeopressTaskProgressPhp(binding);
    phase = 'driver-call';
    raw = cli(php, 'seopress-task-progress');
    phase = 'json-parse';
    proof = JSON.parse(raw); parsed = true;
    phase = 'proof-check';
    const operation = { id: operationId };
    assert.equal(proof.backup_receipt_issued, false);
    assert.equal(proof.protected_edit_qualified, false);
    assert.equal(proof.operation_sha256, digest(operation.id));
    assert.equal(proof.nonce_sha256, digest(nonce));
    observe(null, false);
  } catch (error) {
    observe(error, true);
    throw error;
  }
}

// Frozen provider32/Child failure literals only; opaque output is never copied.
export function nativeSeopressProviderResult(value, operation, site, rpcResult) {
  const type = item => item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
  const own = (item, key) => item !== null && typeof item === 'object' && Object.hasOwn(item, key);
  const states = ['prepared','approved','dispatching','completed','failed','uncertain'];
  const codes = ['', 'mrn_content_target','mrn_content_size','mrn_content_ownership','mrn_content_unsupported',
    'mrn_content_profile','mrn_content_precondition','mrn_content_uncertain','mrn_native_db_recovery','mrn_write_recovery'];
  const hash = item => typeof item === 'string' && /^[a-f0-9]{64}$/.test(item);
  const current = value?.current_sha256, before = value?.before_sha256, candidate = value?.candidate_sha256;
  // Match the pinned parser's error channel; a bare root code is not one.
  const parserError = Boolean(rpcResult?.isError || value?.error);
  const remoteCode = typeof value?.error === 'string' ? value.error : value?.error?.code;
  const errorCodeSource = own(value, 'error_code') ? 'typed-error-code'
    : parserError && typeof value?.error === 'string' ? 'transport-error-string'
      : parserError && own(value?.error, 'code') ? 'transport-error-object'
        : own(value, 'code') ? 'unrecognized' : 'none';
  const selectedCode = errorCodeSource === 'typed-error-code' ? value.error_code
    : ['transport-error-string','transport-error-object'].includes(errorCodeSource) ? remoteCode : undefined;
  return {
    schema: 1, scope: 'owned-core-provider-execution-result',
    resultType: type(value), stateType: type(value?.state),
    state: states.includes(value?.state) ? value.state : 'withheld',
    changedType: type(value?.changed),
    changed: typeof value?.changed === 'boolean' || value?.changed === null ? value.changed : 'withheld',
    rollbackType: type(value?.rollback_available),
    rollbackAvailable: typeof value?.rollback_available === 'boolean' ? value.rollback_available : 'withheld',
    errorCodeType: type(selectedCode),
    errorCode: selectedCode === null ? null : codes.includes(selectedCode) ? selectedCode : 'withheld',
    errorCodeSource,
    outerIsErrorPresent: own(rpcResult, 'isError'), outerIsErrorType: type(rpcResult?.isError),
    outerIsError: typeof rpcResult?.isError === 'boolean' ? rpcResult.isError : 'withheld',
    envelopeSuccessPresent: own(value, 'success'), envelopeSuccessType: type(value?.success),
    envelopeSuccess: typeof value?.success === 'boolean' ? value.success : 'withheld',
    envelopeErrorPresent: own(value, 'error'), envelopeErrorType: type(value?.error),
    nestedErrorCodePresent: own(value?.error, 'code'), nestedErrorCodeType: type(value?.error?.code),
    rootCodePresent: own(value, 'code'), rootCodeType: type(value?.code),
    rootCodeKnownUnionMatch: codes.includes(value?.code),
    operationIdMatches: typeof operation?.id === 'string' && value?.operation_id === operation.id,
    siteIdMatches: Number.isSafeInteger(site?.site_id) && value?.site_id === site.site_id,
    siteUrlMatches: typeof site?.site_url === 'string' && value?.site_url === site.site_url,
    beforeHashValid: hash(before), candidateHashValid: hash(candidate), currentHashValid: hash(current),
    currentMatchesBefore: hash(current) && hash(before) && current === before,
    currentMatchesCandidate: hash(current) && hash(candidate) && current === candidate,
  };
}

/** Retain bounded table hashes even when the strict interval check rejects. */
export function nativeSeopressDiagnosticTables(frame) {
  const tables = frame?.tableFingerprints;
  assert.ok(tables && typeof tables === 'object' && !Array.isArray(tables));
  assert.ok(Object.keys(tables).length >= 1 && Object.keys(tables).length <= 120);
  const out = {};
  for (const [name, value] of Object.entries(tables)) {
    assert.match(name, /^[A-Za-z0-9_]{1,128}$/);
    assert.ok(value && Object.keys(value).sort().join(',') === 'data_sha256,rows,schema_sha256');
    assert.ok(Number.isSafeInteger(value.rows) && value.rows >= 0 && value.rows <= 50000);
    assert.match(value.schema_sha256, /^[a-f0-9]{64}$/); assert.match(value.data_sha256, /^[a-f0-9]{64}$/);
    out[name] = { rows: value.rows, schema_sha256: value.schema_sha256, data_sha256: value.data_sha256 };
  }
  return out;
}

/** Existing signed read only; never replace or dispatch a provider mutation. */
export function nativeSeopressPreExecutionParity({ expected, expectedTables = seopressFixtureTableNames(), observe, measure, qualify }) {
  assert.deepEqual(expectedTables,seopressFixtureTableNames(expectedTables.includes('wp_mainwp_child_backup_task')));
  const evidence = { mode: 'READ_ONLY_PRE_EXECUTION_PARITY_DIAGNOSTIC', fullAcceptance: false,
    providerExecutionDispatched: false, phase: 'not-started', readRetryPolicy: 'existing-fetch-retry-true-not-apply-equivalence' };
  return { evidence, run() {
    evidence.phase = 'before-observation'; const before = observe();
    evidence.tablesBefore = nativeSeopressDiagnosticTables(before);
    let actual, readFailed = false;
    try {
      evidence.phase = 'signed-read-measurement'; actual = measure();
      if (actual?.success !== true) {
        assert.equal(actual?.success, false);
        assert.ok(['input','activation','core','extensions','roots','render_options','metadata','encoding','withheld'].includes(actual.stage));
        evidence.measurement = { result: 'REFUSED', stage: actual.stage };
      } else {
        assert.match(expected.sha256, /^[a-f0-9]{64}$/); assert.match(actual.sha256, /^[a-f0-9]{64}$/);
        const sections = editorialParityFailure(expected.sections, actual.sections, true);
        const metadata = editorialMetadataDifference(expected.metadata, actual.metadata);
        const runtime = editorialRuntimeDifference(expected.runtime, actual.runtime);
        assert.ok(sections && metadata && runtime);
        evidence.measurement = { result: 'MEASURED', parityMatches: expected.sha256 === actual.sha256, sections, metadata, runtime };
      }
    } catch (error) { readFailed = true; throw error; }
    finally {
      try {
        evidence.phase = 'after-observation'; const after = observe();
        evidence.tablesAfter = nativeSeopressDiagnosticTables(after);
        evidence.phase = 'strict-no-mutation-verification'; const unchanged = qualify(before, after);
        assert.equal(unchanged.result, 'PASS'); assert.equal(unchanged.protectedTablesIdentical, true);
        assert.equal(unchanged.allOldAndUnrelatedOptionsIdentical, true); assert.equal(unchanged.tableCount, expectedTables.length);
        assert.ok(Array.isArray(unchanged.authenticatedReplayRows) && unchanged.authenticatedReplayRows.length <= 10);
        evidence.noMutation = { result: 'PASS', tableCount: expectedTables.length, protectedTablesIdentical: true,
          allOldAndUnrelatedOptionsIdentical: true, authenticatedReplayRows: unchanged.authenticatedReplayRows.length,
          before: unchanged.rawTableFingerprintsBefore, after: unchanged.rawTableFingerprintsAfter };
      } catch (error) {
        evidence.noMutation = { result: 'FAIL' };
        try {
          const labels = ['SEOPRESS_PROTECTED_TABLE_MUTATION','SEOPRESS_OPTIONS_SCHEMA_CHANGED','SEOPRESS_OPTIONS_DELETED',
            'SEOPRESS_OLD_OPTIONS_CHANGED','SEOPRESS_REPLAY_FUNCTION','SEOPRESS_REPLAY_DUPLICATE','SEOPRESS_REPLAY_ID_ACCOUNTING','SEOPRESS_AUTO_INCREMENT_ACCOUNTING'];
          evidence.noMutation.failure = { code: error?.code === 'ERR_ASSERTION' ? 'ERR_ASSERTION' : 'withheld',
            label: labels.find(x => error?.message === x || error?.message?.startsWith(x + '\n')) ?? 'UNLABELED',
            sourceLine: Number(/native-seopress\.mjs:([0-9]{1,6}):/.exec(error?.stack ?? '')?.[1]) || null,
            actualCount: Number.isSafeInteger(error?.actual) && error.actual >= 0 && error.actual <= 50000 ? error.actual : null,
            expectedCount: Number.isSafeInteger(error?.expected) && error.expected >= 0 && error.expected <= 50000 ? error.expected : null };
        } catch { /* Evidence cannot replace the strict comparison or original error. */ }
        if (!readFailed) throw error;
      }
    }
    evidence.phase = 'stopped-before-provider-execution';
    throw new Error('SEOPRESS_READ_ONLY_PARITY_DIAGNOSTIC_STOP');
  } };
}

// Diagnostic attempts cannot prove execution, mutation or a successful commit.
export function nativeSeopressContentQueryWitness(events) {
  assert.ok(Array.isArray(events) && events.length > 0 && events.length <= 256);
  const sequences=new Map(),attempts=new Map(),results=new Set();
  for(const event of events) {
    assert.ok(event && typeof event==='object' && !Array.isArray(event));
    if(event.kind==='content-query-result') {
      assert.deepEqual(Object.keys(event).sort(),['analysisDisabled','elapsedLowerBoundMicros','freezeTransientRows','helperStateEligible','kind','mapShapeValid','numRowsMatch','ownSemanticSha256','ownSha256','previousQueryBound','requestRefSha256','resultVerified','rowCount','schema','schemaSha256','selection','sequence','sqlClass','sqlErrorPresent','stateSha256','targetCount','unrelatedCount','unrelatedSha256']);
      assert.equal(event.schema,1);
      const key=event.requestRefSha256+':'+event.sequence;
      assert.ok(attempts.has(key)&&!results.has(key));assert.equal(attempts.get(key),event.sqlClass);
      assert.ok(['compat-settings','compat-schema','compat-keywords'].includes(event.sqlClass));
      assert.ok(['settings','keywords','seopress_ai_conversations','seopress_seo_issues','seopress_significant_keywords','seopress_site_audit_history'].includes(event.selection));
      for(const field of ['previousQueryBound','resultVerified'])assert.equal(typeof event[field],'boolean');
      for(const field of ['sqlErrorPresent','numRowsMatch','mapShapeValid','analysisDisabled','helperStateEligible'])assert.ok(event[field]===null||typeof event[field]==='boolean');
      assert.ok(event.freezeTransientRows===null||(Number.isSafeInteger(event.freezeTransientRows)&&event.freezeTransientRows>=0&&event.freezeTransientRows<=2));
      assert.ok(event.elapsedLowerBoundMicros===null||(Number.isSafeInteger(event.elapsedLowerBoundMicros)&&event.elapsedLowerBoundMicros>=0&&event.elapsedLowerBoundMicros<=3600000000));
      for(const field of ['rowCount','targetCount','unrelatedCount'])assert.ok(event[field]===null||(Number.isSafeInteger(event[field])&&event[field]>=0&&event[field]<=50000));
      for(const field of ['stateSha256','schemaSha256','ownSha256','unrelatedSha256','ownSemanticSha256'])assert.ok(event[field]===null||typeof event[field]==='string'&&/^[a-f0-9]{64}$/.test(event[field]));
      if(event.resultVerified){assert.equal(event.previousQueryBound,true);assert.equal(event.sqlErrorPresent,false);assert.equal(event.numRowsMatch,true);assert.ok(Number.isSafeInteger(event.rowCount));}
      assert.ok(event.sqlClass==='compat-settings'?event.selection==='settings':event.sqlClass==='compat-keywords'?event.selection==='keywords':!['settings','keywords'].includes(event.selection));
      if(event.helperStateEligible===true){assert.equal(event.resultVerified,true);assert.equal(event.freezeTransientRows,0);assert.notEqual(event.stateSha256,null);}
      if(event.freezeTransientRows>0){assert.equal(event.helperStateEligible,false);assert.equal(event.stateSha256,null);}
      results.add(key);continue;
    }
    assert.deepEqual(Object.keys(event).sort(),['kind','locking','requestRefSha256','saveStack','schema','sequence','sqlClass','targetMatches']);
    assert.equal(event.schema,1); assert.equal(event.kind,'content-query-attempt');
    assert.match(event.requestRefSha256,/^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(event.sequence) && event.sequence>=1 && event.sequence<=64);
    assert.equal(event.sequence,(sequences.get(event.requestRefSha256)??0)+1);
    sequences.set(event.requestRefSha256,event.sequence);
    assert.ok(['parity-meta','compat-settings','compat-keywords','compat-schema','target-post-update','transaction-rollback','transaction-commit','observation-limit'].includes(event.sqlClass));
    for(const key of ['targetMatches','locking','saveStack'])assert.equal(typeof event[key],'boolean');
    attempts.set(event.requestRefSha256+':'+event.sequence,event.sqlClass);
  }
  return {schema:1,attemptsOnly:true,executionProof:false,events};
}

// Observe the real guarded session where ContentWorkflow.bind stores its
// operation. A transport client intentionally has no session-owned binding.
export function nativeEditorialRecoveryObserver({ site, acf, stats, cli, seopress = null, seopressProgress = null, seopressBeforeBackup = null, seopressBeforeExecute = null, seopressQueryDiagnostic = false }) {
  assert.ok(seopress === null ? seopressProgress === null && seopressBeforeBackup === null : typeof seopressProgress === 'function' && typeof seopressBeforeBackup === 'function', 'SEOPRESS_EXACT_TASK_DRIVER_REQUIRED');
  assert.ok(seopressBeforeExecute === null || (seopress && !acf && typeof seopressBeforeExecute === 'function'));
  assert.equal(typeof seopressQueryDiagnostic, 'boolean');
  assert.ok(!seopressQueryDiagnostic || (seopress && !acf), 'SEOPRESS_QUERY_DIAGNOSTIC_SCOPE');
  const backups = new Map();
  stats.recovery = { backupStarts: 0, verifiedClaims: 0, boundary: 'not-started' };
  return session => {
    const original = session.callTool.bind(session);
    session.callTool = async (request, schema, settings) => {
      const operation = session.contentOperation;
      let phase = 'operation-bind';
      const requestKind = request.name === toolNames.backup ? 'backup-start' : request.name === toolNames.backupStatus ? 'backup-status'
        : request.name === (acf ? toolNames.editExecute : toolNames.contentExecute) ? 'content-execute' : 'other';
      try {
        if ([toolNames.backup, toolNames.backupStatus, acf ? toolNames.editExecute : toolNames.contentExecute].includes(request.name)) {
          assert.match(operation?.id ?? '', /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/, 'EDITORIAL_RECOVERY_OPERATION_REQUIRED');
          assert.match(operation?.digest ?? '', /^[a-f0-9]{64}$/, 'EDITORIAL_RECOVERY_DIGEST_REQUIRED');
          session.authorize();
          if (seopress) {
            if (request.name !== toolNames.contentExecute || acf) {
              assert.equal(request.arguments.site_id, site.site_id, 'SEOPRESS_BACKUP_SITE_MISMATCH');
            } else {
              assert.equal(session.siteId, site.site_id, 'SEOPRESS_EXECUTION_RESOLVED_SITE_MISMATCH');
              assert.equal(session.target?.url, site.site_url, 'SEOPRESS_EXECUTION_TARGET_MISMATCH');
              assert.deepEqual(Object.keys(request.arguments).sort(), ['backup_receipt','confirm','operation_id','reviewed_digest']);
              assert.equal(request.arguments.operation_id, operation.id, 'SEOPRESS_EXECUTION_OPERATION_MISMATCH');
              assert.equal(request.arguments.reviewed_digest, operation.digest, 'SEOPRESS_EXECUTION_DIGEST_MISMATCH');
              assert.equal(request.arguments.confirm, true);
              const receipt = request.arguments.backup_receipt;
              assert.ok(receipt && typeof receipt === 'object' && !Array.isArray(receipt));
              assert.deepEqual(Object.keys(receipt).sort(), ['nonce','receipt','site_id']);
              assert.equal(receipt.site_id, site.site_id, 'SEOPRESS_EXECUTION_RECEIPT_SITE_MISMATCH');
              const selected = [...backups.entries()].filter(([, binding]) => binding.operation === operation.id);
              assert.equal(selected.length, 1, 'SEOPRESS_EXECUTION_UNIQUE_BACKUP_REQUIRED');
              const [nonce, binding] = selected[0];
              assert.equal(binding.siteId, site.site_id, 'SEOPRESS_EXECUTION_BACKUP_SITE_MISMATCH');
              assert.equal(binding.subject, session.actor.subject, 'SEOPRESS_EXECUTION_BACKUP_ACTOR_MISMATCH');
              assert.equal(binding.digest, operation.digest, 'SEOPRESS_EXECUTION_BACKUP_DIGEST_MISMATCH');
              assert.equal(receipt.nonce, nonce, 'SEOPRESS_EXECUTION_BACKUP_NONCE_MISMATCH');
              assert.ok(typeof binding.receipt === 'string' && binding.receipt.length > 0, 'SEOPRESS_EXECUTION_COMPLETE_BACKUP_REQUIRED');
              assert.equal(receipt.receipt, binding.receipt, 'SEOPRESS_EXECUTION_BACKUP_RECEIPT_MISMATCH');
            }
          }
        }
        if (request.name === toolNames.backupStatus) {
          const binding = backups.get(request.arguments.nonce);
          phase = 'tracked-subject';
          assert.equal(binding?.subject, session.actor.subject, 'EDITORIAL_BACKUP_ACTOR_MISMATCH');
          phase = 'tracked-operation';
          assert.equal(binding?.operation, operation.id, 'EDITORIAL_BACKUP_OPERATION_MISMATCH');
          phase = 'tracked-digest';
          assert.equal(binding?.digest, operation.digest, 'EDITORIAL_BACKUP_DIGEST_MISMATCH');
        }
        if (request.name === toolNames.backupStatus) {
          phase = 'progress';
          if (seopress) seopressProgress(operation, session.actor, request.arguments.nonce, backups.get(request.arguments.nonce).snapshotSha256);
          else cli(`do_action('mainwp_cronbackups_continue_action');`);
        }
        let snapshotSha256;
        if (request.name === toolNames.backup && seopress) {
          phase = 'backup-capture';
          seopressBeforeBackup();
          snapshotSha256 = seopress.capture(operation, session.actor).snapshotSha256;
          assert.match(snapshotSha256 ?? '', /^[a-f0-9]{64}$/, 'SEOPRESS_PRIVATE_PREIMAGE_REQUIRED');
        }
        if (request.name === toolNames.backup) stats.recovery.boundary = 'backup-dispatch';
        if (request.name === toolNames.contentExecute && seopressBeforeExecute) {
          phase = 'pre-execution-parity-diagnostic';
          seopressBeforeExecute();
        }
        phase = 'original-call';
        const result = await original(request, schema, settings);
        if (request.name === toolNames.backup) { phase = 'backup-payload'; const x = payload(result); assert.equal(x.provider, 'mainwp-native'); assert.equal(x.site_id, site.site_id); assert.ok(!backups.has(x.nonce)); backups.set(x.nonce, { subject: session.actor.subject, operation: operation.id, digest: operation.digest, ...(seopress ? { snapshotSha256, siteId: x.site_id } : {}) }); stats.backups++; stats.recovery.backupStarts++; stats.recovery.boundary = 'backup-started'; }
        if (request.name === toolNames.backupStatus) {
          phase = 'status-payload';
          const x = payload(result);
          assert.equal(backups.get(x.nonce)?.subject, session.actor.subject);
          if (seopress) {
            assert.equal(x.site_id, site.site_id, 'SEOPRESS_BACKUP_STATUS_SITE_MISMATCH');
            assert.equal(x.nonce, request.arguments.nonce, 'SEOPRESS_BACKUP_STATUS_NONCE_MISMATCH');
            if (x.status === 'complete') {
              assert.ok(typeof x.receipt === 'string' && x.receipt.length > 0 && x.receipt.length <= 2048, 'SEOPRESS_BACKUP_STATUS_RECEIPT_REQUIRED');
              backups.get(x.nonce).receipt = x.receipt;
            }
          }
        }
        if (request.name === (acf ? toolNames.editExecute : toolNames.contentExecute)) {
          phase = 'apply-payload';
          const x = payload(result);
          if (seopress && !acf && request.name === toolNames.contentExecute) {
            try {
              process.stderr.write(JSON.stringify({ seopressProviderExecuteResult: nativeSeopressProviderResult(x, operation, site, result) }) + '\n');
            } catch { /* Result observation cannot affect the original assertion. */ }
          }
          assert.equal(x.state, 'completed');
          const id = request.arguments.operation_id; assert.match(id, /^[a-f0-9-]{36}$/);
          const selected = [...backups.entries()].filter(([, b]) => b.operation === id);
          assert.equal(selected.length, 1);
          const [nonce, binding] = selected[0]; assert.match(nonce, /^[a-f0-9]{12}$/);
          const recordRead = acf ? `$p=MRN_MainWP_Content_Management::qualification_record('${id}');` : `$m=new ReflectionMethod('MRN_MainWP_Content','record');$p=$m->invoke(null,'${id}');`;
          phase = 'claim-readback';
          const audit = JSON.parse(cli(`${recordRead}if(is_wp_error($p))throw new RuntimeException('Retained plan unavailable');$claim=get_option('mrn_write_recovery_used_'.hash('sha256','${site.site_id}:${nonce}'));if(!is_array($claim)||($claim['operation_id']??null)!=='${id}')throw new RuntimeException('Native claim missing');echo wp_json_encode(array('actor'=>$p['actor']['oauth_subject']??null,'google_sub'=>$p['actor']['sub']??null,'digest'=>$p['review']['digest'],'recovery'=>$claim['recovery'],'state'=>get_option('${acf ? 'mrn_content_edit_state_' : 'mrn_content_audit_'}${id}')['state']??null));`));
          assert.equal(audit.actor, session.actor.subject); assert.equal(audit.google_sub, session.actor.googleSubject); assert.equal(audit.digest, binding.digest); assert.equal(audit.state, 'completed');
          assert.equal(audit.recovery.provider, 'mainwp-native');
          for (const name of ['evidence_sha256', 'object_reference', 'restore_reference']) assert.match(audit.recovery[name], /^[a-f0-9]{64}$/);
          if (seopress) {
            stats.recovery.seopressRestores ??= [];
            phase = 'archive-restore';
            stats.recovery.seopressRestores.push(seopress.restore(operation, nonce, session.actor));
          }
          stats.claims++;
          stats.recovery.verifiedClaims++; stats.recovery.boundary = 'claim-verified';
        }
        return result;
      } catch (error) {
        if (seopressQueryDiagnostic && requestKind === 'content-execute') {
          let witness = {schema:1,attemptsOnly:true,executionProof:false,readback:'refused'};
          try {
            const queryAttempts = JSON.parse(cli("if(!class_exists('MRN_Seopress_Operational_Observer'))throw new RuntimeException('Observer absent');echo wp_json_encode(MRN_Seopress_Operational_Observer::query_snapshot());"));
            witness = nativeSeopressContentQueryWitness(queryAttempts);
          } catch { /* Diagnostic readback cannot replace the original error. */ }
          try {
            process.stderr.write(JSON.stringify({seopressContentQueryAttempts:witness})+'\n');
          } catch { /* A diagnostic sink failure cannot replace the original error. */ }
        }
        if (seopress) {
          try {
            const receipt = request.arguments?.backup_receipt;
            const tracked = backups.get(request.arguments?.nonce ?? receipt?.nonce);
            const classes = ['Error','AssertionError','SyntaxError','TypeError','RangeError','ReferenceError','AggregateError'];
            const codes = ['ERR_ASSERTION','ENOENT','EACCES','ETIMEDOUT','ENOBUFS','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'];
            process.stderr.write(JSON.stringify({ seopressRecoveryBoundaryWitness: {
              schema: 1, requestKind, phase,
              operationPresent: operation !== null && operation !== undefined,
              operationIdValid: /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(operation?.id ?? ''),
              operationDigestValid: /^[a-f0-9]{64}$/.test(operation?.digest ?? ''),
              requestSiteMatches: (requestKind === 'content-execute' ? receipt?.site_id : request.arguments?.site_id) === site.site_id,
              sessionSiteMatches: session.siteId === site.site_id,
              sessionTargetMatches: typeof site.site_url === 'string' && session.target?.url === site.site_url,
              requestOperationMatches: typeof operation?.id === 'string' && request.arguments?.operation_id === operation.id,
              requestDigestMatches: typeof operation?.digest === 'string' && request.arguments?.reviewed_digest === operation.digest,
              backupReceiptMatches: typeof tracked?.receipt === 'string' && tracked.receipt.length > 0 && receipt?.receipt === tracked.receipt,
              trackedBindingPresent: tracked !== null && tracked !== undefined,
              trackedSubjectMatches: tracked !== null && tracked !== undefined && tracked.subject === session.actor?.subject,
              trackedOperationMatches: tracked !== null && tracked !== undefined && tracked.operation === operation?.id,
              trackedDigestMatches: tracked !== null && tracked !== undefined && tracked.digest === operation?.digest,
              exceptionClass: classes.includes(error?.name) ? error.name : 'withheld',
              exceptionCode: codes.includes(error?.code) ? error.code
                : error?.message === 'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED' ? 'EDITORIAL_PRIVATE_FIXTURE_COMMAND_FAILED' : 'withheld',
            } }) + '\n');
          } catch { /* Preserve the exact original boundary failure. */ }
        }
        throw error;
      }
    }; return session;
  };
}

// Core settings are already installed by the pinned seed. Keep them in the
// independently measured parity options; refuse any source value drift instead
// of broadening the isolated seed's general options allowlist.
export function editorialSeedProfile(input) {
  const profile = structuredClone(input);
  for (const [key, value] of Object.entries({ WPLANG: false, blog_charset: 'UTF-8', blogname: 'MRN QA',
    html_type: 'text/html', permalink_structure: '/%postname%/', show_on_front: 'posts' })) {
    assert.equal(profile.fixtures.options[key], value, `EDITORIAL_PINNED_DEFAULT_${key}`);
    delete profile.fixtures.options[key];
  }
  return profile;
}

// Retain actual static gate classifications, never source snippets or raw notes.
export function editorialStaticFailures(text) {
  const allowed = ['PHP lint', 'PHPCS', 'WordPress best practices', 'PHP compatibility', 'PHPStan',
    'Semgrep', 'Secrets scan', 'Debug artifact scan', 'qa-theme.sh', 'WordPress API surface audit', 'WordPress API runtime smoke',
    'qa-playwright-local-stack-site.sh', 'Accessibility smoke', 'qa-page-speed.sh', '**OVERALL**'];
  return text.split('\n').filter(x => x.startsWith('|')).map(x => x.split('|').slice(1).map(v => v.trim()))
    .filter(x => allowed.includes(x[0]) && x[2].startsWith('Fail')).slice(0, 10).map(x => ({ tool: x[0],
      counts: /A total of (\d+) errors and (\d+) warnings/.exec(x[4] ?? '')?.slice(1).map(Number) ?? null }));
}

export function editorialSupervisorFailure(value) {
  if (!value || Object.keys(value).sort().join(',') !== 'exitCode,processCode,reason,stage') return null;
  const stages=['docker','git','sudo','fixed-adapter',...['run','build','create','cp','rm','network','inspect','exec','other','seed','content','tls-start'].map(x=>'docker-'+x)];
  if (!stages.includes(value.stage) || !(value.exitCode===null || Number.isInteger(value.exitCode) && value.exitCode>=0 && value.exitCode<=255)
    || ![null,'ENOENT','EACCES','ETIMEDOUT','ENOBUFS'].includes(value.processCode)
    || !['disk-full','port-in-use','permission-denied','missing-input','php-fatal','build-failed','dns-failed','withheld'].includes(value.reason)) return null;
  return {stage:value.stage,exitCode:value.exitCode,processCode:value.processCode,reason:value.reason};
}

export function editorialParityFailure(expected,actual,seopress=false) {
  if(typeof seopress!=='boolean')return null;
  const selectedOptions=seopress?[...options,'seopress_toggle']:options;
  const fields=['schema','wordpress_version','php_version','php_extensions','stylesheet','template','active_plugins','mu_plugins','core_php','roots','render_options','target_meta','render_dependencies',...selectedOptions.map(key=>'render_options:'+key)].sort();
  for(const value of [expected,actual]) if(!value || Object.keys(value).sort().join(',')!==fields.join(',')
    || !Object.values(value).every(hash=>typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash))) return null;
  return {changedSections:fields.filter(key=>expected[key]!==actual[key])};
}

export function editorialRuntimeDifference(expected,actual) {
  for(const value of [expected,actual]) if(!value || Object.keys(value).sort().join(',')!=='extensions,languagePresent'
    || !Array.isArray(value.extensions) || value.extensions.length>128 || value.extensions.some(x=>typeof x!=='string'||!/^[A-Za-z0-9_ -]{1,80}$/.test(x))
    || typeof value.languagePresent!=='boolean') return null;
  return {sourceOnlyExtensions:expected.extensions.filter(x=>!actual.extensions.includes(x)),isolatedOnlyExtensions:actual.extensions.filter(x=>!expected.extensions.includes(x)),
    sourceLanguagePresent:expected.languagePresent,isolatedLanguagePresent:actual.languagePresent};
}

// Closed diagnostics: do not return command arguments, profiles, stdout or arbitrary PHP text.
export function editorialFailure(error, stage) {
  const taskProgress = stage === 'seopress-task-progress';
  if (taskProgress || stage === 'seopress-private-preimage-custody') {
    const classes = ['RuntimeException', 'Error', 'TypeError', 'ParseError', 'ValueError', 'Exception'];
    const codes = taskProgress ? ['SEOPRESS_NATIVE_TASK_PROGRESS_REFUSED', 'SEOPRESS_NATIVE_TASK_PROGRESS_SOURCE_REFUSED',
      'SEOPRESS_NATIVE_TASK_PROGRESS_BOOTSTRAP_REFUSED', 'SEOPRESS_NATIVE_TASK_PROGRESS_ALREADY_DEFINED']
      : ['SEOPRESS_PRIVATE_PREIMAGE_CUSTODY_REFUSED'];
    let knownExceptionClass = 'withheld', taskProgressCode = 'withheld';
    for (const line of String(error.stderr ?? '').slice(-32768).split(/\r?\n/)) {
      let candidate = line;
      for (const name of classes) {
        const prefixes = ['PHP Fatal error: Uncaught ' + name + ': ', 'Fatal error: Uncaught ' + name + ': ', 'Uncaught ' + name + ': ',
          ...(name === 'Error' ? [] : [name + ': ', 'Error: ' + name + ': '])];
        const prefix = prefixes.find(value => line.startsWith(value));
        if (prefix) { knownExceptionClass = name; candidate = line.slice(prefix.length); break; }
      }
      if (candidate === line && line.startsWith('Error: ')) candidate = line.slice(7);
      const code = codes.find(value => candidate === value
        || (candidate.startsWith(value + ' in ') && /(?: on line \d+|:\d+)$/.test(candidate)));
      if (code) taskProgressCode = code;
    }
    return { editorialStage: stage, exitCode: Number.isInteger(error.status) && error.status >= 0 && error.status <= 255 ? error.status : null,
      processCode: ['ETIMEDOUT', 'ENOBUFS', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'].includes(error.code) ? error.code : null,
      knownExceptionClass, ...(taskProgress ? {taskProgressCode} : {privatePreimageCode:taskProgressCode}) };
  }
  const messages = ['Owned Child only', 'Owned profile dataset required', 'Exact provider adapter source required',
    'Independent profile read failed', 'Signed parity refused', 'Parity unavailable', 'Unrepresentable fixture record', 'Unrepresentable fixture metadata',
    'Unrepresentable activation', 'Unrepresentable plugin', 'Unsafe dependency root', 'Symlink dependency',
    'Dependency bounds', 'Unsafe dependency file', 'Hardlinked dependency', 'Dependency stat changed', 'Dependency changed or exceeded bounds',
    'Independent delegation audit mismatch', 'Independent portfolio delegation audit mismatch'];
  const stderr = String(error.stderr ?? '').slice(-32768);
  const parity = stderr.split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean);
  const transport=parity.map(x=>x.editorialParityTransport).find(x=>x&&Object.keys(x).sort().join(',')==='output_bytes,provider_error,reference_matches,status,truncated'
    && ['succeeded','failed','other'].includes(x.status)&&typeof x.reference_matches==='boolean'&&typeof x.truncated==='boolean'
    && Number.isInteger(x.output_bytes)&&x.output_bytes>=0&&x.output_bytes<=1048576
    && [null,'mrn_code_signing_guard','mrn_mainwp_connection_missing','mrn_mainwp_child_exception','mrn_mainwp_child_response','mrn_mainwp_child_error'].includes(x.provider_error));
  const measurement=parity.map(x=>x.editorialParityMeasurement?.stage).find(x=>['input','activation','core','extensions','roots','render_options','metadata','encoding'].includes(x));
  return { editorialStage: ['dashboard-cli', 'capture-profile'].includes(stage) ? stage : 'private-command',
    ...(transport?{parityTransport:transport}:{}),...(measurement?{parityMeasurementStage:measurement}:{}),
    exitCode: Number.isInteger(error.status) ? error.status : null,
    processCode: ['ETIMEDOUT', 'ENOBUFS', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'].includes(error.code) ? error.code : null,
    reason: messages.find(x => stderr.includes('RuntimeException: ' + x)) ?? 'withheld',
    changedStatFields: (/Dependency stat changed: ([a-z,]+)/.exec(stderr)?.[1] ?? '').split(',').filter(x => ['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'rdev', 'size', 'atime', 'mtime', 'ctime', 'blksize', 'blocks'].includes(x)),
    undefinedFunction: /Call to undefined function ([A-Za-z0-9_\\]+)\(/.exec(stderr)?.[1] ?? null };
}

// Human reviews and real QA can outlast one synthetic access token. Mint a
// fresh ten-minute fixture token per deliberate request; never extend expiry,
// retry a rejected request, or grant Bob the owner's write consent.
export function nativeEditorialRequester(token, call, subject) {
  assert.ok(['111111', '222222'].includes(subject), 'NATIVE_EDITORIAL_REQUESTER');
  const overrides = Object.freeze(subject === '111111' ? { scope: 'mrn:operations mrn:operations:write' } : {});
  return async (method, params) => call(await token(subject, overrides), method, params);
}
export async function checkNativeEditorial({ fixture, token, call, toolResult, pass, service, store, report, network }) {
  if (fixture.seopressParityDiagnostic) {
    Object.assign(report, { scope: 'owned-native-editorial-read-only-parity-diagnostic', fullAcceptance: false,
      contentWriteVerified: false, protectedQaVerified: false, nativeRecoveryVerified: false });
    report.seopressParityDiagnostic = fixture.seopressParityDiagnostic.evidence;
  }
  if (service.editorialSurface) {
    const observed = await call(await token('111111'));
    assert.equal(observed.status, 200);
    const names = observed.body.result.tools.map(t => t.name).sort();
    assert.deepEqual(names, ['list_websites','read_website_details','search_website_content','read_website_content','inspect_website',
      'get_operation','website_history','inspect_content_record','prepare_content_edit','approve_operation','execute_operation','prepare_rollback'].sort());
    report.editorialCatalogVerified = true; report.editorialPublishedTools = names;
    pass('Exact editorial-only MCP catalog retains seven reads and five guarded existing-record tools; no code, draft, status or worker tools');
  }
  const alice = nativeEditorialRequester(token, call, '111111');
  const bob = nativeEditorialRequester(token, call, '222222');
  if (service.editorialSurface && !fixture.acf) {
    report.readReceiptAcceptance = await checkNativeEditorialReads({ fixture, owner: alice, toolResult, store, network, report });
    if (process.env.MRN_EDITORIAL_PREVIEW_ONLY === '1') assert.equal(service.writesEnabled, false);
  }
  const invoke = async (name, args, requester = alice) => toolResult(await requester('tools/call', { name, arguments: args }));
  const settle = async id => { await service.jobs.get(id); return invoke('get_operation', { operationId: id }); };
  report.runtimeProvider = fixture.runtimeProvider;
  if (fixture.acf) report.originalEditorialSourcePins = fixture.sourcePins;
  if (fixture.seopress) { report.seopressPreflight = fixture.seopress; report.seopressWarmup=fixture.seopressWarmup; report.originalEditorialSourcePins = fixture.sourcePins;
    if (fixture.seopressCapture) report.seopressEnrollmentCandidate = fixture.seopressCapture; }
  report.runtimeRunner = fixture.runtimeRunner;
  report.qaEvidence = fixture.stats.evidence;
  report.recoveryObservation = fixture.stats.recovery;
  if(fixture.ssh){report.childExecutionTransport='ssh-wp-cli';report.sshPreflight=fixture.sshPreflight;}
  if(fixture.seopress&&process.env.MRN_EDITORIAL_PREVIEW_ONLY==='1'){
    const observed=fixture.observeSeopressOptions();report.seopressSevenReadObservedFrame=observed;
    report.seopressSevenReadOperationalChanges=qualifySeopressOperationalChanges(fixture.seopress,observed,fixture.site.site_id,false,fixture.seopress.tableNames);
  }

  const previewOnly = process.env.MRN_EDITORIAL_PREVIEW_ONLY === '1';
  assert.ok(['0', '1'].includes(process.env.MRN_EDITORIAL_PREVIEW_ONLY ?? '0'));
  if (fixture.acf) return checkNativeAcfEditorial({ fixture, bob, invoke, settle, pass, store, report, network, previewOnly });
  for (const p of fixture.profiles) {
    const protectedBefore = fixture.fingerprint();
    const input = { website: origin, environment: 'development', target: p.target };
    const before = await invoke('inspect_content_record', input);
    const change = p.target.field === 'post_title' ? 'Reviewed native MCP title' : '<p>Reviewed native MCP <strong>body</strong>.</p>';
    const pending = await invoke('prepare_content_edit', { ...input, expectedSnapshotSha256: before.snapshot_sha256, newValue: change, reason: 'Owned disposable MCP editorial acceptance', requestKey: `native-editorial-${p.target.field}` });
    const prepared = await settle(pending.id); assert.equal(prepared.status, 'prepared', JSON.stringify(prepared.error));
    const denied = await bob('tools/call', { name: 'approve_operation', arguments: { operationId: prepared.id, planDigest: prepared.planDigest } });
    assert.equal(denied.body.result.isError, true);
    if (previewOnly) {
      assert.deepEqual((await invoke('inspect_content_record', input)).snapshot, before.snapshot);
      assert.equal(fixture.fingerprint(), protectedBefore, 'EDITORIAL_PREVIEW_MUTATED_POST_OR_META');
      pass(`Actual MCP ${p.target.field} preview with measured browser QA; exact target post and metadata unchanged`);
      continue;
    }
    const execute = async op => { await invoke('approve_operation', { operationId: op.id, planDigest: op.planDigest }); await invoke('execute_operation', { operationId: op.id }); const result = await settle(op.id); assert.equal(result.status, 'verified', JSON.stringify(result.error)); assert.equal(result.result.contentSnapshotVerified, true); assert.equal(result.result.publicHtmlContentVerified, true); return result; };
    const changed = await execute(prepared); const read = await invoke('inspect_content_record', input);
    assert.equal(read.snapshot[p.target.field], prepared.preview.after);
    const reverse = await invoke('prepare_rollback', { operationId: changed.id, requestKey: `native-editorial-inverse-${p.target.field}` });
    const inverse = await settle(reverse.id); assert.equal(inverse.status, 'prepared', JSON.stringify(inverse.error)); await execute(inverse);
    const restored = await invoke('inspect_content_record', input); assert.deepEqual(restored.snapshot, before.snapshot);
    pass(`Actual MCP ${p.target.field}: exact approval, ${fixture.protectedQa ? 'protected independently approved' : 'keyless'} browser QA, native backup/isolated recovery, signed execution, independent readback and approved inverse`);
  }
  const auditRequests = network().filter(x => x.requestId && x.status === 200 && /^mrn-mainwp\/(?:inspect|prepare|approve|execute|get)-content-/.test(x.ability ?? ''));
  const matched = fixture.auditRequests(auditRequests);
  report.independentProviderAuditRequests = matched;
  if(fixture.ssh)report.independentSshAudit=fixture.verifySshAudit(auditRequests);
  if (previewOnly) {
    assert.equal(fixture.stats.qa, 2); assert.equal(fixture.stats.backups, 0); assert.equal(fixture.stats.claims, 0);
    if (fixture.seopress) report.seopressNoMutation = fixture.verifySeopressNoMutation(after => { report.seopressFinalObservedFrame = after; });
    if (fixture.seopressCapture) {
      assert.equal(fixture.seopressCapture.forwardVectors.length, 2); assert.equal(fixture.seopressCapture.inverseExpectations.length, 2);
      assert.equal(fixture.seopressCapture.actualQaReferences.length, 2);
    }
    Object.assign(report, { scope: 'owned-native-editorial-preview', actualQaRuns: 2, contentWriteVerified: false, protectedQaVerified: false, childPostAndMetadataUnchanged: true });
    return;
  }
  assert.equal(fixture.stats.qa, 4); assert.equal(fixture.stats.backups, 4); assert.equal(fixture.stats.claims, 4);
  const audit = store.db.prepare('SELECT subject,identity FROM audit WHERE event=? AND outcome=?').all('content:prepare', 'prepared');
  assert.equal(audit.length, 4); assert.ok(audit.every(x => x.subject === 'google-oauth2|111111' && JSON.parse(x.identity).googleSubject === '111111'));
  Object.assign(report, { scope: 'owned-native-editorial', contentWriteVerified: true, contentRollbackVerified: true, actualQaRuns: 4, nativeRecoveryVerified: true,
    protectedQaVerified: fixture.protectedQa, liveGoogleVerified: false, syntheticInputs: fixture.protectedQa ? ['OAuth/Directory identities'] : ['OAuth/Directory identities', 'ephemeral fixture signer only'], productionCredentials: false });
  if(fixture.protectedQa){assert.equal(new Set(fixture.stats.evidence.map(x=>x.runId)).size,4);assert.equal(new Set(fixture.stats.evidence.map(x=>x.approvalRunId)).size,4);}
}

// Same existing management adapter; exact licensed scalar leaf, no core alias.
export function editorialManagementProfile({ site, capture, providerSource, lock, profilePath, profileBytes, parity }) {
  assert.equal(site.site_url, origin); assert.equal(capture.read.snapshot.runtime.acf, '6.8.7');
  const names = ['child/content-acf.php','child/content-fields.php','child/content-records.php','includes/class-mrn-mainwp-content-management.php','includes/class-mrn-mainwp-content-source.php','release-source.json'];
  if (Object.hasOwn(providerSource, 'child/content-write-records.php')) names.push('child/content-write-records.php');
  const source = Object.fromEntries(names.map(name => { assert.match(providerSource[name] ?? '', /^[a-f0-9]{64}$/); return [name, providerSource[name]]; }));
  const context = { adapter: 'content-management-v1', runtime: capture.read.snapshot.runtime, acf_definitions: capture.read.snapshot.acf_definitions, source };
  const path = ['field_mrn_native_rows',0,'field_mrn_native_group','field_mrn_native_copy'];
  assert.equal(typeof acfScalar(capture.read.snapshot,path),'string');
  const sha256 = digest(context);
  return { site_id: site.site_id, site_url: origin, target: { kind: 'wordpress-content', post_type: 'page', post_id: capture.post_id },
    descriptor: { sha256, runtime_context_sha256: sha256, runtime_url: 'https://mrn-qa.internal:9443' },
    stable_selector: { post_type: 'page', post_path: 'native-child-fixture' }, affected_paths: ['/native-child-fixture/'],
    runtime_profile: profilePath, runtime_profile_sha256: digest(profileBytes), qa_path: capture.qa_path, selector: '.mrn-native-acf-copy',
    wordpress_version: lock.wordpress_version, php_minor: lock.php_minor, parity_sha256: parity, render_options: options,
    adapter: 'content-management-v1', acf_path: path, provider_source: source };
}

async function checkNativeAcfEditorial({ fixture, bob, invoke, settle, pass, store, report, network, previewOnly }) {
  assert.equal(fixture.profiles.length,1);
  const p=fixture.profiles[0], input={ website:origin, environment:'development', target:p.target };
  const fingerprint=fixture.fingerprint(), before=await invoke('inspect_content_record',input);
  const rawBefore=fixture.rawState();
  assert.equal(before.snapshot.runtime.acf,'6.8.7');
  const original=acfScalar(before.snapshot,p.acf_path);
  assert.equal(original,'Original native ACF copy é雪');
  assert.equal(before.snapshot.acf_values.field_mrn_native_rows[1].acf_fc_layout_disabled,true);
  assert.equal(before.snapshot.acf_values.field_mrn_native_rows[1].acf_fc_layout_custom_label,'Hidden native row');
  const prepare=await invoke('prepare_content_edit',{ ...input, expectedSnapshotSha256:before.snapshot_sha256,
    acfPatch:{path:p.acf_path,value:'Reviewed native ACF copy é雪'},reason:'Owned licensed Flexible Content text edit',requestKey:'native-editorial-acf-text' });
  const prepared=await settle(prepare.id);assert.equal(prepared.status,'prepared',JSON.stringify(prepared.error));
  const denied=await bob('tools/call',{name:'approve_operation',arguments:{operationId:prepared.id,planDigest:prepared.planDigest}});
  assert.equal(denied.body.result.isError,true);
  if(previewOnly){
    assert.deepEqual((await invoke('inspect_content_record',input)).snapshot,before.snapshot);
    assert.equal(fixture.fingerprint(),fingerprint,'ACF_PREVIEW_MUTATED_POST_OR_META');
  }else{
    const execute=async op=>{await invoke('approve_operation',{operationId:op.id,planDigest:op.planDigest});await invoke('execute_operation',{operationId:op.id});
      const result=await settle(op.id);assert.equal(result.status,'verified',JSON.stringify(result.error));
      assert.equal(result.result.contentSnapshotVerified,true);assert.equal(result.result.publicHtmlContentVerified,true);return result;};
    await execute(prepared);const changed=await invoke('inspect_content_record',input);
    assert.equal(acfScalar(changed.snapshot,p.acf_path),'Reviewed native ACF copy é雪');
    const expected=structuredClone(before.snapshot.acf_values);expected.field_mrn_native_rows[0].field_mrn_native_group.field_mrn_native_copy='Reviewed native ACF copy é雪';
    assert.deepEqual(changed.snapshot.acf_values,expected);assert.deepEqual(changed.snapshot.core,before.snapshot.core);assert.deepEqual(changed.snapshot.acf_definitions,before.snapshot.acf_definitions);
    const expectedRaw=structuredClone(rawBefore), leaves=expectedRaw.metadata.filter(x=>x.meta_key==='native_rows_0_native_group_copy');
    assert.equal(leaves.length,1);assert.equal(leaves[0].meta_value,original);leaves[0].meta_value='Reviewed native ACF copy é雪';
    assert.deepEqual(fixture.rawState(),expectedRaw,'ACF_UNAPPROVED_RAW_POST_META_DELTA');
    const inverse=await invoke('prepare_rollback',{operationId:prepared.id,requestKey:'native-editorial-acf-text-inverse'});
    const ready=await settle(inverse.id);assert.equal(ready.status,'prepared',JSON.stringify(ready.error));await execute(ready);
    assert.deepEqual((await invoke('inspect_content_record',input)).snapshot,before.snapshot);assert.equal(fixture.fingerprint(),fingerprint,'ACF_INVERSE_RAW_POST_META_MISMATCH');
  }
  const requests=network().filter(x=>x.requestId&&x.status===200&&/^mrn-mainwp\/(?:read|preview|approve|execute|prepare|get)-content-/.test(x.ability??''));
  report.independentProviderAuditRequests=fixture.auditRequests(requests);
  if(fixture.ssh)report.independentSshAudit=fixture.verifySshAudit(requests);
  assert.equal(fixture.stats.qa,previewOnly?1:2);assert.equal(fixture.stats.backups,previewOnly?0:2);assert.equal(fixture.stats.claims,previewOnly?0:2);
  const audit=store.db.prepare('SELECT subject,identity FROM audit WHERE event=? AND outcome=?').all('content:prepare','prepared');
  assert.equal(audit.length,previewOnly?1:2);assert.ok(audit.every(x=>x.subject==='google-oauth2|111111'&&JSON.parse(x.identity).googleSubject==='111111'));
  Object.assign(report,{scope:previewOnly?'owned-native-acf-preview':'owned-native-acf-edit',actualQaRuns:fixture.stats.qa,contentWriteVerified:!previewOnly,
    contentRollbackVerified:!previewOnly,nativeRecoveryVerified:!previewOnly,protectedQaVerified:fixture.protectedQa,liveGoogleVerified:false,
    syntheticInputs:fixture.protectedQa?['OAuth/Directory identities']:['OAuth/Directory identities','ephemeral fixture signer only'],productionCredentials:false,acfVersion:'6.8.7',completeAcfStateVerified:true});
  if(fixture.protectedQa){assert.equal(new Set(fixture.stats.evidence.map(x=>x.runId)).size,2);assert.equal(new Set(fixture.stats.evidence.map(x=>x.approvalRunId)).size,2);}
  pass(previewOnly?'Actual MCP licensed Flexible Content preview with real isolated QA; exact post/meta unchanged':'Actual MCP licensed Flexible Content text forward/inverse with native operation-bound DB recovery and complete raw restoration');
}


export function editorialMetadataDifference(expected,actual,names=[]) {
  const types=['array','object','null','boolean','integer','string'];
  for(const map of [expected,actual]) if(!map||Array.isArray(map)||Object.keys(map).length>512||!Object.entries(map).every(([key,value])=>
    /^[a-f0-9]{64}$/.test(key)&&value&&Object.keys(value).sort().join(',')==='sha256,types'&&/^[a-f0-9]{64}$/.test(value.sha256)
    &&Array.isArray(value.types)&&value.types.length>0&&value.types.length<=100&&value.types.every(type=>types.includes(type))))return null;
  const known=new Map([...names,'_edit_lock','_edit_last','_wp_page_template','_acf_changed'].filter(name=>typeof name==='string'&&/^_?[A-Za-z0-9_]{1,128}$/.test(name)&&!/secret|password|credential|token|license/i.test(name)).map(name=>[digest(delegationCanonical(name)),name]));
  const keys=[...new Set([...Object.keys(expected),...Object.keys(actual)])].sort().filter(key=>digest(expected[key]??null)!==digest(actual[key]??null));
  return {changedCount:keys.length,changed:keys.slice(0,20).map(key=>({key:known.get(key)??key,sourcePresent:Object.hasOwn(expected,key),isolatedPresent:Object.hasOwn(actual,key),sourceTypes:expected[key]?.types??[],isolatedTypes:actual[key]?.types??[]}))};
}


export function nativeEditorialSshAuditPhp(siteId) {
  assert.ok(Number.isSafeInteger(siteId)&&siteId>0);
  return `global $wpdb;$wpuser=MRN_MAINWP_CONTENT_SSH_SITES[${siteId}]['wordpress_user_id']??null;if(!is_int($wpuser)||$wpuser<1)throw new RuntimeException('SSH execution identity missing');$keys=$wpdb->get_col("SELECT option_name FROM {$wpdb->options} WHERE LEFT(option_name,22)='mrn_content_ssh_audit_'");$out=array();foreach($keys as$key){$a=get_option($key);$original=get_option('mrn_delegation_audit_'.$a['request_id']);if(!is_array($original)||($original['actor']['google_sub']??null)!=='111111'||($original['actor']['oauth_subject']??null)!=='google-oauth2|111111'||($original['state']??null)!=='returned'||($a['actor_sha256']??null)!==hash('sha256',MRN_MainWP_Content::json($original['actor']))||($a['wordpress_user_id']??null)!==$wpuser||$a['site_id']!==${siteId}||$a['site_url']!=='https://child.fixture.example.invalid'||($a['state']??null)!=='returned')throw new RuntimeException('SSH audit correlation refused');$row=array('requestId'=>$a['request_id'],'mode'=>$a['mode'],'slice'=>$a['slice']);if(($a['adapter']??null)==='core'&&in_array($a['mode'],array('normalize','apply'),true)){$profiles=array_values(array_filter(MRN_MAINWP_CONTENT_SSH_SITES[${siteId}]['core_profiles']??array(),static function($p)use($a){return$p['post_id']===($a['post_id']??null);}));if(count($profiles)!==1||($a['frontend_verified_before']??null)!==true||($a['frontend_verified_after']??null)!==true||($a['frontend_parity_sha256']??null)!==$profiles[0]['frontend_sha256']||($a['execution_parity_sha256']??null)!==$profiles[0]['execution_sha256'])throw new RuntimeException('SSH paired parity audit refused');$row['pairedParityVerified']=true;}$out[]=$row;}echo wp_json_encode($out);`;
}

// Fixture-only closed failure evidence; never print arbitrary upstream prose.
export function nativeEditorialProviderFailure(result) {
  if(result?.isError!==true||!Array.isArray(result.content)||result.content.length>20)return null;
  const allowed=new Set(['mrn_content_ssh_policy','mrn_content_ssh_scope','mrn_content_ssh_audit','mrn_content_uncertain','mrn_content_profile','mrn_content_source','mrn_content_permission','mrn_delegation_required','mrn_native_db_recovery','mrn_backup_provider_conflict','internal_server_error']);
  for(const item of result.content){
    if(!item||item.type!=='text'||typeof item.text!=='string'||Buffer.byteLength(item.text)>16384)continue;
    let error;try{error=JSON.parse(item.text).error;}catch{continue;}
    const code=error?.data?.upstream_code??/^(?:MainWP failed: )?Ability execution failed: ([a-z_]+)(?: - | \(HTTP [45][0-9]{2}\)\.)/.exec(error?.message??'')?.[1];
    if(allowed.has(code))return {providerCode:code};
  }
  return null;
}

export function editorialTransportRevision(original,candidate,observed) {
  assert.equal(original.repository,'mrnwebdesigns/mainwp-mcp');
  assert.deepEqual(Object.keys(candidate).sort(),['baselineCommit','commit','packageLockSha256','repository']);
  assert.equal(candidate.repository,original.repository);
  assert.equal(candidate.baselineCommit,original.commit);
  assert.match(candidate.commit,/^[a-f0-9]{40}$/);
  assert.match(candidate.packageLockSha256,/^[a-f0-9]{64}$/);
  assert.notEqual(candidate.commit,candidate.baselineCommit);
  assert.equal(observed.commit,candidate.commit);
  assert.equal(observed.parent,candidate.baselineCommit);
  assert.equal(observed.packageLockSha256,candidate.packageLockSha256);
  assert.deepEqual(observed.changedFiles,['package-lock.json']);
  return candidate;
}
