#!/usr/bin/env node
// Check browser-runner access to the current Live pages before changing them.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { paceBrowser } from './release_v1/browser.mjs';

export async function verifyBrowserAccess({ origin, urls }, playwright) {
  const browser = await playwright.chromium.launch();
  const rows = [];
  try {
    for (const device of ['Desktop Chrome', 'iPad Pro 11', 'iPhone 13']) {
      const context = await browser.newContext({
        ...playwright.devices[device], reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      try {
        const observe = await paceBrowser(context, [origin], { documentOnly: true });
        for (const url of urls) {
          const page = await context.newPage();
          let row = { url, device, http_status: null, passed: false };
          try {
            const response = await page.goto(url, { waitUntil: 'commit', timeout: 20000 });
            const headers = response?.headers() ?? {};
            row.http_status = response?.status() ?? null;
            row.passed = row.http_status === 200 && page.url() === url && headers['cf-mitigated'] !== 'challenge' &&
              /^text\/html(?:;|$)/i.test(headers['content-type'] ?? '');
            if (!row.passed) {
              if (headers['ki-edge'] || headers['x-edge-location-klb']) row.edge = 'kinsta';
              if (/^[a-f\d]{8,32}-[a-z]{3}$/i.test(headers['cf-ray'] ?? '')) row.cloudflare_ray = headers['cf-ray'];
              if (headers['cf-mitigated'] === 'challenge') row.challenge = true;
            }
          } catch {
            const { throttle } = observe();
            if (throttle) row = { ...row, http_status: throttle.status, retry_after: throttle.retry_after };
          } finally {
            await page.close();
          }
          rows.push(row);
          if (!row.passed) return { status: 'blocked', origin, rows };
        }
      } finally {
        await context.close();
      }
    }
    return { status: 'passed', origin, rows };
  } finally {
    await browser.close();
  }
}

async function main(inputPath, receiptPath) {
  const qaRoot = process.env.MRN_QA_ENGINE_ROOT;
  if (!qaRoot) throw new Error('Pinned QA Engine is required for Live browser access');
  const input = JSON.parse(await readFile(inputPath, 'utf8'));
  const origin = new URL(input.origin);
  if (origin.protocol !== 'https:' || origin.origin !== input.origin || !Array.isArray(input.urls) ||
      !input.urls.length || input.urls.some(url => {
        const parsed = new URL(url);
        return url !== origin.origin + parsed.pathname;
      })) throw new Error('Live browser access requires the exact HTTPS target and affected pages');
  const require = createRequire(path.resolve(qaRoot, 'package.json'));
  let receipt;
  try {
    receipt = await verifyBrowserAccess(input, require('@playwright/test'));
  } catch (error) {
    receipt = { status: 'blocked', origin: input.origin, diagnostic: error.name, rows: [] };
  }
  const runner = {
    name: process.env.RUNNER_NAME,
    environment: process.env.RUNNER_ENVIRONMENT,
    job: process.env.GITHUB_JOB,
    run_id: process.env.GITHUB_RUN_ID,
    run_attempt: process.env.GITHUB_RUN_ATTEMPT,
  };
  await writeFile(receiptPath, JSON.stringify({ ...receipt, runner }, null, 2) + '\n');
  if (receipt.status !== 'passed') {
    const row = receipt.rows.at(-1);
    console.error(row
      ? 'Live browser access blocked: ' + (row.http_status ?? 'navigation failed') + ' for ' + row.device + ' ' + row.url
      : 'Live browser access probe did not complete: ' + receipt.diagnostic);
    if (row?.edge === 'kinsta' && (row.http_status === 403 || row.challenge)) {
      console.error('The intended QA runner was denied at the Kinsta edge. Check its access under the site’s Kinsta bot protection policy.');
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(...process.argv.slice(2));
}
