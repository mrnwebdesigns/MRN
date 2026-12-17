import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { stylesheetFiles, stylesheetProofContracts } from '../stylesheet-routes.mjs';

const css = Buffer.from('body { color: rgb(1, 2, 3); }');
const record = { sha256: createHash('sha256').update(css).digest('hex'), bytes: css.length };
const sources = ['style.css', 'home-qualified.css', 'home-shell.css', 'page-shell.css', 'insights-shell.css'];
const manifest = {
  slug: 'fixture', public_path: 'mrn-assets/fixture/' + 'b'.repeat(64),
  assets: Object.fromEntries(sources.map(source => [source, { file: source.replace('.css', '.min.css'), ...record }])),
  static_files: Object.fromEntries(sources.map(source => [source.replace('.css', '.min.css'), record])),
  stylesheet_routes: {
    '/': ['home-qualified.css', 'home-shell.css', 'style.css'],
    '/page/': ['page-shell.css', 'style.css'],
    '/insights/': ['insights-shell.css', 'style.css'],
  },
};
const origin = 'https://example.org';

test('only exact declared routes become alternatives; undeclared routes keep required full CSS', () => {
  const urls = ['/', '/page/', '/insights/', '/other/', '/page'].map(route => origin + route);
  const contracts = stylesheetProofContracts(manifest, urls);
  assert.deepEqual(contracts, {
    stylesheets: {
      [urls[3]]: ['style.min.css'],
      [urls[4]]: ['style.min.css'],
    },
    stylesheet_alternatives: {
      [urls[0]]: ['home-qualified.min.css', 'home-shell.min.css', 'style.min.css'],
      [urls[1]]: ['page-shell.min.css', 'style.min.css'],
      [urls[2]]: ['insights-shell.min.css', 'style.min.css'],
    },
  });
  assert.deepEqual(stylesheetFiles(manifest, urls[0]), contracts.stylesheet_alternatives[urls[0]],
    'legacy lookup preserves all filenames without changing consumer semantics');
  assert.deepEqual(stylesheetProofContracts({ ...manifest, stylesheet_routes: undefined }, [urls[0]]),
    { stylesheets: { [urls[0]]: ['style.min.css'] } });
  assert.deepEqual(stylesheetProofContracts(manifest, [urls[0]]),
    { stylesheet_alternatives: { [urls[0]]: contracts.stylesheet_alternatives[urls[0]] } });
  for (const routes of [{ '/': [] }, { '/': ['missing.css'] }, { '/page/../': ['style.css'] },
    { '/?query': ['style.css'] }, { '/': ['style.css', 'style.css'] }]) {
    assert.throws(() => stylesheetProofContracts({ ...manifest, stylesheet_routes: routes }, urls), /Invalid stylesheet route/);
  }
});

test('deployment wrapper forwards mixed contracts and propagates the QA result', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mrn-wrapper-proof-'));
  try {
    await mkdir(path.join(root, 'qa/tools'), { recursive: true });
    await writeFile(path.join(root, 'qa/tools/verify-release.mjs'), 'process.exitCode = 7;\n');
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    const urls = [origin + '/', origin + '/other/'];
    const receipt = {
      status: 'public-verified', current: { release_id: 'a'.repeat(64) },
      source_sha: 'c'.repeat(40), artifact_sha256: 'd'.repeat(64), url: origin,
      activation: { cache: { pages: [...urls, urls[0]].map(url => ({ url })) } },
    };
    await writeFile(path.join(root, 'receipt.json'), JSON.stringify(receipt));
    const child = spawn(process.execPath, [fileURLToPath(new URL('../verify_browser_assets.mjs', import.meta.url)),
      path.join(root, 'manifest.json'), path.join(root, 'receipt.json'), path.join(root, 'proof')],
      { env: { ...process.env, MRN_QA_ENGINE_ROOT: path.join(root, 'qa') }, stdio: 'pipe' });
    let errors = '';
    child.stderr.on('data', data => { errors += data; });
    assert.equal((await once(child, 'close'))[0], 7, errors);
    const input = JSON.parse(await readFile(path.join(root, 'proof/proof-request.json'), 'utf8'));
    assert.deepEqual(input.urls, urls);
    assert.deepEqual(input.stylesheets, { [urls[1]]: ['style.min.css'] });
    assert.deepEqual(input.stylesheet_alternatives, { [urls[0]]: ['home-qualified.min.css', 'home-shell.min.css', 'style.min.css'] });
    assert.deepEqual(input.assets, manifest.static_files);
    assert.equal(input.asset_prefix, '/wp-content/' + manifest.public_path + '/');
    assert.equal(input.source_sha, receipt.source_sha);
    assert.equal(input.artifact_sha256, receipt.artifact_sha256);
    assert.equal(input.release_id, receipt.current.release_id);
  } finally { await rm(root, { recursive: true, force: true }); }
});

