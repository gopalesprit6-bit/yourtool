// Server-side tool checks: PDF to Word and OCR. Starts the real app on
// an ephemeral port with a temporary database — never the real .env or
// the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-server-tools.mjs
//
// The OCR check needs tesseract.js to download its language data on
// first use; if that download is slow or unavailable here, the check
// fails loudly instead of passing quietly — see withTimeout below.
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import JSZip from 'jszip';
import { createApp } from '../server/server.js';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(testsDir, 'fixtures');

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

async function startApp(dbPath, secret) {
  // Each createApp call builds its own rate limiter, so instances are independent.
  const app = createApp({ dbPath, sessionSecret: secret });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { app, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopApp({ app, server }) {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
}

function postFile(base, url, file, filename, extra = {}) {
  const form = new FormData();
  form.append('file', file, filename);
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  return fetch(`${base}${url}`, { method: 'POST', body: form });
}

// Tesseract downloads language data the first time it runs. Give it two
// minutes; if it still hasn't answered, fail loudly — a skipped OCR
// check must never look like a pass.
function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function makeWordPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page1 = doc.addPage([612, 792]);
  page1.drawText('Quarterly Report', {
    x: 72,
    y: 720,
    size: 24,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  page1.drawText('The quick brown fox jumps over the lazy dog.', {
    x: 72,
    y: 680,
    size: 12,
    font,
  });
  const page2 = doc.addPage([612, 792]);
  page2.drawText('Second page body text for the Word file.', {
    x: 72,
    y: 720,
    size: 12,
    font,
  });
  return doc.save();
}

const tmp = await mkdtemp(path.join(os.tmpdir(), 'yourtool-server-tools-test-'));
try {
  const dbPath = path.join(tmp, 'yourtool-test.db');
  const secret = 'test-secret-not-a-real-one';

  // OCR fixture: built by tests/make-fixtures.mjs when missing.
  try {
    await access(path.join(fixturesDir, 'ocr.png'));
  } catch {
    console.log('ocr fixture missing — building fixtures first...');
    await import('./make-fixtures.mjs');
  }
  const ocrImage = await readFile(path.join(fixturesDir, 'ocr.png'));

  const app = await startApp(dbPath, secret);
  const { base } = app;

  const tools = await (await fetch(`${base}/api/tools`)).json();
  check('GET /api/tools lists 24 tools', tools.length, 24);
  check(
    'pdf-to-word is listed and enabled',
    tools.find((tool) => tool.slug === 'pdf-to-word')?.enabled,
    true,
  );
  check('ocr is listed and enabled', tools.find((tool) => tool.slug === 'ocr')?.enabled, true);

  // --- PDF to Word ---
  const pdfBytes = await makeWordPdf();
  const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
  const converted = await postFile(base, '/api/convert/pdf-to-word', pdfBlob, 'report.pdf');
  check('PDF to Word -> 200', converted.status, 200);
  check(
    'PDF to Word content type is docx',
    converted.headers.get('content-type'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  const docxBytes = new Uint8Array(await converted.arrayBuffer());
  const zip = await JSZip.loadAsync(docxBytes);
  const documentXml = await zip.file('word/document.xml').async('string');
  check('docx contains the heading', documentXml.includes('Quarterly Report'), true);
  check('docx contains the body text', documentXml.includes('The quick brown fox'), true);
  check('docx contains the second page text', documentXml.includes('Second page body text'), true);

  const wrongType = await postFile(
    base,
    '/api/convert/pdf-to-word',
    new Blob(['not a pdf'], { type: 'text/plain' }),
    'notes.txt',
  );
  check('PDF to Word with a .txt file -> 400', wrongType.status, 400);
  await wrongType.arrayBuffer();

  const noFile = await fetch(`${base}/api/convert/pdf-to-word`, {
    method: 'POST',
    body: new FormData(),
  });
  check('PDF to Word with no file -> 400', noFile.status, 400);
  await noFile.arrayBuffer();

  // Disabled tool -> 403, then back on.
  app.app.locals.db
    .prepare('UPDATE tools SET enabled = 0 WHERE slug = ?')
    .run('pdf-to-word');
  const disabled = await postFile(base, '/api/convert/pdf-to-word', pdfBlob, 'report.pdf');
  check('PDF to Word while disabled -> 403', disabled.status, 403);
  const disabledBody = await disabled.json();
  check('disabled error message', disabledBody.error, 'This tool is currently disabled');
  app.app.locals.db
    .prepare('UPDATE tools SET enabled = 1 WHERE slug = ?')
    .run('pdf-to-word');

  // --- OCR: validation first (no tesseract startup) ---
  const badLang = await postFile(
    base,
    '/api/ocr',
    new Blob([ocrImage], { type: 'image/png' }),
    'ocr.png',
    { lang: 'fra' },
  );
  check('OCR with unsupported language -> 400', badLang.status, 400);
  await badLang.arrayBuffer();

  const ocrWrongType = await postFile(
    base,
    '/api/ocr',
    new Blob(['hello'], { type: 'text/plain' }),
    'notes.txt',
  );
  check('OCR with a .txt file -> 400', ocrWrongType.status, 400);
  await ocrWrongType.arrayBuffer();

  const manyPages = await PDFDocument.create();
  for (let i = 0; i < 11; i += 1) manyPages.addPage([612, 792]);
  const tooLong = await postFile(
    base,
    '/api/ocr',
    new Blob([await manyPages.save()], { type: 'application/pdf' }),
    'long.pdf',
  );
  check('OCR with an 11-page PDF -> 400', tooLong.status, 400);
  await tooLong.arrayBuffer();

  app.app.locals.db.prepare('UPDATE tools SET enabled = 0 WHERE slug = ?').run('ocr');
  const ocrDisabled = await postFile(
    base,
    '/api/ocr',
    new Blob([ocrImage], { type: 'image/png' }),
    'ocr.png',
  );
  check('OCR while disabled -> 403', ocrDisabled.status, 403);
  await ocrDisabled.arrayBuffer();
  app.app.locals.db.prepare('UPDATE tools SET enabled = 1 WHERE slug = ?').run('ocr');

  // --- OCR: the real check, once (tesseract startup is slow) ---
  const ocrRes = await withTimeout(
    postFile(base, '/api/ocr', new Blob([ocrImage], { type: 'image/png' }), 'ocr.png'),
    120000,
    'OCR timed out after 120s — tesseract language data may not have downloaded',
  );
  check('OCR -> 200', ocrRes.status, 200);
  const ocrBody = await ocrRes.json();
  check('OCR returns 1 page', ocrBody.pages, 1);
  check('OCR returns language eng', ocrBody.language, 'eng');
  check('OCR text contains "hello"', (ocrBody.text || '').toLowerCase().includes('hello'), true);

  // Successful conversions were recorded as events.
  const recorded = app.app.locals.db
    .prepare("SELECT COUNT(*) AS n FROM events WHERE tool = 'pdf-to-word' AND ok = 1")
    .get();
  check('successful conversion recorded an event', recorded.n >= 1, true);

  // --- Rate limit: a fresh app with its own database and the limit at 2 ---
  process.env.CONVERT_RATE_LIMIT_PER_HOUR = '2';
  const limitedDbPath = path.join(tmp, 'yourtool-rate-test.db');
  const limited = await startApp(limitedDbPath, secret);
  const first = await postFile(limited.base, '/api/convert/pdf-to-word', pdfBlob, 'report.pdf');
  check('rate limit: 1st request -> 200', first.status, 200);
  await first.arrayBuffer();
  const second = await postFile(limited.base, '/api/convert/pdf-to-word', pdfBlob, 'report.pdf');
  check('rate limit: 2nd request -> 200', second.status, 200);
  await second.arrayBuffer();
  const third = await postFile(limited.base, '/api/convert/pdf-to-word', pdfBlob, 'report.pdf');
  check('rate limit: 3rd request -> 429', third.status, 429);
  await third.arrayBuffer();
  await stopApp(limited);
  delete process.env.CONVERT_RATE_LIMIT_PER_HOUR;

  await stopApp(app);
} finally {
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll server-tools checks passed.');
