// Operator-only preparation from the reviewed runner checkout and native DB
// task bindings. No network, signing, credentials or service configuration.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { TextDecoder } from 'node:util';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { digest, httpsUrl, registrySchema, requireThat, sha } from './contracts.mjs';
import { contentSame, contentProfileSchema, contentTargetSchema } from './content-contract.mjs';
import { delegationDigest } from './delegation.mjs';

const id = z.number().int().positive().safe();
const target = z.object({ kind: z.literal('post'), post_type: z.enum(['page', 'post']), post_id: id,
  field: z.enum(['post_title', 'post_content', 'post_excerpt']) }).strict();
const origin = httpsUrl.refine(url => /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url)
  && new URL(url).origin === url && !/\.(?:invalid|localhost)$/.test(url));
const manifest = z.object({ schema: z.literal(1), targets: z.array(z.object({
  site_id: id, site_url: origin, target, profile_sha256: sha, registry_sha256: sha, transport_sha256: sha,
}).strict()).max(1000) }).strict();
const bindings = z.array(z.object({ site_id: id, environment: z.literal('production'), url: z.string(),
  task_id: id, mechanism_sha256: sha, empty_memory_ddl_sha256: sha.optional() }).strict()).min(1).max(100);

function check(value) {
  requireThat(value, 'EDITORIAL_ENROLLMENT', 'Production registry, native task and reviewed QA target must agree exactly.');
}

function metadata(root, relative, expected, limit = 65536) {
  const path = resolve(root, relative);
  check(realpathSync(path) === path && path.startsWith(root + '/'));
  for (let parent = dirname(path); parent !== root; parent = dirname(parent)) {
    const dir = lstatSync(parent);
    check(dir.isDirectory() && dir.uid === process.getuid() && !(dir.mode & 0o022));
  }
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid() && stat.size > 0 && stat.size <= limit && !(stat.mode & 0o022));
    const bytes = readFileSync(fd);
    check(bytes.length === stat.size && (!expected || digest(bytes) === expected));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const value = JSON.parse(text);
    if (relative === 'profiles/owner-content-targets.json') check([JSON.stringify(value), JSON.stringify(value, null, 2)].includes(text.trim()));
    return value;
  } finally { closeSync(fd); }
}

// Produces review fragments only. The provider independently validates the
// signed profile, live task and recovery mechanism at operation time.
export function prepareEditorialPortfolio(runner, production) {
  const root = realpathSync(runner);
  const { targets } = manifest.parse(metadata(root, 'profiles/owner-content-targets.json', null, 1048576));
  const websites = [], gatewayProfiles = [], providerProfiles = [], providerPins = {}, recoverySites = {};
  const sites = new Set(), tasks = new Set(), urls = new Set(), paths = new Set();
  for (const binding of bindings.parse(production)) {
    const { site_id: siteId, url: stored, task_id: taskId, mechanism_sha256: mechanism } = binding;
    const url = origin.parse(stored.replace(/\/$/, ''));
    check(!sites.has(siteId) && !tasks.has(taskId) && !urls.has(url));
    sites.add(siteId); tasks.add(taskId); urls.add(url);
    const selected = targets.filter(t => t.site_id === siteId || t.site_url === url);
    check(selected.length && providerProfiles.length + selected.length <= 100);
    const pins = [];
    for (const entry of selected) {
      check(entry.site_id === siteId && entry.site_url === url);
      const record = contentTargetSchema.parse(entry.target);
      const dir = 'profiles/owner-' + siteId + '-' + record.post_id + '-' + record.field + '/';
      check(!paths.has(dir)); paths.add(dir);
      const enrolled = metadata(root, dir + 'enrollment.json', entry.registry_sha256);
      metadata(root, dir + 'transport.json', entry.transport_sha256, 32768);
      const policy = metadata(root, dir + 'policy.json');
      check(enrolled.enabled === true && enrolled.kind === 'mrn-owner-content-enrollment-v1' && enrolled.schema === 1
        && enrolled.profile_sha256 === entry.profile_sha256 && policy.enabled === true
        && policy.schema === 1 && policy.repository === 'mrnwebdesigns/mrn-code-qa-runner' && policy.repository_id === 1416143362
        && policy.owner_content_enrollment?.path === dir + 'enrollment.json'
        && policy.owner_content_enrollment.sha256 === entry.registry_sha256
        && policy.approval?.environment === 'mrn-content-approval' && !Object.hasOwn(policy.approval, 'mode')
        && Array.isArray(policy.profiles) && policy.profiles.length === 1);
      const [profile] = policy.profiles;
      check(delegationDigest(profile) === entry.profile_sha256 && [enrolled, profile].every(v =>
        v.site_id === siteId && v.site_url === url && contentSame(v.target, record)));
      const descriptor = contentProfileSchema.parse(profile.descriptor);
      check(descriptor.ownership === 'wordpress-post' && descriptor.requires_render_assertions === true
        && descriptor.runtime_url === 'https://mrn-qa.internal:9443' && contentSame(descriptor.covered_fields, [record.field])
        && !gatewayProfiles.some(p => p.siteUrl === url && contentSame(p.profile, descriptor)));
      const selector = z.string().min(1).max(256).parse(profile.selector);
      gatewayProfiles.push({ siteUrl: url, profile: descriptor, targets: [{ target: record, selector }] });
      pins.push(entry.profile_sha256); providerProfiles.push(profile);
    }
    recoverySites[siteId] = { url: stored, task_id: taskId, mechanism_sha256: mechanism };
    // Only host policy can pin a schema. The provider must still prove the table is empty.
    if (binding.empty_memory_ddl_sha256 !== undefined) {
      recoverySites[siteId].empty_memory_ddl_sha256 = binding.empty_memory_ddl_sha256;
    }
    providerPins[siteId] = { url, profiles: pins };
    websites.push({ id: 'site-' + digest(url).slice(0, 24), name: new URL(url).hostname,
      environments: [{ name: 'production', url, mainwpSiteId: siteId, management: 'mainwp', backup: 'mainwp-native', sources: ['mainwp'] }] });
  }
  return { registry: registrySchema.parse({ version: 1, websites }), gatewayProfiles, providerPins, providerProfiles, recoverySites };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv.length === 5);
    const [, , runner, sites, output] = process.argv;
    const report = prepareEditorialPortfolio(runner, JSON.parse(readFileSync(sites, 'utf8')));
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  } catch {
    process.stderr.write('Portfolio preparation refused. Verify runner pins, production bindings and unused output path.\n');
    process.exitCode = 1;
  }
}
