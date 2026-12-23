// Local integration only. Ephemeral identity, synthetic Directory/WordPress
// and external MCP confirmation. Real Gateway ledger, provider callbacks,
// Ed25519 delegation, original controls, and private MariaDB transactions.
// node test/runtime/check-original-acf-binding-sql.mjs /.../tests/disposable-original-authorization-sql.py /.../downloads /.../mrn-mainwp-operations-api
// Insert --queue-bridge or --capture-bridge before the independently rebuilt
// package argument and append the expected full provider source commit.
// Only --capture-bridge accepts a final, optional absolute path to the pinned local Runner.
import assert from 'node:assert/strict';
import console from 'node:console';
import { execFileSync, spawn } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { once } from 'node:events';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createAuthenticator } from '../../src/auth.mjs';
import { validateManagementRead } from '../../src/content-management-contract.mjs';
import { originalAcfProfile } from '../../src/content-qa.mjs';
import { ContentWorkflow } from '../../src/content-workflow.mjs';
import { DelegatedMainwpClient, delegationTools } from '../../src/delegated-mainwp.mjs';
import { IdentitySigner, delegationCanonical, delegationDigest } from '../../src/delegation.mjs';
import { digest, Registry } from '../../src/contracts.mjs';
import { existingWorkerContractSha256 } from '../../src/existing-management-worker-contract.mjs';
import { existingManagementHashes, existingManagementProtocol, existingManagementWires } from '../../src/management-existing-contracts.mjs';
import { createMcp } from '../../src/mcp.mjs';
import { Operations } from '../../src/service.mjs';
import { createOriginalAuthorizationTransport, originalReadinessObservation } from '../../src/original-authorization-transport.mjs';
import { createExistingManagementAccessRuntime } from '../../src/content-access-runtime.mjs';
import { createExistingManagementMeasurementsRuntime, existingManagementMeasurementsTool } from '../../src/existing-management-measurements.mjs';
import { existingManagementAccessReadbackTool } from '../../src/existing-management-access.mjs';
import { createExistingManagementCaptureRuntime, existingManagementCaptureTools, validateExistingManagementCapture, validateExistingManagementCaptureContext } from '../../src/existing-management-capture.mjs';
import { OriginalManagementAuthorizationLedger, originalQualificationAbility } from '../../src/original-management-authorization.mjs';
import { Store } from '../../src/store.mjs';
import { accessRegistry } from '../fixtures/access-registry.mjs';

const owner = { sub: '123456', email: 'fixture@mrnwebdesigns.com', oauth_subject: 'google-oauth2|123456' };
const connectionId = 'con_synthetic', keyId = 'identity-fixture';
const site = { id: 1, url: 'https://owner.example.test' };
const target = { kind: 'wordpress-content', post_type: 'page', post_id: 101 };
const acfPath = ['field_rows', 0, 'field_copy'];
const readiness = 'mrn_mainwp__get_content_edit_binding_readiness_v2';
const bind = 'mrn_mainwp__bind_content_edit_authorization_v2', readback = 'mrn_mainwp__read_content_edit_authorization_v2';
const getSite = 'mainwp/get-site-v1';
const baseline = 'mrn-mainwp/read-content-record-v1', migration = 'mrn-mainwp/get-content-edit-migration-v1';
const previewAbility = 'mrn-mainwp/preview-content-edit-v1';
const response = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
let stage = 'inputs';

async function authenticate(verifyStaff) {
  const issuer = 'https://identity.example.test/', audience = 'https://operations.mrnwebdesigns.com/mcp';
  const oauth = await generateKeyPair('ES256');
  const auth = createAuthenticator({ issuer, audience, verifiedEmailClaims: true, googleWorkspace: { connectionId } },
    createLocalJWKSet({ keys: [{ ...await exportJWK(oauth.publicKey), alg: 'ES256', kid: 'fixture' }] }), verifyStaff);
  const token = await new SignJWT({ scope: 'mrn:operations mrn:operations:write',
    [audience + '/email']: owner.email, [audience + '/email_verified']: true,
    [audience + '/google_sub']: owner.sub, [audience + '/identity_provider']: 'google-oauth2',
    [audience + '/google_connection']: connectionId })
    .setProtectedHeader({ kid: 'fixture', alg: 'ES256' }).setIssuer(issuer).setAudience(audience)
    .setSubject(owner.oauth_subject).setIssuedAt().setExpirationTime('10m').setJti(randomUUID()).sign(oauth.privateKey);
  return auth('Bearer ' + token);
}

// The external MCP client is not present in this socket-only test. Its
// confirmation consumes a single token for the exact same signed envelope.
// Every provider operation, including team checks, goes to the PHP process.
function fixtureClient(tools, exchange, calls, counts, queue, privateTools) {
  let pending, closed = false;
  const allowed = privateTools ?? new Set([delegationTools.challenge, delegationTools.access, delegationTools.read,
    delegationTools.run, readiness, bind, readback]);
  return {
    async readResource({ uri }) {
      assert.equal(uri, 'mainwp://status');
      return { contents: [{ text: JSON.stringify({ connected: true, dashboardHost: 'wpcontrol.mrndev.io', abilitiesCount: tools.length }) }] };
    },
    async listTools() { return { tools }; },
    async callTool({ name, arguments: args }) {
      assert(!closed && allowed.has(name));
      if (name === delegationTools.run) {
        const run = counts[name] ?? 0;
        assert(run === 0 || (queue && run === 1));
        assert.equal(args.ability, run === 0 ? previewAbility : originalQualificationAbility);
        assert.equal(args.confirm, true);
        if (!Object.hasOwn(args, 'user_confirmed')) {
          assert(!pending && !Object.hasOwn(args, 'confirmation_token'));
          pending = { digest: delegationDigest(args), token: randomUUID() };
          return response({ status: 'CONFIRMATION_REQUIRED', confirmation_token: pending.token });
        }
        const { user_confirmed, confirmation_token, ...confirmed } = args;
        assert(user_confirmed === true && pending && pending.token === confirmation_token);
        assert.equal(delegationDigest(confirmed), pending.digest);
        pending = undefined;
        args = confirmed;
      }
      if (name === delegationTools.read) assert([getSite, baseline, migration].includes(args.ability));
      if (name === delegationTools.challenge) {
        assert([getSite, baseline, migration, previewAbility, 'mrn-mainwp/get-team-access-v1'].includes(args.ability)
          || (queue && args.ability === originalQualificationAbility));
      } else if (name !== delegationTools.access) calls.push(args.ability ?? name);
      counts[name] = (counts[name] ?? 0) + 1;
      stage = name;
      const reply = await exchange({ name, arguments: args });
      if (reply.error) {
        if (queue && /^mrn_[a-z_]{1,55}$/.test(reply.error)) console.error(JSON.stringify({
          code: reply.error, tool: name, stage: /^[a-z-]{1,48}$/.test(reply.stage) ? reply.stage : undefined,
        }));
        throw Object.assign(new Error('Provider call rejected'), { code: reply.error });
      }
      assert(Object.hasOwn(reply, 'result'));
      return response(reply.result);
    },
    async close() { assert(!pending); closed = true; },
  };
}

