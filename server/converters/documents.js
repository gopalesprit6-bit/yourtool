// Documents + spreadsheets conversions for YourTool Phase 4.
//
// Engine: LibreOffice headless (soffice) for almost everything, plus
// small pure-JS steps where LibreOffice cannot help:
//   - pdf -> txt: pdfjs-dist text extraction (same line-grouping idea
//     as the PDF-to-Word route in server/routes-convert.js).
//   - pdf -> pptx: each PDF page is rendered to a PNG and placed on
//     its own slide (LibreOffice Draw cannot export .pptx at all, so
//     the slides are images — text is not editable in the result).
//   - pptx -> txt / jpg: pptx -> pdf in LibreOffice first, then the
//     PDF is read with pdfjs-dist.
//   - md -> html/docx: a small Markdown parser written here (no new
//     dependency), then LibreOffice (html -> pdf/txt/epub) or the
//     project's `docx` package (md -> docx).
//   - eml -> pdf: headers + body are rendered to HTML, then
//     LibreOffice html -> pdf. eml -> txt keeps the headers and the
//     plain body; eml -> docx goes through that HTML.
//   - docx/doc/odt/rtf/txt -> pptx: LibreOffice's Writer-to-Impress
//     export writes an empty deck (verified: 0 slides), so the
//     slides are built in code from the document's text — headings
//     become slide titles, body text flows eight lines to a slide.
//   - pptx -> docx: the slide text is read out of the .pptx XML
//     and rebuilt as a Word document (one "Slide N" heading per
//     slide); LibreOffice cannot convert Impress to Writer at all.
//   - csv -> txt: a CSV already is plain text, so the file is
//     returned as-is with a .txt name. json/xml/sql/xlsx/xls -> txt
//     go through CSV the same way, and json/xml/sql -> pdf go
//     through CSV -> PDF.
//   - json/xml/sql -> csv: pure-JS parsers; -> xlsx goes through the
//     CSV and then LibreOffice csv -> xlsx.
//
// What is NOT offered, and why:
//   - epub as an INPUT: LibreOffice 24.2 on this machine cannot open
//     EPUB files at all ("source file could not be loaded", even with
//     an explicit --infilter). EPUB is output-only here.
//   - msg -> pdf: .msg is a proprietary OLE Compound file and
//     LibreOffice has no import filter for it; there is no parser
//     for it in the project either.
//   - mobi: deprecated format, not offered.
//   - pptx -> html: LibreOffice writes a frameset, not a standalone
//     page — the slide text is not in the file at all.
//   - xls -> docx: Calc has no Word export filter; spreadsheets go
//     to PDF, CSV or Excel instead.
//   - pptx -> epub: Impress has no EPUB export.
//   - jpg/png -> pdf, pdf -> jpg, OCR: already exist elsewhere;
//     not duplicated.
//   - pdf -> docx IS offered in the hub — it reuses the standalone
//     PDF-to-Word engine (server/pdf-to-docx.js), so the two never
//     drift apart.
//
// LibreOffice notes (all verified against 24.2.7.2 on this VM):
//   - Every call gets a DEDICATED user profile
//     (-env:UserInstallation=file://<workdir>/profile) so parallel
//     conversions never fight over one profile.
//   - LibreOffice exits 0 even when a conversion fails, so success
//     is judged by the output file existing and being non-empty,
//     never by the exit code alone.
//   - HTML input needs explicit filter names: html -> docx only
//     works as 'docx:MS Word 2007 XML' and html -> epub only as
//     'epub:EPUB' (plain 'docx'/'epub' fail with "no export filter").
//   - Text output uses the 'txt:Text (encoded):UTF8' filter so
//     non-ASCII text survives; LibreOffice still prepends a UTF-8
//     BOM, which is stripped before the buffer is returned.
//   - A conversion takes ~1.5-2.5s on a warm profile, ~4s on a cold
//     one; the CLI timeout is 120s per call.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import JSZip from 'jszip';
import { pdfToDocx } from '../pdf-to-docx.js';

const execFileAsync = promisify(execFile);

const SOFFICE =
  process.env.SOFFICE_BIN || (process.platform === 'win32' ? 'soffice' : '/usr/bin/soffice');
const CONVERT_TIMEOUT_MS = 120 * 1000;
const MAX_PDF_PAGES_TXT = 100; // pdf -> txt
const MAX_PDF_PAGES_PPTX = 20; // pdf -> pptx (one PNG per page)
const MAX_PPTX_SLIDES_JPG = 20; // pptx -> jpg

const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain; charset=utf-8',
  epub: 'application/epub+zip',
  html: 'text/html; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv; charset=utf-8',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg',
  zip: 'application/zip',
};

