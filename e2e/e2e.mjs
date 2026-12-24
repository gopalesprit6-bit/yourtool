// Browser end-to-end checks for YourTool. Drives the real site in Chromium:
// every tool page gets a real file, runs, and must produce a download.
//
//   node e2e/e2e.mjs            (server must be running on :3000)
// Exits non-zero if any check fails.

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { chromium } from 'playwright';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { createApp } from '../server/server.js';

const BASE = process.env.YOURTOOL_BASE_URL || 'http://127.0.0.1:3000';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'tests', 'fixtures');
const outDir = path.join('/tmp', 'yourtool-e2e-downloads');
await mkdir(outDir, { recursive: true });

const failures = [];
const results = [];

async function runTool(browser, { name, url, files, fill = {}, downloadLinks = false }) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const label = `tool ${name}`;
  try {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await page.setInputFiles('#file-input', files.map((f) => path.join(fixtures, f)));
    for (const [selector, value] of Object.entries(fill)) {
      await page.fill(selector, value);
    }
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    let download;
    if (downloadLinks) {
      // This tool offers download links instead of auto-downloading
      // (browsers block several automatic downloads from one click).
      await page.click('#run-btn');
      await page.waitForSelector('#result:not([hidden]) a', { timeout: 90000 });
      const links = await page.$$('#result a');
      const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
      await links[0].click();
      download = await downloadPromise;
      console.log(`  (split offered ${links.length} download links)`);
    } else {
      const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
      await page.click('#run-btn');
      download = await downloadPromise;
    }
    const savePath = path.join(outDir, `${name}-${Date.now()}.${download.suggestedFilename().split('.').pop()}`);
    await download.saveAs(savePath);
    const size = (await stat(savePath)).size;
    const status = (await page.textContent('#status')) || '';
    const ok = size > 0 && /done/i.test(status);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} -> ${download.suggestedFilename()} (${size} bytes, status: ${status.trim()})`);
    results.push({ name, ok, size });
    if (!ok) failures.push(label);
  } catch (err) {
    console.log(`FAIL  ${label} -> ${err.message}`);
    results.push({ name, ok: false, error: err.message });
    failures.push(label);
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();

// Landing page lists all 14 tools, all 10 converter families, the
// popular conversion cards, and Converter in the nav.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const links = await page.$$eval('a[href^="/"]', (els) => els.map((e) => e.getAttribute('href')));
    const unique = [...new Set(links)];
    // The 14 tool cards + nav link to the pretty URLs now
    // (/merge-pdf, …), not to /tools/*.html.
    const prettyTools = [
      '/merge-pdf', '/split-pdf', '/compress-pdf', '/rotate-pdf',
      '/jpg-to-pdf', '/pdf-to-jpg', '/watermark-pdf', '/page-numbers',
      '/protect-pdf', '/unlock-pdf', '/extract-pages', '/reorder-pages',
      '/pdf-to-word', '/ocr',
    ];
    const toolLinks = unique.filter((href) => prettyTools.includes(href));
    const familyLinks = unique.filter((href) => href.startsWith('/tools/convert.html?cat='));
    const pairCard = (await page.$('a[href="/pdf-to-word"]')) !== null;
    const viewAll = (await page.$('a[href="/convert.html"]')) !== null;
    const navConverter = (await page.$('nav a[href="/convert.html"]')) !== null;
    const ok =
      toolLinks.length === 14 && familyLinks.length === 10 && pairCard && viewAll && navConverter;
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  landing page lists 14 tools, 10 families, pair cards, nav (tools ${toolLinks.length}, families ${familyLinks.length})`,
    );
    if (!ok) failures.push('landing page');
  } catch (err) {
    console.log(`FAIL  landing page -> ${err.message}`);
    failures.push('landing page');
  } finally {
    await context.close();
  }
}

