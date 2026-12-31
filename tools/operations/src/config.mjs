import { z } from 'zod';
import { admittedWorkspaceActor } from './auth.mjs';
import { consumeStaffReceipt } from './delegated-mainwp.mjs';
import { isAbsolute } from 'node:path';
import { absoluteUrl, readJson, Registry, requireThat, sha, policySchema } from './contracts.mjs';
import { teamCssPath } from './code.mjs';
import { codePolicySchema } from './code-qa.mjs';
import { contentQaPolicySchema } from './content-qa.mjs';
import { delegationIssuer } from './delegation.mjs';

const absolute = z.string().refine(isAbsolute, 'Use an absolute service path.');
const secureUrl = absoluteUrl.refine(s => { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash; });
export const configSchema = z.object({
  version: z.literal(1), publicUrl: secureUrl.refine(s => new URL(s).pathname === '/mcp'),
  listen: z.object({ host: z.literal('127.0.0.1'), port: z.number().int().min(1024).max(65535) }).strict(),
  auth: z.object({ issuer: secureUrl, audience: z.string().min(1), jwksUrl: secureUrl, verifiedEmailClaims: z.boolean().default(false),
    googleWorkspace: z.object({ connectionId: z.string().regex(/^con_[A-Za-z0-9]+$/),
      admitActiveStaff: z.literal('mrnwebdesigns.com').optional() }).strict().optional(),
  }).strict(),
  allowedOrigins: z.array(secureUrl).default([]),
  registryPath: absolute.optional(), policyPath: absolute, qualificationsPath: absolute, stateDir: absolute, repositoryRoot: absolute,
  discovery: z.object({ localHubRoots: z.array(absolute).max(10).default([]) }).strict().optional(),
  recoveryEvidencePath: absolute.optional(),
  artifactRoots: z.array(absolute).min(1), writesEnabled: z.boolean().default(false), readOnlySurface: z.boolean().default(false), editorialSurface: z.boolean().default(false),
  readOnlyCodeInspection: z.boolean().default(true),
  teamEditorial: z.boolean().default(false),
  teamCssRequests: z.object({ policyPath: absolute }).strict().optional(),
  sourceRepositories: z.record(z.string(), absolute),
  delegation: z.object({ keyId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), privateKeyPath: absolute }).strict().optional(),
  content: z.object({ restKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*$/) }).strict().optional(),
  github: z.object({ appId: z.string().regex(/^[0-9]+$/), installationId: z.number().int().positive().safe(), privateKeyPath: absolute,
    repositories: z.record(z.string().regex(/^mrnwebdesigns\/[A-Za-z0-9_-]+$/), z.number().int().positive().safe()) }).strict().optional(),
  code: z.object({ policyPath: absolute }).strict().optional(),
  contentEdits: z.object({ policyPath: absolute }).strict().optional(),
  contentAccess: z.boolean().default(false),
  emailAudit: z.object({ enginePath: absolute, engineSha256: sha }).strict().optional(),
  mainwp: z.object({ command: absolute, args: z.array(z.string()).min(1), cwd: absolute,
    envRefs: z.record(z.string(), z.object({ env: z.string() }).strict()) }).strict(),
  qa: z.object({ executable: absolute }).strict().optional(),
}).strict().refine(config => config.auth.audience === config.publicUrl, { path: ['auth', 'audience'], message: 'The access-token audience must equal the published MCP resource URL.' })
  .refine(config => !(config.teamEditorial || config.teamCssRequests) || config.editorialSurface,
    { path: ['editorialSurface'], message: 'Team requests require the isolated, individually authorized editorial catalog.' })
  .refine(config => !config.auth.googleWorkspace?.admitActiveStaff
    || ((config.readOnlySurface || config.editorialSurface) && !config.readOnlyCodeInspection),
    { path: ['auth', 'googleWorkspace'], message: 'Workspace staff admission is limited to the delegated reader and editorial catalogs without general code access.' })
  .refine(config => !config.readOnlySurface || Boolean(config.auth.googleWorkspace && config.delegation && !config.writesEnabled
    && !config.github && !config.contentAccess && !config.emailAudit && !config.content),
  { path: ['readOnlySurface'], message: 'The read-only release needs signed individual Google delegation and excludes write, raw REST, audit-export and worker capabilities.' })
  .refine(config => !config.editorialSurface || Boolean(!config.readOnlySurface && config.auth.googleWorkspace && config.delegation
    && config.github && config.contentEdits && !config.code && !config.content && !config.contentAccess && !config.emailAudit && !config.qa
    && config.readOnlyCodeInspection === false),
    { path: ['editorialSurface'], message: 'Editorial publication requires individual Google delegation, protected content QA and withheld code, REST, worker and repair capabilities.' })
  .refine(config => config.readOnlySurface || config.editorialSurface || config.readOnlyCodeInspection,
    { path: ['readOnlyCodeInspection'], message: 'Code inspection can be withheld only on the read-only or editorial surface.' })
  .refine(config => Boolean(config.delegation) === Boolean(config.auth.googleWorkspace) && (!config.auth.googleWorkspace || config.auth.verifiedEmailClaims),
    { path: ['delegation'], message: 'Google-only membership and request delegation must be enabled together with verified resource-bound claims.' })
  .refine(config => !config.content || Boolean(config.auth.googleWorkspace),
    { path: ['content'], message: 'Native content access requires Google-only live staff authorization.' })
  .refine(config => !config.emailAudit || Boolean(config.delegation && config.auth.googleWorkspace),
    { path: ['emailAudit'], message: 'Hosted audits require Google-only live staff authorization and signed delegation.' })
  .refine(config => Boolean(config.code || config.contentEdits) === Boolean(config.github) && (!(config.code || config.contentEdits) || Boolean(config.auth.googleWorkspace)),
    { path: ['code'], message: 'Code/content workflows require Google delegation and the central GitHub App configuration together.' })
  .refine(config => !config.contentAccess || (Boolean(config.contentEdits && config.delegation && config.auth.googleWorkspace)
    && new URL(config.publicUrl).origin === delegationIssuer),
  { path: ['contentAccess'], message: 'Private content access requires the existing MRN origin, Google delegation and content workflow configuration.' });
