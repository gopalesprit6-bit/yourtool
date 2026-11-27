// Image conversion checks: sharp engine + BMP (bmp-js) + HEIC
// (heif-convert CLI) + the OCR text helpers. Exits non-zero if any
// check fails. HEIC checks are skipped when heif-convert is missing;
// everything else is skipped when sharp is missing.
//
//   node tests/test-convert-images.mjs
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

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

const MAGIC = {
  jpg: Buffer.from([0xff, 0xd8]),
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  webp: Buffer.from('RIFF'),
  tiff: Buffer.from([0x49, 0x49, 0x2a, 0x00]),
  bmp: Buffer.from('BM'),
  gif: Buffer.from('GIF8'),
};

let images;
let sharp;
let bmpJs;
try {
  images = await import('../server/converters/images.js');
  sharp = (await import('sharp')).default;
  bmpJs = (await import('bmp-js')).default;
} catch (err) {
  console.log(`SKIP  all image checks (sharp/bmp-js/docx not available: ${err.message})`);
  console.log('\nImages: skipped');
  process.exit(0);
}

// --- fixtures, built in-memory ---
const redPng = await sharp({
  create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 0, b: 0 } },
}).png().toBuffer();
const redJpg = await sharp(redPng).jpeg().toBuffer();
const redWebp = await sharp(redPng).webp().toBuffer();
const redTiff = await sharp(redPng).tiff().toBuffer();
const redGif = await sharp(redPng).gif().toBuffer();
const rawRgba = await sharp(redPng).ensureAlpha().raw().toBuffer();
const redBmp = Buffer.from(bmpJs.encode({ data: rawRgba, width: 64, height: 64 }).data);

async function convert(buffer, from, to) {
  return images.convertFile({ buffer, fromExt: from, toExt: to });
}

function hasMagic(buffer, format) {
  return buffer.subarray(0, MAGIC[format].length).equals(MAGIC[format]);
}

// --- SUPPORTED list sanity ---
check('supported: jpg->png listed', images.SUPPORTED.some((p) => p.from === 'jpg' && p.to === 'png'), true);
check('supported: heic->png listed', images.SUPPORTED.some((p) => p.from === 'heic' && p.to === 'png'), true);
check('supported: bmp->jpg listed', images.SUPPORTED.some((p) => p.from === 'bmp' && p.to === 'jpg'), true);
check('supported: no jpg->jpg pair', images.SUPPORTED.some((p) => p.from === 'jpg' && p.to === 'jpg'), false);
check('supported: no heic output', images.SUPPORTED.some((p) => p.to === 'heic'), false);
check('supported: no pdf pair', images.SUPPORTED.some((p) => p.to === 'pdf' || p.from === 'pdf'), false);

// --- sharp-native conversions ---
for (const [from, buf, to, mime] of [
  ['png', redPng, 'jpg', 'image/jpeg'],
  ['png', redPng, 'webp', 'image/webp'],
  ['png', redPng, 'tiff', 'image/tiff'],
  ['png', redPng, 'gif', 'image/gif'],
  ['jpg', redJpg, 'png', 'image/png'],
  ['webp', redWebp, 'png', 'image/png'],
  ['tiff', redTiff, 'png', 'image/png'],
  ['gif', redGif, 'png', 'image/png'],
  ['jpeg', redJpg, 'png', 'image/png'],
  ['jpg', redJpg, 'webp', 'image/webp'],
]) {
  const out = await convert(buf, from, to);
  check(`${from}->${to}: non-empty`, out.buffer.length > 0, true);
  check(`${from}->${to}: magic bytes`, hasMagic(out.buffer, to), true);
  check(`${from}->${to}: mime`, out.mime, mime);
  check(`${from}->${to}: filename`, out.filename, `converted.${to}`);
  const meta = await sharp(out.buffer).metadata();
  check(`${from}->${to}: dimensions kept`, `${meta.width}x${meta.height}`, '64x64');
}

