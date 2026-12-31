import { z } from 'zod';
import { digest, environmentNames, requireThat, safeError, sha } from './contracts.mjs';
import { inspectTeamCssFile, teamCssPath } from './code.mjs';
import { bindGitSource, exactCodeProfile, qualifyCodeBytes } from './code-workflow.mjs';

export { teamCssPath };
const targetSchema = z.strictObject({
  website: z.string().min(1).max(200), environment: z.enum(environmentNames).optional(), path: teamCssPath,
});
const requestSchema = targetSchema.extend({
  expectedSha256: sha, content: z.string().min(1).max(32768), reason: z.string().trim().min(1).max(512),
  requestKey: z.string().min(1).max(120),
});
const confirmation = z.strictObject({ operationId: z.string().uuid(), planDigest: sha, userConfirmed: z.literal(true) });
export const isTeamCssRequest = op => op?.type === 'operation' && op.workflow === 'team-css';
const planDigest = op => digest({ workflow: op.workflow, id: op.id, actor: op.requestedBy, target: op.target, expiresAt: op.expiresAt, plan: op.plan });

function enabled(s) {
  requireThat(s.teamCssRequests === true && s.editorialSurface === true && !s.readOnlySurface && !s.codeWorkflow
    && s.readOnlyCodeInspection === false && s.registry.approvedTeam && s.verifyStaff && s.teamCssQa,
  'CAPABILITY_DENIED', 'This connection has no protected CSS request surface.');
}

function profileFor(s, target, path) {
  enabled(s);
  const profile = exactCodeProfile(s.teamCssQa.policy, target, path);
  requireThat(target.management === 'mainwp' && ['updraft', 'mainwp-native'].includes(target.backup),
    'BACKUP_UNQUALIFIED', 'A recognized site recovery route is required. No change can run through this request.');
  if (profile.source.mode === 'git') {
    requireThat(s.teamCssSource, 'SOURCE_UNAVAILABLE', 'The protected GitHub source adapter is unavailable.');
    const { repositoryPath } = bindGitSource(profile, path);
    requireThat(repositoryPath.length <= 512 && /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.css$/.test(repositoryPath)
      && !repositoryPath.includes('..') && !/\.(?:php[0-9]*|phtml|phar|js|cgi)\./i.test(repositoryPath), 'SOURCE_PATH', 'The source mapping must name one theme stylesheet.');
  } else requireThat(profile.source.mode === 'unversioned', 'SOURCE_PATH', 'A known stylesheet source is required.');
  return profile;
}

async function authorize(s, actor, target) {
  enabled(s);
  s.registry.current(actor, target, 'code');
  await s.verifyStaff(actor);
  s.registry.current(actor, target, 'code');
}

async function inspect(s, actor, target, path, operation = '') {
  const profile = profileFor(s, target, path);
  const fingerprint = digest(profile);
  await authorize(s, actor, target);
  s.store.audit(actor, target, operation, 'css:inspect', 'attempted');
  let session;
  try {
    session = await s.session(actor, target, 'read', operation, undefined, () => s.registry.current(actor, target, 'code'));
    const file = await inspectTeamCssFile(session, path);
    requireThat(file.exists && !file.contentWithheld && typeof file.content === 'string' && file.storage.backupReady && file.storage.atomicReady,
      'CODE_PRECONDITION', 'An existing, inspectable stylesheet with protected storage and atomic replacement is required.');
    await authorize(s, actor, target);
    requireThat(digest(profileFor(s, target, path)) === fingerprint, 'QA_PROFILE_CHANGED', 'The qualification profile changed.');
    s.store.audit(actor, target, operation, 'css:inspect', 'returned');
    return { profile, file };
  } catch (err) { s.store.audit(actor, target, operation, 'css:inspect', 'failed'); throw err; }
  finally { await session?.close(); }
}

async function resolve(s, actor, input) {
  enabled(s);
  await s.discovery?.refresh(actor);
  return s.registry.resolve(actor, input.website, input.environment, 'code');
}

export async function inspectTeamCss(s, actor, args) {
  const input = targetSchema.parse(args);
  const target = await resolve(s, actor, input);
  const { profile, file } = await inspect(s, actor, target, input.path);
  return { target: s.targetView(target), path: input.path, content: file.content, bytes: file.bytes,
    sha256: file.sha256, observedAt: file.observedAt, source: profile.source.mode };
}