export function loadConfig(file) {
  const config = configSchema.parse(readJson(file));
  requireThat(config.auth.googleWorkspace && config.delegation, 'AUTH_CONFIG',
    'Hosted Operations requires current Google Workspace verification and signed individual delegation, including read-only access.');
  requireThat(new URL(config.auth.jwksUrl).origin === new URL(config.auth.issuer).origin, 'AUTH_CONFIG', 'Pin JWKS to the configured issuer origin.');
  const { connectionId, admitActiveStaff } = config.auth.googleWorkspace;
  const registry = new Registry(() => config.registryPath ? readJson(config.registryPath) : { version: 1, websites: [] },
    () => readJson(config.policyPath), { approvedTeam: true, workspaceStaff: admitActiveStaff
      ? { connectionId, confirmed: consumeStaffReceipt, admitted: actor => admittedWorkspaceActor(actor, config.auth),
        actions: config.teamCssRequests ? ['read', 'content', 'code'] : config.editorialSurface ? ['read', 'content'] : ['read'] } : null });
  registry.data();
  const policy = policySchema.parse(readJson(config.policyPath));
  if (admitActiveStaff) requireThat(!policy.emailDomains.length, 'AUTH_CONFIG', 'Remove legacy domain grants before opting into active Workspace admission.');
  if (config.auth.googleWorkspace) requireThat(policy.members.every(member => /^google-oauth2\|[0-9]{1,64}$/.test(member.subject)),
    'AUTH_CONFIG', 'The approved team roster must use immutable MRN Google subjects.');
  // Preflight and startup must validate the same files before any state is opened.
  const workflowPolicies = {
    code: config.code ? codePolicySchema.parse(readJson(config.code.policyPath)) : null,
    css: config.teamCssRequests ? codePolicySchema.parse(readJson(config.teamCssRequests.policyPath)) : null,
    content: config.contentEdits ? contentQaPolicySchema.parse(readJson(config.contentEdits.policyPath)) : null,
  };
  requireThat(!config.editorialSurface || (workflowPolicies.content?.approval && !workflowPolicies.content.approval.mode),
    'CONTENT_APPROVAL_POLICY', 'Hosted editorial publication requires the existing production approval route; disposable owner automation cannot authorize it.');
  if (workflowPolicies.css) {
    const entries = new Set();
    for (const profile of workflowPolicies.css.profiles) for (const path of profile.paths) {
      const entry = JSON.stringify([profile.siteUrl, path]);
      requireThat(teamCssPath.safeParse(path).success && !entries.has(entry), 'CSS_POLICY',
        'Each team style request needs one unique site and theme stylesheet binding.');
      entries.add(entry);
    }
    requireThat(entries.size > 0, 'CSS_POLICY', 'Enroll an exact theme stylesheet before enabling team style requests.');
  }
  const repositories = new Set(Object.values(workflowPolicies).filter(Boolean).map(policy => policy.repository));
  const contentApproval = workflowPolicies.content?.approval;
  if (contentApproval) {
    requireThat(config.github.repositories[contentApproval.repository] === contentApproval.repositoryId,
      'GITHUB_CONFIG', 'Pin the exact public approval repository before content QA dispatch.');
    repositories.add(contentApproval.repository);
  }
  for (const profile of (workflowPolicies.code || workflowPolicies.css)?.profiles || [])
    if (profile.source.mode === 'git') repositories.add(profile.source.repository.slice('https://github.com/'.length));
  for (const repository of repositories)
    requireThat(Object.hasOwn(config.github.repositories, repository), 'GITHUB_CONFIG', 'Pin every configured workflow and source repository identity.');
  return { config, registry, workflowPolicies };
}