// Every pair below was verified with a real fixture on this VM (see
// tests/test-convert-documents.mjs). Do not add a pair here without
// verifying it the same way.
export const SUPPORTED = [
  // Documents: LibreOffice direct.
  { from: 'docx', to: 'pdf', mime: MIME.pdf },
  { from: 'docx', to: 'txt', mime: MIME.txt },
  { from: 'docx', to: 'epub', mime: MIME.epub },
  { from: 'docx', to: 'pptx', mime: MIME.pptx },
  { from: 'docx', to: 'html', mime: MIME.html },
  { from: 'doc', to: 'pdf', mime: MIME.pdf },
  { from: 'doc', to: 'docx', mime: MIME.docx },
  { from: 'doc', to: 'txt', mime: MIME.txt },
  { from: 'doc', to: 'epub', mime: MIME.epub },
  { from: 'doc', to: 'pptx', mime: MIME.pptx },
  { from: 'doc', to: 'html', mime: MIME.html },
  { from: 'odt', to: 'pdf', mime: MIME.pdf },
  { from: 'odt', to: 'docx', mime: MIME.docx },
  { from: 'odt', to: 'txt', mime: MIME.txt },
  { from: 'odt', to: 'epub', mime: MIME.epub },
  { from: 'odt', to: 'pptx', mime: MIME.pptx },
  { from: 'odt', to: 'html', mime: MIME.html },
  { from: 'rtf', to: 'pdf', mime: MIME.pdf },
  { from: 'rtf', to: 'docx', mime: MIME.docx },
  { from: 'rtf', to: 'txt', mime: MIME.txt },
  { from: 'rtf', to: 'epub', mime: MIME.epub },
  { from: 'rtf', to: 'pptx', mime: MIME.pptx },
  { from: 'rtf', to: 'html', mime: MIME.html },
  { from: 'txt', to: 'pdf', mime: MIME.pdf },
  { from: 'txt', to: 'docx', mime: MIME.docx },
  { from: 'txt', to: 'epub', mime: MIME.epub },
  { from: 'txt', to: 'pptx', mime: MIME.pptx },
  // HTML: explicit filter names (see header note).
  { from: 'html', to: 'pdf', mime: MIME.pdf },
  { from: 'html', to: 'docx', mime: MIME.docx },
  { from: 'html', to: 'txt', mime: MIME.txt },
  { from: 'html', to: 'epub', mime: MIME.epub },
  // Markdown: via HTML (pdf/txt) or the docx package (docx, epub).
  { from: 'md', to: 'pdf', mime: MIME.pdf },
  { from: 'md', to: 'docx', mime: MIME.docx },
  { from: 'md', to: 'txt', mime: MIME.txt },
  { from: 'md', to: 'epub', mime: MIME.epub },
  { from: 'md', to: 'html', mime: MIME.html },
  // Email: headers + body rendered to HTML, then LibreOffice.
  { from: 'eml', to: 'pdf', mime: MIME.pdf },
  { from: 'eml', to: 'txt', mime: MIME.txt },
  { from: 'eml', to: 'docx', mime: MIME.docx },
  // Presentations: pptx -> pdf is LibreOffice; txt/jpg go through
  // that PDF with pdfjs-dist.
  { from: 'pptx', to: 'pdf', mime: MIME.pdf },
  { from: 'pptx', to: 'txt', mime: MIME.txt },
  // pptx -> jpg returns one JPEG for a single-slide deck, or a ZIP
  // of slide-01.jpg, slide-02.jpg, ... for a multi-slide deck (the
  // single-buffer contract cannot hold several JPEGs any other way).
  { from: 'pptx', to: 'jpg', mime: MIME.jpg },
  { from: 'pptx', to: 'docx', mime: MIME.docx },
  // PDF out: text via pdfjs-dist; slides via rendered page images.
  { from: 'pdf', to: 'txt', mime: MIME.txt },
  { from: 'pdf', to: 'pptx', mime: MIME.pptx },
  { from: 'pdf', to: 'docx', mime: MIME.docx },
  // Spreadsheets: LibreOffice direct.
  { from: 'xls', to: 'pdf', mime: MIME.pdf },
  { from: 'xls', to: 'xlsx', mime: MIME.xlsx },
  { from: 'xls', to: 'csv', mime: MIME.csv },
  { from: 'xls', to: 'html', mime: MIME.html },
  { from: 'xls', to: 'txt', mime: MIME.txt },
  { from: 'xlsx', to: 'pdf', mime: MIME.pdf },
  { from: 'xlsx', to: 'csv', mime: MIME.csv },
  { from: 'xlsx', to: 'html', mime: MIME.html },
  { from: 'xlsx', to: 'xls', mime: MIME.xls },
  { from: 'xlsx', to: 'txt', mime: MIME.txt },
  { from: 'csv', to: 'pdf', mime: MIME.pdf },
  { from: 'csv', to: 'xlsx', mime: MIME.xlsx },
  { from: 'csv', to: 'txt', mime: MIME.txt },
  { from: 'csv', to: 'html', mime: MIME.html },
  // Structured data: pure-JS parsers to CSV, then LibreOffice for xlsx.
  { from: 'json', to: 'csv', mime: MIME.csv },
  { from: 'json', to: 'xlsx', mime: MIME.xlsx },
  { from: 'json', to: 'pdf', mime: MIME.pdf },
  { from: 'json', to: 'txt', mime: MIME.txt },
  { from: 'xml', to: 'csv', mime: MIME.csv },
  { from: 'xml', to: 'xlsx', mime: MIME.xlsx },
  { from: 'xml', to: 'pdf', mime: MIME.pdf },
  { from: 'xml', to: 'txt', mime: MIME.txt },
  { from: 'sql', to: 'csv', mime: MIME.csv },
  { from: 'sql', to: 'xlsx', mime: MIME.xlsx },
  { from: 'sql', to: 'pdf', mime: MIME.pdf },
  { from: 'sql', to: 'txt', mime: MIME.txt },
];

const SUPPORTED_MAP = new Map(SUPPORTED.map((p) => [`${p.from}>${p.to}`, p]));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

