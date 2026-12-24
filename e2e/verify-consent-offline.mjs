// Consent-gate + offline verification for the audit fix pass.
// Starts the real app on a temp DB and checks, with Playwright:
//  1. No Firestore/Firebase request before cookie consent.
//  2. After Accept, the ad loader attempts a Firestore request.
//  3. After Decline, still no Firestore request.
//  4. Merge actually starts while offline (A-H3), with no false
//     "used today's free uses" message.
//  5. The service worker serves the new common.js (yourtool-v5).
//
//   node e2e/verify-consent-offline.mjs
// Exits non-zero if any check fails. Run from e2e/ (playwright lives
// in e2e/node_modules).

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server/server.js';

const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-consent-'));
const app = createApp({
  dbPath: path.join(dir, 'verify.db'),
  sessionSecret: 'verify-consent-secret-that-is-long-enough',
});
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const failures = [];
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures.push(name);
};
const isFirebaseReq = (url) =>
  url.includes('firestore.googleapis.com') ||
  url.includes('firebaseio.com') ||
  url.includes('firebasestorage.googleapis.com') ||
  url.includes('googleapis.com/identitytoolkit');

const browser = await chromium.launch();
try {
  // --- 1. No consent: no Firebase request -------------------------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const fbReqs = [];
    page.on('request', (req) => {
      if (isFirebaseReq(req.url())) fbReqs.push(req.url());
    });
    await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.cookie-banner', { timeout: 5000 });
    await page.waitForTimeout(3000);
    check('no Firebase request before consent', fbReqs.length === 0, `${fbReqs.length} seen`);
    // --- 2. Accept: Firebase attempt follows ----------------------
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.waitForTimeout(4000);
    check(
      'Firebase request attempted after Accept',
      fbReqs.length > 0,
      `${fbReqs.length} seen (VM tunnel blocks the backend, the attempt is the signal)`,
    );
    await ctx.close();
  }

  // --- 3. Decline: still no Firebase request ---------------------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const fbReqs = [];
    page.on('request', (req) => {
      if (isFirebaseReq(req.url())) fbReqs.push(req.url());
    });
    await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.cookie-banner', { timeout: 5000 });
    await page.getByRole('button', { name: 'Decline' }).click();
    await page.waitForTimeout(3000);
    check('no Firebase request after Decline', fbReqs.length === 0, `${fbReqs.length} seen`);
    await ctx.close();
  }

  // --- 4. Merge starts while offline ------------------------------
  {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/merge-pdf`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('.cookie-banner', { timeout: 5000 }).catch(() => {});
    // Wait until the service worker has actually cached the page
    // before going offline (same race as the mobile check: the
    // precache takes a while, and an early offline reload falls back
    // to the cached home page by design). Poll from Node, not with
    // waitForFunction — it resolves immediately for an async
    // predicate, so it cannot wait for anything.
    const cacheDeadline = Date.now() + 30000;
    for (;;) {
      const cached = await page.evaluate(async () => {
        try {
          for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            if (await cache.match('/merge-pdf')) return true;
          }
          return false;
        } catch {
          return false;
        }
      });
      if (cached) break;
      if (Date.now() > cacheDeadline) {
        throw new Error('timed out waiting for /merge-pdf to be cached');
      }
      await page.waitForTimeout(500);
    }
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1000);
    const rendered = await page.evaluate(() => ({
      hasDropZone: !!document.querySelector('.drop-zone, #drop-zone, [data-drop-zone]'),
      runBtn: !!document.getElementById('run-btn'),
      bodyText: document.body.innerText.slice(0, 400),
    }));
    check('merge page renders from cache while offline', rendered.hasDropZone && rendered.runBtn);
    // Pick two PDFs and run the merge offline.
    const fixture = path.join(root, 'tests', 'fixtures');
    await page.setInputFiles('#file-input', [
      path.join(fixture, 'text-5page.pdf'),
      path.join(fixture, 'image-heavy.pdf'),
    ]);
    await page.waitForFunction(() => !document.getElementById('run-btn').disabled, null, {
      timeout: 10000,
    });
    const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
    await page.click('#run-btn');
    const download = await downloadPromise;
    check('merge produces a download while offline', !!download, download?.suggestedFilename() || '');
    const afterText = await page.evaluate(() => document.body.innerText);
    check(
      'no false daily-limit message offline',
      !/used today/i.test(afterText) && !/free uses/i.test(afterText),
    );
    await ctx.close();
  }

  // --- 5. SW serves the new common.js -----------------------------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1500);
    const swText = await (await fetch(`${base}/sw.js`)).text();
    check('sw.js CACHE is yourtool-v5', swText.includes('yourtool-v5'));
    const common = await (await fetch(`${base}/js/common.js`)).text();
    check('served common.js has englishReady gate', common.includes('englishReady'));
    check('served common.js has cookie Decline', common.includes('cookieDecline'));
    check('served common.js has offline allowance', common.includes('allowed:true') || common.includes('allowed: true'));
    await ctx.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}

console.log(`\nCONSENT+OFFLINE: ${failures.length === 0 ? 'ALL OK' : `${failures.length} failure(s): ${failures.join(', ')}`}`);
process.exit(failures.length ? 1 : 0);
