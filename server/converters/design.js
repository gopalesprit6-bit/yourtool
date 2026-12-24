// Design conversions for YourTool Phase 4.
//
// What actually works here (each pair was verified with a real file):
//   - PSD -> PNG/JPG/PDF: ag-psd reads the layers; the flattened image
//     is composited onto a napi-rs canvas. Real Photoshop files carry
//     an embedded flattened composite, which is used when present;
//     files without one (e.g. written by ag-psd itself) are composited
//     layer by layer instead, skipping hidden layers. PDF is the PNG
//     embedded in a one-page PDF via @cantoo/pdf-lib.
//   - SVG -> PNG/JPG: sharp rasterizes the SVG.
//   - SVG -> PDF: LibreOffice Draw import + PDF export (soffice CLI).
//     Needs LibreOffice installed; on the PC that is the same
//     LibreOffice 24.2 the VM has (or any recent one).
//   - AI -> PNG/JPG/PDF: Illustrator files saved as PDF-based AI are
//     real PDFs (they start with %PDF). The first page is rendered
//     with pdfjs-dist for PNG/JPG; for PDF the validated bytes are
//     returned as a .pdf. An AI file that is not PDF-based (old
//     PostScript AI) is rejected, not silently mangled.
//
// What does NOT work, and why:
//   - EPS -> anything: needs Ghostscript (gs), which is not installed
//     on this VM or expected on the PC. No free pure-JS EPS renderer.
//   - SVG -> AI: AI is a proprietary Illustrator format; shipping a
//     renamed PDF as .ai would be dishonest, so the pair is not offered.
//   - CDR / FIG: proprietary formats (CorelDRAW / Figma) with no free
//     converter. Not attempted.
//   - DWG -> anything: proprietary AutoCAD format; conversion needs
//     paid ODA libraries. Not attempted.
//   - DXF -> PDF: LibreCAD's `dxf2pdf` console tool is the free path,
//     but it hangs headless on this VM (blocked, ~0 CPU, no output in
//     120s across three attempts, even with QT_QPA_PLATFORM=offscreen).
//     The wrapper below is kept, guarded, and NOT in SUPPORTED: it
//     throws a clear error when LibreCAD is missing or times out, and
//     must be verified on the PC before anyone registers it.
//
// NOTE for the coordinator: `ag-psd`, `sharp`, `@napi-rs/canvas`,
// `@cantoo/pdf-lib` and `pdfjs-dist` are already project dependencies.
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getCompositeImageData, initializeCanvas, readPsd } from 'ag-psd';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';

const execFileAsync = promisify(execFile);

// ag-psd needs a canvas factory before it can read pixel data.
initializeCanvas(createCanvas);

const CLI_TIMEOUT_MS = 60000;
const MAX_PSD_DIMENSION = 8000;
const MAX_RENDER_DIMENSION = 2000;

function pair(from, to) {
  return { from, to, mime: MIME[to] };
}

const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  pdf: 'application/pdf',
};

export const SUPPORTED = [
  pair('psd', 'png'),
  pair('psd', 'jpg'),
  pair('psd', 'pdf'),
  pair('svg', 'png'),
  pair('svg', 'jpg'),
  pair('svg', 'pdf'),
  pair('ai', 'png'),
  pair('ai', 'jpg'),
  pair('ai', 'pdf'),
];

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
  return mkdtemp(path.join(base, 'yourtool-design-'));
}

// --- PSD ---

// Composite the PSD onto a canvas. Prefer the flattened composite
// Photoshop embeds (most faithful); fall back to stacking the visible
// layers ourselves when the file has none.
function compositePsd(psd) {
  const { width, height } = psd;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > MAX_PSD_DIMENSION ||
    height > MAX_PSD_DIMENSION
  ) {
    throw new Error('Could not read this PSD file');
  }
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const flat = getCompositeImageData(psd);
  if (flat && flat.data) {
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(flat.data), flat.width, flat.height),
      0,
      0,
    );
    return canvas;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const drawLayers = (layers) => {
    for (const layer of layers || []) {
      if (layer.hidden) continue;
      if (layer.children?.length) {
        drawLayers(layer.children);
        continue;
      }
      const layerCanvas = layer.canvas;
      if (!layerCanvas) continue;
      // ag-psd reports opacity as 0..1 (older files may carry 0..255).
      const opacity = layer.opacity ?? 1;
      ctx.globalAlpha = opacity > 1 ? opacity / 255 : opacity;
      ctx.drawImage(layerCanvas, layer.left ?? 0, layer.top ?? 0);
    }
  };
  drawLayers(psd.children);
  ctx.globalAlpha = 1;
  return canvas;
}

function readPsdBuffer(buffer) {
  let psd;
  try {
    psd = readPsd(buffer);
  } catch {
    throw new Error('Could not read this PSD file');
  }
  return compositePsd(psd);
}

// --- PDF rendering (AI input, PSD output) ---

