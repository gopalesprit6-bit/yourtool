// Server-side tools: PDF to Word, OCR, and the Phase 4 universal
// file converter. Unlike the twelve browser tools, these need the
// server — rebuilding documents, reading text out of images, and
// transcoding media can't be done well with the libraries we ship to
// the browser. Uploads are held in memory only (small files) or in a
// per-request temp dir the converter deletes afterwards; nothing is
// kept on the server.
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import {
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import Tesseract from 'tesseract.js';
import { recordToolUse, requireToolLimit } from './tiers.js';
import { projectRoot } from './paths.js';
// Phase 4 converter engines. Each module owns one family and exports
// SUPPORTED ([{from, to, mime}], every pair verified with a real
// fixture) plus convertFile({buffer, fromExt, toExt}) — see
// server/converters/*.js for what each engine can and cannot do.
import * as documentsEngine from './converters/documents.js';
import * as imagesEngine from './converters/images.js';
import * as textEngine from './converters/text.js';
import * as fontsEngine from './converters/fonts.js';
import * as mediaEngine from './converters/media.js';
import * as archivesEngine from './converters/archives.js';
import * as designEngine from './converters/design.js';
import * as mapsEngine from './converters/maps.js';
import * as speechEngine from './converters/speech.js';

// Where tesseract keeps its language data. Under data/ (gitignored) so
// a stray .traineddata file never lands in the project root or the repo,
// and the download only happens once per machine.
const tessCache = path.join(projectRoot, 'data', 'tesseract');

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB (PDF to Word, OCR)
const MAX_CONVERT_BYTES = 100 * 1024 * 1024; // 100 MB (converter: archives and media need the room)
const MAX_OCR_PAGES = 10;
const OCR_LANGS = new Set(['eng', 'hin']);
const DISABLED_MESSAGE = 'This tool is currently disabled';

// One bucket of request times per IP, per endpoint. Kept in memory, so
// it resets when the server restarts — good enough for abuse control.
function createRateLimiter(limit) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const windowStart = now - 60 * 60 * 1000;
    const recent = (hits.get(req.ip) || []).filter((time) => time > windowStart);
    if (recent.length >= limit) {
      return res.status(429).json({ error: 'Too many requests. Try again later.' });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    next();
  };
}

function fileTypeError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function makeUpload(rules, message, maxBytes = MAX_FILE_BYTES) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes },
    fileFilter: (req, file, cb) => {
      const name = (file.originalname || '').toLowerCase();
      const ok = rules.some(
        (rule) =>
          (rule.mime && file.mimetype === rule.mime) || (rule.ext && name.endsWith(rule.ext)),
      );
      if (!ok) return cb(fileTypeError(message));
      cb(null, true);
    },
  });
}

// Accepts any file: the converter checks the extension against its
// SUPPORTED list after upload, so the filter cannot know what is
// valid yet. The size cap still applies.
const anyFileUpload = (maxBytes = MAX_CONVERT_BYTES) =>
  multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes } });

const pdfUpload = makeUpload(
  [{ mime: 'application/pdf', ext: '.pdf' }],
  'Only PDF files are accepted',
);

const ocrUpload = makeUpload(
  [
    { mime: 'application/pdf', ext: '.pdf' },
    { mime: 'image/jpeg', ext: '.jpg' },
    { mime: 'image/jpeg', ext: '.jpeg' },
    { mime: 'image/png', ext: '.png' },
  ],
  'Only JPG, PNG, or PDF files are accepted',
);

// Runs a multer single-file upload and turns its errors into the same
// JSON shape the rest of the API uses.
function handleUpload(upload, maxBytes = MAX_FILE_BYTES) {
  return (req, res, next) => {
    upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res
          .status(413)
          .json({ error: `File is over the ${Math.round(maxBytes / 1024 / 1024)} MB limit` });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: 'Too many files (max 100)' });
      }
      if (err.status) return res.status(err.status).json({ error: err.message });
      return next(err);
    });
  };
}

// --- PDF to Word ---

// Pull the text items out of every page, in order. pdf.js detaches the
// buffer it is given, so hand it a copy.
async function extractPages(buffer) {
  const pdf = await pdfjsLib
    .getDocument({ data: Uint8Array.from(buffer), disableWorker: true })
    .promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.filter((item) => typeof item.str === 'string'));
    page.cleanup();
  }
  return pages;
}

