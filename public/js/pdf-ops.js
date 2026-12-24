// The twelve PDF operations. Every function takes bytes in and returns
// bytes out, so the tool pages stay thin: they only wire inputs to these
// functions and hand the result to a download.
//
// Everything runs in the browser. pdf-lib edits the PDF structure;
// pdf.js renders pages when an operation needs pixels (compress, PDF to JPG).
// The same file is imported by the Node tests, where pdf.js uses its legacy
// build with the worker disabled and @napi-rs/canvas stands in for the DOM.

// pdf-lib is loaded lazily: it is 1.36 MB (378 KB gzipped, ~89% of
// a tool page's first load) and no tool needs it until the visitor
// actually runs something. The first function that needs it awaits
// getPdfLib(); the import is cached, so later calls cost nothing.
// In the browser the import map points '@cantoo/pdf-lib' at
// the pinned CDN build; in Node it resolves from node_modules.
let pdfLibPromise = null;

async function getPdfLib() {
  if (!pdfLibPromise) {
    pdfLibPromise = import('@cantoo/pdf-lib').catch(() => {
      pdfLibPromise = null;
      throw new Error('Could not load the PDF library. Check your internet connection and try again — your file has not left this device.');
    });
  }
  return pdfLibPromise;
}

const isNode = () =>
  typeof process !== 'undefined' && !!process.versions?.node;

// pdf.js is loaded lazily: only compress and PDF-to-JPG need it, and the
// browser and Node builds live in different places.
let pdfjsPromise = null;

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      if (isNode()) {
        return import('pdfjs-dist/legacy/build/pdf.mjs');
      }
      const pdfjs = await import('pdfjs-dist');
      // The worker script comes from the same pinned CDN build. Browsers
      // only accept same-origin workers, so fetch it and hand pdf.js a
      // blob URL; if that fails, pdf.js falls back to its fake worker.
      try {
        const workerUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs';
        const code = await (await fetch(workerUrl)).text();
        pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
          new Blob([code], { type: 'text/javascript' }),
        );
      } catch {
        pdfjs.GlobalWorkerOptions.workerSrc =
          'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.mjs';
      }
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

// A blank canvas: a real <canvas> in the browser, @napi-rs/canvas in Node.
// The canvas package is a dev-only test dependency; browsers never touch it.
async function makeCanvas(width, height) {
  if (!isNode()) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    return canvas;
  }
  const { createCanvas } = await import('@napi-rs/canvas');
  return createCanvas(Math.ceil(width), Math.ceil(height));
}

// pdf.js creates scratch canvases while rendering (masks, patterns).
// In Node there is no document, so hand it a factory backed by napi-rs.
async function getCanvasFactory() {
  if (!isNode()) return undefined;
  const { createCanvas } = await import('@napi-rs/canvas');
  return {
    create(width, height) {
      const canvas = createCanvas(width, height);
      return { canvas, context: canvas.getContext('2d') };
    },
    reset({ canvas }, width, height) {
      canvas.width = width;
      canvas.height = height;
    },
    destroy() {},
  };
}

function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

// pdf.js takes ownership of the bytes it is given: it detaches the
// underlying buffer, and it only accepts plain Uint8Arrays (not Buffers).
// Always hand it a fresh copy so the caller's bytes stay usable.
function toPlainBytes(bytes) {
  return new Uint8Array(bytes);
}

// Loads a PDF, turning pdf-lib's terse errors into something a user can act on.
export async function loadPdf(bytes, password) {
  const { PDFDocument } = await getPdfLib();
  try {
    return await PDFDocument.load(bytes, password ? { password } : {});
  } catch (err) {
    const message = String(err?.message || err);
    if (/password|encrypted/i.test(message)) {
      throw new Error('This PDF is password-protected. Enter its password to continue.');
    }
    throw new Error('Could not open this PDF — the file may be corrupt or not a PDF.');
  }
}

// "1-3,5" -> [1, 2, 3, 5] (1-based). Throws a plain message on bad input.
export function parsePageRanges(text, pageCount) {
  const pages = parsePageList(text);
  for (const page of pages) {
    if (page < 1 || page > pageCount) {
      throw new Error(`Page ${page} is out of range — this PDF has ${pageCount} pages.`);
    }
  }
  return pages;
}

// Same parse, without the bounds check. Tool pages use this: they only
// learn the page count once the file is loaded, and the operation itself
// checks the bounds then.
export function parsePageList(text) {
  const pages = [];
  for (const piece of String(text).split(',')) {
    const part = piece.trim();
    if (!part) continue;
    const match = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!match) {
      throw new Error(`"${part}" is not a valid page range. Use numbers like 1-3,5.`);
    }
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start > end) {
      throw new Error(`"${part}" is not a valid page range — the start comes after the end.`);
    }
    for (let page = start; page <= end; page++) pages.push(page);
  }
  if (!pages.length) throw new Error('Enter at least one page, e.g. 1-3,5.');
  return pages;
}