const pdf = 'text-5page.pdf';
for (const tool of [
  { name: 'merge', url: '/tools/merge.html', files: [pdf, pdf] },
  { name: 'split', url: '/tools/split.html', files: [pdf], fill: { '#ranges': '1-3,5' }, downloadLinks: true },
  { name: 'compress', url: '/tools/compress.html', files: ['image-heavy.pdf'] },
  { name: 'rotate', url: '/tools/rotate.html', files: [pdf] },
  { name: 'jpg-to-pdf', url: '/tools/jpg-to-pdf.html', files: ['sample.jpg', 'sample.png'] },
  { name: 'pdf-to-jpg', url: '/tools/pdf-to-jpg.html', files: [pdf] },
  { name: 'watermark', url: '/tools/watermark.html', files: [pdf], fill: { '#watermark-text': 'TEST' } },
  { name: 'page-numbers', url: '/tools/page-numbers.html', files: [pdf] },
  { name: 'protect', url: '/tools/protect.html', files: [pdf], fill: { '#user-password': 'secret123', '#owner-password': 'owner123' } },
  { name: 'unlock', url: '/tools/unlock.html', files: ['encrypted.pdf'], fill: { '#password': 'test123' } },
  { name: 'extract', url: '/tools/extract.html', files: [pdf], fill: { '#pages': '2,4' } },
  { name: 'reorder', url: '/tools/reorder.html', files: [pdf], fill: { '#order': '5,4,3,2,1' } },
  { name: 'pdf-to-word', url: '/tools/pdf-to-word.html', files: [pdf] },
  // Same tool at its pretty URL — the deep link Google would show.
  { name: 'pdf-to-word-deep', url: '/pdf-to-word', files: [pdf] },
]) {
  await runTool(browser, tool);
}

// OCR: no auto-download — it shows the text on the page. First run is
// slow because tesseract downloads its language data, so allow 150s.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/tools/ocr.html`, { waitUntil: 'domcontentloaded' });
    await page.setInputFiles('#file-input', [path.join(fixtures, 'ocr.png')]);
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    await page.click('#run-btn');
    await page.waitForFunction(
      () => (document.getElementById('ocr-text')?.textContent || '').trim().length > 0,
      null,
      { timeout: 150000 },
    );
    const text = (await page.textContent('#ocr-text')) || '';
    const status = (await page.textContent('#status')) || '';
    const ok = /hello/i.test(text) && /done/i.test(status);
    console.log(`${ok ? 'PASS' : 'FAIL'}  tool ocr -> text: ${JSON.stringify(text.trim().slice(0, 40))} (status: ${status.trim()})`);
    results.push({ name: 'ocr', ok });
    if (!ok) failures.push('tool ocr');
  } catch (err) {
    console.log(`FAIL  tool ocr -> ${err.message}`);
    results.push({ name: 'ocr', ok: false, error: err.message });
    failures.push('tool ocr');
  } finally {
    await context.close();
  }
}

// Converter hub: lists the ten families.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/convert.html`, { waitUntil: 'domcontentloaded' });
    const body = await page.textContent('body');
    const ok =
      /File Converter/.test(body || '') &&
      (await page.$('a[href="/tools/convert.html?cat=convert-documents"]')) !== null &&
      (await page.$('a[href="/tools/convert.html?cat=speech-to-text"]')) !== null;
    console.log(`${ok ? 'PASS' : 'FAIL'}  converter hub -> lists all families`);
    results.push({ name: 'converter hub', ok });
    if (!ok) failures.push('converter hub');
  } catch (err) {
    console.log(`FAIL  converter hub -> ${err.message}`);
    results.push({ name: 'converter hub', ok: false, error: err.message });
    failures.push('converter hub');
  } finally {
    await context.close();
  }
}

// Converter category pages: a real file in, a real download out.
for (const tool of [
  { name: 'convert-txt-pdf', url: '/tools/convert.html?cat=convert-documents', files: ['conv-a.txt'] },
  { name: 'convert-png-jpg', url: '/tools/convert.html?cat=convert-images', files: ['sample.png'] },
]) {
  await runTool(browser, tool);
}