// LibreOffice sniffs content: a garbage file named .docx is silently
// imported as plain text and "converted" into a PDF of the garbage.
// That is worse than an error, so binary inputs are checked for
// their magic bytes first. Text-based inputs (txt/md/html/csv/eml)
// accept anything — plain text is always valid input for them — and
// json/xml/sql have their own parsers, which throw on bad input.
function validateInputMagic(buffer, from) {
  const zipBased = new Set(['docx', 'xlsx', 'pptx', 'odt']);
  const oleBased = new Set(['doc', 'xls']);
  if (zipBased.has(from)) {
    const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05) && buffer[3] === 0x04;
    if (!isZip) throw new Error(`This file does not look like a valid ${from} file`);
  } else if (oleBased.has(from)) {
    const isOle = buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    if (!isOle) throw new Error(`This file does not look like a valid ${from} file`);
  } else if (from === 'pdf') {
    if (buffer.subarray(0, 4).toString('latin1') !== '%PDF') {
      throw new Error('This file does not look like a valid pdf file');
    }
  } else if (from === 'rtf') {
    const head = buffer.toString('latin1').replace(/^\uFEFF/, '').trimStart();
    if (!head.startsWith('{\\rtf')) {
      throw new Error('This file does not look like a valid rtf file');
    }
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(value) {
  return escapeHtml(value).replace(/'/g, '&apos;');
}

// --- LibreOffice ---

// Filter string for --convert-to. Plain extensions work for most
// pairs, but HTML input needs explicit filter names (see header).
function convertFilter(from, to) {
  if (to === 'txt') return 'txt:Text (encoded):UTF8';
  if (from === 'html' && to === 'docx') return 'docx:MS Word 2007 XML';
  if (from === 'html' && to === 'epub') return 'epub:EPUB';
  return to;
}

// Runs one LibreOffice conversion inside `dir` (which the caller
// owns and cleans up). Returns the output bytes. Throws on any
// failure — including the case where soffice exits 0 but writes
// nothing, which it does for unsupported filters and unreadable
// inputs.
async function sofficeConvert(dir, inputBuffer, from, to) {
  const inputPath = path.join(dir, `input.${from}`);
  const outDir = path.join(dir, 'out');
  const profileDir = path.join(dir, 'profile');
  // LibreOffice wants a real file:// URL for the user profile. On
  // Linux `file://${profileDir}` already gives that (the path starts
  // with a slash), but on Windows the path starts with a drive
  // letter and uses backslashes, so `file://C:\...` is not a URL at
  // all and soffice hangs instead of converting. Build the URL
  // properly: three slashes, forward slashes, no leading slash.
  const profileUrl = 'file:///' + profileDir.replace(/\\/g, '/').replace(/^\/+/, '');
  const outputPath = path.join(outDir, `input.${to}`);
  await writeFile(inputPath, inputBuffer);
  await mkdir(outDir, { recursive: true });
  let stdout = '';
  let stderr = '';
  try {
    const result = await execFileAsync(
      SOFFICE,
      [
        '--headless',
        '--norestore',
        `-env:UserInstallation=${profileUrl}`,
        '--convert-to',
        convertFilter(from, to),
        '--outdir',
        outDir,
        inputPath,
      ],
      { timeout: CONVERT_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
    );
    stdout = result.stdout || '';
    stderr = result.stderr || '';
  } catch (err) {
    // soffice exits non-zero for a bad input, a missing binary, or a
    // timeout. The message below is for the server log; the caller
    // maps it to a generic client-facing error.
    const detail = (err.stderr || err.stdout || err.message || '').toString().slice(0, 300);
    throw new Error(`LibreOffice conversion failed (${from} -> ${to}): ${detail}`);
  }
  void stdout;
  void stderr;
  let output;
  try {
    output = await readFile(outputPath);
  } catch {
    throw new Error(`LibreOffice produced no output (${from} -> ${to})`);
  }
  if (!output.length) {
    throw new Error(`LibreOffice produced an empty file (${from} -> ${to})`);
  }
  // LibreOffice's UTF-8 text export starts with a BOM; strip it so
  // the returned text is clean UTF-8.
  if (to === 'txt' && output[0] === 0xef && output[1] === 0xbb && output[2] === 0xbf) {
    output = output.subarray(3);
  }
  return output;
}

// --- PDF reading (pdfjs-dist) ---

async function loadPdf(buffer) {
  // pdf.js detaches the buffer it is given, so hand it a copy.
  return pdfjsLib
    .getDocument({ data: new Uint8Array(buffer), disableWorker: true })
    .promise;
}

// Items on one line share a y position (pdf.js puts the origin at
// the bottom-left, so higher y comes first). Sort top to bottom,
// then left to right within a line. Same approach as the PDF-to-Word
// route, kept small here because txt output only needs lines.
function pdfPageLines(items) {
  const sorted = [...items].sort((a, b) => {
    const yDiff = (b.transform[5] ?? 0) - (a.transform[5] ?? 0);
    if (Math.abs(yDiff) > 3) return yDiff;
    return (a.transform[4] ?? 0) - (b.transform[4] ?? 0);
  });
  const lines = [];
  for (const item of sorted) {
    const y = item.transform[5] ?? 0;
    const line = lines.find((candidate) => Math.abs(candidate.y - y) <= 4);
    if (line) line.items.push(item);
    else lines.push({ y, items: [item] });
  }
  const out = [];
  for (const line of lines) {
    line.items.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
    const text = line.items
      .map((item) => item.str)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) out.push(text);
  }
  return out;
}

async function pdfToText(buffer) {
  let pdf;
  try {
    pdf = await loadPdf(buffer);
  } catch {
    throw new Error('Could not read this PDF file');
  }
  if (pdf.numPages > MAX_PDF_PAGES_TXT) {
    throw new Error(`PDFs over ${MAX_PDF_PAGES_TXT} pages are not supported for text extraction`);
  }
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(
      pdfPageLines(content.items.filter((item) => typeof item.str === 'string')).join('\n'),
    );
    page.cleanup();
  }
  return Buffer.from(pages.join('\n\n'), 'utf8');
}

function canvasFactory() {
  return {
    create(width, height) {
      const canvas = createCanvas(Math.ceil(width), Math.ceil(height));
      return { canvas, context: canvas.getContext('2d') };
    },
    reset({ canvas }, width, height) {
      canvas.width = width;
      canvas.height = height;
    },
    destroy() {},
  };
}

// Renders one PDF page to an image buffer. pdf.js makes scratch
// canvases while rendering; in Node there is no document, so hand it
// a factory backed by napi-rs (same trick as the OCR route).
async function renderPdfPage(pdf, pageNumber, scale, format) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvasFactory: canvasFactory() }).promise;
  page.cleanup();
  return {
    buffer: canvas.toBuffer(format),
    width: viewport.width,
    height: viewport.height,
  };
}

// --- PPTX building (pdf -> pptx, one image slide per PDF page) ---

const PPTX_CT =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/>' +
  '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
  '{SLIDES}' +
  '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
  '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
  '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>';

