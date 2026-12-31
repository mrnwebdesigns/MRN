import { requireThat } from './contracts.mjs';
import { delegationDigest } from './delegation.mjs';
import { contentSame } from './content-contract.mjs';
import { editorialFixtureUrl, editorialPreflightId } from './content-editorial.mjs';
import { managementQaInput } from './content-qa.mjs';
import { managementCall, validateManagementRead } from './content-management-contract.mjs';
import { createFixtureDraftVerifier } from './editorial-qa-draft.mjs';
import { DelegatedMainwpClient } from './delegated-mainwp.mjs';
import { inspectEditorialReadback } from './team-editorial-readback.mjs';
import { traceProviderReads } from './read-audit.mjs';
import { operationsScopes } from './scopes.mjs';

const check = ok => requireThat(ok, 'EDITORIAL_QA_UNQUALIFIED',
  'Only the original disposable draft, current requester and verified isolated recovery proof may proceed.');

// Composed only by the offline native harness. No host setting, environment
// variable or tool argument can install this dependency. A restart discards
// the ephemeral verifier and pending drafts must qualify from scratch.
export class DisposableDrafts {
  #proofs = new Map();
  #run;
  constructor(service, qa, run) {
    check(typeof run === 'function' && typeof service.publicProbe === 'function'
      && qa.policy.keyId.startsWith('fixture-draft-'));
    this.service = service;
    this.qa = qa;
    this.#run = run;
  }
  #profile(op) {
    const s = this.service, plan = op.plan, p = plan?.provider;
    check(s.teamEditorial === true && s.editorialSurface === true && s.writesEnabled === true
      && !s.readOnlySurface && s.readOnlyCodeInspection === false && s.registry.approvedTeam === true
      && op.workflow === 'content' && op.editorial === 'create' && plan?.editorial === 'create'
      && op.target.url === editorialFixtureUrl && op.target.management === 'mainwp'
      && op.target.environment === 'development' && op.target.backup === 'mainwp-native'
      && plan.adapter === 'content-management-v1' && plan.visibility === 'draft-only'
      && p?.site_url === editorialFixtureUrl && p.site_id === 1 && p.target.post_id === 0
      && p.candidate_snapshot.core.post_status === 'draft' && p.rollback_operation_id === ''
      && plan.preview.reason === 'Create and verify a draft on the disposable fixture only'
      && contentSame(plan.preview.changes, { post_status: 'draft', post_name: 'synthetic-editorial-' + p.target.post_type,
        post_title: 'Synthetic editorial ' + p.target.post_type, post_content: '<p>Disposable editorial test.</p>' })
      && plan.preview.idempotency_key === op.id && !plan.originalRequestId && !op.rollbackOf);
    const { policy } = this.qa;
    const matches = policy.editorialProfiles.filter(x => x.action === 'create' && x.siteUrl === p.site_url
      && x.siteId === p.site_id && contentSame(x.target, p.target) && x.slug === plan.preview.changes.post_name);
    check(matches.length === 1);
    return matches[0];
  }
  #member(actor, op) {
    check(actor.subject === op.requestedBy && actor.identityProvider === 'google-oauth2'
      && actor.subject === 'google-oauth2|' + actor.googleSubject && actor.expiresAt > Date.now()
      && operationsScopes.every(scope => actor.scopes?.includes(scope)));
    this.service.registry.current(actor, op.target, 'content');
  }
  #session(session, op) {
    this.#member(session.actor, op);
    check(session.client instanceof DelegatedMainwpClient && session.client.actor === session.actor
      && session.client.readOnly === false && session.operation === op.id && session.action === 'content'
      && session.target.url === editorialFixtureUrl && session.target.environment === 'development'
      && session.target.backup === 'mainwp-native' && session.store === this.service.store);
    session.authorize();
  }
  async qualify(session, op, request, authorize) {
    this.#session(session, op);
    const profile = this.#profile(op);
    const { keyId, publicKeyBase64, engineCommit, workflowCommit } = this.qa.policy;
    const requestSha256 = delegationDigest(request);
    const actorSubject = op.requestedBy;
    await authorize();
    const { runId, report, envelope } = await this.#run(structuredClone(request), actorSubject, authorize);
    await authorize();
    this.#session(session, op);
    const verifier = createFixtureDraftVerifier({ keyId, publicKeyBase64, engineCommit, workflowCommit,
      profile, runId, actorSubject, requestSha256 });
    const proof = verifier.verify({ request, envelope, report });
    for (const [key, entry] of this.#proofs) if (entry.expires <= Date.now()) this.#proofs.delete(key);
    check(this.#proofs.size < 64 && !this.#proofs.has(op.id));
    op.qaRequest = request;
    op.qaProof = proof;
    op.plan.draftProof = { requestSha256, reportSha256: proof.reportSha256,
      receiptSha256: delegationDigest(envelope), providerOperation: request.review.operation_id };
    this.#proofs.set(op.id, { verifier, report, profileHash: delegationDigest(profile), pins: delegationDigest(this.qa.policy),
      expires: proof.claims.expires_at * 1000 });
    this.verify(op);
  }
  verify(op, actor = null, consume = false) {
    if (actor) this.#member(actor, op);
    const current = this.#proofs.get(op.id), profile = this.#profile(op);
    check(current && current.expires > Date.now() && current.pins === delegationDigest(this.qa.policy)
      && current.profileHash === delegationDigest(profile));
    const { provider: review, preview, migration, read, draftProof: binding } = op.plan;
    const expected = managementQaInput({ review, migration, read }, preview,
      editorialPreflightId(op.id, op.requestedBy, 'create', review.digest));
    const claim = op.qaProof;
    check(contentSame(expected, op.qaRequest) && binding?.requestSha256 === delegationDigest(expected)
      && binding.providerOperation === review.operation_id && binding.reportSha256 === claim?.reportSha256
      && binding.receiptSha256 === delegationDigest(claim.envelope) && this.qa.preflightEditorial(expected).action === 'create');
    const input = { request: expected, envelope: claim.envelope, report: current.report };
    const valid = current.verifier.verify(input);
    check(contentSame(valid, claim));
    if (consume) {
      check(actor && !current.consumed);
      current.verifier.consume(input);
      current.consumed = true;
    }
    if (['approved', 'running'].includes(op.status)) check(current.consumed && op.approvedBy === op.requestedBy);
    return valid;
  }
  async fresh(session, op) {
    this.#session(session, op);
    this.verify(op, session.actor);
    const site = await session.resolveSite(), target = op.plan.provider.target;
    check(site.id === 1 && site.url === editorialFixtureUrl);
    const read = validateManagementRead(await managementCall(session, 'read-content-record-v1', {
      site_id: site.id, site_url: site.url, post_type: target.post_type, post_id: 0,
    }), { site, target });
    check(contentSame(read, op.plan.read));
    return { site, read };
  }
  async after(actor, op, state, authorize) {
    check(state?.changed === true && state.error_code === '');
    const s = this.service;
    await authorize();
    const session = await s.session(actor, op.target, 'read', op.id, undefined, () => s.store.assertRunning(op.id));
    try {
      check(session.client instanceof DelegatedMainwpClient && session.client.actor === actor);
      // Retain the exact site, completed operation and installed-record receipts
      // from the independent read session before marking this draft verified.
      const { value: result, ids } = await traceProviderReads(actor, () => inspectEditorialReadback({
        session, qa: this.qa, request: op.qaRequest, requestSha256: op.plan.draftProof.requestSha256, execution: state,
      }));
      requireThat(ids.length === 3, 'AUDIT_UNAVAILABLE', 'Each draft readback must be attributed.');
      await authorize();
      session.authorize();
      const seq = s.store.audit(actor, op.target, op.id, 'content:draft-readback', 'returned', ids);
      requireThat(Number.isSafeInteger(seq) && seq > 0, 'AUDIT_UNAVAILABLE', 'Draft readback could not be recorded.');
      const url = editorialFixtureUrl + '/wp-json/wp/v2/' + (result.postType === 'page' ? 'pages/' : 'posts/') + result.recordId;
      const anonymous = await s.publicProbe(url, () => session.authorize(), {});
      check(anonymous.sourceUrl === url && anonymous.status === 401);
      const rest = await s.publicProbe(editorialFixtureUrl + '/wp-json/', () => session.authorize(), { checkRest: true });
      check(rest.status === 200 && rest.restHealthy === true);
      await authorize();
      session.authorize();
      return { ...result, backupVerified: true, draftReadbackVerified: true, anonymousDenied: true,
        qaReportSha256: op.qaProof.reportSha256, rollbackAvailable: false, recovery: 'database-preimage' };
    } finally { await session.close(); }
  }
}