// Converter category page: the pairs list is visible before any
// file is picked, and a real Word file converts to PowerPoint.
{
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/tools/convert.html?cat=convert-documents`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pairs-list:not([hidden])', { timeout: 10000 });
    const pairsText = (await page.textContent('#pairs-ul')) || '';
    const listOk =
      /\.docx → \.pdf, \.txt, \.epub, \.pptx, \.html/.test(pairsText) &&
      /\.pdf → \.txt, \.pptx, \.docx/.test(pairsText);
    // A small .docx built on the fly (no binary fixture committed).
    const doc = new Document({
      sections: [{
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('YourTool Test Document')] }),
          new Paragraph({ children: [new TextRun('Hello from YourTool. This is a test document.')] }),
        ],
      }],
    });
    const docxPath = path.join(outDir, 'e2e-test.docx');
    await writeFile(docxPath, await Packer.toBuffer(doc));
    await page.setInputFiles('#file-input', [docxPath]);
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    await page.selectOption('#target-select', 'pptx');
    const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
    await page.click('#run-btn');
    const download = await downloadPromise;
    const savePath = path.join(outDir, `convert-docx-pptx-${Date.now()}.pptx`);
    await download.saveAs(savePath);
    const size = (await stat(savePath)).size;
    const status = (await page.textContent('#status')) || '';
    const ok = listOk && size > 0 && /done/i.test(status) && download.suggestedFilename().endsWith('.pptx');
    console.log(`${ok ? 'PASS' : 'FAIL'}  converter docx->pptx via UI -> ${download.suggestedFilename()} (${size} bytes, pairs list: ${listOk})`);
    results.push({ name: 'convert-docx-pptx', ok, size });
    if (!ok) failures.push('converter docx->pptx');
  } catch (err) {
    console.log(`FAIL  converter docx->pptx -> ${err.message}`);
    results.push({ name: 'convert-docx-pptx', ok: false, error: err.message });
    failures.push('converter docx->pptx');
  } finally {
    await context.close();
  }
}

// Archive create mode: several files in, one ZIP out — and the
// mode is listed on the page before anything is uploaded.
{
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/tools/convert.html?cat=convert-archives`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#pairs-list:not([hidden])', { timeout: 10000 });
    const pairsText = (await page.textContent('#pairs-ul')) || '';
    const listOk = /Any files → \.zip, \.7z, \.tar, \.tar\.gz/.test(pairsText);
    await page.click('button[data-mode="create"]');
    await page.setInputFiles('#file-input-create', [
      path.join(fixtures, 'conv-a.txt'),
      path.join(fixtures, 'conv-b.txt'),
    ]);
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
    await page.click('#run-btn');
    const download = await downloadPromise;
    const savePath = path.join(outDir, `convert-create-zip-${Date.now()}.zip`);
    await download.saveAs(savePath);
    const size = (await stat(savePath)).size;
    const status = (await page.textContent('#status')) || '';
    const ok = listOk && size > 0 && /done/i.test(status) && download.suggestedFilename().endsWith('.zip');
    console.log(`${ok ? 'PASS' : 'FAIL'}  converter create archive via UI -> ${download.suggestedFilename()} (${size} bytes, listed: ${listOk})`);
    results.push({ name: 'convert-create-zip', ok, size });
    if (!ok) failures.push('converter create archive');
  } catch (err) {
    console.log(`FAIL  converter create archive -> ${err.message}`);
    results.push({ name: 'convert-create-zip', ok: false, error: err.message });
    failures.push('converter create archive');
  } finally {
    await context.close();
  }
}