const PPTX_THEME =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements>' +
  '<a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
  '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2>' +
  '<a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1>' +
  '<a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3>' +
  '<a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5>' +
  '<a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink>' +
  '<a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont>' +
  '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
  '</a:fmtScheme></a:themeElements></a:theme>';

const PPTX_MASTER =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
  '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
  '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3200"/></a:lvl1pPr></p:titleStyle>' +
  '<p:bodyStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>' +
  '<p:otherStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';

const PPTX_LAYOUT =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">' +
  '<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>' +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

function pptxRelsXml(relationships) {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    relationships +
    '</Relationships>'
  );
}

// One slide that shows a whole page image, edge to edge. Used by
// pdf -> pptx; the slide size comes from the PDF page.
function imageSlideXml(index, cx, cy) {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${index + 1}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
    '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
    `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}

// Slides -> a .pptx: master, layout, theme, one slide part per
// slide, and the media each slide references (pass an empty array
// when slides have none). The two callers only differ in what a
// slide holds — a page image (pdf -> pptx) or text (documents ->
// pptx).
async function buildPptx(slideXmls, cx, cy, media = []) {
  const zip = new JSZip();
  const slideOverrides = slideXmls
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('');
  zip.file('[Content_Types].xml', PPTX_CT.replace('{SLIDES}', slideOverrides));
  zip.file(
    '_rels/.rels',
    pptxRelsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>',
    ),
  );
  zip.file(
    'ppt/presentation.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      `<p:sldIdLst>${slideXmls.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst>` +
      `<p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    pptxRelsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
        slideXmls
          .map(
            (_, i) =>
              `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
          )
          .join(''),
    ),
  );
  zip.file('ppt/slideMasters/slideMaster1.xml', PPTX_MASTER);
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    pptxRelsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>',
    ),
  );
  zip.file('ppt/slideLayouts/slideLayout1.xml', PPTX_LAYOUT);
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    pptxRelsXml(
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>',
    ),
  );
  zip.file('ppt/theme/theme1.xml', PPTX_THEME);
  slideXmls.forEach((slideXml, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, slideXml);
    const image = media[i];
    if (image) zip.file(`ppt/media/image${i + 1}.png`, image);
    zip.file(
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      pptxRelsXml(
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
          (image
            ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.png"/>`
            : ''),
      ),
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function pdfToPptx(buffer) {
  let pdf;
  try {
    pdf = await loadPdf(buffer);
  } catch {
    throw new Error('Could not read this PDF file');
  }
  if (pdf.numPages > MAX_PDF_PAGES_PPTX) {
    throw new Error(`PDFs over ${MAX_PDF_PAGES_PPTX} pages are not supported for PPTX export`);
  }
  // Render every page first: the slide size comes from page 1, and
  // later pages are stretched to fill it (mixed page sizes are rare;
  // the image is never cropped).
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    pages.push(await renderPdfPage(pdf, i, 2, 'image/png'));
  }
  if (!pages.length) throw new Error('Could not read this PDF file');
  const EMU_PER_POINT = 12700; // 914400 EMU per inch / 72 points
  const cx = Math.round(pages[0].width * EMU_PER_POINT);
  const cy = Math.round(pages[0].height * EMU_PER_POINT);
  return buildPptx(
    pages.map((_, i) => imageSlideXml(i, cx, cy)),
    cx,
    cy,
    pages.map((page) => page.buffer),
  );
}

// --- Text slides (docx/doc/odt/rtf/txt -> pptx) ---

// A whole book does not belong in a slide deck: at most 50 slides,
// eight body lines to a slide.
const MAX_TEXT_SLIDES = 50;
const TEXT_SLIDE_LINES = 8;
const TEXT_SLIDE_CX = 9144000; // 10 in
const TEXT_SLIDE_CY = 6858000; // 7.5 in

function unescapeXml(value) {
  return String(value ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// Paragraphs of a .docx, in order, with heading flags. Only <w:p>
// blocks and their <w:t> runs are read — styles, tables and images
// are dropped, which the family note says plainly.
async function docxParagraphs(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const xmlFile = zip.file('word/document.xml');
  if (!xmlFile) throw new Error('Could not read this Word document');
  const xml = await xmlFile.async('string');
  const paras = [];
  for (const match of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)) {
    const block = match[0];
    const heading = /<w:pStyle[^>]*w:val="Heading[12]"/.test(block);
    const text = [...block.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)]
      .map((m) => unescapeXml(m[1]))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) paras.push({ text, heading });
  }
  return paras;
}

// One slide's paragraphs, in slide order. Slide files are numbered
// in the order PowerPoint and LibreOffice write them, so sorting by
// number is the slide order.
async function pptxSlideTexts(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)[1]);
      const nb = Number(b.match(/slide(\d+)\.xml/)[1]);
      return na - nb;
    });
  if (!names.length) throw new Error('Could not read this presentation');
  if (names.length > 50) {
    throw new Error('Presentations over 50 slides are not supported for Word export');
  }
  const slides = [];
  for (const name of names) {
    const xml = await zip.file(name).async('string');
    const paras = [];
    for (const p of xml.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)) {
      const text = [...p[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)]
        .map((m) => unescapeXml(m[1]))
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) paras.push(text);
    }
    slides.push(paras);
  }
  return slides;
}

// Paragraphs (headings flagged) -> slides: a heading starts a new
// slide and becomes its title; body paragraphs flow eight to a
// slide. A document with no headings at all takes its first
// paragraph as the title, the way a plain text file does.
function parasToSlides(paras) {
  const items = paras.map((p) => ({ text: p.text, heading: !!p.heading }));
  if (items.length && !items.some((p) => p.heading)) items[0].heading = true;
  const slides = [];
  let current = null;
  const flush = () => {
    if (current && (current.title || current.lines.length)) slides.push(current);
    current = null;
  };
  for (const para of items) {
    if (para.heading) {
      flush();
      current = { title: para.text, lines: [] };
    } else {
      if (!current) current = { title: null, lines: [] };
      if (current.lines.length >= TEXT_SLIDE_LINES) {
        flush();
        current = { title: null, lines: [] };
      }
      current.lines.push(para.text);
    }
  }
  flush();
  if (!slides.length) throw new Error('Nothing to put on slides');
  if (slides.length > MAX_TEXT_SLIDES) {
    throw new Error(`Documents over ${MAX_TEXT_SLIDES} slides are not supported for PowerPoint export`);
  }
  return slides;
}