// Items on one line share a y position (pdf.js puts the origin at the
// bottom-left, so higher y comes first). Sort top to bottom, then left
// to right within a line.
function groupIntoLines(items) {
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
  for (const line of lines) {
    line.items.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
  }
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

function lineText(line) {
  let text = '';
  let prevEnd = null;
  for (const item of line.items) {
    const x = item.transform[4] ?? 0;
    if (prevEnd !== null && x - prevEnd > 2) text += ' ';
    text += item.str;
    prevEnd = x + (item.width ?? 0);
  }
  return text.trim();
}

function lineSize(line) {
  return Math.max(
    0,
    ...line.items.map((item) => Math.abs(item.transform?.[3] ?? 0) || item.height || 0),
  );
}

// Best-effort table detection, and only that: find x positions where
// items start on at least three different lines — those look like
// columns. Lines that place items in two or more of those columns look
// like table rows. Anything else stays as paragraphs, in reading order.
// Complex tables, merged cells, and exact layout will not survive the
// trip — that is a limit of rebuilding a document from extracted text,
// not a bug in a particular file.
function detectTable(lines) {
  const columns = [];
  lines.forEach((line, lineIndex) => {
    for (const item of line.items) {
      const x = item.transform[4] ?? 0;
      let column = columns.find((candidate) => Math.abs(candidate.x - x) <= 10);
      if (!column) {
        column = { x, lines: new Set() };
        columns.push(column);
      }
      column.lines.add(lineIndex);
    }
  });
  const tableColumns = columns
    .filter((column) => column.lines.size >= 3)
    .sort((a, b) => a.x - b.x);
  if (tableColumns.length < 2) return null;
  return {
    columns: tableColumns,
    isRow(line) {
      const hit = new Set();
      for (const item of line.items) {
        const index = tableColumns.findIndex(
          (column) => Math.abs(column.x - (item.transform[4] ?? 0)) <= 10,
        );
        if (index >= 0) hit.add(index);
      }
      return hit.size >= 2;
    },
  };
}

function pageToBlocks(lines) {
  const table = detectTable(lines);
  const blocks = [];
  let rows = [];
  const flushRows = () => {
    if (!rows.length) return;
    blocks.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: rows.map(
          (cells) =>
            new TableRow({
              children: cells.map(
                (text) =>
                  new TableCell({
                    children: [new Paragraph(text)],
                  }),
              ),
            }),
        ),
      }),
    );
    rows = [];
  };
  for (const line of lines) {
    const text = lineText(line);
    if (!text) continue;
    if (table && table.isRow(line)) {
      // Cell text: each item goes to its nearest detected column.
      const cells = table.columns.map(() => '');
      for (const item of line.items) {
        let best = 0;
        let bestDist = Infinity;
        table.columns.forEach((column, index) => {
          const dist = Math.abs(column.x - (item.transform[4] ?? 0));
          if (dist < bestDist) {
            bestDist = dist;
            best = index;
          }
        });
        cells[best] += (cells[best] ? ' ' : '') + item.str;
      }
      rows.push(cells.map((cell) => cell.trim()));
      continue;
    }
    flushRows();
    const size = lineSize(line);
    if (size >= 18) {
      blocks.push(
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(text)] }),
      );
    } else if (size >= 14) {
      blocks.push(
        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] }),
      );
    } else {
      blocks.push(new Paragraph({ children: [new TextRun(text)] }));
    }
  }
  flushRows();
  return blocks;
}

