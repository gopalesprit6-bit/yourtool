// Browser end-to-end checks for PDFKaro. Drives the real site in Chromium:
// every tool page gets a real file, runs, and must produce a download.
//
//   node e2e/e2e.mjs            (server must be running on :3000)
// Exits non-zero if any check fails.

import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const BASE = process.env.PDFKARO_BASE_URL || 'http://127.0.0.1:3000';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'tests', 'fixtures');
const outDir = path.join('/tmp', 'pdfkaro-e2e-downloads');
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

// Landing page lists all 14 tools.
{
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const links = await page.$$eval('a[href^="/tools/"]', (els) => els.map((e) => e.getAttribute('href')));
    const unique = [...new Set(links)];
    const ok = unique.length === 14;
    console.log(`${ok ? 'PASS' : 'FAIL'}  landing page lists 14 tool links (got ${unique.length})`);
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

await browser.close();

const passed = results.filter((r) => r.ok).length;
console.log(`\nE2E: ${passed}/${results.length} tools passed${failures.length ? `; failures: ${failures.join(', ')}` : ''}`);
if (failures.length > 0) process.exit(1);
console.log('All E2E checks passed.');
