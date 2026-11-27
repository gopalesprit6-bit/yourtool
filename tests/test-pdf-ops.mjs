// Runs all twelve PDF operations in Node and asserts real outcomes:
// page counts, sizes, and the encryption round-trip.
//
// pdf.js runs on its legacy build with the worker disabled, and
// @napi-rs/canvas provides the canvas pdf.js renders into, so compress
// and PDF-to-JPG are genuinely exercised here — not just stubbed.
// Run with: npm test        (or: node tests/test-pdf-ops.mjs)
// Exits non-zero on any failure.

import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  addPageNumbers,
  compressPdf,
  extractPdf,
  jpgToPdf,
  loadPdf,
  mergePdfs,
  parsePageList,
  parsePageRanges,
  pdfToJpg,
  protectPdf,
  reorderPdf,
  rotatePdf,
  splitPdf,
  unlockPdf,
  watermarkPdf,
} from '../public/js/pdf-ops.js';

const dir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(dir, 'fixtures');

const fixtures = ['text-5page.pdf', 'image-heavy.pdf', 'encrypted.pdf', 'sample.png', 'sample.jpg'];
for (const name of fixtures) {
  try {
    await access(join(fixturesDir, name));
  } catch {
    console.log('fixtures missing — building them first...');
    await import('./make-fixtures.mjs');
    break;
  }
}

const readFixture = (name) => readFile(join(fixturesDir, name));

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function pageCount(bytes) {
  return (await PDFDocument.load(bytes)).getPageCount();
}

async function pdfjsPageCount(bytes, password) {
  // Copy: pdf.js detaches the buffer it is given.
  const pdf = await pdfjs
    .getDocument({ data: new Uint8Array(bytes), password, disableWorker: true })
    .promise;
  return pdf.numPages;
}

// First page's text, via pdf.js — used to confirm reorder really reordered.
async function firstPageText(bytes) {
  const pdf = await pdfjs
    .getDocument({ data: new Uint8Array(bytes), disableWorker: true })
    .promise;
  const page = await pdf.getPage(1);
  const content = await page.getTextContent();
  return content.items.map((item) => item.str).join(' ');
}

const textPdf = await readFixture('text-5page.pdf');
const heavyPdf = await readFixture('image-heavy.pdf');
const encryptedPdf = await readFixture('encrypted.pdf');
const samplePng = await readFixture('sample.png');
const sampleJpg = await readFixture('sample.jpg');

console.log('pdf-ops tests\n');

await check('merge: two 5-page PDFs -> 10 pages, in order', async () => {
  const merged = await mergePdfs([textPdf, textPdf]);
  assert((await pageCount(merged)) === 10, 'expected 10 pages');
  assert((await firstPageText(merged)).includes('page 1'), 'first page should be page 1');
});

await check('split: "1-3,5" -> two files (3 pages + 1 page)', async () => {
  const parts = await splitPdf(textPdf, '1-3,5');
  assert(parts.length === 2, `expected 2 files, got ${parts.length}`);
  assert(parts[0].name === 'pages-1-3.pdf', `unexpected name ${parts[0].name}`);
  assert((await pageCount(parts[0].bytes)) === 3, 'first part should have 3 pages');
  assert(parts[1].name === 'page-5.pdf', `unexpected name ${parts[1].name}`);
  assert((await pageCount(parts[1].bytes)) === 1, 'second part should have 1 page');
});

await check('compress: image-heavy PDF actually shrinks', async () => {
  const before = heavyPdf.length;
  const compressed = await compressPdf(heavyPdf, 0.6);
  const after = compressed.length;
  console.log(`      before: ${before} bytes, after: ${after} bytes`);
  assert(after < before * 0.5, `expected at least 50% smaller, got ${before} -> ${after}`);
  assert((await pageCount(compressed)) === 2, 'compressed PDF should still have 2 pages');
  assert((await pdfjsPageCount(compressed)) === 2, 'pdf.js should open the compressed PDF');
});

await check('rotate: 90 degrees on all pages', async () => {
  const rotated = await rotatePdf(textPdf, 90);
  const doc = await PDFDocument.load(rotated);
  assert(doc.getPage(0).getRotation().angle === 90, 'first page should be rotated 90');
  assert(doc.getPageCount() === 5, 'page count should not change');
});

await check('rotate: page 2 only, by 180', async () => {
  const rotated = await rotatePdf(textPdf, 180, [2]);
  const doc = await PDFDocument.load(rotated);
  assert(doc.getPage(1).getRotation().angle === 180, 'page 2 should be rotated 180');
  assert(doc.getPage(0).getRotation().angle === 0, 'page 1 should be untouched');
});

await check('jpg-to-pdf: PNG + JPG -> 2 A4 pages', async () => {
  const pdf = await jpgToPdf([samplePng, sampleJpg]);
  const doc = await PDFDocument.load(pdf);
  assert(doc.getPageCount() === 2, 'expected 2 pages');
  const size = doc.getPage(0).getSize();
  assert(Math.round(size.width) === 595 && Math.round(size.height) === 842, 'pages should be A4');
});

