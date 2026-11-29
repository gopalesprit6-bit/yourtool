// The VM's test browser cannot reach the Firestore backend (the
// egress proxy blocks it) — the ad panel is designed to render
// nothing when Firestore is unreachable, so those errors are a
// known environment artifact, not a site bug. They are counted
// separately and never fail the check.
const KNOWN_ENV_NOISE = [
  'firestore.googleapis.com',
  'cleardot.gif',
  'ERR_TUNNEL_CONNECTION_FAILED',
  '@firebase/firestore',
];
const isEnvNoise = (text) => KNOWN_ENV_NOISE.some((part) => text.includes(part));
//
//   node ~/workspace/pdfkaro-ops/mobile-check.mjs
// Screenshots land in ~/workspace/pdfkaro-ops/mobile-shots/.

import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server/server.js';

const shotsDir = path.join(
  process.env.HOME || '/home/hatch',
  'workspace/pdfkaro-ops/mobile-shots',
);
await mkdir(shotsDir, { recursive: true });

const dir = await mkdtemp(path.join(os.tmpdir(), 'pdfkaro-mobile-'));
const dbPath = path.join(dir, 'mobile-check.db');
const app = createApp({
  dbPath,
  sessionSecret: 'mobile-check-secret-that-is-long-enough',
});
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

const viewports = [
  { name: 'iphone14', width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'android-small', width: 360, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'iphone-se', width: 320, height: 568, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: 'tablet', width: 768, height: 1024, isMobile: false, hasTouch: true, deviceScaleFactor: 2 },
];

const pages = [
  { name: 'home', url: '/' },
  { name: 'merge', url: '/merge-pdf' },
  { name: 'pdf-to-word', url: '/pdf-to-word' },
  { name: 'convert-hub', url: '/tools/convert.html' },
  { name: 'account', url: '/account.html' },
  { name: 'contact', url: '/contact.html' },
];

const browser = await chromium.launch();
const problems = [];
const notes = [];