function validatePages(pages, pageCount, label) {
  const wanted = [...new Set(pages)];
  for (const page of wanted) {
    if (!Number.isInteger(page) || page < 1 || page > pageCount) {
      throw new Error(`Page ${page} does not exist — this PDF has ${pageCount} pages.`);
    }
  }
  if (!wanted.length) throw new Error(label);
  return wanted;
}

export async function mergePdfs(files, onProgress) {
  if (!files.length) throw new Error('Add at least one PDF to merge.');
  const { PDFDocument } = await getPdfLib();
  const out = await PDFDocument.create();
  let done = 0;
  for (const bytes of files) {
    const src = await loadPdf(bytes);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((page) => out.addPage(page));
    done += 1;
    onProgress?.(done, files.length);
    // Let the browser paint the progress update between files.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return out.save();
}

// Each comma-separated range becomes its own file: "1-3,5" gives two files.
export async function splitPdf(bytes, ranges) {
  const { PDFDocument } = await getPdfLib();
  const src = await loadPdf(bytes);
  const pageCount = src.getPageCount();
  const parts = [];
  for (const piece of String(ranges).split(',')) {
    const part = piece.trim();
    if (!part) continue;
    const pages = parsePageRanges(part, pageCount);
    const doc = await PDFDocument.create();
    const copied = await doc.copyPages(src, pages.map((p) => p - 1));
    copied.forEach((page) => doc.addPage(page));
    const label =
      pages.length === 1
        ? `page-${pages[0]}`
        : `pages-${pages[0]}-${pages[pages.length - 1]}`;
    parts.push({ name: `${label}.pdf`, bytes: await doc.save() });
  }
  if (!parts.length) throw new Error('Enter at least one page range, e.g. 1-3,5.');
  return parts;
}

// Renders every page to JPEG at a reduced scale and rebuilds the document
// from those images, dropping metadata. Text becomes part of the image,
// so only use it when a smaller file matters more than selectable text.
export async function compressPdf(bytes, quality = 0.6, onProgress) {
  const { PDFDocument } = await getPdfLib();
  const pdfjs = await getPdfJs();
  const pdf = await pdfjs.getDocument({ data: toPlainBytes(bytes), disableWorker: isNode() }).promise;
  const canvasFactory = await getCanvasFactory();
  const out = await PDFDocument.create();
  const scale = Math.max(0.5, 2 * quality);
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const view = page.getViewport({ scale: 1 });
    const renderView = page.getViewport({ scale });
    const canvas = await makeCanvas(renderView.width, renderView.height);
    const renderOptions = { canvasContext: canvas.getContext('2d'), viewport: renderView };
    if (canvasFactory) renderOptions.canvasFactory = canvasFactory;
    await page.render(renderOptions).promise;
    const jpeg = dataUrlToBytes(canvas.toDataURL('image/jpeg', quality));
    const image = await out.embedJpg(jpeg);
    const newPage = out.addPage([view.width, view.height]);
    newPage.drawImage(image, { x: 0, y: 0, width: view.width, height: view.height });
    page.cleanup();
    onProgress?.(i, pdf.numPages);
  }
  return out.save();
}

export async function rotatePdf(bytes, rotation, pageNumbers) {
  const { PDFDocument, degrees } = await getPdfLib();
  if (![90, 180, 270].includes(rotation)) {
    throw new Error('Rotation must be 90, 180, or 270 degrees.');
  }
  const doc = await loadPdf(bytes);
  const count = doc.getPageCount();
  const targets = pageNumbers?.length
    ? validatePages(pageNumbers, count, 'Pick at least one page to rotate.')
    : doc.getPageIndices().map((i) => i + 1);
  for (const page of targets) {
    doc.getPage(page - 1).setRotation(degrees(rotation));
  }
  return doc.save();
}