function textSlideXml(title, lines) {
  const paras = [];
  if (title) {
    paras.push(`<a:p><a:r><a:rPr lang="en-US" sz="3200" b="1"/><a:t>${escapeXml(title)}</a:t></a:r></a:p>`);
  }
  for (const line of lines) {
    paras.push(`<a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>${escapeXml(line)}</a:t></a:r></a:p>`);
  }
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="457200" y="274638"/><a:ext cx="8229600" cy="6148350"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
    `<p:txBody><a:bodyPr/><a:lstStyle/>${paras.join('')}</p:txBody></p:sp></p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  );
}

async function textToPptx(paras) {
  const slides = parasToSlides(paras);
  return buildPptx(
    slides.map((slide) => textSlideXml(slide.title, slide.lines)),
    TEXT_SLIDE_CX,
    TEXT_SLIDE_CY,
  );
}

// --- Presentation to Word (pptx -> docx) ---

async function pptxToDocx(buffer) {
  const slides = await pptxSlideTexts(buffer);
  const children = [];
  slides.forEach((paras, index) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun(`Slide ${index + 1}`)],
      }),
    );
    for (const para of paras) {
      children.push(new Paragraph({ children: [new TextRun(para)] }));
    }
  });
  if (!children.length) throw new Error('Could not read this presentation');
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

// --- Markdown ---

// Parses Markdown into blocks: { type: 'h1'|'h2'|'h3'|'p'|'ul'|'ol'|'code'|'hr'|'quote',
// text, items?, runs? }. Inline runs are { text, bold, italic, code }.
// Supported inline: **bold**, *italic*, `code`, [text](url). Anything
// fancier (tables, footnotes, front matter) is rendered as plain text.
function parseInline(text) {
  const runs = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match;
  const push = (value, flags = {}) => {
    if (value) runs.push({ text: value, bold: !!flags.bold, italic: !!flags.italic, code: !!flags.code });
  };
  while ((match = pattern.exec(text)) !== null) {
    push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('**')) push(token.slice(2, -2), { bold: true });
    else if (token.startsWith('*')) push(token.slice(1, -1), { italic: true });
    else if (token.startsWith('`')) push(token.slice(1, -1), { code: true });
    else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      push(link ? `${link[1]} (${link[2]})` : token);
    }
    last = match.index + token.length;
  }
  push(text.slice(last));
  return runs.length ? runs : [{ text, bold: false, italic: false, code: false }];
}

function parseMarkdown(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (line.startsWith('```')) {
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        code.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: `h${heading[1].length}`, runs: parseInline(heading[2]) });
      i += 1;
      continue;
    }
    if (/^(\*\*\*|---|___)\s*$/.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      blocks.push({ type: 'quote', runs: parseInline(line.replace(/^>\s?/, '')) });
      i += 1;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items: items.map((item) => parseInline(item)) });
      continue;
    }
    if (/^\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items: items.map((item) => parseInline(item)) });
      continue;
    }
    const para = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|[-*]\s+|\d+[.)]\s+|>)/.test(lines[i])) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'p', runs: parseInline(para.join(' ')) });
  }
  return blocks;
}

function runsToHtml(runs) {
  return runs
    .map((run) => {
      let text = escapeHtml(run.text);
      if (run.code) text = `<code>${text}</code>`;
      if (run.bold) text = `<strong>${text}</strong>`;
      if (run.italic) text = `<em>${text}</em>`;
      return text;
    })
    .join('');
}

function markdownToHtml(source) {
  const blocks = parseMarkdown(source);
  const body = blocks
    .map((block) => {
      if (block.type === 'h1') return `<h1>${runsToHtml(block.runs)}</h1>`;
      if (block.type === 'h2') return `<h2>${runsToHtml(block.runs)}</h2>`;
      if (block.type === 'h3') return `<h3>${runsToHtml(block.runs)}</h3>`;
      if (block.type === 'p') return `<p>${runsToHtml(block.runs)}</p>`;
      if (block.type === 'quote') return `<blockquote>${runsToHtml(block.runs)}</blockquote>`;
      if (block.type === 'code') return `<pre>${escapeHtml(block.text)}</pre>`;
      if (block.type === 'hr') return '<hr>';
      if (block.type === 'ul') {
        return `<ul>${block.items.map((runs) => `<li>${runsToHtml(runs)}</li>`).join('')}</ul>`;
      }
      if (block.type === 'ol') {
        return `<ol>${block.items.map((runs) => `<li>${runsToHtml(runs)}</li>`).join('')}</ol>`;
      }
      return '';
    })
    .join('\n');
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head>' +
    `<body>${body || '<p></p>'}</body></html>`
  );
}

async function markdownToDocx(source) {
  const blocks = parseMarkdown(source);
  const children = [];
  const runToDocx = (run) => new TextRun({
    text: run.text,
    bold: run.bold || undefined,
    italics: run.italic || undefined,
    font: run.code ? 'Courier New' : undefined,
  });
  for (const block of blocks) {
    if (block.type === 'h1') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: block.runs.map(runToDocx) }));
    } else if (block.type === 'h2') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: block.runs.map(runToDocx) }));
    } else if (block.type === 'h3') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: block.runs.map(runToDocx) }));
    } else if (block.type === 'p' || block.type === 'quote') {
      children.push(new Paragraph({ children: block.runs.map(runToDocx) }));
    } else if (block.type === 'code') {
      for (const line of block.text.split('\n')) {
        children.push(new Paragraph({ children: [new TextRun({ text: line, font: 'Courier New', size: 20 })] }));
      }
    } else if (block.type === 'ul') {
      for (const runs of block.items) {
        children.push(new Paragraph({ text: '', bullet: { level: 0 }, children: runs.map(runToDocx) }));
      }
    } else if (block.type === 'ol') {
      block.items.forEach((runs, index) => {
        children.push(
          new Paragraph({ children: [new TextRun(`${index + 1}. `), ...runs.map(runToDocx)] }),
        );
      });
    }
  }
  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun('No content.')] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

