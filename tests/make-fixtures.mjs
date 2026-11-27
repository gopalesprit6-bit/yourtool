// Builds the test fixtures in tests/fixtures/. Run it directly:
//   node tests/make-fixtures.mjs
// The test script runs it automatically when a fixture is missing.
//
// Fixtures:
//   text-5page.pdf   5 pages of plain text
//   image-heavy.pdf  2 pages sharing one large noisy PNG (hard to compress)
//   encrypted.pdf    text-5page.pdf protected with password "test123"
//   sample.png       the noisy PNG on its own (for JPG-to-PDF)
//   sample.jpg       a small JPEG (for JPG-to-PDF)

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { protectPdf } from '../public/js/pdf-ops.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
await mkdir(fixturesDir, { recursive: true });

// Deterministic pseudo-random bytes, so fixtures are reproducible.
function mulberry32(seed) {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Minimal PNG encoder: 8-bit RGB, no filtering, one IDAT chunk.
// pdf-lib cannot embed SVG, so the noisy PNG is built by hand.
const crcTable = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function makeNoisePng(width, height) {
  const random = mulberry32(42);
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const offset = y * stride + 1 + x * 3;
      raw[offset] = Math.floor(random() * 256);
      raw[offset + 1] = Math.floor(random() * 256);
      raw[offset + 2] = Math.floor(random() * 256);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return new Uint8Array(png);
}

async function makeTextPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let page = 1; page <= 5; page++) {
    const pdfPage = doc.addPage([612, 792]);
    pdfPage.drawText(`Test document - page ${page}`, {
      x: 72,
      y: 720,
      size: 18,
      font,
      color: rgb(0.06, 0.32, 0.34),
    });
    pdfPage.drawText('The quick brown fox jumps over the lazy dog. '.repeat(6), {
      x: 72,
      y: 680,
      size: 11,
      font,
      maxWidth: 468,
      lineHeight: 16,
    });
  }
  return doc.save();
}

const textPdf = await makeTextPdf();
await writeFile(join(fixturesDir, 'text-5page.pdf'), textPdf);
console.log(`text-5page.pdf: ${textPdf.length} bytes, 5 pages`);

const noisePng = makeNoisePng(1200, 800);
await writeFile(join(fixturesDir, 'sample.png'), noisePng);

const heavy = await PDFDocument.create();
const image = await heavy.embedPng(noisePng);
for (let i = 0; i < 2; i++) {
  const page = heavy.addPage([612, 792]);
  page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
}
const heavyPdf = await heavy.save();
await writeFile(join(fixturesDir, 'image-heavy.pdf'), heavyPdf);
console.log(`image-heavy.pdf: ${heavyPdf.length} bytes, 2 pages`);

const { createCanvas } = await import('@napi-rs/canvas');
const canvas = createCanvas(400, 300);
const ctx = canvas.getContext('2d');
const gradient = ctx.createLinearGradient(0, 0, 400, 300);
gradient.addColorStop(0, '#0f5257');
gradient.addColorStop(1, '#e8a33d');
ctx.fillStyle = gradient;
ctx.fillRect(0, 0, 400, 300);
ctx.fillStyle = '#ffffff';
ctx.font = 'bold 32px sans-serif';
ctx.fillText('Test', 140, 160);
await writeFile(join(fixturesDir, 'sample.jpg'), canvas.toBuffer('image/jpeg', 90));
console.log('sample.jpg: written');

// OCR fixture: large dark words on a white background, easy to read.
const ocrCanvas = createCanvas(800, 300);
const ocrCtx = ocrCanvas.getContext('2d');
ocrCtx.fillStyle = '#ffffff';
ocrCtx.fillRect(0, 0, 800, 300);
ocrCtx.fillStyle = '#111111';
ocrCtx.font = 'bold 72px sans-serif';
ocrCtx.fillText('HELLO OCR', 90, 180);
await writeFile(join(fixturesDir, 'ocr.png'), ocrCanvas.toBuffer('image/png'));
console.log('ocr.png: written');

const encrypted = await protectPdf(textPdf, 'test123');
await writeFile(join(fixturesDir, 'encrypted.pdf'), encrypted);
console.log(`encrypted.pdf: ${encrypted.length} bytes (password: test123)`);