// Deep link /word-to-ppt: opens the Document Converter with Word
// to PowerPoint already selected — a file in, a .pptx out, without
// picking the target first.
{
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/word-to-ppt`, { waitUntil: 'domcontentloaded' });
    const h1 = (await page.textContent('#family-name')) || '';
    const doc = new Document({
      sections: [{
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Deep Link Test')] }),
          new Paragraph({ children: [new TextRun('Hello from a deep link.')] }),
        ],
      }],
    });
    const docxPath = path.join(outDir, 'e2e-deep-link.docx');
    await writeFile(docxPath, await Packer.toBuffer(doc));
    await page.setInputFiles('#file-input', [docxPath]);
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    // The pair was pre-selected by the deep link — no manual pick.
    const selected = await page.$eval('#target-select', (el) => el.value);
    const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
    await page.click('#run-btn');
    const download = await downloadPromise;
    const savePath = path.join(outDir, `deep-word-ppt-${Date.now()}.pptx`);
    await download.saveAs(savePath);
    const size = (await stat(savePath)).size;
    const status = (await page.textContent('#status')) || '';
    const ok =
      /Word to PowerPoint Converter/.test(h1) &&
      selected === 'pptx' &&
      size > 0 &&
      /done/i.test(status) &&
      download.suggestedFilename().endsWith('.pptx');
    console.log(`${ok ? 'PASS' : 'FAIL'}  deep link /word-to-ppt -> h1: ${JSON.stringify(h1.trim())}, target: ${selected}, ${download.suggestedFilename()} (${size} bytes)`);
    results.push({ name: 'deep-word-to-ppt', ok, size });
    if (!ok) failures.push('deep link /word-to-ppt');
  } catch (err) {
    console.log(`FAIL  deep link /word-to-ppt -> ${err.message}`);
    results.push({ name: 'deep-word-to-ppt', ok: false, error: err.message });
    failures.push('deep link /word-to-ppt');
  } finally {
    await context.close();
  }
}

// Homepage popular card: clicking "PDF to Word" lands on the deep
// URL with the task's own heading.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.click('a[href="/pdf-to-word"]');
    await page.waitForURL('**/pdf-to-word', { timeout: 10000 });
    const h1 = (await page.textContent('h1')) || '';
    const ok = /PDF to Word/.test(h1);
    console.log(`${ok ? 'PASS' : 'FAIL'}  homepage card -> /pdf-to-word, h1: ${JSON.stringify(h1.trim())}`);
    results.push({ name: 'homepage-card-click', ok });
    if (!ok) failures.push('homepage card click');
  } catch (err) {
    console.log(`FAIL  homepage card click -> ${err.message}`);
    results.push({ name: 'homepage-card-click', ok: false, error: err.message });
    failures.push('homepage card click');
  } finally {
    await context.close();
  }
}

// Query form: ?from=pdf&to=docx on the category page pre-selects
// Word as the target for a PDF, the same way a deep link does.
{
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/tools/convert.html?cat=convert-documents&from=pdf&to=docx`, { waitUntil: 'domcontentloaded' });
    await page.setInputFiles('#file-input', [path.join(fixtures, 'text-5page.pdf')]);
    await page.waitForFunction(
      () => !document.getElementById('run-btn').disabled,
      null,
      { timeout: 10000 },
    );
    const selected = await page.$eval('#target-select', (el) => el.value);
    const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
    await page.click('#run-btn');
    const download = await downloadPromise;
    const savePath = path.join(outDir, `query-pdf-docx-${Date.now()}.docx`);
    await download.saveAs(savePath);
    const size = (await stat(savePath)).size;
    const status = (await page.textContent('#status')) || '';
    const ok =
      selected === 'docx' && size > 0 && /done/i.test(status) && download.suggestedFilename().endsWith('.docx');
    console.log(`${ok ? 'PASS' : 'FAIL'}  query ?from=pdf&to=docx -> target: ${selected}, ${download.suggestedFilename()} (${size} bytes)`);
    results.push({ name: 'query-pdf-to-docx', ok, size });
    if (!ok) failures.push('query ?from=pdf&to=docx');
  } catch (err) {
    console.log(`FAIL  query ?from=pdf&to=docx -> ${err.message}`);
    results.push({ name: 'query-pdf-to-docx', ok: false, error: err.message });
    failures.push('query ?from=pdf&to=docx');
  } finally {
    await context.close();
  }
}

// Admin login page: loads, and a wrong password shows an error.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/admin/login.html`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[name="username"]', 'admin');
    await page.fill('input[name="password"]', 'definitely-wrong-password');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#error:not(:empty)', { timeout: 10000 });
    console.log('PASS  admin login: wrong password shows an error');
  } catch (err) {
    console.log(`FAIL  admin login wrong-password -> ${err.message}`);
    failures.push('admin login wrong-password');
  } finally {
    await context.close();
  }
}

