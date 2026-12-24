// Design conversion checks: PSD -> PNG/JPG/PDF (ag-psd + napi-rs
// canvas), SVG -> PNG/JPG (sharp) and SVG -> PDF (LibreOffice Draw),
// AI (PDF-based) -> PNG/JPG/PDF (pdfjs-dist). Exits non-zero if any
// check fails. The whole file is skipped when ag-psd/sharp/canvas are
// missing; the SVG->PDF checks are skipped when LibreOffice is missing.
//
//   node tests/test-convert-design.mjs
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const failures = [];
const skipped = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}
function skip(name, reason) {
  skipped.push(name);
  console.log(`SKIP  ${name} (${reason})`);
}

let design;
let sharp;
let writePsdBuffer;
let PDFDocument;
let rgb;
let pdfjsLib;
try {
  design = await import('../server/converters/design.js');
  sharp = (await import('sharp')).default;
  ({ writePsdBuffer } = await import('ag-psd'));
  ({ PDFDocument, rgb } = await import('@cantoo/pdf-lib'));
  pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
} catch (err) {
  console.log(`SKIP  all design checks (engine library not available: ${err.message})`);
  console.log('\nDesign: skipped');
  process.exit(0);
}

let sofficeOk = true;
try {
  await execFileAsync('soffice', ['--version'], { timeout: 15000 });
} catch {
  sofficeOk = false;
}

// --- fixtures, built in-memory ---