// Reconstruct the descriptor from the independent pre-preview Child read,
// disposable authority measurements and the exact installed package bytes.
function profileFor(f, plugin) {
  const context = f.profile_context;
  const source = ['child/content-acf.php', 'child/content-fields.php', 'child/content-records.php',
    'child/content-write-records.php', 'includes/class-mrn-mainwp-content-management.php',
    'includes/class-mrn-mainwp-content-source.php', 'release-source.json', 'child/content-url.php',
    'child/content-existing-home.php', 'includes/class-mrn-mainwp-management-existing-original.php',
    'includes/class-mrn-mainwp-management-original-authorization.php', 'contracts/content-management-original-authorization-v2.json'];
  assert.deepEqual(context.source, Object.fromEntries(source.map(file => [file, digest(readFileSync(join(plugin, file)))])));
  assert.equal(context.adapter, 'content-management-v1');
  assert.equal(context.qualification_protocol, existingManagementProtocol);
  assert.deepEqual(context.protocol_contracts_sha256, existingManagementHashes);
  assert.deepEqual(context.acf_definitions, f.read.snapshot.acf_definitions);
  assert.deepEqual(context.runtime, f.read.snapshot.runtime);
  const hash = delegationDigest(context);
  const profile = { sha256: hash, runtime_context_sha256: hash, runtime_url: 'https://mrn-qa.internal:9443' };
  assert.deepEqual(profile, f.profile);
  return profile;
}

// Disposable package and catalog expectations are independent of the
// callback that creates the job. No worker, signing key or QA result here.
function admission(f, plugin, release, policy, transport) {
  const pins = {
    installed_manifest_sha256: digest(readFileSync(join(plugin, 'release-source.json'))),
    source_binding_sha256: delegationDigest(release), job_intent_ttl_seconds: 180,
  };
  assert.deepEqual(f.queuePins, pins);
  assert.equal(f.epoch_sha256, f.profile_context.requester_coherence_epoch_sha256);
  return async (actor, request) => {
    assert.equal(actor.subject, owner.oauth_subject);
    assert.equal(request.site_id, site.id);
    assert.equal(request.site_url, site.url);
    const current = originalReadinessObservation(await transport.status());
    assert.equal(current.coherenceEpochSha256, f.epoch_sha256);
    assert.deepEqual(current.policy, policy);
    assert.equal(digest(readFileSync(join(plugin, 'release-source.json'))), pins.installed_manifest_sha256);
    return { coherenceEpochSha256: current.coherenceEpochSha256, pins: { ...policy, ...pins } };
  };
}

async function checkQueue({ actor, ledger, originalRequestId, operation, mcp, input, view, store, review }) {
  // The persisted MCP pointer and original ledger must refer to the same
  // single job. No public request can choose a queue, job ID or signer.
  const saved = await ledger.readQueue(originalRequestId, actor);
  const { context, queue } = saved;
  assert.equal(saved.state, 'observed');
  assert.equal(context.state, 'queued');
  assert.equal(context.capture_artifact_sha256, null);
  assert.equal(context.binding_sha256, delegationDigest(context.binding));
  assert.deepEqual(queue.request, { site_id: site.id, site_url: site.url, operation_id: review.operation_id, reviewed_digest: review.digest });
  assert.equal(queue.original, originalRequestId);
  assert.notEqual(queue.delegationRequestId, originalRequestId);
  assert.deepEqual(operation.plan.originalQueue, { jobId: context.binding.qualification_job_id, bindingSha256: context.binding_sha256 });
  assert(!JSON.stringify(view).includes(context.binding.qualification_job_id));
  assert(!JSON.stringify(view).includes(context.binding_sha256));
  assert.deepEqual(store.db.prepare('SELECT state FROM original_management_queue_history WHERE original=? ORDER BY ordinal')
    .all(originalRequestId).map(r => r.state), ['prepared', 'dispatched', 'observed']);
  const replay = await mcp.callTool({ name: 'prepare_content_edit', arguments: input });
  assert(!replay.isError);
  assert.deepEqual(JSON.parse(replay.content[0].text), view);
  const changed = await mcp.callTool({ name: 'prepare_content_edit', arguments: {
    ...input, acfPatch: { ...input.acfPatch, value: 'Reusing the key for a different change' },
  } });
  assert.equal(changed.isError, true);
  assert.equal(JSON.parse(changed.content[0].text).error.code, 'REQUEST_CONFLICT');
  assert.deepEqual(store.get(view.id), operation);
  assert.equal(store.db.prepare('SELECT count(*) n FROM original_management_queues').get().n, 1);
  return saved;
}

