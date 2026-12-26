// Converter route checks: the generic /api/convert endpoint, the
// archive/compress/speech endpoints, /api/convert/supported, and the
// OCR format parameter. Starts the real app on an ephemeral port with
// a temporary database — never the real .env or data/yourtool.db.
// Exits non-zero if any check fails.
//
//   node tests/test-convert-routes.mjs
//
// LibreOffice and 7z checks are skipped gracefully on a machine
// without them (the engine suites cover those pairs in full). The
// speech endpoint is NOT tested here: it needs faster-whisper and a
// ~75 MB model download on first run; the engine was verified
// manually instead (see server/converters/speech.js).
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { createApp } from '../server/server.js';

const execFileAsync = promisify(execFile);
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(testsDir, 'fixtures');

const failures = [];
const skipped = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}
function skip(name, reason) {
  console.log(`SKIP  ${name} (${reason})`);
  skipped.push(name);
}

async function hasBinary(name) {
  try {
    await execFileAsync('which', [name]);
    return true;
  } catch {
    return false;
  }
}
const soffice = await hasBinary('soffice');
const sevenZ = await hasBinary('7z');

const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-convert-routes-'));
const dbPath = path.join(tmpDir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;
const db = app.locals.db;

function postForm(url, fields = {}, files = []) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (const { field, blob, name } of files) form.append(field, blob, name);
  return fetch(`${base}${url}`, { method: 'POST', body: form });
}
const fileBlob = (buffer, type = 'application/octet-stream') =>
  new Blob([buffer], { type });
const isPdf = (buf) => buf.subarray(0, 4).toString('latin1') === '%PDF';
const isZip = (buf) => buf[0] === 0x50 && buf[1] === 0x4b;
const isJpeg = (buf) => buf[0] === 0xff && buf[1] === 0xd8;