// The pinned QA Engine owns the browser assertions. An explicit local checkout
// enables these end-to-end contract fixtures without duplicating its verifier.
const qaRoot = process.env.MRN_RELEASE_TEST_QA_ROOT;
for (const mode of ['native', 'missing', 'stale', 'unapproved', 'unapplied', 'corrupt']) {
  test('Stack route handoff with real QA Chromium: ' + mode, { skip: !qaRoot, timeout: 90_000 }, async () => {
    const { verifyRelease } = await import(pathToFileURL(path.resolve(qaRoot, 'lib/release/verify.mjs')));
    const require = createRequire(path.resolve(qaRoot, 'package.json'));
    const playwright = require('@playwright/test');
    const prefix = '/wp-content/' + manifest.public_path + '/';
    const server = createServer((request, response) => {
      if (request.url.startsWith('/wp-content/')) {
        response.writeHead(200, { 'Content-Type': 'text/css' });
        response.end(mode === 'corrupt' ? 'body { color: red; }' : css);
        return;
      }
      response.writeHead(200, { 'Content-Type': 'text/html', 'X-MRN-Site-Release': 'a'.repeat(64) });
      const file = request.url === '/' ? 'home-shell.min.css' : request.url === '/page/' ? 'page-shell.min.css' :
        request.url === '/insights/' ? 'insights-shell.min.css' : 'style.min.css';
      const href = mode === 'stale' ? '/wp-content/mrn-assets/fixture/old/' + file :
        prefix + (mode === 'unapproved' ? 'home-qualified.min.css' : file);
      response.end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Proof</title>' +
        (mode === 'missing' ? '' : '<link rel="stylesheet" ' + (mode === 'unapplied' ? 'media="not all" ' : '') + 'href="' + href + '">') +
        '<main><h1>Fixture</h1></main></html>');
    });
    const output = await mkdtemp(path.join(tmpdir(), 'mrn-native-proof-'));
    try {
      server.listen(0, '127.0.0.1'); await once(server, 'listening');
      const fixtureOrigin = 'http://127.0.0.1:' + server.address().port;
      // An unapproved manifest sheet can match its bytes but must not satisfy
      // the route. Use /page/ so the home-qualified sheet is never approved.
      const urls = (mode === 'native' ? ['/', '/page/', '/insights/', '/other/'] : ['/page/'])
        .map(route => fixtureOrigin + route);
      const input = { schema: 'mrn.release-proof/v1', source_sha: 'c'.repeat(40), artifact_sha256: 'd'.repeat(64),
        release_id: 'a'.repeat(64), origin: fixtureOrigin, urls, asset_prefix: prefix,
        owned_prefixes: ['/wp-content/mrn-assets/fixture/'], assets: manifest.static_files,
        ...stylesheetProofContracts(manifest, urls) };
      const proof = await verifyRelease(input, output, playwright, { intervalMs: 0 });
      assert.equal(proof.status, mode === 'native' ? 'passed' : 'failed');
      assert.equal(proof.rows.length, urls.length * 6);
      if (mode === 'native') {
        for (const row of proof.rows) assert.deepEqual(row.errors, []);
      } else {
        assert.ok(proof.rows.every(row => row.errors.includes('released-stylesheet-not-applied')), JSON.stringify(proof.rows));
        if (mode === 'corrupt') assert.ok(proof.rows.every(row => row.errors.includes('owned-asset-checksum-mismatch')));
      }
    } finally {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      await rm(output, { recursive: true, force: true });
    }
  });
}