// Verify each real outbound envelope under the correct purpose. A registrar
// signature must never satisfy identity readback or vice versa.
function verifyEnvelope(envelope, purpose, signer, other) {
  assert.equal(envelope.key_id, signer.keyId);
  const bytes = Buffer.concat([Buffer.from(purpose), Buffer.from(envelope.payload_base64, 'base64')]);
  const signature = Buffer.from(envelope.signature_base64, 'base64');
  assert(verify(null, bytes, createPublicKey(signer.privateKey), signature));
  assert(!verify(null, bytes, createPublicKey(other.privateKey), signature));
}

// Negative test only. A consistent new set of checksums must not replace the
// original signed snapshot. Nothing derived here goes back to the provider.
function rejectAlteredCapture(receipt, current, expected) {
  const changed = structuredClone(receipt);
  const { dataset } = changed.capture_artifact;
  dataset.read.snapshot.acf_values.field_rows[1].acf_fc_layout_custom_label = 'HIDDEN label';
  dataset.read.snapshot_sha256 = delegationDigest(dataset.read.snapshot);
  changed.capture_artifact.dataset_sha256 = delegationDigest(dataset);
  changed.capture_artifact_sha256 = delegationDigest(changed.capture_artifact);
  Object.assign(changed.measurements, { dataset_sha256: changed.capture_artifact.dataset_sha256,
    capture_artifact_sha256: changed.capture_artifact_sha256, readback_sha256: delegationDigest(dataset.read) });
  assert.notEqual(changed.capture_artifact_sha256, receipt.capture_artifact_sha256);
  assert.throws(() => validateExistingManagementCapture(changed, current, expected), { code: 'MANAGEMENT_CAPTURE_MISMATCH' });
}