// A local preview creates no QA job, GitHub object or provider mutation plan.
export async function prepareTeamCss(s, actor, args) {
  const input = requestSchema.parse(args);
  requireThat(input.content.isWellFormed() && input.content.trim() && !input.content.includes('\0')
    && Buffer.byteLength(input.content) <= 32768, 'CODE_INPUT', 'Provide a nonempty bounded UTF-8 stylesheet.');
  // Respect the Child's source-withholding rule in the opposite direction
  // before retaining a proposed stylesheet or routing its bytes to QA.
  for (const text of [input.reason, input.content]) {
    requireThat(!text.includes('PRIVATE KEY-----') && !/<\?|<script\b/i.test(text)
      && !/(?:api[_-]?key|client[_-]?secret|password|access[_-]?token|private[_-]?key)["']?\s*(?:=>|:|=)\s*["'][^"']+["']/i.test(text),
    'CODE_INPUT', 'Remove executable markup or possible credentials before submitting a stylesheet request.');
  }
  const target = await resolve(s, actor, input);
  const { profile, file } = await inspect(s, actor, target, input.path);
  requireThat(file.sha256 === input.expectedSha256, 'CODE_PRECONDITION', 'The stylesheet changed. Inspect it again.');
  const newSha256 = digest(input.content);
  requireThat(newSha256 !== file.sha256, 'NO_CHANGE', 'The proposed stylesheet is unchanged.');
  const git = profile.source.mode === 'git';
  const plan = {
    kind: 'css-request', site: file.site, path: input.path, beforeSha256: file.sha256, newSha256,
    beforeContent: file.content, content: input.content, description: input.reason, rollbackOf: '',
    profileDigest: digest(profile), ...(git ? bindGitSource(profile, input.path) : { source: { mode: 'unversioned' } }),
  };
  const { record } = s.store.request(actor, input.requestKey, { teamCss: input, site: file.site, profile: plan.profileDigest }, () => {
    const op = s.store.create('operation', actor, target, { workflow: 'team-css', status: 'request_preview', plan,
      expiresAt: Math.min(Date.now() + 30 * 60000, actor.expiresAt, git ? profile.sourceAutomation.expiresAt : Infinity) });
    op.planDigest = planDigest(op);
    s.store.audit(actor, target, op.id, 'css:preview', 'prepared');
    return s.store.save(op);
  });
  s.registry.current(actor, record.target, 'code');
  return teamCssView(s, record);
}

export function authorizeStoredCss(s, actor, op) {
  requireThat(isTeamCssRequest(op) && op.requestedBy === actor.subject, 'NOT_FOUND', 'No matching style request is available.');
  s.registry.current(actor, op.target, 'code');
  requireThat(digest(profileFor(s, op.target, op.plan.path)) === op.plan.profileDigest,
    'QA_PROFILE_CHANGED', 'The original stylesheet is no longer enrolled under that review policy.');
}

export function teamCssView(s, op) {
  enabled(s);
  requireThat(isTeamCssRequest(op) && op.planDigest === planDigest(op), 'PLAN_CHANGED', 'This request no longer matches the preview.');
  const p = op.plan, ticket = op.sourceQaTicket || op.qaTicket;
  return { id: op.id, type: op.type, workflow: op.workflow, target: s.targetView(op.target), status: op.status, requestedBy: op.requestedBy,
    approvedBy: op.approvedBy, expiresAt: op.expiresAt, error: op.error, planDigest: op.planDigest,
    preview: { path: p.path, before: p.beforeContent, after: p.content, beforeSha256: p.beforeSha256, afterSha256: p.newSha256,
      reason: p.description, source: p.source, repositoryPath: p.repositoryPath },
    qa: ticket && { runId: ticket.runId, url: ticket.url }, pullRequest: op.proposal?.url,
    next: op.status === 'request_preview' ? 'Review and explicitly confirm the exact CSS request to start protected QA.'
      : op.status === 'pull_request_open' ? 'Review the verified one-file GitHub pull request. Merge and deployment are separate.'
      : op.status === 'requested' ? 'The qualified request is recorded for manual review. No website change was authorized.'
      : op.status.endsWith('_uncertain') ? 'Reconcile the dispatched operation before any retry.' : undefined };
}

export async function proposeTeamCss(s, actor, args) {
  const { operationId, planDigest: reviewed } = confirmation.parse(args);
  enabled(s);
  await s.discovery?.refresh(actor);
  const saved = s.store.get(operationId);
  requireThat(isTeamCssRequest(saved) && saved.requestedBy === actor.subject, 'FORBIDDEN', 'Only the original requester can submit this preview.');
  await authorize(s, actor, saved.target);
  const op = s.store.transaction(() => {
    const current = s.store.get(operationId);
    requireThat(isTeamCssRequest(current) && current.requestedBy === actor.subject && current.status === 'request_preview' && current.planDigest === reviewed && planDigest(current) === reviewed
      && current.expiresAt > Date.now() && !s.jobs.has(operationId), 'PLAN_CHANGED', 'Review a fresh, unsubmitted CSS request.');
    requireThat(s.writesEnabled === true, 'WRITES_DISABLED', 'Request submission is disabled.');
    current.status = 'qualifying'; current.approvedBy = actor.subject;
    s.store.audit(actor, current.target, current.id, 'css:request', 'approved');
    return s.store.save(current);
  });
  const job = submit(s, actor, op).finally(() => s.jobs.delete(op.id));
  s.jobs.set(op.id, job);
  return teamCssView(s, op);
}

async function submit(s, actor, op) {
  const p = op.plan, git = p.source.mode === 'git';
  const check = async () => {
    await authorize(s, actor, op.target);
    const stored = s.store.get(op.id);
    requireThat(isTeamCssRequest(stored) && stored.planDigest === op.planDigest && s.writesEnabled === true && op.expiresAt > Date.now() && stored.status === 'qualifying'
      && stored.approvedBy === actor.subject && planDigest(stored) === op.planDigest && planDigest(op) === op.planDigest,
    'PLAN_CHANGED', 'The confirmed request expired or changed.');
    requireThat(digest(profileFor(s, op.target, p.path)) === p.profileDigest, 'QA_PROFILE_CHANGED', 'The source or QA profile changed.');
  };
  async function currentFile() {
    await check();
    const { file } = await inspect(s, actor, op.target, p.path, op.id);
    requireThat(file.site.id === p.site.id && file.sha256 === p.beforeSha256, 'CODE_PRECONDITION', 'The approved stylesheet or site changed.');
    return file;
  }
  try {
    const current = await currentFile();
    const profile = profileFor(s, op.target, p.path);
    const { proof, prefix } = await qualifyCodeBytes({ store: s.store, qa: s.teamCssQa, op, current, profile, sourceReview: git, authorize: check });
    await currentFile();
    op[prefix + 'Proof'] = proof;
    const fresh = async () => {
      await check();
      requireThat(proof.claims.expires_at * 1000 > Date.now(), 'QA_EXPIRED', 'The protected receipt expired.');
    };
    await fresh();
    if (git) {
      op.proposal = await s.teamCssSource.propose({ repository: p.source.repository.slice('https://github.com/'.length),
        branch: p.source.branch, path: p.repositoryPath, expectedSha256: p.beforeSha256, content: p.content, operationId: op.id,
        reason: 'Scoped theme stylesheet request', actor, requiredBase: p.source.commit, reviewProof: proof },
      fresh, state => { op.sourceProgress = state; s.store.save(op); });
      s.store.save(op);
      await s.teamCssSource.verifyOpenProposal(op.proposal, fresh);
      await fresh();
    }
    op.status = git ? 'pull_request_open' : 'requested';
    s.store.audit(actor, op.target, op.id, 'css:request', op.status);
  } catch (error) {
    op.status = op.sourceProgress ? 'source_uncertain' : ((op.sourceQaProgress || op.qaProgress) && !op.sourceQaTicket && !op.qaTicket ? 'qa_uncertain' : 'blocked');
    op.error = safeError(error);
    s.store.audit(actor, op.target, op.id, 'css:request', op.status);
  }
  s.store.save(op);
}