async function pdfToDocx(buffer) {
  const pages = await extractPages(buffer);
  const children = [];
  pages.forEach((items, index) => {
    if (index > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...pageToBlocks(groupIntoLines(items)));
  });
  if (!children.length) {
    children.push(new Paragraph({ children: [new TextRun('No text found in this PDF.')] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBuffer(doc);
}

// --- OCR ---

// Renders one PDF page to a PNG at 2x scale, for tesseract to read.
// pdf.js makes scratch canvases while rendering; in Node there is no
// document, so hand it a factory backed by napi-rs (same trick as
// compress in public/js/pdf-ops.js).
async function renderPageToPng(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const canvasFactory = {
    create(width, height) {
      const scratch = createCanvas(Math.ceil(width), Math.ceil(height));
      return { canvas: scratch, context: scratch.getContext('2d') };
    },
    reset({ canvas }, width, height) {
      canvas.width = width;
      canvas.height = height;
    },
    destroy() {},
  };
  await page.render({ canvasContext: ctx, viewport, canvasFactory }).promise;
  page.cleanup();
  return canvas.toBuffer('image/png');
}

// --- Universal file converter (Phase 4) ---

// One family per converter engine. The documents engine covers two
// families, split by input format — spreadsheets and data files get
// their own family so the admin toggle and daily limit match what the
// user asked for.
const DOCUMENT_FROM = new Set([
  'docx', 'doc', 'odt', 'rtf', 'txt', 'html', 'md', 'eml', 'pdf', 'pptx',
]);
const SPREADSHEET_FROM = new Set(['xls', 'xlsx', 'csv', 'json', 'xml', 'sql']);

function familyPairs(module, keep) {
  return module.SUPPORTED.filter((pair) => !keep || keep.has(pair.from));
}

// modes: what the category page offers for the family.
//   convert  — one file in, another format out (POST /api/convert)
//   compress — same file back, smaller (images, video)
//   create   — several files in, one archive out
//   extract  — one archive in, its contents out as a zip
//   speech   — audio/video in, transcript out (POST /api/convert/speech)
const CONVERTER_FAMILIES = [
  {
    slug: 'convert-documents',
    name: 'Document Converter',
    description:
      'Word, text, HTML, Markdown and email files — convert between PDF, Word, text and EPUB, and turn presentations into PDF, text or slide images.',
    note: 'EPUB and MSG files cannot be converted in. PDF to PowerPoint makes image slides, so the text is not editable.',
    modes: ['convert'],
    engine: documentsEngine,
    pairs: familyPairs(documentsEngine, DOCUMENT_FROM),
  },
  {
    slug: 'convert-spreadsheets',
    name: 'Spreadsheet & Data Converter',
    description:
      'Excel and CSV files convert to PDF, to each other, and back — and JSON, XML and SQL tables convert to CSV or Excel.',
    note: 'JSON, XML and SQL are read as tables; nested data is flattened to columns.',
    modes: ['convert'],
    engine: documentsEngine,
    pairs: familyPairs(documentsEngine, SPREADSHEET_FROM),
  },
  {
    slug: 'convert-images',
    name: 'Image Converter',
    description:
      'Photos and pictures between JPG, PNG, WebP, TIFF, BMP and GIF — plus HEIC photos in, and a compressor that shrinks images without enlarging them.',
    note: 'HEIC photos convert in, but HEIC cannot be produced. Animated GIFs convert from the first frame only.',
    modes: ['convert', 'compress'],
    engine: imagesEngine,
    pairs: familyPairs(imagesEngine),
  },
  {
    slug: 'convert-media',
    name: 'Audio & Video Converter',
    description:
      'Video between MP4, MKV, AVI, MOV, WMV and WebM; audio between MP3, WAV, AAC, FLAC, OGG and M4A; video to MP3 or GIF; and a video compressor.',
    note: 'Videos up to 10 minutes, audio up to 60 minutes. Video to GIF keeps the first 10 seconds.',
    modes: ['convert', 'compress'],
    engine: mediaEngine,
    pairs: familyPairs(mediaEngine),
  },
  {
    slug: 'convert-archives',
    name: 'Archive Converter',
    description:
      'Pack files into ZIP, 7Z, TAR or TAR.GZ; open ZIP, 7Z, TAR, TAR.GZ and RAR archives; or convert one archive format into another.',
    note: 'RAR files open but cannot be created. ISO files cannot be created.',
    modes: ['convert', 'create', 'extract'],
    engine: archivesEngine,
    pairs: familyPairs(archivesEngine),
  },
  {
    slug: 'convert-design',
    name: 'Design File Converter',
    description:
      'Photoshop files, SVG graphics and Illustrator files to PNG, JPG or PDF.',
    note: 'AI files must be the PDF-based kind. EPS, CDR, Figma and DWG files cannot be converted.',
    modes: ['convert'],
    engine: designEngine,
    pairs: familyPairs(designEngine),
  },
  {
    slug: 'convert-maps',
    name: 'Maps & 3D Converter',
    description:
      'Map files between KML, KMZ and GPX, or to CSV — and OBJ 3D models to STL for 3D printing.',
    note: 'FBX models are not supported. Maps and models do not convert to PDF.',
    modes: ['convert'],
    engine: mapsEngine,
    pairs: familyPairs(mapsEngine),
  },
  {
    slug: 'convert-subtitles',
    name: 'Subtitle Converter',
    description:
      'Subtitles between SRT, VTT and ASS — or out to plain text or a Word document.',
    note: 'Subtitles keep their text and timings; ASS styling is dropped.',
    modes: ['convert'],
    engine: textEngine,
    pairs: familyPairs(textEngine),
  },
  {
    slug: 'convert-fonts',
    name: 'Font Converter',
    description: 'Fonts between TTF, OTF, WOFF and WOFF2.',
    note: 'TTF cannot become OTF.',
    modes: ['convert'],
    engine: fontsEngine,
    pairs: familyPairs(fontsEngine),
  },
  {
    slug: 'speech-to-text',
    name: 'Speech to Text',
    description:
      'Turn spoken audio or video into a written transcript — as text on the page, a .txt file, or a Word document.',
    note: 'Runs on this server with a small local model. The first run downloads it (about 75 MB); accuracy on real speech is still being checked.',
    modes: ['speech'],
    engine: speechEngine,
    pairs: familyPairs(speechEngine),
  },
];

// 'from>to' -> { family, pair } for every pair the generic endpoint
// can serve. Speech pairs are left out on purpose: they go through
// transcribe(), not convertFile().
const CONVERT_MAP = new Map();
for (const family of CONVERTER_FAMILIES) {
  if (typeof family.engine?.convertFile !== 'function') continue;
  for (const pair of family.pairs) {
    CONVERT_MAP.set(`${pair.from}>${pair.to}`, { family, pair });
  }
}

function extOf(filename) {
  const name = String(filename || '').toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1);
}

function safeExt(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

// Module errors that are safe to show the user as-is (limits, missing
// tools, unreadable inputs). Everything else becomes a generic
// message, so server paths and tool output never leak to the client.
const USER_ERRORS = [
  'Unsupported conversion',
  'No file data',
  'No file data supplied',
  'No files to archive',
  'Each file needs a name and data',
  'Too many files',
  'Files total over the 100 MB limit',
  'Archive extracts to over the 200 MB limit',
  'Video is over the 10 minute limit',
  'Audio is over the 60 minute limit',
  'Presentations over',
  'Conversion timed out',
  'Conversion produced no output',
  'Conversion produced an empty file',
  'Could not read this image file',
  'Could not read this BMP file',
  'Could not read this HEIC file',
  'HEIC input needs the heif-convert tool',
];

function clientErrorMessage(err) {
  const message = String(err?.message || '');
  if (USER_ERRORS.some((prefix) => message.startsWith(prefix))) return message;
  return 'Conversion failed';
}

function sendConverted(res, result) {
  res.setHeader('Content-Type', result.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.send(result.buffer);
}

export function convertRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  // Read here, not at module load, so tests can set it before creating
  // the app.
  const limit = Number(process.env.CONVERT_RATE_LIMIT_PER_HOUR) || 20;

  function requireEnabled(slug) {
    return (req, res, next) => {
      const row = db.prepare('SELECT enabled FROM tools WHERE slug = ?').get(slug);
      if (!row || !row.enabled) {
        return res.status(403).json({ error: DISABLED_MESSAGE });
      }
      next();
    };
  }

  // Daily allowance for this tool, by tier: anonymous 5, signed-up
  // free 15, Premium 100 a day (midnight IST). The use is recorded
  // after a successful conversion, so a failed request costs nothing.
  function requireDailyLimit(slug) {
    return requireToolLimit(db, sessionSecret, slug);
  }

  // Same shape as POST /api/events: tool slug, ok flag, timestamp.
  function recordEvent(tool, ok) {
    db.prepare('INSERT INTO events (tool, ok, created_at) VALUES (?, ?, ?)').run(
      tool,
      ok ? 1 : 0,
      new Date().toISOString(),
    );
  }

  router.post(
    '/convert/pdf-to-word',
    requireEnabled('pdf-to-word'),
    requireDailyLimit('pdf-to-word'),
    createRateLimiter(limit),
    handleUpload(pdfUpload.single('file')),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('pdf-to-word', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const docx = await pdfToDocx(file.buffer);
        recordEvent('pdf-to-word', true);
        recordToolUse(db, req.toolIdentity, 'pdf-to-word');
        // Keep the original name, minus anything that could break a header.
        const base =
          (file.originalname || 'document')
            .replace(/\.pdf$/i, '')
            .replace(/[^\w\-. ]/g, '_') || 'document';
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        res.setHeader('Content-Disposition', `attachment; filename="${base}.docx"`);
        res.send(docx);
      } catch (err) {
        // Log the real error here; the client only gets a generic message.
        console.error(err);
        recordEvent('pdf-to-word', false);
        res.status(400).json({ error: 'Could not read this PDF file' });
      }
    },
  );

  router.post(
    '/ocr',
    requireEnabled('ocr'),
    requireDailyLimit('ocr'),
    createRateLimiter(limit),
    handleUpload(ocrUpload.single('file')),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('ocr', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      const lang =
        typeof req.body?.lang === 'string' && req.body.lang ? req.body.lang : 'eng';
      if (!OCR_LANGS.has(lang)) {
        recordEvent('ocr', false);
        return res.status(400).json({ error: 'Language must be "eng" or "hin"' });
      }
      const isPdf =
        file.mimetype === 'application/pdf' ||
        (file.originalname || '').toLowerCase().endsWith('.pdf');
      let worker = null;
      try {
        let images;
        let pages;
        if (isPdf) {
          const pdf = await pdfjsLib
            .getDocument({ data: Uint8Array.from(file.buffer), disableWorker: true })
            .promise;
          if (pdf.numPages > MAX_OCR_PAGES) {
            recordEvent('ocr', false);
            return res
              .status(400)
              .json({ error: 'PDFs over 10 pages are not supported for OCR' });
          }
          pages = pdf.numPages;
          images = [];
          for (let i = 1; i <= pdf.numPages; i += 1) {
            images.push(await renderPageToPng(pdf, i));
          }
        } else {
          pages = 1;
          images = [file.buffer];
        }
        worker = await Tesseract.createWorker(lang, undefined, { cachePath: tessCache });
        const texts = [];
        for (const image of images) {
          const { data } = await worker.recognize(image);
          texts.push((data.text || '').trim());
        }
        const text = texts.join('\n\n');
        recordEvent('ocr', true);
        recordToolUse(db, req.toolIdentity, 'ocr');
        // format=docx or format=txt downloads the text as a file;
        // anything else keeps the JSON the tool page already uses.
        const format = typeof req.body?.format === 'string' ? req.body.format.toLowerCase() : '';
        if (format === 'docx') {
          const docx = await imagesEngine.textToDocx(text);
          res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          );
          res.setHeader('Content-Disposition', 'attachment; filename="ocr.docx"');
          return res.send(docx);
        }
        if (format === 'txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.setHeader('Content-Disposition', 'attachment; filename="ocr.txt"');
          return res.send(imagesEngine.textToTxt(text));
        }
        res.json({ text, pages, language: lang });
      } catch (err) {
        console.error(err);
        recordEvent('ocr', false);
        res.status(500).json({ error: 'Something went wrong' });
      } finally {
        if (worker) await worker.terminate().catch(() => {});
      }
    },
  );

  // --- Universal file converter ---

  // What the hub and category pages offer: every family, its pairs,
  // and whether the admin has it switched on.
  router.get('/convert/supported', (req, res) => {
    const enabledBySlug = new Map(
      db
        .prepare('SELECT slug, enabled FROM tools')
        .all()
        .map((row) => [row.slug, Boolean(row.enabled)]),
    );
    res.json({
      families: CONVERTER_FAMILIES.map((family) => ({
        slug: family.slug,
        name: family.name,
        description: family.description,
        note: family.note,
        modes: family.modes,
        enabled: enabledBySlug.get(family.slug) ?? false,
        pairs: family.pairs,
      })),
    });
  });

  // Finds the family and pair for this upload. Runs after multer, so
  // the file and the target format are known.
  function resolveConvertPair(req, res, next) {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });
    const from = extOf(file.originalname);
    const to = safeExt(req.body?.to);
    if (!from || !to) {
      return res.status(400).json({ error: 'Pick a file and a target format' });
    }
    const found = CONVERT_MAP.get(`${from}>${to}`);
    if (!found) return res.status(400).json({ error: 'Unsupported conversion' });
    req.convertFamily = found.family;
    req.convertPair = found.pair;
    next();
  }

  // The family is only known after the upload, so the enabled check
  // and daily limit run here instead of as route middleware.
  function requireConvertFamily(req, res, next) {
    const slug = req.convertFamily.slug;
    requireEnabled(slug)(req, res, () => requireDailyLimit(slug)(req, res, next));
  }

  // One file in, another format out. The target comes from the form
  // field `to`; the source format comes from the file name.
  router.post(
    '/convert',
    createRateLimiter(limit),
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    resolveConvertPair,
    requireConvertFamily,
    async (req, res) => {
      const family = req.convertFamily;
      const pair = req.convertPair;
      try {
        const result = await family.engine.convertFile({
          buffer: req.file.buffer,
          fromExt: pair.from,
          toExt: pair.to,
        });
        recordEvent(family.slug, true);
        recordToolUse(db, req.toolIdentity, family.slug);
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        recordEvent(family.slug, false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  // Several files in, one archive out. Form fields: files[] and
  // format (zip, 7z, tar or gz).
  router.post(
    '/convert/archive',
    requireEnabled('convert-archives'),
    requireDailyLimit('convert-archives'),
    createRateLimiter(limit),
    handleUpload(anyFileUpload().array('files', 100), MAX_CONVERT_BYTES),
    async (req, res) => {
      const files = (req.files || []).map((file) => ({
        name: file.originalname,
        buffer: file.buffer,
      }));
      const format = safeExt(req.body?.format);
      if (!files.length) {
        recordEvent('convert-archives', false);
        return res.status(400).json({ error: 'No files uploaded' });
      }
      if (!['zip', '7z', 'tar', 'gz'].includes(format)) {
        recordEvent('convert-archives', false);
        return res.status(400).json({ error: 'Pick an archive format (zip, 7z, tar or gz)' });
      }
      try {
        const result = await archivesEngine.createArchive({ files, format });
        recordEvent('convert-archives', true);
        recordToolUse(db, req.toolIdentity, 'convert-archives');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        recordEvent('convert-archives', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  // One archive in, its contents out as a zip.
  router.post(
    '/convert/extract',
    requireEnabled('convert-archives'),
    requireDailyLimit('convert-archives'),
    createRateLimiter(limit),
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-archives', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const result = await archivesEngine.extractArchive({
          buffer: file.buffer,
          fromExt: extOf(file.originalname),
        });
        recordEvent('convert-archives', true);
        recordToolUse(db, req.toolIdentity, 'convert-archives');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        recordEvent('convert-archives', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  // Image compressor: same format back, smaller. Form fields: quality
  // (1–100, default 80), maxWidth, maxHeight (optional — images are
  // only ever shrunk, never enlarged).
  router.post(
    '/convert/compress-image',
    requireEnabled('convert-images'),
    requireDailyLimit('convert-images'),
    createRateLimiter(limit),
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-images', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const result = await imagesEngine.compressImage({
          buffer: file.buffer,
          fromExt: extOf(file.originalname),
          quality: Number(req.body?.quality) || 80,
          maxWidth: req.body?.maxWidth ? Number(req.body.maxWidth) : undefined,
          maxHeight: req.body?.maxHeight ? Number(req.body.maxHeight) : undefined,
        });
        recordEvent('convert-images', true);
        recordToolUse(db, req.toolIdentity, 'convert-images');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        recordEvent('convert-images', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  // Video compressor: same container back, re-encoded smaller.
  router.post(
    '/convert/compress-video',
    requireEnabled('convert-media'),
    requireDailyLimit('convert-media'),
    createRateLimiter(limit),
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-media', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const result = await mediaEngine.compressVideo({
          buffer: file.buffer,
          fromExt: extOf(file.originalname),
        });
        recordEvent('convert-media', true);
        recordToolUse(db, req.toolIdentity, 'convert-media');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        recordEvent('convert-media', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  // Speech to text: audio or video in, transcript out. Form field
  // `format` picks the answer shape — json (default), txt or docx.
  // The first run downloads the speech model, so this request may
  // take minutes; the socket timeout is raised to match the engine's
  // own 10-minute cap instead of the server default.
  router.post(
    '/convert/speech',
    requireEnabled('speech-to-text'),
    requireDailyLimit('speech-to-text'),
    createRateLimiter(limit),
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('speech-to-text', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      req.setTimeout(660 * 1000);
      const format = safeExt(req.body?.format) || 'json';
      if (!['json', 'txt', 'docx'].includes(format)) {
        recordEvent('speech-to-text', false);
        return res.status(400).json({ error: 'Format must be json, txt or docx' });
      }
      try {
        const { text, language } = await speechEngine.transcribe({
          buffer: file.buffer,
          fromExt: extOf(file.originalname),
        });
        recordEvent('speech-to-text', true);
        recordToolUse(db, req.toolIdentity, 'speech-to-text');
        if (format === 'docx') {
          const docx = await imagesEngine.textToDocx(text);
          res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          );
          res.setHeader('Content-Disposition', 'attachment; filename="transcript.docx"');
          return res.send(docx);
        }
        if (format === 'txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.setHeader('Content-Disposition', 'attachment; filename="transcript.txt"');
          return res.send(imagesEngine.textToTxt(text));
        }
        res.json({ text, language });
      } catch (err) {
        console.error(err);
        recordEvent('speech-to-text', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  return router;
}