for (const vp of viewports) {
  for (const p of pages) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      deviceScaleFactor: vp.deviceScaleFactor,
    });
    const page = await context.newPage();
    const errors = [];
    const failedReqs = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));
    page.on('requestfailed', (req) =>
      failedReqs.push(`${req.url()} :: ${req.failure()?.errorText || ''}`),
    );
    const label = `${vp.name} ${p.name}`;
    try {
      await page.goto(`${base}${p.url}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(800);
      const metrics = await page.evaluate(() => ({
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body ? document.body.scrollWidth : 0,
        title: document.title,
      }));
      // The cookie banner must show real translated text, never raw
      // i18n keys (a regression seen 29 Nov 2026: the banner was built
      // before the language strings arrived). Wait for it briefly.
      let bannerText = '';
      try {
        await page.waitForSelector('.cookie-banner', { timeout: 5000 });
        bannerText = await page.evaluate(
          () => document.querySelector('.cookie-banner')?.textContent || '',
        );
      } catch {
        bannerText = ''; // banner absent (e.g. choice already stored)
      }
      const realErrors = errors.filter((e) => !isEnvNoise(e));
      const realFailedReqs = failedReqs.filter((r) => !isEnvNoise(r));
      const envNoiseCount = errors.length - realErrors.length + failedReqs.length - realFailedReqs.length;
      const overflow = Math.max(metrics.scrollWidth, metrics.bodyScrollWidth) - metrics.innerWidth;
      const shot = path.join(shotsDir, `${vp.name}-${p.name}.png`);
      await page.screenshot({ path: shot });
      const status = overflow > 1 ? 'OVERFLOW' : 'ok';
      console.log(
        `${status}  ${label}  width=${metrics.innerWidth} scrollWidth=${metrics.scrollWidth} overflow=${overflow}px  errors=${realErrors.length} failedReqs=${realFailedReqs.length} envNoise=${envNoiseCount} banner=${bannerText ? 'shown' : 'absent'}`,
      );
      if (overflow > 1) {
        problems.push(`${label}: horizontal overflow ${overflow}px`);
        // Find the widest offending elements.
        const wide = await page.evaluate(() => {
          const vw = window.innerWidth;
          const out = [];
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width > vw + 1 || r.right > vw + 1) {
              out.push(
                `${el.tagName}.${String(el.className).split(' ')[0]} w=${Math.round(r.width)} right=${Math.round(r.right)}`,
              );
            }
          }
          return out.slice(0, 8);
        });
        for (const w of wide) console.log(`      wide: ${w}`);
      }
      if (bannerText && bannerText.includes('common.cookie')) {
        problems.push(`${label}: cookie banner shows raw i18n keys: ${bannerText.slice(0, 120)}`);
      }
      if (realErrors.length) {
        problems.push(`${label}: ${realErrors.length} console error(s): ${realErrors.slice(0, 3).join(' | ')}`);
      }
      if (realFailedReqs.length) {
        problems.push(`${label}: ${realFailedReqs.length} failed request(s): ${realFailedReqs.slice(0, 3).join(' | ')}`);
      }
    } catch (err) {
      console.log(`FAIL  ${label} -> ${err.message}`);
      problems.push(`${label}: load failed — ${err.message}`);
    } finally {
      await context.close();
    }
  }
}

// Dark mode spot-check on the homepage (iPhone width).
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(shotsDir, 'iphone14-home-dark.png') });
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  console.log(`dark-mode homepage: data-theme=${theme}`);
  await context.close();
} catch (err) {
  console.log(`dark-mode check failed: ${err.message}`);
}

// Offline check (A-H3): a browser tool must keep working with the
// network off — the offline banner promises it, and checkToolUse no
// longer refuses the run offline. Visit the merge page once online
// so the service worker caches it, then reload with the network off
// and confirm the page still renders from cache with its Run button
// usable, instead of a limit error.
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(`${base}/merge-pdf`, { waitUntil: 'networkidle', timeout: 30000 });
  // Wait until the service worker has actually cached the page. The
  // precache of the shell entries takes a while on a slow machine,
  // and going offline before it finishes falls back to the cached
  // home page instead (by design). Poll from Node: Playwright's
  // waitForFunction resolves immediately for an async predicate
  // (it treats the returned Promise as truthy), so poll with
  // evaluate() here instead.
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
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(800);
  const offline = await page.evaluate(() => ({
    onLine: navigator.onLine,
    title: document.title,
    // The Run button starts disabled until two files are picked, so
    // presence (not enabled state) is what this check can assert.
    hasRunBtn: !!document.getElementById('run-btn'),
    hasDropZone: !!document.getElementById('drop-zone'),
    bodyText: document.body ? document.body.innerText : '',
  }));
  const realErrors = errors.filter((e) => !isEnvNoise(e));
  console.log(
    `offline merge: onLine=${offline.onLine} title=${JSON.stringify(offline.title)} hasRunBtn=${offline.hasRunBtn} hasDropZone=${offline.hasDropZone} errors=${realErrors.length}`,
  );
  if (offline.onLine !== false) problems.push('offline merge: navigator.onLine is not false with the network off');
  if (!offline.title) problems.push('offline merge: page did not render from cache while offline');
  if (!offline.hasRunBtn || !offline.hasDropZone) problems.push('offline merge: tool UI missing while offline');
  if (offline.bodyText.includes("used today's 5 free uses")) {
    problems.push('offline merge: page shows the false daily-limit message while offline');
  }
  if (realErrors.length) problems.push(`offline merge: ${realErrors.length} page error(s): ${realErrors.slice(0, 3).join(' | ')}`);
  await context.close();
} catch (err) {
  console.log(`offline check failed: ${err.message}`);
  problems.push(`offline merge: check failed — ${err.message}`);
}

await browser.close();
await new Promise((resolve) => server.close(resolve));
await rm(dir, { recursive: true, force: true });

console.log(`\nMOBILE CHECK: ${problems.length === 0 ? 'ALL OK' : `${problems.length} problem(s)`}`);
for (const p of problems) console.log(` - ${p}`);
process.exit(problems.length ? 1 : 0);