// --- EML ---

// Minimal .eml reader: headers + one body part. Handles folded
// headers, multipart/alternative (prefers text/plain, falls back to
// text/html), quoted-printable and base64 bodies. Character sets
// other than UTF-8 are read as UTF-8 — accented text in a legacy
// encoding may come out wrong, which is a stated limit, not a crash.
function decodeQuotedPrintable(text) {
  return String(text)
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function decodeBody(part, encoding) {
  const enc = String(encoding || '').toLowerCase().trim();
  if (enc === 'base64') {
    return Buffer.from(String(part).replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  if (enc === 'quoted-printable') {
    return Buffer.from(decodeQuotedPrintable(part), 'latin1').toString('utf8');
  }
  return String(part);
}

function parseEml(source) {
  const text = String(source).replace(/\r\n?/g, '\n');
  const split = text.indexOf('\n\n');
  const head = split >= 0 ? text.slice(0, split) : text;
  let body = split >= 0 ? text.slice(split + 2) : '';
  const headers = {};
  let current = '';
  for (const line of head.split('\n')) {
    if (/^[ \t]/.test(line) && current) {
      headers[current] += ` ${line.trim()}`;
    } else {
      const m = line.match(/^([^:]+):\s*(.*)$/);
      if (m) {
        current = m[1].toLowerCase();
        headers[current] = m[2].trim();
      }
    }
  }
  const contentType = headers['content-type'] || '';
  const boundary = (contentType.match(/boundary="?([^";\s]+)"?/i) || [])[1];
  let bodyHtml = null;
  let bodyText = null;
  if (boundary) {
    const parts = body.split(`--${boundary}`);
    for (const rawPart of parts) {
      const partSplit = rawPart.indexOf('\n\n');
      if (partSplit < 0) continue;
      const partHead = rawPart.slice(0, partSplit).toLowerCase();
      const partBody = rawPart.slice(partSplit + 2);
      const enc = (partHead.match(/content-transfer-encoding:\s*([^\s]+)/) || [])[1];
      if (partHead.includes('text/plain') && bodyText === null) {
        bodyText = decodeBody(partBody, enc);
      } else if (partHead.includes('text/html') && bodyHtml === null) {
        bodyHtml = decodeBody(partBody, enc);
      }
    }
  } else if (/text\/html/i.test(contentType)) {
    bodyHtml = decodeBody(body, headers['content-transfer-encoding']);
  } else {
    bodyText = decodeBody(body, headers['content-transfer-encoding']);
  }
  return { headers, bodyText, bodyHtml };
}

function emlToHtml(source) {
  const { headers, bodyText, bodyHtml } = parseEml(source);
  const rows = [
    ['From', headers.from],
    ['To', headers.to],
    ['Subject', headers.subject],
    ['Date', headers.date],
  ].filter(([, value]) => value);
  const headHtml = rows.length
    ? `<table>${rows.map(([label, value]) => `<tr><td><strong>${label}:</strong></td><td>${escapeHtml(value)}</td></tr>`).join('')}</table><hr>`
    : '';
  let body;
  if (bodyText !== null && bodyText !== undefined) {
    body = bodyText
      .split('\n')
      .map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`)
      .join('');
  } else if (bodyHtml) {
    // The sender's own HTML, with scripts stripped — the output is
    // the user's own mail as a PDF, but active content has no place
    // in it.
    body = bodyHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/ on\w+="[^"]*"/gi, '')
      .replace(/ on\w+='[^']*'/gi, '');
  } else {
    body = '<p>(No message body.)</p>';
  }
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head>' +
    `<body>${headHtml}${body}</body></html>`
  );
}

// Plain-text form of an email: headers, then the plain body when
// there is one. An HTML-only mail falls back to its HTML body with
// the tags stripped — rough, but the text is all there.
function emlToText(source) {
  const { headers, bodyText, bodyHtml } = parseEml(source);
  const lines = [];
  for (const label of ['from', 'to', 'subject', 'date']) {
    if (headers[label]) lines.push(`${label[0].toUpperCase()}${label.slice(1)}: ${headers[label]}`);
  }
  if (lines.length) lines.push('');
  if (bodyText !== null && bodyText !== undefined) {
    lines.push(bodyText.trim());
  } else if (bodyHtml) {
    const stripped = bodyHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<(p|div|br|tr|li|h[1-6])[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((line) => unescapeXml(line).trim())
      .filter(Boolean);
    lines.push(...stripped);
  } else {
    lines.push('(No message body.)');
  }
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

// --- CSV and structured data (json/xml/sql -> csv/xlsx) ---

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function rowsToCsv(columns, rows) {
  const lines = [columns.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(columns.map((col) => csvEscape(row[col])).join(','));
  }
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

function jsonToCsv(source) {
  let data;
  try {
    data = JSON.parse(String(source));
  } catch {
    throw new Error('Could not parse this JSON file');
  }
  let rows;
  if (Array.isArray(data)) {
    if (!data.length) throw new Error('JSON array is empty');
    if (data.every((item) => item === null || typeof item !== 'object')) {
      return rowsToCsv(['value'], data.map((item) => ({ value: item ?? '' })));
    }
    rows = data.filter((item) => item && typeof item === 'object');
    if (!rows.length) throw new Error('No JSON objects found in this file');
  } else if (data && typeof data === 'object') {
    // A single object is one row; an object whose values are arrays
    // of equal length is columns (e.g. {"name": [...], "age": [...]}).
    const values = Object.values(data);
    if (values.length && values.every((v) => Array.isArray(v))) {
      const length = values[0].length;
      if (!values.every((v) => v.length === length)) {
        throw new Error('JSON columns have different lengths');
      }
      rows = Array.from({ length }, (_, i) => {
        const row = {};
        for (const key of Object.keys(data)) row[key] = data[key][i] ?? '';
        return row;
      });
    } else {
      rows = [data];
    }
  } else {
    return rowsToCsv(['value'], [{ value: data ?? '' }]);
  }
  const columns = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }
  const flatRows = rows.map((row) => {
    const flat = {};
    for (const col of columns) {
      const value = row[col];
      flat[col] = value && typeof value === 'object' ? JSON.stringify(value) : (value ?? '');
    }
    return flat;
  });
  return rowsToCsv(columns, flatRows);
}

function xmlToCsv(source) {
  const text = String(source);
  const stripTags = (value) => value.replace(/<[^>]+>/g, '').trim();
  // Repeated sibling elements under the root are the rows; their
  // children are the columns. Namespaced tags are matched by local
  // name.
  const rootMatch = text.match(/<([\w:.-]+)[^>]*>([\s\S]*)<\/\1\s*>/);
  if (!rootMatch) throw new Error('Could not parse this XML file');
  const inner = rootMatch[2];
  const childPattern = /<([\w:.-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/g;
  const children = [...inner.matchAll(childPattern)];
  if (!children.length) throw new Error('No rows found in this XML file');
  const tagOf = (name) => name.split(':').pop();
  const firstTag = tagOf(children[0][1]);
  const rowElements = children.filter((child) => tagOf(child[1]) === firstTag);
  let rows;
  if (rowElements.length > 1 || /<[\w:.-]+[ >]/.test(rowElements[0][2])) {
    rows = rowElements.map((child) => {
      const row = {};
      for (const cell of child[2].matchAll(childPattern)) {
        row[tagOf(cell[1])] = stripTags(cell[2]);
      }
      return row;
    });
  } else {
    // No repeated rows: the root's children are one row.
    const row = {};
    for (const child of children) row[tagOf(child[1])] = stripTags(child[2]);
    rows = [row];
  }
  const columns = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key);
    }
  }
  if (!columns.length) throw new Error('No rows found in this XML file');
  return rowsToCsv(columns, rows);
}

// Splits a SQL VALUES list into tuples, honouring single-quoted
// strings ('' is an escaped quote), double-quoted strings, and
// commas inside quotes. Only simple INSERT ... VALUES statements
// are handled — SELECTs, UPDATEs, CREATE TABLE and multi-statement
// dumps with anything else are rejected.
function splitSqlTuples(valuesPart) {
  const tuples = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let current = '';
  for (let i = 0; i < valuesPart.length; i += 1) {
    const ch = valuesPart[i];
    const next = valuesPart[i + 1];
    if (inSingle) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i += 1;
        } else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === '(') {
      depth += 1;
      if (depth === 1) current = '';
      else current += ch;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) tuples.push(current);
      else current += ch;
    } else if (depth >= 1) {
      current += ch;
    }
  }
  return tuples;
}

function splitSqlValues(tuple) {
  const values = [];
  let inSingle = false;
  let inDouble = false;
  let current = '';
  for (let i = 0; i < tuple.length; i += 1) {
    const ch = tuple[i];
    const next = tuple[i + 1];
    if (inSingle) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i += 1;
        } else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === ',') {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values.map((value) => {
    if (/^'(.*)'$/s.test(value)) return value.slice(1, -1).replace(/''/g, "'");
    if (/^"(.*)"$/s.test(value)) return value.slice(1, -1).replace(/""/g, '"');
    if (/^null$/i.test(value)) return '';
    return value;
  });
}

function sqlToCsv(source) {
  const text = String(source);
  const insertPattern = /INSERT\s+INTO\s+[`"\[]?[\w.]+[`"\]]?\s*(?:\(([^)]*)\))?\s*VALUES\s*([\s\S]*?);/gi;
  const statements = [...text.matchAll(insertPattern)];
  if (!statements.length) {
    throw new Error('No simple INSERT INTO ... VALUES statements found in this SQL file');
  }
  const columns = [];
  const rows = [];
  for (const statement of statements) {
    const cols = statement[1]
      ? statement[1].split(',').map((col) => col.trim().replace(/^[`"\[]|[`"\]]$/g, ''))
      : null;
    const tuples = splitSqlTuples(statement[2]);
    if (!tuples.length) continue;
    for (const tuple of tuples) {
      const values = splitSqlValues(tuple);
      if (cols && values.length !== cols.length) {
        throw new Error('INSERT statement has a different number of values than columns');
      }
      const row = {};
      if (cols) {
        cols.forEach((col, index) => {
          if (!columns.includes(col)) columns.push(col);
          row[col] = values[index] ?? '';
        });
      } else {
        values.forEach((value, index) => {
          const col = `column${index + 1}`;
          if (!columns.includes(col)) columns.push(col);
          row[col] = value;
        });
      }
      rows.push(row);
    }
  }
  if (!rows.length) throw new Error('No rows found in this SQL file');
  return rowsToCsv(columns, rows);
}

const DATA_TO_CSV = { json: jsonToCsv, xml: xmlToCsv, sql: sqlToCsv };

// --- Entry point (contract the coordinator wires into the router) ---

export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  const pair = SUPPORTED_MAP.get(`${from}>${to}`);
  if (!pair) {
    throw new Error('Unsupported conversion');
  }
  validateInputMagic(buffer, from);

  // The router passes a per-request temp dir; everything below runs
  // in a fresh subdir of it and is deleted in the finally block, so
  // no temp file ever survives a call — success or failure.
  const base = workdir || os.tmpdir();
  const dir = await mkdtemp(path.join(base, 'yourtool-doc-'));
  try {
    let outBuffer;
    let outMime = pair.mime;
    let outExt = to;

    if (from === 'pdf' && to === 'txt') {
      outBuffer = await pdfToText(buffer);
    } else if (from === 'pdf' && to === 'pptx') {
      outBuffer = await pdfToPptx(buffer);
    } else if (from === 'pptx' && to === 'txt') {
      // Impress has no text export filter; go through its PDF.
      const pdfBuffer = await sofficeConvert(dir, buffer, 'pptx', 'pdf');
      outBuffer = await pdfToText(pdfBuffer);
    } else if (from === 'pptx' && to === 'jpg') {
      const pdfBuffer = await sofficeConvert(dir, buffer, 'pptx', 'pdf');
      let pdf;
      try {
        pdf = await loadPdf(pdfBuffer);
      } catch {
        throw new Error('Could not read the converted presentation');
      }
      if (pdf.numPages > MAX_PPTX_SLIDES_JPG) {
        throw new Error(`Presentations over ${MAX_PPTX_SLIDES_JPG} slides are not supported for JPG export`);
      }
      const images = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        images.push((await renderPdfPage(pdf, i, 1.5, 'image/jpeg')).buffer);
      }
      if (images.length === 1) {
        outBuffer = images[0];
      } else {
        // Several JPEGs cannot share one buffer: return them as a ZIP.
        const zip = new JSZip();
        images.forEach((image, index) => {
          zip.file(`slide-${String(index + 1).padStart(2, '0')}.jpg`, image);
        });
        outBuffer = await zip.generateAsync({ type: 'nodebuffer' });
        outMime = MIME.zip;
        outExt = 'zip';
      }
    } else if (from === 'md' && to === 'docx') {
      outBuffer = Buffer.from(await markdownToDocx(buffer.toString('utf8')));
    } else if (from === 'md' && to === 'epub') {
      // No direct md -> epub path: md -> docx (pure JS), then
      // LibreOffice docx -> epub.
      const docxBuffer = Buffer.from(await markdownToDocx(buffer.toString('utf8')));
      outBuffer = await sofficeConvert(dir, docxBuffer, 'docx', 'epub');
    } else if (from === 'md' && (to === 'pdf' || to === 'txt')) {
      const html = Buffer.from(markdownToHtml(buffer.toString('utf8')), 'utf8');
      outBuffer = await sofficeConvert(dir, html, 'html', to);
    } else if (from === 'eml' && to === 'pdf') {
      const html = Buffer.from(emlToHtml(buffer.toString('utf8')), 'utf8');
      outBuffer = await sofficeConvert(dir, html, 'html', 'pdf');
    } else if (DATA_TO_CSV[from] && to === 'csv') {
      outBuffer = DATA_TO_CSV[from](buffer.toString('utf8'));
    } else if (DATA_TO_CSV[from] && to === 'xlsx') {
      const csvBuffer = DATA_TO_CSV[from](buffer.toString('utf8'));
      outBuffer = await sofficeConvert(dir, csvBuffer, 'csv', 'xlsx');
    } else if (from === 'pdf' && to === 'docx') {
      // Same engine as the standalone PDF-to-Word tool.
      outBuffer = Buffer.from(await pdfToDocx(buffer));
    } else if (from === 'pptx' && to === 'docx') {
      outBuffer = Buffer.from(await pptxToDocx(buffer));
    } else if (
      to === 'pptx' &&
      (from === 'docx' || from === 'doc' || from === 'odt' || from === 'rtf' || from === 'txt')
    ) {
      // Writer-to-Impress export writes an empty deck, so the
      // slides are built from the document's text instead. .docx
      // keeps its headings; the others go through their plain-text
      // form first (those conversions already exist above).
      let paras;
      if (from === 'docx') {
        paras = await docxParagraphs(buffer);
      } else if (from === 'txt') {
        paras = buffer
          .toString('utf8')
          .split(/\r\n?|\n/)
          .map((line) => ({ text: line.trim(), heading: false }))
          .filter((p) => p.text);
      } else {
        const txt = await sofficeConvert(dir, buffer, from, 'txt');
        paras = txt
          .toString('utf8')
          .split(/\r\n?|\n/)
          .map((line) => ({ text: line.trim(), heading: false }))
          .filter((p) => p.text);
      }
      outBuffer = await textToPptx(paras);
    } else if (from === 'md' && to === 'html') {
      outBuffer = Buffer.from(markdownToHtml(buffer.toString('utf8')), 'utf8');
    } else if (from === 'eml' && to === 'txt') {
      outBuffer = emlToText(buffer.toString('utf8'));
    } else if (from === 'eml' && to === 'docx') {
      const html = Buffer.from(emlToHtml(buffer.toString('utf8')), 'utf8');
      outBuffer = await sofficeConvert(dir, html, 'html', 'docx');
    } else if (DATA_TO_CSV[from] && to === 'pdf') {
      // Table -> PDF goes through CSV, the way -> xlsx already does.
      const csvBuffer = DATA_TO_CSV[from](buffer.toString('utf8'));
      outBuffer = await sofficeConvert(dir, csvBuffer, 'csv', 'pdf');
    } else if (DATA_TO_CSV[from] && to === 'txt') {
      // A CSV already is plain text.
      outBuffer = DATA_TO_CSV[from](buffer.toString('utf8'));
    } else if ((from === 'xlsx' || from === 'xls') && to === 'txt') {
      const csvBuffer = await sofficeConvert(dir, buffer, from, 'csv');
      outBuffer = csvBuffer;
    } else if (from === 'csv' && to === 'txt') {
      // A CSV already is plain text.
      outBuffer = Buffer.from(buffer);
    } else {
      // Everything else is a direct LibreOffice conversion.
      outBuffer = await sofficeConvert(dir, buffer, from, to);
    }

    if (!outBuffer || !outBuffer.length) {
      throw new Error('Conversion produced an empty file');
    }
    // The output filename is a fixed constant, never taken from user
    // input, so there is nothing to sanitise beyond the extension.
    return { buffer: Buffer.from(outBuffer), filename: `converted.${outExt}`, mime: outMime };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