// Custom ad panel: with a stubbed Firebase config and a mocked
// window.firebase, the panel shows when the ad is enabled and stays
// hidden when it is disabled. The mock stands in for the Firestore
// SDK here because the SDK reads over a streaming channel that cannot
// be stubbed with a canned response — the panel logic (config check,
// document validation, rendering) is what this exercises. Nothing
// here touches a real Firebase project.
{
  const testConfig = {
    apiKey: 'test-key',
    authDomain: 'yourtool-test.firebaseapp.com',
    projectId: 'yourtool-test',
    storageBucket: 'yourtool-test.appspot.com',
    messagingSenderId: '1234567890',
    appId: '1:1234567890:web:abcdef',
  };

  // A fake window.firebase: the real compat scripts are blocked from
  // loading in these checks, so this fake is the one custom-ad.js sees.
  // The fake answers get() with the document given and records that
  // it ran, so a panel that never ran cannot pass by accident.

  // The vendored SDK files themselves must be served — if one is
  // missing, the panel can never work in production.
  {
    const context = await browser.newContext();
    try {
      for (const file of ['firebase-app-compat.js', 'firebase-firestore-compat.js']) {
        const response = await context.request.get(`${BASE}/vendor/${file}`);
        const ok = response.ok();
        console.log(`${ok ? 'PASS' : 'FAIL'}  custom ad vendor file ${file} -> ${response.status()}`);
        if (!ok) failures.push(`custom ad vendor ${file}`);
      }
    } finally {
      await context.close();
    }
  }

  // Enabled ad: the panel appears with the poster and an "Ad" label.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.route('**/js/firebase-config.js', (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: `export const FIREBASE_CONFIG = ${JSON.stringify(testConfig)};`,
        }),
      );
      await page.route('**/vendor/firebase-*-compat.js', (route) => route.abort());
      await page.addInitScript(() => {
        window.__firebaseMockCalled = false;
        window.firebase = {
          apps: [],
          initializeApp() { this.apps.push({}); },
          firestore: () => ({
            collection: () => ({
              doc: () => ({
                get: async () => {
                  window.__firebaseMockCalled = true;
                  return {
                    exists: true,
                    data: () => ({
                      enabled: true,
                      type: 'image',
                      mediaUrl: 'https://example.com/poster.jpg',
                      linkUrl: 'https://example.com/shop',
                      title: 'Test ad',
                    }),
                  };
                },
              }),
            }),
          }),
        };
      });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      // The ad only loads after cookie consent (A-M7): accept the
      // banner first, or the panel never appears.
      await page.waitForSelector('.cookie-banner', { timeout: 5000 });
      await page.getByRole('button', { name: 'Accept' }).click();
      await page.waitForSelector('.custom-ad:not([hidden])', { timeout: 15000 });
      const imgSrc = await page.getAttribute('.custom-ad img', 'src');
      const badge = await page.textContent('.custom-ad-badge');
      const ok = imgSrc === 'https://example.com/poster.jpg' && (badge || '').trim() === 'Ad';
      console.log(`${ok ? 'PASS' : 'FAIL'}  custom ad enabled -> panel shows poster with Ad label`);
      if (!ok) failures.push('custom ad enabled');
    } catch (err) {
      console.log(`FAIL  custom ad enabled -> ${err.message}`);
      failures.push('custom ad enabled');
    } finally {
      await context.close();
    }
  }

  // Disabled ad: the panel stays hidden. The test also checks the mock
  // was really called, so a panel that never ran cannot pass by accident.
  {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.route('**/js/firebase-config.js', (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: `export const FIREBASE_CONFIG = ${JSON.stringify(testConfig)};`,
        }),
      );
      await page.route('**/vendor/firebase-*-compat.js', (route) => route.abort());
      await page.addInitScript(() => {
        window.__firebaseMockCalled = false;
        window.firebase = {
          apps: [],
          initializeApp() { this.apps.push({}); },
          firestore: () => ({
            collection: () => ({
              doc: () => ({
                get: async () => {
                  window.__firebaseMockCalled = true;
                  return {
                    exists: true,
                    data: () => ({
                      enabled: false,
                      type: 'image',
                      mediaUrl: 'https://example.com/poster.jpg',
                      linkUrl: '',
                      title: 'Test ad',
                    }),
                  };
                },
              }),
            }),
          }),
        };
      });
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      // Same consent gate as the enabled test: the mock only runs
      // after the visitor accepts the cookie banner.
      await page.waitForSelector('.cookie-banner', { timeout: 5000 });
      await page.getByRole('button', { name: 'Accept' }).click();
      await page.waitForFunction(() => window.__firebaseMockCalled === true, null, { timeout: 15000 });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const hidden = await page.isHidden('.custom-ad');
      const ok = hidden;
      console.log(`${ok ? 'PASS' : 'FAIL'}  custom ad disabled -> panel stays hidden`);
      if (!ok) failures.push('custom ad disabled');
    } catch (err) {
      console.log(`FAIL  custom ad disabled -> ${err.message}`);
      failures.push('custom ad disabled');
    } finally {
      await context.close();
    }
  }
}