// Optional local cross-check only. No public tool accepts a runner path.
// Pin this reviewed sibling worktree, including the transitive code and wire
// bytes, before loading its offline verifier. No Git remotes or lazy fetch.
async function reviewedRunner(root) {
  const pin = 'edca0fcca7c319e1d44e96a2a71c0e64a961e241';
  assert.equal(root, fileURLToPath(new URL('../../../../../runner-existing-acf-browser-producer-20261222', import.meta.url)));
  assert.equal(realpathSync(root), root);
  const git = (...args) => execFileSync('/usr/bin/git', ['--no-optional-locks', '--no-replace-objects',
    '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-C', root, ...args], {
    env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(git('rev-parse', '--show-toplevel').toString().trim(), root);
  assert.equal(git('rev-parse', 'HEAD').toString().trim(), pin);
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=no').length, 0);
  assert.equal(git('ls-files', '--others', '--', 'src', 'contracts').length, 0);
  const files = git('ls-tree', '-r', '-z', '--name-only', pin, '--', 'src', 'contracts').toString().split('\0').filter(Boolean);
  const entry = 'src/owner-acf-browser.mjs', contract = 'contracts/content-management-existing-worker-v2-proposal.json';
  assert(files.includes(entry) && files.includes(contract));
  for (const relative of files) {
    const path = join(root, relative);
    assert.equal(realpathSync(path), path);
    assert(lstatSync(path).isFile());
    assert(readFileSync(path).equals(git('cat-file', 'blob', pin + ':' + relative)));
  }
  assert.equal(digest(readFileSync(join(root, contract))), existingWorkerContractSha256);
  const { verifyExistingAcfDispatch } = await import(pathToFileURL(join(root, entry)).href);
  assert.equal(typeof verifyExistingAcfDispatch, 'function');
  return verifyExistingAcfDispatch;
}

function fixtureConfiguration(config) {
  assert.equal(config.schema, 2);
  assert.equal(config.worker_contract_sha256, existingWorkerContractSha256);
  assert.equal(config.app_actor_id, '123');
  const { policy } = config;
  assert.equal(policy.enabled, false);
  assert.equal(policy.repository, 'mrnwebdesigns/mrn-code-qa-runner');
  assert.equal(policy.repository_id, '120');
  assert.equal(policy.workflow_id, '155');
  assert.equal(policy.workflow_path, '.github/workflows/fixture.yml');
  assert.equal(policy.ref, 'refs/heads/main');
  const snapshot = structuredClone(config);
  return () => structuredClone(snapshot);
}

// Reserve one pointer, with no GitHub request, run record, QA or write.
async function checkPrepared({ jobId, originalRequestId, ledger, store, measured, saved, queued, verifyDispatch }) {
  const changed = structuredClone(measured);
  changed.measurements.parity_sha256 = digest('tampered parity');
  changed.measurement_record_sha256 = delegationDigest(changed.measurements);
  assert.notEqual(changed.measurement_record_sha256, saved.receipt.measurementSha256);
  await assert.rejects(() => ledger.prepareWorkerDispatch(jobId, changed), { code: 'ORIGINAL_AUTHORIZATION' });
  assert.equal(ledger.originalWorkerHistory(jobId).state, 'unused');
  const { request } = await ledger.prepareWorkerDispatch(jobId, measured);
  await assert.rejects(() => ledger.prepareWorkerDispatch(jobId, measured), { code: 'ORIGINAL_AUTHORIZATION' });
  const history = await ledger.readWorkerHistory(jobId);
  assert.equal(history.state, 'prepared');
  const { context, prepared } = history.value;
  assert.deepEqual(prepared.request, request);
  assert.equal(prepared.app_actor_id, history.configuration.app_actor_id);
  assert.equal(prepared.original_expires_at, queued.context.binding.expires_at * 1000);
  assert.deepEqual(context, {
    binding: queued.context.binding, management_context_sha256: queued.context.binding_sha256,
    capture_artifact_sha256: saved.receipt.captureArtifactSha256,
    measurement_record_sha256: saved.receipt.measurementSha256, parity_sha256: measured.measurements.parity_sha256,
    evidence_policy_epoch: history.configuration.policy.policy_epoch,
    evidence_policy_sha256: delegationDigest(history.configuration.policy),
  });
  assert.equal(request.worker_contract_sha256, existingWorkerContractSha256);
  assert.equal(request.context_sha256, delegationDigest(context));
  const rows = store.db.prepare('SELECT dispatch,run FROM original_management_worker_history WHERE original=? ORDER BY ordinal').all(originalRequestId);
  assert.deepEqual(rows.map(row => [row.dispatch, row.run]), [[null, null], [request.dispatch_id, null]]);
  const audit = store.db.prepare("SELECT outcome,subject FROM audit WHERE operation=? AND event='original-worker-dispatch'").all(originalRequestId);
  assert.deepEqual(audit.map(row => [row.outcome, row.subject]), [['prepared', owner.oauth_subject]]);
  if (verifyDispatch) {
    const inputs = { request: Buffer.from(delegationCanonical(prepared.request)).toString('base64'), dispatch_id: request.dispatch_id };
    assert.deepEqual(verifyDispatch(inputs, context), { dispatch_id: request.dispatch_id, context_sha256: request.context_sha256 });
    assert.throws(() => verifyDispatch({ ...inputs, dispatch_id: randomUUID() }, context), { message: 'EXISTING_DISPATCH' });
  }
}

// Separate warmed control connection. The provider must commit a query
// before requesting a veto. Only its ID and nonce may enter the callback.
// The independent client reads it with an identity signature and the Gateway
// consumes it against the original queue before sending a signed answer.
async function checkCapture({ ledger, store, originalRequestId, queued, expected, identity, registrar, verifyDispatch,
  tools, exchange, control, counts, calls }) {
  const jobId = queued.context.binding.qualification_job_id;
  const captureTools = Object.values(existingManagementCaptureTools);
  const wire = existingManagementWires.qualification;
  const workerCounts = {}, controlCounts = {}, phases = [], queries = [];
  const privateClient = (allowed, request, totals) =>
    fixtureClient(tools, request, [], totals, false, new Set(allowed));
  stage = 'access_start';
  assert.equal((await control.receive()).ready, true);
  const access = await createExistingManagementAccessRuntime({ enabled: true, ledger, identity,
    connect: () => privateClient([existingManagementAccessReadbackTool], async value => {
      verifyEnvelope(value.arguments.signed_request, wire.query_readback_purpose_prefix, identity, registrar);
      const reply = await control.exchange(value);
      const query = reply.result?.query;
      assert.equal(query?.qualification_job_id, jobId);
      assert.equal(query.management_context_sha256, queued.context.binding_sha256);
      queries.push(query.query_id);
      phases.push(query.phase);
      return reply;
    }, controlCounts) });
  control.veto = { async respond(pointer) {
    const response = await access.veto.respond(pointer);
    verifyEnvelope(response.signed_veto, wire.veto_purpose_prefix, identity, registrar);
    return response;
  } };
  let worker, measurementReader;
  try {
    worker = await createExistingManagementCaptureRuntime({ enabled: true, ledger, registrar,
      connect: () => privateClient(captureTools, value => {
        const action = value.name === existingManagementCaptureTools.capture ? 'capture' : 'read-capture';
        verifyEnvelope(value.arguments.signed_request, wire.purposes[action], registrar, identity);
        return exchange(value);
      }, workerCounts) });
    const at = calls.length;
    stage = 'capture';
    const receipt = await worker.capture.capture(jobId, expected);
    const { capture_artifact: artifact, measurements } = receipt;
    assert.deepEqual(artifact.binding, queued.context.binding);
    assert.deepEqual(artifact.review, expected.evidence.review);
    assert.deepEqual(artifact.migration, expected.evidence.migration);
    assert.deepEqual(artifact.dataset.read, expected.evidence.read);
    const rows = artifact.dataset.read.snapshot.acf_values.field_rows;
    assert.equal(rows[1].acf_fc_layout_disabled, true);
    assert.deepEqual(rows.map(row => row.acf_fc_layout_custom_label), ['Active label', 'Hidden label']);
    const proposed = structuredClone(artifact.dataset.read.snapshot);
    proposed.acf_values.field_rows[0].field_copy = expected.request.acf_patches[0].value;
    assert.deepEqual(artifact.review.candidate_snapshot, proposed);
    assert.deepEqual(artifact.migration.rollback_snapshot, artifact.dataset.read.snapshot);

    // Reuse of a capture slot must fail in the ledger before provider I/O.
    await assert.rejects(() => worker.capture.capture(jobId, expected), { code: 'ORIGINAL_AUTHORIZATION' });
    stage = 'capture_readback';
    const recovered = await worker.capture.recover(jobId, expected);
    assert.deepEqual(recovered, receipt);
    rejectAlteredCapture(receipt, ledger.originalQueuedJob(jobId), expected);
    assert.deepEqual(workerCounts, Object.fromEntries(captureTools.map(tool => [tool, 1])));
    const saved = await ledger.readCapture(jobId);
    assert.deepEqual(saved, { state: 'captured', recoveryReads: 1, receipt: {
      bindingSha256: queued.context.binding_sha256, captureArtifactSha256: delegationDigest(artifact),
      measurementSha256: delegationDigest(measurements), datasetSha256: delegationDigest(artifact.dataset),
    } });
    // Read the provider's distinct stored measurement via its own registrar
    // purpose. It cannot replace an absent capture or issue QA authority.
    stage = 'measurements';
    const measurementsCounts = {};
    measurementReader = await createExistingManagementMeasurementsRuntime({ enabled: true, ledger, registrar,
      connect: () => privateClient([existingManagementMeasurementsTool], value => {
        verifyEnvelope(value.arguments.signed_request, wire.purposes['read-measurements'], registrar, identity);
        return exchange(value);
      }, measurementsCounts) });
    const measured = await measurementReader.measurements.read(jobId);
    assert.deepEqual(measurementsCounts, { [existingManagementMeasurementsTool]: 1 });
    assert.equal(measured.qualification_job_id, jobId);
    assert.equal(measured.binding_sha256, saved.receipt.bindingSha256);
    assert.equal(measured.measurement_record_sha256, saved.receipt.measurementSha256);
    assert.deepEqual(measured.measurements, recovered.measurements);
    assert.equal(measured.measurements.rendered_runtime_qualified, false);
    assert.equal(measured.measurements.consumer_binding_issued, false);

    stage = 'dispatch_preparation';
    await checkPrepared({ jobId, originalRequestId, ledger, store, measured, saved, queued, verifyDispatch });

    // Every currentQueuedJob checks staff twice around a fresh readiness
    // observation. The measurement reader brackets its request with both
    // current queue and current capture checks. The rejected, prepared and
    // duplicate attempts plus the retained history read add four more.
    assert.deepEqual(calls.slice(at), Array(17).fill(readiness));
    assert.equal(counts[delegationTools.access], 70);
    assert.equal(counts[delegationTools.challenge], 75);
    assert.equal(counts[readiness], 27);
    stage = 'capture_access';
    const captures = 4 + 2 * measurements.native_calls;
    assert.deepEqual(phases, [...Array(captures).fill('capture'), ...Array(4).fill('read-capture')]);
    assert.equal(new Set(queries).size, queries.length);
    assert.equal(controlCounts[existingManagementAccessReadbackTool], queries.length);
    const accessRows = store.db.prepare('SELECT id,body,digest FROM original_management_access_queries WHERE job=? ORDER BY rowid').all(jobId);
    assert.deepEqual(accessRows.map(row => row.id), queries);
    for (const [i, row] of accessRows.entries()) {
      const entry = JSON.parse(row.body);
      assert.equal(digest(row.body), row.digest);
      assert.equal(entry.original, originalRequestId);
      assert.equal(entry.phase, phases[i]);
      assert.equal(entry.state, 'clear');
      assert.equal(entry.actor.subject, owner.oauth_subject);
    }
    const trace = store.db.prepare("SELECT event,outcome,subject FROM audit WHERE operation=? AND event IN ('original-qualification-capture','original-queue-access') ORDER BY seq").all(originalRequestId);
    const expectedTrace = (action, n) => [
      ['original-qualification-capture', action + ':dispatched'], ...Array(n).fill(['original-queue-access', 'clear']),
      ['original-qualification-capture', action + ':observed'],
    ];
    assert.deepEqual(trace.map(r => [r.event, r.outcome]), [...expectedTrace('capture', captures),
      ...expectedTrace('read-capture', 2), ...Array(2).fill(['original-queue-access', 'clear'])]);
    assert(trace.every(r => r.subject === owner.oauth_subject));
    return { ...saved.receipt, accessCallbacks: queries.length, nativeCalls: measurements.native_calls };
  } finally {
    control.veto = undefined;
    await measurementReader?.close();
    await worker?.close();
    await access.close();
  }
}

async function qualify(exchange, release, plugin, queue, control, verifyDispatch) {
  const keys = generateKeyPairSync('ed25519');
  const signer = new IdentitySigner({ keyId, privateKey: keys.privateKey, connectionId });
  stage = 'fixture';
  const publicKey = Buffer.from(keys.publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  const hello = { identity: { id: keyId, public_key_base64: publicKey } };
  let registrar;
  if (control) {
    const machine = generateKeyPairSync('ed25519');
    registrar = { keyId: 'registrar-fixture', privateKey: machine.privateKey };
    const encoded = Buffer.from(machine.publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
    assert.notEqual(encoded, publicKey);
    hello.registrar = { id: registrar.keyId, public_key_base64: encoded };
  }
  const f = await exchange(hello);
  assert.equal(f.ready, true);
  assert.deepEqual(f.owner, owner);
  assert.equal(f.connectionId, connectionId);
  assert.deepEqual(f.site, site);
  assert.deepEqual(f.target, target);
  const { delegation_policy_sha256, ...policy } = f.policy;
  assert.equal(policy.provider_source_sha, release.source_commit);
  const calls = [], counts = {}, client = () => fixtureClient(f.tools, exchange, calls, counts, queue);
  const verifyStaff = async person => {
    const proof = await new DelegatedMainwpClient(client(), person, signer).verifyStaff();
    assert.equal(proof.policy_sha256, delegation_policy_sha256);
  };
  const actor = await authenticate(verifyStaff);
  const { registryData } = accessRegistry(site.url);
  registryData.websites[0].environments[0].name = 'development';
  const registry = new Registry(() => registryData, () => ({
    version: 1, members: [{ subject: owner.oauth_subject, enabled: true }],
  }), { approvedTeam: true });
  const store = new Store(':memory:');
  let transport, server, mcp;
  try {
    transport = await createOriginalAuthorizationTransport({ enabled: true, connect: client, policy: () => policy });
    const queueReadiness = queue ? admission(f, plugin, release, policy, transport) : undefined;
    const ledger = new OriginalManagementAuthorizationLedger(store, {
      signer, registry, policy: () => f.policy, verifyStaff, queueReadiness,
      ...(control && { workerConfiguration: fixtureConfiguration(f.workerConfiguration) }),
    });
    const service = new Operations({ registry, store, verifyStaff, editorialSurface: true, readOnlySurface: false,
      writesEnabled: false, readOnlyCodeInspection: false, connect: async person => new DelegatedMainwpClient(client(), person, signer) });
    const trusted = { siteUrl: site.url, target, profile: profileFor(f, plugin), acfPath, context: f.profile_context };
    // No provider dispatch or authorization is spent on an invalid trusted profile.
    for (const mutate of [
      input => { input.siteUrl = 'https://other.example.test'; },
      input => { input.target.post_id++; },
      input => { input.context.requester_coherence_epoch_sha256 = '0'.repeat(64); },
      input => { delete input.context.source['child/content-fields.php']; },
      input => { input.context.runtime.wordpress = 'unknown'; },
      input => { input.context.qualification_lifetime_domain = 'content-management-fixture-v1'; },
    ]) {
      const altered = structuredClone(trusted); mutate(altered);
      assert.throws(() => originalAcfProfile(altered, site, target, f.read), { code: 'CONTENT_PROFILE_UNQUALIFIED' });
    }
    const disabled = structuredClone(trusted); disabled.acfPath[1] = 1;
    assert.throws(() => originalAcfProfile(disabled, site, target, f.read), { code: 'CONTENT_ACF_PATH' });
    service.contentWorkflow = new ContentWorkflow(service, { qa: null, originalAcf: { ledger, transport, trusted, ...(queue && { queue: true }) } });
    server = createMcp(service, actor);
    mcp = new Client({ name: 'private-acf-sql-fixture', version: '1.0.0' });
    const [serverWire, clientWire] = InMemoryTransport.createLinkedPair();
    await server.connect(serverWire);
    await mcp.connect(clientWire);
    const names = (await mcp.listTools()).tools.map(t => t.name);
    assert(names.includes('prepare_content_edit'));
    const queueTool = originalQualificationAbility.replace('/', '__').replaceAll('-', '_');
    const hidden = [readiness, bind, readback, originalQualificationAbility, queueTool,
      existingManagementAccessReadbackTool, existingManagementMeasurementsTool, ...Object.values(existingManagementCaptureTools)];
    assert(!names.some(name => hidden.includes(name)));
    const read = validateManagementRead(f.read, { site, target });
    const rows = read.snapshot.acf_values.field_rows;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].acf_fc_layout, 'body');
    assert(!rows[0].acf_fc_layout_disabled);
    assert.equal(rows[1].acf_fc_layout_disabled, true);
    assert.deepEqual(rows.map(row => row.acf_fc_layout_custom_label), ['Active label', 'Hidden label']);
    const updated = 'Independently scoped change';
    assert.notEqual(rows[0].field_copy, updated);
    const input = { website: site.url, environment: 'development', target,
      expectedSnapshotSha256: read.snapshot_sha256, acfPatch: { path: [...acfPath], value: updated },
      requestKey: randomUUID(), reason: 'Disposable review' };
    stage = 'prepare_content_edit';
    const result = await mcp.callTool({ name: 'prepare_content_edit', arguments: input });
    const view = JSON.parse(result.content[0].text);
    if (queue && (result.isError || view.error?.code !== 'ORIGINAL_QA_REQUIRED'))
      console.error(JSON.stringify({ lastTool: stage, counts, queueStates: store.db.prepare(
        'SELECT state FROM original_management_queue_history ORDER BY ordinal').all().map(row => row.state) }));
    stage = 'mcp_response';
    if (result.isError || view.error?.code !== 'ORIGINAL_QA_REQUIRED')
      throw Object.assign(new Error('Unexpected MCP response'), { code: view.error?.code });
    stage = 'checks';
    assert.equal(view.status, 'blocked');
    assert.equal(view.requestedBy, owner.oauth_subject);
    assert.deepEqual(view.preview.target, target);
    assert.deepEqual(view.preview.acfPath, acfPath);
    assert.equal(view.preview.before, rows[0].field_copy);
    assert.equal(view.preview.after, updated);
    assert.equal(service.jobs.size, 0);
    assert.equal(service.writesEnabled, false);
    const operation = store.get(view.id);
    assert.throws(() => service.contentWorkflow.proof(operation), { code: 'ORIGINAL_QA_REQUIRED' });
    assert.equal(Object.hasOwn(operation, 'qaTicket'), false);
    assert.equal(Object.hasOwn(operation, 'qaProof'), false);
    assert.equal(Object.hasOwn(operation, 'planDigest'), false);
    const { originalRequestId, provider: review, migration: artifact, preview } = operation.plan;
    assert.deepEqual(operation.plan.read, f.read);
    assert.equal(preview.idempotency_key, view.id);
    assert.equal(preview.expected_snapshot_sha256, read.snapshot_sha256);
    assert.deepEqual(preview.acf_patches, [input.acfPatch]);
    assert.equal(Object.hasOwn(view, 'originalRequestId'), false);
    assert.equal(Object.hasOwn(view, 'plan'), false);
    const { projection } = await ledger.readProviderBinding(originalRequestId, actor);
    let queued, expectedCapture;
    if (queue) {
      stage = 'queue';
      queued = await checkQueue({ actor, ledger, originalRequestId, operation, mcp, input, view, store, review });
      stage = 'capture_preflight';
      const current = await ledger.currentQueuedJob(operation.plan.originalQueue.jobId);
      const expected = { evidence: { review, migration: artifact, read: operation.plan.read }, request: preview, profile: trusted.profile };
      expectedCapture = expected;
      const validated = validateExistingManagementCaptureContext(current, expected);
      assert.deepEqual(validated.context, queued.context);
      const corrupted = structuredClone(expected);
      corrupted.evidence.migration.request.acf_patches[0].value = 'Wrong candidate';
      assert.throws(() => validateExistingManagementCaptureContext(current, corrupted));
      assert.equal(store.db.prepare('SELECT count(*) AS n FROM original_management_capture_history').get().n, 0);
    } else {
      assert(!Object.hasOwn(operation.plan, 'originalQueue'));
      assert.equal(store.db.prepare('SELECT count(*) n FROM original_management_queues').get().n, 0);
    }
    // Four independent readiness gates around dispatch, plus an independent
    // readQueue in both the service and this verifier. Always recheck staff.
    stage = ['dispatch-counts', counts[delegationTools.access], counts[delegationTools.challenge], counts[readiness]].join('-');
    assert.deepEqual(calls, [getSite, baseline, readiness, previewAbility, migration, readiness, bind, readiness, readback,
      ...(queue ? [readiness, readiness, readiness, originalQualificationAbility, readiness, readiness, readiness, readiness] : [])]);
    assert.deepEqual(counts, queue ? {
      [delegationTools.access]: 36, [delegationTools.challenge]: 41, [delegationTools.read]: 3,
      [delegationTools.run]: 2, [readiness]: 10, [bind]: 1, [readback]: 1,
    } : {
      [delegationTools.access]: 16, [delegationTools.challenge]: 20, [delegationTools.read]: 3,
      [delegationTools.run]: 1, [readiness]: 3, [bind]: 1, [readback]: 1,
    });
    stage = 'retention';
    const candidate = structuredClone(f.read.snapshot);
    candidate.acf_values.field_rows[0].field_copy = updated;
    assert.deepEqual(review.before_snapshot, f.read.snapshot);
    assert.deepEqual(review.candidate_snapshot, candidate);
    assert.deepEqual(artifact.rollback_snapshot, f.read.snapshot);
    assert.deepEqual(artifact.candidate_snapshot, candidate);
    assert.equal(projection.state, 'bound-blocked');
    assert.equal(projection.production_qualified, false);
    assert.equal(projection.consumer_binding_issued, false);
    assert.equal(projection.operation_id, review.operation_id);
    assert.equal(projection.original_delegation_request_id, originalRequestId);
    assert.equal(projection.reviewed_digest, review.digest);
    assert.deepEqual(store.db.prepare('SELECT kind,state FROM original_management_controls ORDER BY rowid').all()
      .map(r => [r.kind, r.state]), [['bind', 'observed'], ['read', 'observed']]);
    const audit = store.db.prepare('SELECT * FROM audit WHERE operation=? ORDER BY seq').all(originalRequestId);
    assert.deepEqual(audit.map(r => [r.event, r.outcome]), [
      ['original-authorization-retained', 'prepared'], ['original-preview-dispatch', 'claimed'], ['original-preview-retained', 'reviewed'],
      ['original-authorization-bind', 'prepared'], ['original-authorization-bind', 'dispatched'], ['original-provider-binding', 'observed'],
      ['original-authorization-read', 'prepared'], ['original-authorization-read', 'dispatched'], ['original-provider-binding', 'observed'],
      ...(queue ? ['prepared', 'dispatched', 'observed'].map(state => ['original-qualification-queue', state]) : []),
    ]);
    const workflowAudit = store.db.prepare("SELECT * FROM audit WHERE operation=? AND event='content:original-acf-review' ORDER BY seq").all(view.id);
    assert.deepEqual(workflowAudit.map(row => row.outcome), ['attempted', 'returned']);
    const handoff = store.db.prepare("SELECT * FROM audit WHERE operation=? AND event='content:original-acf-binding'").all(view.id);
    assert.equal(handoff.length, 1);
    assert.equal(handoff[0].outcome, 'preview-only');
    assert.equal(handoff[0].subject, owner.oauth_subject);
    assert.deepEqual(JSON.parse(handoff[0].identity), {
      googleSubject: owner.sub, email: owner.email, provider: 'google-oauth2', providerReadIds: [originalRequestId],
    });
    const queueAudit = store.db.prepare("SELECT * FROM audit WHERE operation=? AND event='content:original-acf-queue'").all(view.id);
    assert.deepEqual(queueAudit.map(row => row.outcome), queue ? ['queued'] : []);
    if (queue) {
      assert.equal(queueAudit[0].subject, owner.oauth_subject);
      assert.deepEqual(JSON.parse(queueAudit[0].identity), {
        googleSubject: owner.sub, email: owner.email, provider: 'google-oauth2', providerReadIds: [queued.queue.delegationRequestId],
      });
    }
    for (const entry of [...audit, ...workflowAudit]) {
      assert.equal(entry.subject, owner.oauth_subject);
      assert.deepEqual(JSON.parse(entry.identity), { googleSubject: owner.sub, email: owner.email, provider: 'google-oauth2' });
    }
    let captured;
    if (control) {
      captured = await checkCapture({ ledger, store, originalRequestId, queued, expected: expectedCapture, verifyDispatch,
        identity: { keyId, privateKey: keys.privateKey }, registrar, tools: f.tools, exchange, control, calls, counts });
      assert.deepEqual(store.get(view.id), operation);
      assert.throws(() => service.contentWorkflow.proof(operation), { code: 'ORIGINAL_QA_REQUIRED' });
      assert.equal(service.jobs.size, 0);
      const closed = await control.exchange({ finish: true });
      assert.equal(closed.done, true);
      assert.equal(closed.readbacks, captured.accessCallbacks);
      control.end();
    }
    stage = 'sql';
    const proof = await exchange({ finish: true });
    assert.equal(proof.done, true);
    for (const count of ['site_reads', 'baseline_reads', 'previews', 'migrations', 'binds', 'reads']) assert.equal(proof[count], 1);
    assert.equal(proof.staff_checks, counts[delegationTools.access]);
    assert.equal(proof.challenges, counts[delegationTools.challenge]);
    assert.equal(proof.readiness_checks, counts[readiness]);
    assert.equal(proof.original_delegation_request_id, originalRequestId);
    assert.equal(proof.operation_id, review.operation_id);
    assert.equal(proof.authorization_binding_sha256, projection.authorization_binding_sha256);
    if (queue) {
      assert.equal(proof.queues, 1);
      assert.equal(proof.queue_request_id, queued.queue.delegationRequestId);
      assert.equal(proof.qualification_job_id, queued.context.binding.qualification_job_id);
      assert.equal(proof.binding_sha256, queued.context.binding_sha256);
      assert.equal(proof.counter_verified, true);
      assert.equal(proof.requester_budget_verified, true);
      assert.equal(proof.worker_dispatched, false);
    }
    if (control) {
      assert.equal(proof.captures, 1);
      assert.equal(proof.capture_reads, 1);
      assert.equal(proof.measurement_reads, 1);
      assert.equal(proof.worker_claims, 3);
      assert.equal(proof.capture_artifact_sha256, captured.captureArtifactSha256);
      assert.equal(proof.dataset_sha256, captured.datasetSha256);
      assert.equal(proof.measurement_sha256, captured.measurementSha256);
      assert.equal(proof.access_callbacks, captured.accessCallbacks);
    }
    assert.equal(proof.child_unchanged, true);
    assert.equal(proof.audit_verified, true);
    assert.equal(proof.execution_granted, false);
    return { status: 'PASS', provider: release.source_commit, signedPreview: true, privateControls: 3, sqlMatched: true,
      tool: 'prepare_content_edit', state: view.status, gate: view.error.code,
      ...(queue && { queued: proof.queues, captureContextVerified: true, idempotentReplay: true, conflictRejected: true, workerDispatched: proof.worker_dispatched }),
      ...(control && { captures: proof.captures, captureReads: proof.capture_reads, independentAccessChecks: captured.accessCallbacks,
        nativeCalls: captured.nativeCalls, duplicateCaptureRejected: true, alteredCaptureRejected: true,
        signerSeparation: true, measurementReads: proof.measurement_reads, measurementMatched: true,
        dispatchPrepared: true, duplicateDispatchRejected: true, tamperedMeasurementRejected: true,
        runnerCrossCheck: Boolean(verifyDispatch), runRecorded: false,
        captureArtifactSha256: captured.captureArtifactSha256 }),
      bindingAudits: audit.length + workflowAudit.length + handoff.length + queueAudit.length, staffChecks: counts[delegationTools.access],
      challenges: counts[delegationTools.challenge], readinessChecks: counts[readiness],
      disabledRowPreserved: true, childUnchanged: true, executionGranted: false };
  } finally {
    await mcp?.close();
    await server?.close();
    await transport?.close();
    store.close();
  }
}

// A separate pair of inherited descriptors connects to the independent
// control PHP process. No TLS endpoint, real service account or HTTP server.
function channel(output, input, control) {
  output.on('error', () => output.destroy());
  const lines = createInterface({ input, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const receive = async () => {
    const line = await lines.next();
    assert(!line.done && line.value.length < 1024 * 1024);
    return JSON.parse(line.value);
  };
  const send = value => output.write(JSON.stringify(value) + '\n');
  return {
    receive,
    async exchange(value) {
      send(value);
      let reply = await receive();
      while (Object.hasOwn(reply, 'access_callback')) {
        assert(control?.veto && [existingManagementMeasurementsTool, ...Object.values(existingManagementCaptureTools)].includes(value.name));
        assert.deepEqual(Object.keys(reply), ['access_callback']);
        const signed = await control.veto.respond(reply.access_callback);
        send({ access_response: signed });
        reply = await receive();
      }
      return reply;
    },
    end() { output.end(); },
    async verifyClosed() { assert((await lines.next()).done); },
  };
}

async function main() {
  const [script, packages, third, fourth, expected, runner] = process.argv.slice(2);
  const capture = third === '--capture-bridge', queue = capture || third === '--queue-bridge';
  const plugin = queue ? fourth : third;
  assert.equal(process.argv.length, capture && runner !== undefined ? 8 : queue ? 7 : 5);
  const verifyDispatch = runner === undefined ? undefined : await reviewedRunner(runner);
  assert([script, packages, plugin].every(path => realpathSync(path) === path));
  assert.equal(basename(script), 'disposable-original-authorization-sql.py');
  assert.equal(basename(plugin), 'mrn-mainwp-operations-api');
  const stamp = join(plugin, 'release-source.json');
  assert.equal(realpathSync(stamp), stamp);
  const release = JSON.parse(readFileSync(stamp));
  assert.match(release.source_commit, /^[a-f0-9]{40}$/);
  if (queue) assert.equal(release.source_commit, expected);
  const bridge = queue ? [third, plugin, expected] : ['--bridge', plugin];
  const child = spawn('python3', [script, packages, ...bridge], {
    cwd: dirname(dirname(script)), env: { PATH: process.env.PATH, LANG: 'C.UTF-8' },
    stdio: Array(capture ? 5 : 3).fill('pipe'), timeout: 120000,
  });
  // Never forward child errors, payloads or identifiers. Report fixture source lines only.
  child.stderr.on('data', chunk => {
    const trace = [...String(chunk).matchAll(/(disposable-original-authorization-[a-z]+\.php)(?:\(|:| on line )(\d+)/g)];
    if (trace.length) console.error(JSON.stringify({ fixtureLines: trace.slice(0, 5).map(m => [m[1], Number(m[2])]) }));
  });
  const closed = once(child, 'close');
  const control = capture ? channel(child.stdio[3], child.stdio[4]) : null;
  const mainPipe = channel(child.stdin, child.stdout, control);
  try {
    const result = await qualify(mainPipe.exchange, release, plugin, queue, control, verifyDispatch);
    mainPipe.end();
    stage = 'teardown';
    await mainPipe.verifyClosed();
    await control?.verifyClosed();
    assert.equal((await closed)[0], 0);
    console.log(JSON.stringify(result));
  } finally {
    control?.end();
    mainPipe.end();
    await closed;
  }
}

main().catch(error => {
  const code = typeof error.code === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(error.code) ? error.code : 'integration_failure';
  const location = error.stack?.match(/\/([\w-]+\.mjs:\d+:\d+)\)?(?:\n|$)/)?.[1];
  console.error(JSON.stringify({ status: 'FAIL', stage, code, location }));
  process.exitCode = 1;
});