async function renderPdfFirstPage(buffer, toExt) {
  let pdf;
  try {
    pdf = await pdfjsLib
      .getDocument({ data: Uint8Array.from(buffer), disableWorker: true })
      .promise;
  } catch {
    throw new Error('Could not read this file as a PDF');
  }
  if (!pdf.numPages) throw new Error('Could not read this file as a PDF');
  const page = await pdf.getPage(1);
  try {
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_RENDER_DIMENSION / Math.max(base.width, base.height, 1));
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const canvasFactory = {
      create(width, height) {
        const scratch = createCanvas(Math.ceil(width), Math.ceil(height));
        return { canvas: scratch, context: scratch.getContext('2d') };
      },
      reset({ canvas: scratch }, width, height) {
        scratch.width = width;
        scratch.height = height;
      },
      destroy() {},
    };
    await page.render({ canvasContext: ctx, viewport, canvasFactory }).promise;
    return toExt === 'jpg'
      ? canvas.toBuffer('image/jpeg', 90)
      : canvas.toBuffer('image/png');
  } finally {
    page.cleanup();
  }
}

async function pngToPdf(pngBuffer, width, height) {
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(pngBuffer);
  // One page sized to the image (72 dpi), capped so a huge PSD does
  // not produce an absurd page size.
  const maxSide = 1440; // 20 inches
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  const page = doc.addPage([width * scale, height * scale]);
  page.drawImage(image, { x: 0, y: 0, width: width * scale, height: height * scale });
  return Buffer.from(await doc.save());
}

// --- SVG -> PDF via LibreOffice Draw ---

async function svgToPdf(buffer, tmpDir) {
  const inPath = path.join(tmpDir, 'input.svg');
  const outDir = path.join(tmpDir, 'out');
  const profileDir = path.join(tmpDir, 'profile');
  // Same file:// URL rule as documents.js: on Windows the profile
  // path needs three slashes and forward slashes, or soffice hangs.
  const profileUrl = 'file:///' + profileDir.replace(/\\/g, '/').replace(/^\/+/, '');
  await mkdir(outDir, { recursive: true });
  await writeFile(inPath, buffer);
  try {
    await execFileAsync(
      'soffice',
      [
        `-env:UserInstallation=${profileUrl}`,
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        inPath,
      ],
      { timeout: CLI_TIMEOUT_MS, env: { ...process.env, HOME: tmpDir } },
    );
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error('SVG to PDF needs LibreOffice, which is not installed');
    }
    throw new Error('Could not convert this SVG file to PDF');
  }
  let pdf;
  try {
    pdf = await readFile(path.join(outDir, 'input.pdf'));
  } catch {
    throw new Error('Could not convert this SVG file to PDF');
  }
  if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Could not convert this SVG file to PDF');
  }
  return pdf;
}

// --- DXF -> PDF via LibreCAD (guarded, UNVERIFIED — see header) ---
//
// LibreCAD's `dxf2pdf` console tool hangs headless on this VM, so this
// is deliberately NOT in SUPPORTED. It is kept so the PC build can
// flip it on after a real verification there: if `librecad` is
// missing it fails fast with a plain-English error instead of hanging.
export async function dxfToPdf({ buffer, workdir }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  const tmpDir = await withTempDir(workdir);
  try {
    const inPath = path.join(tmpDir, 'input.dxf');
    const outPath = path.join(tmpDir, 'output.pdf');
    await writeFile(inPath, buffer);
    try {
      await execFileAsync('librecad', ['dxf2pdf', '-a', '-o', outPath, inPath], {
        timeout: CLI_TIMEOUT_MS,
        env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' },
      });
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new Error(
          'DXF to PDF needs LibreCAD, which is not installed. On Windows install it with: winget install LibreCAD.LibreCAD',
        );
      }
      if (err.killed) {
        throw new Error('LibreCAD did not finish converting this DXF file in time');
      }
      throw new Error('Could not convert this DXF file to PDF');
    }
    let pdf;
    try {
      pdf = await readFile(outPath);
    } catch {
      throw new Error('Could not convert this DXF file to PDF');
    }
    if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Could not convert this DXF file to PDF');
    }
    return { buffer: pdf, filename: 'converted.pdf', mime: 'application/pdf' };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

// --- entry point ---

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
    let out;
    if (from === 'psd') {
      const canvas = readPsdBuffer(buffer);
      if (to === 'pdf') {
        const png = canvas.toBuffer('image/png');
        out = await pngToPdf(png, canvas.width, canvas.height);
      } else if (to === 'jpg') {
        out = canvas.toBuffer('image/jpeg', 90);
      } else {
        out = canvas.toBuffer('image/png');
      }
    } else if (from === 'svg') {
      if (to === 'pdf') {
        out = await svgToPdf(buffer, tmpDir);
      } else {
        try {
          out = await (to === 'jpg'
            ? sharp(buffer).jpeg({ quality: 90 }).toBuffer()
            : sharp(buffer).png().toBuffer());
        } catch {
          throw new Error('Could not read this SVG file');
        }
      }
    } else if (from === 'ai') {
      // PDF-based AI only: the file must start with %PDF and parse.
      if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new Error(
          'This AI file is not PDF-based (old PostScript AI files cannot be converted)',
        );
      }
      if (to === 'pdf') {
        // Validate it really is a readable PDF before handing it back.
        await renderPdfFirstPage(buffer, 'png');
        out = Buffer.from(buffer);
      } else {
        out = await renderPdfFirstPage(buffer, to);
      }
    }
    if (!out || out.length === 0) throw new Error('Conversion produced no output');
    return { buffer: Buffer.from(out), filename: safeFilename(to), mime: MIME[to] };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}