// A 32x24 PSD with a red layer and a hidden blue layer (the hidden
// one must not show up in the output).
function redPsdBuffer() {
  const w = 32;
  const h = 24;
  const red = new Uint8Array(w * h * 4);
  const blue = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    red[i * 4] = 255; red[i * 4 + 3] = 255;
    blue[i * 4 + 2] = 255; blue[i * 4 + 3] = 255;
  }
  return writePsdBuffer({
    width: w,
    height: h,
    children: [
      { name: 'red', imageData: { width: w, height: h, data: red } },
      { name: 'blue-hidden', hidden: true, imageData: { width: w, height: h, data: blue } },
    ],
  });
}

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="#3366cc"/><circle cx="50" cy="30" r="20" fill="#ffcc00"/></svg>`;

// A minimal PDF, used as a PDF-based .ai fixture.
async function aiBuffer() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 100]);
  page.drawRectangle({ x: 10, y: 10, width: 180, height: 80, color: rgb(0.2, 0.4, 0.8) });
  return Buffer.from(await doc.save());
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPG_MAGIC = Buffer.from([0xff, 0xd8]);
const PDF_MAGIC = Buffer.from('%PDF-');

function hasMagic(buffer, magic) {
  return buffer.subarray(0, magic.length).equals(magic);
}

async function convert(buffer, from, to, workdir) {
  return design.convertFile({ buffer, fromExt: from, toExt: to, workdir });
}

const psd = redPsdBuffer();
check('fixture: psd has 8BPS magic', Buffer.from(psd.slice(0, 4)).toString('ascii'), '8BPS');
const ai = await aiBuffer();
check('fixture: ai starts with %PDF', ai.subarray(0, 5).toString('ascii'), '%PDF-');

// --- SUPPORTED list sanity ---
for (const [from, to] of [
  ['psd', 'png'], ['psd', 'jpg'], ['psd', 'pdf'],
  ['svg', 'png'], ['svg', 'jpg'], ['svg', 'pdf'],
  ['ai', 'png'], ['ai', 'jpg'], ['ai', 'pdf'],
]) {
  check(`supported: ${from}->${to} listed`, design.SUPPORTED.some((p) => p.from === from && p.to === to), true);
}
check('supported: no svg->ai pair', design.SUPPORTED.some((p) => p.from === 'svg' && p.to === 'ai'), false);
check('supported: no eps pair', design.SUPPORTED.some((p) => p.from === 'eps' || p.to === 'eps'), false);
check('supported: no cdr pair', design.SUPPORTED.some((p) => p.from === 'cdr' || p.to === 'cdr'), false);
check('supported: no dxf pair (unverified)', design.SUPPORTED.some((p) => p.from === 'dxf'), false);

// --- PSD -> PNG / JPG / PDF ---
let out = await convert(psd, 'psd', 'png');
check('psd->png: non-empty', out.buffer.length > 0, true);
check('psd->png: magic bytes', hasMagic(out.buffer, PNG_MAGIC), true);
check('psd->png: mime', out.mime, 'image/png');
check('psd->png: filename', out.filename, 'converted.png');
let meta = await sharp(out.buffer).metadata();
check('psd->png: dimensions kept', `${meta.width}x${meta.height}`, '32x24');
const raw = await sharp(out.buffer).raw().toBuffer();
check('psd->png: hidden layer not composited (red wins)', raw[0] > 200 && raw[1] < 50 && raw[2] < 50, true);

out = await convert(psd, 'psd', 'jpg');
check('psd->jpg: magic bytes', hasMagic(out.buffer, JPG_MAGIC), true);
check('psd->jpg: mime', out.mime, 'image/jpeg');
meta = await sharp(out.buffer).metadata();
check('psd->jpg: dimensions kept', `${meta.width}x${meta.height}`, '32x24');

out = await convert(psd, 'psd', 'pdf');
check('psd->pdf: magic bytes', hasMagic(out.buffer, PDF_MAGIC), true);
check('psd->pdf: mime', out.mime, 'application/pdf');
{
  const pdf = await pdfjsLib.getDocument({ data: Uint8Array.from(out.buffer), disableWorker: true }).promise;
  check('psd->pdf: one page', pdf.numPages, 1);
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  check('psd->pdf: page matches image size', `${Math.round(viewport.width)}x${Math.round(viewport.height)}`, '32x24');
  page.cleanup();
}

// --- SVG -> PNG / JPG ---
const svgBuf = Buffer.from(SVG, 'utf8');
out = await convert(svgBuf, 'svg', 'png');
check('svg->png: magic bytes', hasMagic(out.buffer, PNG_MAGIC), true);
check('svg->png: mime', out.mime, 'image/png');
meta = await sharp(out.buffer).metadata();
check('svg->png: dimensions kept', `${meta.width}x${meta.height}`, '100x60');

out = await convert(svgBuf, 'svg', 'jpg');
check('svg->jpg: magic bytes', hasMagic(out.buffer, JPG_MAGIC), true);
check('svg->jpg: mime', out.mime, 'image/jpeg');

// --- SVG -> PDF (LibreOffice; skipped when it is missing) ---
if (sofficeOk) {
  out = await convert(svgBuf, 'svg', 'pdf');
  check('svg->pdf: magic bytes', hasMagic(out.buffer, PDF_MAGIC), true);
  check('svg->pdf: mime', out.mime, 'application/pdf');
  const pdf = await pdfjsLib.getDocument({ data: Uint8Array.from(out.buffer), disableWorker: true }).promise;
  check('svg->pdf: one page', pdf.numPages, 1);
} else {
  skip('svg->pdf', 'LibreOffice (soffice) not installed');
}

// --- AI (PDF-based) -> PNG / JPG / PDF ---
out = await convert(ai, 'ai', 'png');
check('ai->png: magic bytes', hasMagic(out.buffer, PNG_MAGIC), true);
check('ai->png: mime', out.mime, 'image/png');
meta = await sharp(out.buffer).metadata();
check('ai->png: rendered at 2x', `${meta.width}x${meta.height}`, '400x200');

out = await convert(ai, 'ai', 'jpg');
check('ai->jpg: magic bytes', hasMagic(out.buffer, JPG_MAGIC), true);
check('ai->jpg: mime', out.mime, 'image/jpeg');

out = await convert(ai, 'ai', 'pdf');
check('ai->pdf: magic bytes', hasMagic(out.buffer, PDF_MAGIC), true);
check('ai->pdf: mime', out.mime, 'application/pdf');

// --- DXF wrapper: guarded, fails cleanly without LibreCAD ---
// NOTE: `librecad --version` cannot be used as a probe — it needs a
// display and fails headless even when installed. Probe with `which`.
let librecadOk = true;
try {
  await execFileAsync('which', ['librecad'], { timeout: 10000 });
} catch {
  librecadOk = false;
}
if (!librecadOk) {
  let threw = null;
  try {
    await design.dxfToPdf({ buffer: Buffer.from('  0\nSECTION\n', 'utf8') });
  } catch (err) {
    threw = err;
  }
  check('dxf->pdf: missing LibreCAD gives a clear error', (threw?.message || '').includes('LibreCAD'), true);
} else {
  skip('dxf->pdf missing-binary check', 'LibreCAD is installed on this machine');
}

// --- errors ---
let threw = null;
try {
  await convert(psd, 'psd', 'ai');
} catch (err) {
  threw = err;
}
check('errors: psd->ai rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(svgBuf, 'svg', 'ai');
} catch (err) {
  threw = err;
}
check('errors: svg->ai rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(Buffer.from('%!PS-Adobe-3.0 EPSF-3.0', 'utf8'), 'eps', 'png');
} catch (err) {
  threw = err;
}
check('errors: eps->png rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(Buffer.from('this is not a psd', 'utf8'), 'psd', 'png');
} catch (err) {
  threw = err;
}
check('errors: garbage psd throws', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from('not an svg', 'utf8'), 'svg', 'png');
} catch (err) {
  threw = err;
}
check('errors: garbage svg throws', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from('%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator', 'utf8'), 'ai', 'png');
} catch (err) {
  threw = err;
}
check('errors: non-PDF ai rejected', (threw?.message || '').includes('not PDF-based'), true);
threw = null;
try {
  await convert(Buffer.alloc(0), 'psd', 'png');
} catch (err) {
  threw = err;
}
check('errors: empty buffer rejected', threw instanceof Error, true);

// --- no temp dirs left behind ---
const workdir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-design-test-'));
try {
  await convert(psd, 'psd', 'png', workdir);
  await convert(svgBuf, 'svg', 'jpg', workdir);
  if (sofficeOk) await convert(svgBuf, 'svg', 'pdf', workdir);
  const leftovers = await readdir(workdir);
  check('cleanup: no temp dirs left in workdir', leftovers.length, 0);
} finally {
  await rm(workdir, { recursive: true, force: true });
}

console.log(`\nDesign: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}${skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''}`);
if (failures.length > 0) process.exit(1);