await check('pdf-to-jpg: pdf.js loads the PDF and renders 5 JPEG pages', async () => {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(textPdf), disableWorker: true }).promise;
  assert(pdf.numPages === 5, 'expected 5 pages');
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  assert(viewport.width > 600 && viewport.height > 700, `odd page size ${viewport.width}x${viewport.height}`);
  const images = await pdfToJpg(textPdf, 1);
  assert(images.length === 5, `expected 5 images, got ${images.length}`);
  for (const { page: number, blob } of images) {
    assert(blob.type === 'image/jpeg', `page ${number} should be a JPEG blob`);
    assert(blob.size > 1000, `page ${number} JPEG looks empty (${blob.size} bytes)`);
  }
});

await check('watermark: runs, keeps 5 pages', async () => {
  const marked = await watermarkPdf(textPdf, 'CONFIDENTIAL');
  assert((await pageCount(marked)) === 5, 'expected 5 pages');
  assert(marked.length > textPdf.length, 'watermarked file should be larger');
});

await check('page-numbers: "n / total" keeps 5 pages', async () => {
  const numbered = await addPageNumbers(textPdf, 'n-of-total');
  assert((await pageCount(numbered)) === 5, 'expected 5 pages');
  const plain = await addPageNumbers(textPdf, 'n');
  assert((await pageCount(plain)) === 5, 'expected 5 pages for "n" format');
});

await check('protect round-trip: pdf.js fails without password, opens with it', async () => {
  const locked = await protectPdf(textPdf, 'test123');
  let openedWithout = false;
  try {
    await pdfjsPageCount(locked);
    openedWithout = true;
  } catch (err) {
    assert(/password/i.test(err.message), `expected a password error, got: ${err.message}`);
  }
  assert(!openedWithout, 'protected PDF must not open without a password');
  assert((await pdfjsPageCount(locked, 'test123')) === 5, 'should open with the password');
  let loadedWithout = false;
  try {
    await PDFDocument.load(locked);
    loadedWithout = true;
  } catch {
    // Expected: pdf-lib also refuses without the password.
  }
  assert(!loadedWithout, 'pdf-lib must not load it without a password');
  assert((await PDFDocument.load(locked, { password: 'test123' })).getPageCount() === 5,
    'pdf-lib should load it with the password');
});

await check('unlock: correct password strips protection, wrong password errors', async () => {
  const unlocked = await unlockPdf(encryptedPdf, 'test123');
  assert((await pageCount(unlocked)) === 5, 'unlocked PDF should have 5 pages');
  assert((await pdfjsPageCount(unlocked)) === 5, 'unlocked PDF should open without a password');
  let wrongPasswordError = null;
  try {
    await unlockPdf(encryptedPdf, 'not-the-password');
  } catch (err) {
    wrongPasswordError = err;
  }
  assert(wrongPasswordError && /Wrong password/.test(wrongPasswordError.message),
    'wrong password should give a clear error');
  let noPasswordError = null;
  try {
    await unlockPdf(encryptedPdf);
  } catch (err) {
    noPasswordError = err;
  }
  assert(noPasswordError && /needs a password/.test(noPasswordError.message),
    'no password should ask for one');
});

await check('extract: pages [2, 4] -> 2 pages in order', async () => {
  const extracted = await extractPdf(textPdf, [2, 4]);
  assert((await pageCount(extracted)) === 2, 'expected 2 pages');
  assert((await firstPageText(extracted)).includes('page 2'), 'first extracted page should be page 2');
});

await check('reorder: [5,4,3,2,1] reverses the document', async () => {
  const reordered = await reorderPdf(textPdf, [5, 4, 3, 2, 1]);
  assert((await pageCount(reordered)) === 5, 'expected 5 pages');
  assert((await firstPageText(reordered)).includes('page 5'), 'first page should now be page 5');
});

await check('reorder: pages left out are deleted', async () => {
  const reordered = await reorderPdf(textPdf, [3, 1]);
  assert((await pageCount(reordered)) === 2, 'expected 2 pages');
});

await check('parsePageRanges: "1-3,5" -> [1,2,3,5], bad input throws', async () => {
  assert(JSON.stringify(parsePageRanges('1-3,5', 5)) === '[1,2,3,5]', 'wrong parse result');
  assert(JSON.stringify(parsePageRanges('2', 5)) === '[2]', 'single page parse failed');
  assert(JSON.stringify(parsePageList('1-3,5')) === '[1,2,3,5]', 'parsePageList should match');
  let threw = false;
  try {
    parsePageRanges('0,6', 5);
  } catch {
    threw = true;
  }
  assert(threw, 'out-of-range pages should throw');
});

await check('loadPdf: corrupt bytes give a plain error', async () => {
  let error = null;
  try {
    await loadPdf(new Uint8Array([1, 2, 3, 4]));
  } catch (err) {
    error = err;
  }
  assert(error && /Could not open/.test(error.message), 'expected a friendly error');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
