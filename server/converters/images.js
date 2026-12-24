// Image conversions for YourTool Phase 4.
//
// Engine: sharp (libvips) for jpg/png/webp/tiff/gif, plus two helpers
// for formats sharp cannot handle on its own:
//   - BMP in/out via bmp-js (sharp has no BMP codec on this build —
//     reading a BMP throws "unsupported image format", and there is no
//     .bmp() output method). bmp-js decodes to raw RGBA, which sharp
//     eats, and encodes raw RGBA back to a .bmp file.
//   - HEIC in via the `heif-convert` CLI (libheif). sharp can read a
//     HEIC file's metadata but cannot decode its pixels here: the
//     bundled libheif has no HEVC decoder plugin (libde265 is not
//     built in), so sharp fails with "Support for this compression
//     format has not been built in: HEVC". heif-convert decodes it
//     fine, so HEIC input goes: heif-convert -> PNG -> sharp.
//     There is no HEIC *output*: no HEVC encoder exists on this VM
//     (heif-enc reports "No HEVC encoder available"), so heic is
//     input-only.
//   - Animated GIF input: only the first frame is converted (sharp
//     reads the first frame). Animated output is never produced.
//
// NOTE for the coordinator: `bmp-js` is currently only a transitive
// dependency (via tesseract.js). It must be added to package.json
// dependencies for this module to keep working after a clean install.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import bmp from 'bmp-js';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

const MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tiff: 'image/tiff',
  bmp: 'image/bmp',
  gif: 'image/gif',
};

// 'jpeg' is the same format as 'jpg'; both spellings are accepted and
// listed so the router can match an uploaded .jpeg by extension.
const INPUTS = ['jpg', 'jpeg', 'png', 'webp', 'tiff', 'bmp', 'heic', 'gif'];
const OUTPUTS = ['jpg', 'png', 'webp', 'tiff', 'bmp', 'gif'];

function pair(from, to) {
  return { from, to, mime: MIME[to] };
}

// Every verified input x output pair, minus same-format pairs
// (jpg->jpg, png->png, ...). jpeg->jpg is a real re-encode, so it
// stays in — 'jpeg' !== 'jpg', so the filter below keeps it.
export const SUPPORTED = INPUTS.flatMap((from) =>
  OUTPUTS.filter((to) => to !== from).map((to) => pair(from, to)),
).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

const SUPPORTED_SET = new Set(SUPPORTED.map((p) => `${p.from}>${p.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

function safeFilename(toExt) {
  return `converted.${toExt}`;
}

async function withTempDir(workdir) {
  const base = workdir || os.tmpdir();
  return mkdtemp(path.join(base, 'yourtool-img-'));
}

// Decode any supported input into a sharp instance. BMP and HEIC need
// the helper paths described at the top of this file.
async function decodeToSharp(buffer, fromExt, tmpDir) {
  if (fromExt === 'bmp') {
    let decoded;
    try {
      decoded = bmp.decode(buffer);
    } catch (err) {
      throw new Error(`Could not read this BMP file: ${err.message}`);
    }
    return sharp(decoded.data, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    });
  }
  if (fromExt === 'heic') {
    const inPath = path.join(tmpDir, 'input.heic');
    const outBase = path.join(tmpDir, 'decoded.png');
    await writeFile(inPath, buffer);
    try {
      await execFileAsync('heif-convert', [inPath, outBase], { timeout: 30000 });
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new Error(
          'HEIC input needs the heif-convert tool (libheif), which is not installed',
        );
      }
      throw new Error(`Could not read this HEIC file: ${(err.stderr || err.message || '').toString().trim().slice(0, 200)}`);
    }
    // Multi-image HEIC files come out as decoded-1.png, decoded-2.png,
    // ... (first image is the primary one). Single-image files come out
    // as decoded.png exactly.
    let pngPath = outBase;
    try {
      await readFile(pngPath);
    } catch {
      pngPath = path.join(tmpDir, 'decoded-1.png');
    }
    const png = await readFile(pngPath);
    return sharp(png);
  }
  return sharp(buffer);
}

// Encode a sharp instance to the requested output format. BMP goes
// through bmp-js because sharp cannot write it.
async function encodeFromSharp(image, toExt, quality) {
  if (toExt === 'bmp') {
    const { data, info } = await image
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return Buffer.from(bmp.encode({ data, width: info.width, height: info.height }).data);
  }
  let pipeline = image;
  if (toExt === 'jpg') pipeline = pipeline.jpeg({ quality });
  else if (toExt === 'png') pipeline = pipeline.png({ quality });
  else if (toExt === 'webp') pipeline = pipeline.webp({ quality });
  else if (toExt === 'tiff') pipeline = pipeline.tiff({ quality });
  else if (toExt === 'gif') pipeline = pipeline.gif();
  return pipeline.toBuffer();
}

export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }
  const tmpDir = await withTempDir(workdir);
  try {
    const image = await decodeToSharp(buffer, from, tmpDir);
    const out = await encodeFromSharp(image, to, 90);
    if (!out || out.length === 0) throw new Error('Conversion produced no output');
    return { buffer: Buffer.from(out), filename: safeFilename(to), mime: MIME[to] };
  } catch (err) {
    if (err && err.message === 'Unsupported conversion') throw err;
    if (err && /unsupported image format|Input buffer/i.test(err.message || '')) {
      throw new Error('Could not read this image file');
    }
    throw err;
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

// Image compress: same formats in, same format back out (HEIC input
// comes back as JPG, since HEIC cannot be written). Quality 1-100 and
// optional max dimensions; images are only ever shrunk, never enlarged.
export async function compressImage({ buffer, fromExt, quality = 80, maxWidth, maxHeight, workdir }) {
  const from = normaliseExt(fromExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  if (!INPUTS.includes(from)) throw new Error('Unsupported conversion');
  const q = Math.max(1, Math.min(100, Math.round(Number(quality) || 80)));
  const tmpDir = await withTempDir(workdir);
  try {
    let image = await decodeToSharp(buffer, from, tmpDir);
    const width = Number(maxWidth) || null;
    const height = Number(maxHeight) || null;
    if (width || height) {
      image = image.resize(width, height, { fit: 'inside', withoutEnlargement: true });
    }
    // HEIC cannot be written back; JPG is the closest lossy equivalent.
    const to = from === 'heic' ? 'jpg' : from === 'jpeg' ? 'jpg' : from;
    const out = await encodeFromSharp(image, to, q);
    if (!out || out.length === 0) throw new Error('Compression produced no output');
    return { buffer: Buffer.from(out), filename: `compressed.${to}`, mime: MIME[to] };
  } catch (err) {
    if (err && /unsupported image format|Input buffer/i.test(err.message || '')) {
      throw new Error('Could not read this image file');
    }
    throw err;
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

// OCR output helpers: the /ocr route returns plain text; these turn it
// into a downloadable Word document or a .txt file. One paragraph per
// line, blank lines kept as empty paragraphs so the layout survives.
// textToDocx is async: Packer.toBuffer returns a Promise<Buffer>, so
// the caller must await it.
export async function textToDocx(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const children = lines.map(
    (line) => new Paragraph({ children: [new TextRun(line)] }),
  );
  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun('')] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

export function textToTxt(text) {
  return Buffer.from(String(text ?? ''), 'utf8');
}