const isJpeg = (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8;
const isPng = (bytes) =>
  bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;

export async function jpgToPdf(images) {
  if (!images.length) throw new Error('Add at least one image.');
  const { PDFDocument, PageSizes } = await getPdfLib();
  const doc = await PDFDocument.create();
  const margin = 36;
  const maxWidth = PageSizes.A4[0] - margin * 2;
  const maxHeight = PageSizes.A4[1] - margin * 2;
  for (const bytes of images) {
    const image = isJpeg(bytes)
      ? await doc.embedJpg(bytes)
      : isPng(bytes)
        ? await doc.embedPng(bytes)
        : (() => {
            throw new Error('Only JPG and PNG images are supported.');
          })();
    const page = doc.addPage(PageSizes.A4);
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawImage(image, {
      x: (PageSizes.A4[0] - width) / 2,
      y: (PageSizes.A4[1] - height) / 2,
      width,
      height,
    });
  }
  return doc.save();
}

// Renders each page to a JPEG blob. Needs a real canvas, so in Node the
// tests only check that the document loads and reports its pages.
export async function pdfToJpg(bytes, scale = 2, onProgress) {
  const pdfjs = await getPdfJs();
  const pdf = await pdfjs.getDocument({ data: toPlainBytes(bytes), disableWorker: isNode() }).promise;
  const canvasFactory = await getCanvasFactory();
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = await makeCanvas(viewport.width, viewport.height);
    const renderOptions = { canvasContext: canvas.getContext('2d'), viewport };
    if (canvasFactory) renderOptions.canvasFactory = canvasFactory;
    await page.render(renderOptions).promise;
    const jpeg = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.9));
    pages.push({ page: i, blob: new Blob([jpeg], { type: 'image/jpeg' }) });
    page.cleanup();
    onProgress?.(i, pdf.numPages);
  }
  return pages;
}

export async function watermarkPdf(bytes, text, { opacity = 0.25, size = 48 } = {}) {
  if (!text || !text.trim()) throw new Error('Enter the watermark text.');
  const { PDFDocument, StandardFonts, degrees, rgb } = await getPdfLib();
  const doc = await loadPdf(bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(text, size);
    page.drawText(text, {
      x: width / 2 - textWidth / 2,
      y: height / 2,
      size,
      font,
      opacity,
      rotate: degrees(45),
      color: rgb(0.4, 0.4, 0.4),
    });
  }
  return doc.save();
}

export async function addPageNumbers(bytes, format = 'n-of-total') {
  const { PDFDocument, StandardFonts, rgb } = await getPdfLib();
  const doc = await loadPdf(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = doc.getPageCount();
  doc.getPages().forEach((page, index) => {
    const label = format === 'n' ? `${index + 1}` : `${index + 1} / ${total}`;
    const size = 10;
    const textWidth = font.widthOfTextAtSize(label, size);
    const { width } = page.getSize();
    page.drawText(label, {
      x: (width - textWidth) / 2,
      y: 24,
      size,
      font,
      color: rgb(0.3, 0.3, 0.3),
    });
  });
  return doc.save();
}

export async function protectPdf(bytes, userPassword, ownerPassword) {
  if (!userPassword) throw new Error('Enter a password to protect this PDF.');
  const doc = await loadPdf(bytes);
  doc.encrypt({
    userPassword,
    ownerPassword: ownerPassword || userPassword,
    algorithm: 'AES-256',
    permissions: {
      printing: 'highResolution',
      copying: true,
      modifying: false,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: false,
    },
  });
  return doc.save();
}

// Loads with the password when one is given, then copies the pages into
// a fresh document. A plain save() would keep the encryption (pdf-lib
// carries it over), so the copy is what actually strips it.
// Document-level extras (metadata, outlines) do not survive the copy.
// A document with only an owner password (empty user password) opens
// without one.
export async function unlockPdf(bytes, password) {
  const { PDFDocument } = await getPdfLib();
  let src;
  try {
    src = await PDFDocument.load(bytes, password ? { password } : {});
  } catch (err) {
    const message = String(err?.message || err);
    if (/password|encrypted/i.test(message)) {
      throw new Error(
        password
          ? 'Wrong password — this PDF could not be unlocked.'
          : 'This PDF needs a password to unlock.',
      );
    }
    throw new Error('Could not open this PDF — the file may be corrupt or not a PDF.');
  }
  const doc = await PDFDocument.create();
  const pages = await doc.copyPages(src, src.getPageIndices());
  pages.forEach((page) => doc.addPage(page));
  return doc.save();
}

export async function extractPdf(bytes, pages) {
  const { PDFDocument } = await getPdfLib();
  const src = await loadPdf(bytes);
  const wanted = validatePages(pages, src.getPageCount(), 'Pick at least one page to extract.');
  const doc = await PDFDocument.create();
  const copied = await doc.copyPages(src, wanted.map((p) => p - 1));
  copied.forEach((page) => doc.addPage(page));
  return doc.save();
}

// order lists the new page sequence, e.g. [3, 1, 2]. Pages left out are dropped.
export async function reorderPdf(bytes, order) {
  const { PDFDocument } = await getPdfLib();
  const src = await loadPdf(bytes);
  const count = src.getPageCount();
  if (new Set(order).size !== order.length) {
    throw new Error('Each page can appear only once in the new order.');
  }
  const wanted = validatePages(order, count, 'Enter a new page order, e.g. 3,1,2.');
  const doc = await PDFDocument.create();
  const copied = await doc.copyPages(src, wanted.map((p) => p - 1));
  copied.forEach((page) => doc.addPage(page));
  return doc.save();
}
