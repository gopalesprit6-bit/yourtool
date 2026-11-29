// AdSense consent-gate verification. Starts the real app on a
// temp DB and checks, with Playwright:
//  1. Ads disabled (default): no request to any Google ad domain,
//     and every .ad-slot stays hidden with no ad unit in it.
//  2. Ads enabled + publisher set + consent Accepted: the AdSense
//     script element is inserted, the home slot is filled with the
//     home slot id (and the tool-page slot with the tool slot id),
//     and no CSP violation is reported. (The script request itself
//     may fail in the sandbox — the element and the lack of a CSP
//     block are the signal, not a successful load.)
//  3. Accepting the banner after load starts ads without a reload
//     (the pdfkaro:cookies-accepted event).
//  4. Consent Declined: no AdSense request or script element even
//     when ads are enabled.
//  5. Custom ad code: head and body snippets inject, and scripts in
//     them actually run (no publisher id needed — only the switch
//     and consent).
//  6. Admin pages never run ad code, even with consent Accepted.
//  7. The CSP header actually carries the AdSense entries.
//
//   node e2e/verify-ads.mjs
// Exits non-zero if any check fails. Run from e2e/ (playwright lives
// in e2e/node_modules).

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { createApp } from '../server/server.js';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Throwaway admin credentials, generated per run — never written
// into the repo, only into the temp .env file for setup-admin.js.
const adminPassword = `verify-ads-${randomBytes(9).toString('hex')}`;
const sessionSecret = randomBytes(24).toString('hex');

const dir = await mkdtemp(path.join(os.tmpdir(), 'pdfkaro-ads-'));
const dbPath = path.join(dir, 'verify.db');
const envPath = path.join(dir, '.env.test');
await writeFile(
  envPath,
  `ADMIN_USER=admin\nADMIN_PASSWORD=${adminPassword}\nSESSION_SECRET=${sessionSecret}\n`,
);
await run(process.execPath, ['scripts/setup-admin.js'], {
  cwd: root,
  env: { ...process.env, PDFKARO_ENV_PATH: envPath, PDFKARO_DB_PATH: dbPath },
});

const app = createApp({
  dbPath,
  sessionSecret,
});
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!ok) failures.push(name);
};
const isAdReq = (url) =>
  url.includes('googlesyndication.com') || url.includes('doubleclick.net');
const hasCspViolation = (messages) =>
  messages.some((m) => /content security policy|refused to load/i.test(m));