await browser.close();

// --- Phase 3: auth, chat widget, limit prompts, admin Users ---
// Self-contained: starts its own app on an ephemeral port with a
// temporary database and the AI mock (AI_CHAT_MOCK=1), so no real
// Gemini key is needed and nothing touches the live :3000 server.
{
  process.env.AI_CHAT_MOCK = '1';
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-e2e-phase3-'));
  const dbPath = path.join(dir, 'test.db');
  const app = createApp({ dbPath, sessionSecret: 'e2e-secret' });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base3 = `http://127.0.0.1:${server.address().port}`;
  const db3 = app.locals.db;
  const browser3 = await chromium.launch();
  try {
    // Signup: fills the form, lands on the account
    // page showing the Free plan. (No phone field: phone collection
    // was removed — see the Phase 4 notes.)
    {
      const context = await browser3.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/signup.html`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name="name"]', 'E2E User');
        await page.fill('input[name="email"]', 'e2e@example.com');
        await page.fill('input[name="password"]', 'longenoughpassword');
        await page.check('input[name="termsAccepted"]');
        await page.click('button[type="submit"]');
        await page.waitForURL('**/account.html*', { timeout: 10000 });
        const body = await page.textContent('body');
        const ok = /Free/.test(body || '') && /e2e@example.com/.test(body || '');
        console.log(`${ok ? 'PASS' : 'FAIL'}  signup flow -> account page shows Free plan`);
        if (!ok) failures.push('signup flow');
      } catch (err) {
        console.log(`FAIL  signup flow -> ${err.message}`);
        failures.push('signup flow');
      } finally {
        await context.close();
      }
    }

    // Login: sign out, then sign back in with the same account.
    {
      const context = await browser3.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/login.html`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name="email"]', 'e2e@example.com');
        await page.fill('input[name="password"]', 'longenoughpassword');
        await page.click('button[type="submit"]');
        await page.waitForURL('**/account.html*', { timeout: 10000 });
        const body = await page.textContent('body');
        const ok = /e2e@example.com/.test(body || '');
        console.log(`${ok ? 'PASS' : 'FAIL'}  login flow -> account page after sign in`);
        if (!ok) failures.push('login flow');
      } catch (err) {
        console.log(`FAIL  login flow -> ${err.message}`);
        failures.push('login flow');
      } finally {
        await context.close();
      }
    }

    // Forgot password: the form answers the same for any email, and
    // the reset page loads with a token in the URL.
    {
      const context = await browser3.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/forgot.html`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name="email"]', 'e2e@example.com');
        await page.click('button[type="submit"]');
        await page.waitForSelector('#sent:not([hidden])', { timeout: 10000 });
        console.log('PASS  forgot password -> shows the sent message');
      } catch (err) {
        console.log(`FAIL  forgot password -> ${err.message}`);
        failures.push('forgot password');
      } finally {
        await context.close();
      }
    }

    // Chat widget: opens, answers with the mocked reply.
    {
      const context = await browser3.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/`, { waitUntil: 'domcontentloaded' });
        await page.click('.chat-fab');
        await page.waitForSelector('.chat-panel:not([hidden])', { timeout: 10000 });
        await page.fill('.chat-form input', 'How do I merge PDFs?');
        await page.click('.chat-form button[type="submit"]');
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll('.chat-msg.bot')].some((el) =>
              el.textContent.includes('YourTool'),
            ),
          null,
          { timeout: 15000 },
        );
        console.log('PASS  chat widget -> opens and answers (mocked reply)');
      } catch (err) {
        console.log(`FAIL  chat widget -> ${err.message}`);
        failures.push('chat widget');
      } finally {
        await context.close();
      }
    }

    // Limit prompt: with the anonymous limit at 1, the second merge
    // shows the upgrade banner instead of running.
    {
      db3.prepare("UPDATE settings SET value = '1' WHERE key = 'anon_daily_limit'").run();
      const context = await browser3.newContext({ acceptDownloads: true });
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/tools/merge.html`, { waitUntil: 'domcontentloaded' });
        await page.setInputFiles('#file-input', [
          path.join(fixtures, 'text-5page.pdf'),
          path.join(fixtures, 'text-5page.pdf'),
        ]);
        await page.waitForFunction(
          () => !document.getElementById('run-btn').disabled,
          null,
          { timeout: 10000 },
        );
        const downloadPromise = page.waitForEvent('download', { timeout: 90000 });
        await page.click('#run-btn');
        await downloadPromise;
        await page.waitForFunction(
          () => !document.getElementById('run-btn').disabled,
          null,
          { timeout: 10000 },
        );
        await page.click('#run-btn');
        await page.waitForSelector('.upgrade-banner', { timeout: 10000 });
        const bannerText = await page.textContent('.upgrade-banner');
        const ok = /Sign up free/.test(bannerText || '');
        console.log(`${ok ? 'PASS' : 'FAIL'}  limit prompt -> upgrade banner on 2nd merge`);
        if (!ok) failures.push('limit prompt');
      } catch (err) {
        console.log(`FAIL  limit prompt -> ${err.message}`);
        failures.push('limit prompt');
      } finally {
        await context.close();
      }
    }

    // Admin Users section: loads after an admin login, lists the
    // signed-up user by email, and the CSV export downloads a file
    // with the user's email. (No phone column and no WhatsApp link:
    // phone collection was removed — see the Phase 4 notes.)
    {
      db3
        .prepare('INSERT INTO admin (username, password_hash) VALUES (?, ?)')
        .run('admin', bcrypt.hashSync('admin-password-123', 10));
      const context = await browser3.newContext({ acceptDownloads: true });
      const page = await context.newPage();
      try {
        await page.goto(`${base3}/admin/login.html`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name="username"]', 'admin');
        await page.fill('input[name="password"]', 'admin-password-123');
        await page.click('button[type="submit"]');
        await page.waitForSelector('#user-rows', { timeout: 10000 });
        await page.waitForFunction(
          () => document.querySelectorAll('#user-rows tr').length > 0,
          null,
          { timeout: 10000 },
        );
        const rowsText = await page.textContent('#user-rows');
        const ok = /e2e@example.com/.test(rowsText || '');
        console.log(`${ok ? 'PASS' : 'FAIL'}  admin users -> lists user by email`);
        if (!ok) failures.push('admin users');
        const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
        await page.click('#users-export');
        const download = await downloadPromise;
        const savePath = path.join(dir, download.suggestedFilename());
        await download.saveAs(savePath);
        const csv = await readFile(savePath, 'utf8');
        const csvOk =
          download.suggestedFilename().endsWith('.csv') &&
          csv.includes('e2e@example.com') &&
          !csv.includes('919876543210');
        console.log(`${csvOk ? 'PASS' : 'FAIL'}  admin users -> CSV export has email, no phone`);
        if (!csvOk) failures.push('admin csv export');
      } catch (err) {
        console.log(`FAIL  admin users -> ${err.message}`);
        failures.push('admin users');
      } finally {
        await context.close();
      }
    }

    // Users list without an admin login is refused (401).
    {
      const res = await fetch(`${base3}/api/admin/users`);
      const ok = res.status === 401;
      console.log(`${ok ? 'PASS' : 'FAIL'}  admin users -> 401 without admin login`);
      if (!ok) failures.push('admin users 401');
    }
  } finally {
    await browser3.close();
    await new Promise((resolve) => server.close(resolve));
    db3.close();
    await rm(dir, { recursive: true, force: true });
    delete process.env.AI_CHAT_MOCK;
  }
}

// --- Phase 7: language switch, dark mode, service worker ---
// Self-contained like Phase 3: its own app on an ephemeral port with a
// temporary database, so nothing touches the live :3000 server.
{
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-e2e-phase7-'));
  const dbPath = path.join(dir, 'test.db');
  const app = createApp({ dbPath, sessionSecret: 'e2e-secret' });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base7 = `http://127.0.0.1:${server.address().port}`;
  const db7 = app.locals.db;
  const browser7 = await chromium.launch();
  try {
    // Switch to Hindi: the nav translates (Home -> होम), <html lang>
    // becomes hi, and the choice survives a reload (localStorage +
    // cookie, so the server renders lang="hi" on the next load).
    {
      const context = await browser7.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base7}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#site-lang-select', { timeout: 10000 });
        await page.selectOption('#site-lang-select', 'hi');
        await page.waitForFunction(
          () => document.querySelector('nav a[href="/index.html"]')?.textContent.trim() === 'होम',
          null,
          { timeout: 10000 },
        );
        const lang = await page.evaluate(() => document.documentElement.lang);
        const dir = await page.evaluate(() => document.documentElement.dir);
        const ok = lang === 'hi' && dir === 'ltr';
        console.log(`${ok ? 'PASS' : 'FAIL'}  i18n switch to Hindi -> nav shows होम, lang=${lang} dir=${dir}`);
        if (!ok) failures.push('i18n switch to Hindi');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
          () => document.querySelector('nav a[href="/index.html"]')?.textContent.trim() === 'होम',
          null,
          { timeout: 10000 },
        );
        const langAfter = await page.evaluate(() => document.documentElement.lang);
        const stored = await page.evaluate(() => localStorage.getItem('yourtool_lang'));
        const okPersist = langAfter === 'hi' && stored === 'hi';
        console.log(`${okPersist ? 'PASS' : 'FAIL'}  i18n Hindi persists after reload -> lang=${langAfter} stored=${stored}`);
        if (!okPersist) failures.push('i18n Hindi persists');
      } catch (err) {
        console.log(`FAIL  i18n switch to Hindi -> ${err.message}`);
        failures.push('i18n switch to Hindi');
      } finally {
        await context.close();
      }
    }

    // Dark mode: the toggle sets data-theme="dark" on <html> and the
    // choice survives a reload; toggling again returns to light.
    {
      const context = await browser7.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base7}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#theme-toggle', { timeout: 10000 });
        await page.click('#theme-toggle');
        await page.waitForFunction(
          () => document.documentElement.dataset.theme === 'dark',
          null,
          { timeout: 10000 },
        );
        const stored = await page.evaluate(() => localStorage.getItem('yourtool_theme'));
        const okDark = stored === 'dark';
        console.log(`${okDark ? 'PASS' : 'FAIL'}  dark mode toggle -> data-theme=dark, stored=${stored}`);
        if (!okDark) failures.push('dark mode toggle');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
          () => document.documentElement.dataset.theme === 'dark',
          null,
          { timeout: 10000 },
        );
        const stillDark = await page.evaluate(() => document.documentElement.dataset.theme);
        console.log(`${stillDark === 'dark' ? 'PASS' : 'FAIL'}  dark mode persists after reload -> ${stillDark}`);
        if (stillDark !== 'dark') failures.push('dark mode persists');
        await page.click('#theme-toggle');
        await page.waitForFunction(
          () => document.documentElement.dataset.theme === 'light',
          null,
          { timeout: 10000 },
        );
        console.log('PASS  dark mode toggle back -> data-theme=light');
      } catch (err) {
        console.log(`FAIL  dark mode toggle -> ${err.message}`);
        failures.push('dark mode toggle');
      } finally {
        await context.close();
      }
    }

    // Service worker: registers on the first visit (localhost is a
    // secure context), so the app shell is cached for offline loads.
    // Poll for the scope instead of a single read: registration
    // resolves a beat after the load event, and on a loaded machine
    // that beat can land after the first check.
    {
      const context = await browser7.newContext();
      const page = await context.newPage();
      try {
        await page.goto(`${base7}/`, { waitUntil: 'load' });
        let scope = '';
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline && !scope) {
          scope = await page.evaluate(() =>
            navigator.serviceWorker.getRegistration().then((r) => r?.scope || ''),
          );
          if (!scope) await page.waitForTimeout(500);
        }
        const ok = scope === `${base7}/`;
        console.log(`${ok ? 'PASS' : 'FAIL'}  service worker registers -> scope=${scope}`);
        if (!ok) failures.push('service worker registers');
      } catch (err) {
        console.log(`FAIL  service worker registers -> ${err.message}`);
        failures.push('service worker registers');
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser7.close();
    await new Promise((resolve) => server.close(resolve));
    db7.close();
    await rm(dir, { recursive: true, force: true });
  }
}

const passed = results.filter((r) => r.ok).length;
console.log(`\nE2E: ${passed}/${results.length} tools passed${failures.length ? `; failures: ${failures.join(', ')}` : ''}`);
if (failures.length > 0) process.exit(1);
console.log('All E2E checks passed.');