try {
  // --- /api/convert/supported ---
  {
    const res = await fetch(`${base}/api/convert/supported`);
    const body = await res.json();
    check('supported: status', res.status, 200);
    check('supported: 10 families', body.families?.length, 10);
    const docs = body.families.find((f) => f.slug === 'convert-documents');
    check(
      'supported: documents has txt->pdf',
      docs?.pairs.some((p) => p.from === 'txt' && p.to === 'pdf'),
      true,
    );
    const speech = body.families.find((f) => f.slug === 'speech-to-text');
    check(
      'supported: speech has mp3->txt',
      speech?.pairs.some((p) => p.from === 'mp3' && p.to === 'txt'),
      true,
    );
    check('supported: documents enabled', docs?.enabled, true);
    check(
      'supported: documents has docx->pptx',
      docs?.pairs.some((p) => p.from === 'docx' && p.to === 'pptx'),
      true,
    );
    check(
      'supported: documents has pdf->docx',
      docs?.pairs.some((p) => p.from === 'pdf' && p.to === 'docx'),
      true,
    );
    check(
      'supported: archives has zip->7z',
      body.families
        .find((f) => f.slug === 'convert-archives')
        ?.pairs.some((p) => p.from === 'zip' && p.to === '7z'),
      true,
    );
  }

  // --- /api/tools lists the new families ---
  {
    const res = await fetch(`${base}/api/tools`);
    const tools = await res.json();
    check(
      'tools: convert-images listed',
      tools.some((t) => t.slug === 'convert-images' && t.enabled),
      true,
    );
    check('tools: 24 total', tools.length, 24);
  }

  // --- generic convert: pdf -> txt (pdfjs only, no LibreOffice) ---
  {
    const pdf = await readFile(path.join(fixturesDir, 'text-5page.pdf'));
    const res = await postForm(
      '/api/convert',
      { to: 'txt' },
      [{ field: 'file', blob: fileBlob(pdf, 'application/pdf'), name: 'text-5page.pdf' }],
    );
    check('convert pdf->txt: status', res.status, 200);
    const text = await res.text();
    check('convert pdf->txt: has text', text.length > 0, true);
    check(
      'convert pdf->txt: disposition',
      (res.headers.get('Content-Disposition') || '').includes('converted.txt'),
      true,
    );
  }

  // --- generic convert: pdf -> docx (hub pair, shared engine) ---
  {
    const pdf = await readFile(path.join(fixturesDir, 'text-5page.pdf'));
    const res = await postForm(
      '/api/convert',
      { to: 'docx' },
      [{ field: 'file', blob: fileBlob(pdf, 'application/pdf'), name: 'text-5page.pdf' }],
    );
    check('convert pdf->docx: status', res.status, 200);
    const buf = Buffer.from(await res.arrayBuffer());
    check('convert pdf->docx: docx magic', isZip(buf), true);
    check(
      'convert pdf->docx: disposition',
      (res.headers.get('Content-Disposition') || '').includes('converted.docx'),
      true,
    );
  }

  // --- generic convert: png -> jpg (sharp) ---
  {
    const png = await readFile(path.join(fixturesDir, 'sample.png'));
    const res = await postForm(
      '/api/convert',
      { to: 'jpg' },
      [{ field: 'file', blob: fileBlob(png, 'image/png'), name: 'sample.png' }],
    );
    check('convert png->jpg: status', res.status, 200);
    check('convert png->jpg: jpeg magic', isJpeg(Buffer.from(await res.arrayBuffer())), true);
  }

  // --- generic convert: srt -> vtt (pure JS) ---
  {
    const srt = Buffer.from(
      '1\n00:00:01,000 --> 00:00:04,000\nHello world\n',
      'utf8',
    );
    const res = await postForm(
      '/api/convert',
      { to: 'vtt' },
      [{ field: 'file', blob: fileBlob(srt, 'application/x-subrip'), name: 'sub.srt' }],
    );
    check('convert srt->vtt: status', res.status, 200);
    check(
      'convert srt->vtt: webvtt header',
      (await res.text()).startsWith('WEBVTT'),
      true,
    );
  }

  // --- generic convert: json -> csv (pure JS) ---
  {
    const json = Buffer.from(
      JSON.stringify([{ name: 'a', n: 1 }, { name: 'b', n: 2 }]),
      'utf8',
    );
    const res = await postForm(
      '/api/convert',
      { to: 'csv' },
      [{ field: 'file', blob: fileBlob(json, 'application/json'), name: 'data.json' }],
    );
    check('convert json->csv: status', res.status, 200);
    check(
      'convert json->csv: header row',
      (await res.text()).split('\n')[0].includes('name'),
      true,
    );
  }

  // --- generic convert: kml -> csv (pure JS) ---
  {
    const kml = Buffer.from(
      '<?xml version="1.0"?><kml><Document><Placemark><name>Home</name><Point><coordinates>1.5,2.5</coordinates></Point></Placemark></Document></kml>',
      'utf8',
    );
    const res = await postForm(
      '/api/convert',
      { to: 'csv' },
      [{ field: 'file', blob: fileBlob(kml, 'application/xml'), name: 'place.kml' }],
    );
    check('convert kml->csv: status', res.status, 200);
    check(
      'convert kml->csv: has coordinates',
      (await res.text()).includes('2.5'),
      true,
    );
  }

  // --- generic convert: txt -> pdf (LibreOffice) ---
  if (soffice) {
    const txt = await readFile(path.join(fixturesDir, 'conv-a.txt'));
    const res = await postForm(
      '/api/convert',
      { to: 'pdf' },
      [{ field: 'file', blob: fileBlob(txt, 'text/plain'), name: 'conv-a.txt' }],
    );
    check('convert txt->pdf: status', res.status, 200);
    check('convert txt->pdf: pdf magic', isPdf(Buffer.from(await res.arrayBuffer())), true);
  } else {
    skip('convert txt->pdf', 'soffice not found');
  }

  // --- generic convert: zip -> 7z (7z binary) ---
  if (sevenZ) {
    const zip = new JSZip();
    zip.file('hello.txt', 'hello');
    const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
    const res = await postForm(
      '/api/convert',
      { to: '7z' },
      [{ field: 'file', blob: fileBlob(zipBuf, 'application/zip'), name: 'a.zip' }],
    );
    check('convert zip->7z: status', res.status, 200);
    check(
      'convert zip->7z: 7z magic',
      Buffer.from(await res.arrayBuffer()).subarray(0, 6).toString('latin1') === '7z\xbc\xaf\x27\x1c',
      true,
    );
  } else {
    skip('convert zip->7z', '7z not found');
  }

  // --- generic convert: errors ---
  {
    const pdf = await readFile(path.join(fixturesDir, 'text-5page.pdf'));
    const res = await postForm(
      '/api/convert',
      { to: 'png' },
      [{ field: 'file', blob: fileBlob(pdf, 'application/pdf'), name: 'text-5page.pdf' }],
    );
    check('convert pdf->png: status', res.status, 400);
    check('convert pdf->png: message', (await res.json()).error, 'Unsupported conversion');
  }
  {
    const res = await postForm('/api/convert', { to: 'pdf' }, []);
    check('convert no file: status', res.status, 400);
  }

  // --- archive create + extract (needs 7z; skipped without it,
  // like the zip->7z check above) ---
  if (sevenZ) {
    const res = await postForm(
      '/api/convert/archive',
      { format: 'zip' },
      [
        { field: 'files', blob: fileBlob(Buffer.from('one'), 'text/plain'), name: 'one.txt' },
        { field: 'files', blob: fileBlob(Buffer.from('two'), 'text/plain'), name: 'two.txt' },
      ],
    );
    check('archive create: status', res.status, 200);
    const zipBuf = Buffer.from(await res.arrayBuffer());
    check('archive create: zip magic', isZip(zipBuf), true);
    const res2 = await postForm(
      '/api/convert/extract',
      {},
      [{ field: 'file', blob: fileBlob(zipBuf, 'application/zip'), name: 'a.zip' }],
    );
    check('archive extract: status', res2.status, 200);
    check(
      'archive extract: filename',
      (res2.headers.get('Content-Disposition') || '').includes('extracted.zip'),
      true,
    );
    check('archive extract: zip magic', isZip(Buffer.from(await res2.arrayBuffer())), true);
  } else {
    skip('archive create + extract', '7z not found');
  }

  // --- image compress ---
  {
    const png = await readFile(path.join(fixturesDir, 'sample.png'));
    const res = await postForm(
      '/api/convert/compress-image',
      { quality: '70' },
      [{ field: 'file', blob: fileBlob(png, 'image/png'), name: 'sample.png' }],
    );
    check('compress-image: status', res.status, 200);
    check(
      'compress-image: png magic',
      Buffer.from(await res.arrayBuffer()).subarray(0, 8).toString('hex') ===
        '89504e470d0a1a0a',
      true,
    );
  }

  // --- disabled tool: 403, then re-enable ---
  {
    db.prepare('UPDATE tools SET enabled = 0 WHERE slug = ?').run('convert-images');
    const png = await readFile(path.join(fixturesDir, 'sample.png'));
    const res = await postForm(
      '/api/convert',
      { to: 'jpg' },
      [{ field: 'file', blob: fileBlob(png, 'image/png'), name: 'sample.png' }],
    );
    check('disabled convert-images: status', res.status, 403);
    db.prepare('UPDATE tools SET enabled = 1 WHERE slug = ?').run('convert-images');
  }

  // --- OCR format parameter (tesseract data is cached from earlier runs) ---
  {
    const png = await readFile(path.join(fixturesDir, 'ocr.png'));
    const post = (format) =>
      postForm(
        '/api/ocr',
        { lang: 'eng', format },
        [{ field: 'file', blob: fileBlob(png, 'image/png'), name: 'ocr.png' }],
      );
    const resDocx = await post('docx');
    check('ocr format=docx: status', resDocx.status, 200);
    check(
      'ocr format=docx: docx magic',
      isZip(Buffer.from(await resDocx.arrayBuffer())),
      true,
    );
    const resTxt = await post('txt');
    check('ocr format=txt: status', resTxt.status, 200);
    check(
      'ocr format=txt: content type',
      (resTxt.headers.get('Content-Type') || '').startsWith('text/plain'),
      true,
    );
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
  await rm(tmpDir, { recursive: true, force: true });
}

console.log(
  `\nConvert routes: ${failures.length ? `FAILURES: ${failures.join(', ')}` : 'all checks passed'}${skipped.length ? ` (${skipped.length} skipped)` : ''}`,
);
process.exit(failures.length ? 1 : 0);