// Admin login, then save the AdSense settings through the same
// endpoint the admin portal uses.
async function loginAsAdmin() {
  const res = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: adminPassword }),
  });
  if (!res.ok) throw new Error(`admin login failed: ${res.status}`);
  return (res.headers.get('set-cookie') || '').split(';')[0];
}
async function saveAdSettings(cookie, body) {
  const res = await fetch(`${base}/api/admin/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`save settings failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

const browser = await chromium.launch();
try {
  // --- 0. The CSP header carries the AdSense entries --------------
  {
    const res = await fetch(`${base}/`);
    const csp = res.headers.get('content-security-policy') || '';
    check('CSP script-src allows pagead2.googlesyndication.com', csp.includes('https://pagead2.googlesyndication.com'));
    check('CSP script-src allows googleads.g.doubleclick.net', csp.includes('https://googleads.g.doubleclick.net'));
    check('CSP frame-src allows tpc.googlesyndication.com', csp.includes('https://tpc.googlesyndication.com'));
    check('CSP still has default-src self', csp.includes("default-src 'self'"));
  }

  // --- 1. Ads disabled (default): nothing loads, slots hidden ----
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const adReqs = [];
    page.on('request', (req) => {
      if (isAdReq(req.url())) adReqs.push(req.url());
    });
    for (const url of [`${base}/`, `${base}/tools/merge.html`]) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    }
    const slots = await page.evaluate(() =>
      [...document.querySelectorAll('.ad-slot')].map((el) => ({
        hidden: el.hidden,
        display: getComputedStyle(el).display,
        hasIns: !!el.querySelector('ins.adsbygoogle'),
      })),
    );
    check('no ad-domain request while disabled', adReqs.length === 0, `${adReqs.length} seen`);
    check(
      'all slots hidden with no ad unit while disabled',
      slots.length > 0 && slots.every((s) => s.hidden && s.display === 'none' && !s.hasIns),
      JSON.stringify(slots),
    );
    await ctx.close();
  }

  // Switch ads on for the remaining checks.
  const cookie = await loginAsAdmin();
  const saved = await saveAdSettings(cookie, {
    adsenseEnabled: true,
    adsensePublisherId: 'ca-pub-1234567890123456',
    adsenseAutoAds: false,
    adsenseSlotHome: '1111111111',
    adsenseSlotTool: '2222222222',
    adsenseSlotConvert: '3333333333',
    customAdCodeHead: '',
    customAdCodeBody: '',
  });
  check('settings save returns the new fields', saved.ads.adsenseEnabled === true && saved.ads.adsensePublisherId === 'ca-pub-1234567890123456');
  const site = await (await fetch(`${base}/api/site`)).json();
  check('/api/site exposes the AdSense config', site.adsense.enabled === true && site.adsense.slotHome === '1111111111');

  // --- 2. Enabled + consent Accepted: script + filled slots ------
  {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('pdfkaro_cookie_choice', 'accepted');
    });
    const page = await ctx.newPage();
    const adReqs = [];
    const consoleMsgs = [];
    page.on('request', (req) => {
      if (isAdReq(req.url())) adReqs.push(req.url());
    });
    page.on('console', (msg) => consoleMsgs.push(msg.text()));
    page.on('pageerror', (err) => consoleMsgs.push(String(err)));
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('script[src*="pagead2.googlesyndication.com"]', { state: 'attached', timeout: 15000 });
    // The slot is filled only after the loader answers (or fails) —
    // wait for the ad unit itself, not just the script element.
    await page.waitForSelector('.ad-slot ins.adsbygoogle', { state: 'attached', timeout: 30000 });
    const home = await page.evaluate(() => {
      const script = document.querySelector('script[src*="pagead2.googlesyndication.com"]');
      const slot = document.querySelector('.ad-slot');
      const ins = slot?.querySelector('ins.adsbygoogle');
      return {
        scriptSrc: script?.src || '',
        slotHidden: slot?.hidden,
        insSlot: ins?.getAttribute('data-ad-slot'),
        insClient: ins?.getAttribute('data-ad-client'),
      };
    });
    check('AdSense script element inserted', home.scriptSrc.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1234567890123456'), home.scriptSrc);
    check('home slot filled with the home slot id', home.slotHidden === false && home.insSlot === '1111111111', JSON.stringify(home));
    check('ad unit carries the publisher id', home.insClient === 'ca-pub-1234567890123456');
    check('no CSP violation in console', !hasCspViolation(consoleMsgs), consoleMsgs.filter((m) => /content security/i.test(m)).join(' | '));
    void adReqs;
    // Same visit, tool page: the tool slot id, not the home one.
    await page.goto(`${base}/tools/merge.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.ad-slot ins.adsbygoogle', { state: 'attached', timeout: 30000 });
    const tool = await page.evaluate(() => {
      const ins = document.querySelector('.ad-slot ins.adsbygoogle');
      return { slot: ins?.getAttribute('data-ad-slot'), hidden: document.querySelector('.ad-slot')?.hidden };
    });
    check('tool slot filled with the tool slot id', tool.slot === '2222222222' && tool.hidden === false, JSON.stringify(tool));
    await ctx.close();
  }

  // --- 3. Accept after load starts ads without a reload ----------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const consoleMsgs = [];
    page.on('console', (msg) => consoleMsgs.push(msg.text()));
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('.cookie-banner', { timeout: 10000 });
    const before = await page.evaluate(() => !!document.querySelector('script[src*="pagead2.googlesyndication.com"]'));
    check('no AdSense script before the banner answer', before === false);
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.waitForSelector('script[src*="pagead2.googlesyndication.com"]', { state: 'attached', timeout: 15000 });
    await page.waitForSelector('.ad-slot ins.adsbygoogle', { state: 'attached', timeout: 30000 });
    const after = await page.evaluate(() => ({
      filled: !!document.querySelector('.ad-slot ins.adsbygoogle'),
      hidden: document.querySelector('.ad-slot')?.hidden,
    }));
    check('accepting the banner fills the slot without reload', after.filled && after.hidden === false, JSON.stringify(after));
    check('no CSP violation after accept', !hasCspViolation(consoleMsgs));
    await ctx.close();
  }

  // --- 4. Consent Declined: nothing loads even when enabled ------
  {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('pdfkaro_cookie_choice', 'declined');
    });
    const page = await ctx.newPage();
    const adReqs = [];
    page.on('request', (req) => {
      if (isAdReq(req.url())) adReqs.push(req.url());
    });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);
    const state = await page.evaluate(() => ({
      script: !!document.querySelector('script[src*="pagead2.googlesyndication.com"]'),
      slots: [...document.querySelectorAll('.ad-slot')].map((el) => ({
        hidden: el.hidden,
        hasIns: !!el.querySelector('ins.adsbygoogle'),
      })),
    }));
    check('no ad-domain request after Decline', adReqs.length === 0, `${adReqs.length} seen`);
    check('no AdSense script element after Decline', state.script === false);
    check(
      'slots stay hidden and empty after Decline',
      state.slots.length > 0 && state.slots.every((s) => s.hidden && !s.hasIns),
      JSON.stringify(state.slots),
    );
    await ctx.close();
  }

  // --- 5. Custom ad code injects and its scripts actually run ----
  // Pasted code needs no publisher id and no AdSense switch — only
  // consent (see adsense.js). The head snippet sets a flag on
  // window, the body snippet adds a marker element plus its own flag.
  {
    await saveAdSettings(cookie, {
      adsenseEnabled: false,
      adsensePublisherId: '',
      adsenseAutoAds: false,
      adsenseSlotHome: '',
      adsenseSlotTool: '',
      adsenseSlotConvert: '',
      customAdCodeHead: '<script>window.__adsHeadRan = true;</script>',
      customAdCodeBody:
        '<div id="custom-ad-test">custom</div><script>window.__adsBodyRan = true;</script>',
    });
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('pdfkaro_cookie_choice', 'accepted');
    });
    const page = await ctx.newPage();
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.__adsHeadRan === true && window.__adsBodyRan === true, null, { timeout: 15000 });
    const custom = await page.evaluate(() => ({
      headRan: window.__adsHeadRan === true,
      bodyRan: window.__adsBodyRan === true,
      bodyMarker: document.getElementById('custom-ad-test')?.textContent,
    }));
    check('custom head code script runs', custom.headRan === true, JSON.stringify(custom));
    check('custom body code script runs', custom.bodyRan === true, JSON.stringify(custom));
    check('custom body markup lands in the page', custom.bodyMarker === 'custom');
    await ctx.close();
  }

  // --- 6. Admin pages never run ad code ---------------------------
  {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      localStorage.setItem('pdfkaro_cookie_choice', 'accepted');
    });
    const page = await ctx.newPage();
    const adReqs = [];
    page.on('request', (req) => {
      if (isAdReq(req.url())) adReqs.push(req.url());
    });
    await page.goto(`${base}/admin/login.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);
    const script = await page.evaluate(() => !!document.querySelector('script[src*="pagead2.googlesyndication.com"]'));
    check('no ad-domain request on an admin page', adReqs.length === 0, `${adReqs.length} seen`);
    check('no AdSense script element on an admin page', script === false);
    await ctx.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
  await rm(dir, { recursive: true, force: true });
}

console.log(`\nADS: ${failures.length === 0 ? 'ALL OK' : `${failures.length} failure(s): ${failures.join(', ')}`}`);
process.exit(failures.length ? 1 : 0);