// --- BMP via bmp-js ---
for (const [from, buf, to] of [
  ['bmp', redBmp, 'png'],
  ['bmp', redBmp, 'jpg'],
  ['png', redPng, 'bmp'],
  ['jpg', redJpg, 'bmp'],
]) {
  const out = await convert(buf, from, to);
  check(`${from}->${to}: non-empty`, out.buffer.length > 0, true);
  check(`${from}->${to}: magic bytes`, hasMagic(out.buffer, to), true);
}
const bmpOut = await convert(redPng, 'png', 'bmp');
const bmpBack = bmpJs.decode(bmpOut.buffer);
check('png->bmp: decodes back to 64x64', `${bmpBack.width}x${bmpBack.height}`, '64x64');

// --- HEIC via heif-convert (skipped if the CLI is missing) ---
let heifConvertOk = true;
try {
  await execFileAsync('heif-convert', ['--version'], { timeout: 10000 });
} catch {
  heifConvertOk = false;
}
if (heifConvertOk) {
  const heic = await readFile(path.join(fixturesDir, 'sample.heic'));
  for (const to of ['png', 'jpg']) {
    const out = await convert(heic, 'heic', to);
    check(`heic->${to}: non-empty`, out.buffer.length > 0, true);
    check(`heic->${to}: magic bytes`, hasMagic(out.buffer, to), true);
    const meta = await sharp(out.buffer).metadata();
    check(`heic->${to}: real dimensions`, `${meta.width}x${meta.height}`, '1280x854');
  }
} else {
  skip('heic->png', 'heif-convert not installed');
  skip('heic->jpg', 'heif-convert not installed');
}

// --- compressImage ---
const big = await sharp({
  create: { width: 512, height: 512, channels: 3, background: { r: 10, g: 120, b: 200 } },
}).png().toBuffer();
// A flat-colour PNG is already tiny at any quality (PNG is lossless),
// so the quality comparison uses a noisy JPEG, where quality matters.
const noise = Buffer.alloc(512 * 512 * 3);
for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 37 + 11) % 256;
const bigJpg = await sharp(noise, { raw: { width: 512, height: 512, channels: 3 } })
  .jpeg({ quality: 95 })
  .toBuffer();
const hiQ = await images.compressImage({ buffer: bigJpg, fromExt: 'jpg', quality: 90 });
const loQ = await images.compressImage({ buffer: bigJpg, fromExt: 'jpg', quality: 10 });
check('compress: output is a jpg', hasMagic(loQ.buffer, 'jpg'), true);
check('compress: low quality is smaller than high quality', loQ.buffer.length < hiQ.buffer.length, true);
const small = await images.compressImage({ buffer: big, fromExt: 'png', quality: 80, maxWidth: 100 });
const smallMeta = await sharp(small.buffer).metadata();
check('compress: resized to max width', smallMeta.width, 100);
const tiny = await images.compressImage({ buffer: big, fromExt: 'png', quality: 80, maxWidth: 2000 });
const tinyMeta = await sharp(tiny.buffer).metadata();
check('compress: never enlarges', tinyMeta.width, 512);
let threw = null;
try {
  await images.compressImage({ buffer: Buffer.from('not an image'), fromExt: 'png' });
} catch (err) {
  threw = err;
}
check('compress: garbage input throws', threw instanceof Error, true);

// --- OCR text helpers ---
const docxBuf = await images.textToDocx('Hello world\nSecond line\n\nFourth line');
check('textToDocx: non-empty', docxBuf.length > 0, true);
check('textToDocx: zip magic (PK)', docxBuf.subarray(0, 2).toString('ascii'), 'PK');
const txtBuf = images.textToTxt('Hello\nworld');
check('textToTxt: round-trips text', txtBuf.toString('utf8'), 'Hello\nworld');
check('textToTxt: empty input', images.textToTxt('').length, 0);

// --- errors ---
threw = null;
try {
  await convert(redPng, 'png', 'pdf');
} catch (err) {
  threw = err;
}
check('errors: png->pdf rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(redPng, 'pdf', 'png');
} catch (err) {
  threw = err;
}
check('errors: pdf->png rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convert(Buffer.alloc(0), 'png', 'jpg');
} catch (err) {
  threw = err;
}
check('errors: empty buffer rejected', threw instanceof Error, true);
threw = null;
try {
  await convert(Buffer.from('this is not an image at all'), 'png', 'jpg');
} catch (err) {
  threw = err;
}
check('errors: garbage image throws', threw instanceof Error, true);

console.log(`\nImages: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}${skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''}`);
if (failures.length > 0) process.exit(1);
