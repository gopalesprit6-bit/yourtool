// Server-side tools: PDF to Word, OCR, and the Phase 4 universal
// file converter. Unlike the twelve browser tools, these need the
// server — rebuilding documents, reading text out of images, and
// transcoding media can't be done well with the libraries we ship to
// the browser. Uploads are held in memory only (small files) or in a
// per-request temp dir the converter deletes afterwards; nothing is
// kept on the server.
import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import { pdfToDocx } from './pdf-to-docx.js';
import Tesseract from 'tesseract.js';
import { deepUrlFor } from './convert-urls.js';
import { ServerBusyError } from './queue.js';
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

// Uploads go to disk, not RAM: with memory storage a full queue
// (20 waiting + 2 running) could hold 22 × 100 MB in RAM on a 4 GB
// box. Each request gets its own temp dir, deleted when the response
// finishes — the handlers read the file from disk only when they
// need it, so a queued upload costs disk, not memory.
function uploadDirMiddleware(req, res, next) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yourtool-upload-'));
  req.uploadDir = dir;
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    fs.rm(dir, { recursive: true, force: true }, () => {});
  };
  res.on('finish', cleanup);
  res.on('close', cleanup);
  next();
}

const diskStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, req.uploadDir),
  filename: (req, file, cb) => {
    // Keep the original extension (handlers read it off the name)
    // but nothing else — the name itself never reaches a shell.
    const name = String(file.originalname || 'file').toLowerCase();
    const dot = name.lastIndexOf('.');
    const ext = dot >= 0 ? name.slice(dot) : '';
    cb(null, `upload-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

// diskStorage, but with a running total across every file in the
// request: once the bytes written so far pass maxTotalBytes the
// stream is cut off and the upload fails. Multer's own fileSize
// limit is per file, so without this a 20 x 90 MB archive-create
// request would sit on disk in full before the engine's 100 MB
// total check ever saw it.
function cappedDiskStorage(maxTotalBytes) {
  return {
    _handleFile(req, file, cb) {
      const name = String(file.originalname || 'file').toLowerCase();
      const dot = name.lastIndexOf('.');
      const ext = dot >= 0 ? name.slice(dot) : '';
      const filename = `upload-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
      const finalPath = path.join(req.uploadDir, filename);
      const out = fs.createWriteStream(finalPath);
      let failed = false;
      const fail = (err) => {
        if (failed) return;
        failed = true;
        // Stop the stream and drop the partial file — the request is
        // over, and multer reports the error to handleUpload.
        file.stream.unpipe(out);
        out.destroy();
        fs.unlink(finalPath, () => {});
        cb(err);
      };
      out.on('error', fail);
      file.stream.on('data', (chunk) => {
        req.uploadedBytes = (req.uploadedBytes || 0) + chunk.length;
        if (req.uploadedBytes > maxTotalBytes) {
          const err = new Error(
            `Files total over the ${Math.round(maxTotalBytes / 1024 / 1024)} MB limit`,
          );
          err.code = 'LIMIT_TOTAL_SIZE';
          fail(err);
        }
      });
      file.stream.pipe(out);
      out.on('finish', () => {
        if (failed) return;
        cb(null, { path: finalPath, size: out.bytesWritten, filename });
      });
    },
    _removeFile(req, file, cb) {
      fs.unlink(file.path, () => cb(null));
    },
  };
}

// Reads an uploaded file back, whether multer kept it on disk (live)
// or in memory (a test posting a buffer directly).
function uploadedBuffer(file) {
  if (!file) return null;
  if (file.buffer) return file.buffer;
  if (file.path) return fs.readFileSync(file.path);
  return null;
}

// What the first bytes say a file is. Returns a format key, or null
// when the bytes match nothing in the table (text formats and a few
// others cannot be sniffed, and the engines validate them instead).
// A renamed .exe passes the old extension check; it does not pass this.
function sniffedFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  const ascii = (start, length) => buffer.toString('latin1', start, start + length);
  if (buffer[0] === 0x89 && ascii(1, 3) === 'PNG') return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if (ascii(0, 2) === 'II' && buffer[2] === 0x2a && buffer[3] === 0x00) return 'tiff';
  if (ascii(0, 2) === 'MM' && buffer[2] === 0x00 && buffer[3] === 0x2a) return 'tiff';
  if (ascii(0, 5) === '%PDF-') return 'pdf';
  if (ascii(0, 2) === 'PK' && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)) {
    return 'zip';
  }
  if (ascii(0, 6) === '7z\xbc\xaf\x27\x1c') return '7z';
  if (buffer[0] === 0x1f && buffer[1] === 0x8b) return 'gz';
  if (ascii(257, 5) === 'ustar') return 'tar';
  if (ascii(0, 7) === 'Rar!\x1a\x07') return 'rar';
  // AAC first: its ADTS header (0xFFF1 / 0xFFF9) also matches the
  // MP3 frame-sync test below, so it has to be checked before it.
  if (buffer[0] === 0xff && (buffer[1] === 0xf1 || buffer[1] === 0xf9)) return 'aac';
  if (ascii(0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return 'mp3';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'AVI ') return 'avi';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return 'mkv';
  }
  // ASF container (WMV/WMA): the header GUID is 16 bytes, but the
  // first four are enough to tell it apart from anything else here.
  if (buffer[0] === 0x30 && buffer[1] === 0x26 && buffer[2] === 0xb2 && buffer[3] === 0x75) {
    return 'wmv';
  }
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 4);
    if (brand === 'heic' || brand === 'mif1' || brand === 'heix' || brand === 'heim') return 'heic';
    return 'mp4';
  }
  if (ascii(0, 4) === '\x00\x01\x00\x00') return 'ttf';
  if (ascii(0, 4) === 'OTTO') return 'otf';
  if (ascii(0, 4) === 'wOFF') return 'woff';
  if (ascii(0, 4) === 'wOF2') return 'woff2';
  if (ascii(0, 4) === '8BPS') return 'psd';
  if (
    buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0
  ) {
    return 'ole';
  }
  return null;
}

// The format each claimed extension must sniff as. Extensions that
// are text (txt, csv, json, …) are not in the table — their bytes
// cannot be told apart, and the engines parse them and fail safely.
const CLAIMED_FORMAT = {
  pdf: 'pdf',
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
  gif: 'gif',
  webp: 'webp',
  bmp: 'bmp',
  tif: 'tiff',
  tiff: 'tiff',
  heic: 'heic',
  zip: 'zip',
  docx: 'zip',
  xlsx: 'zip',
  pptx: 'zip',
  epub: 'zip',
  doc: 'ole',
  xls: 'ole',
  ppt: 'ole',
  '7z': '7z',
  gz: 'gz',
  tar: 'tar',
  rar: 'rar',
  mp3: 'mp3',
  wav: 'wav',
  aac: 'aac',
  flac: 'flac',
  ogg: 'ogg',
  m4a: 'mp4',
  mp4: 'mp4',
  mov: 'mp4',
  avi: 'avi',
  mkv: 'mkv',
  webm: 'mkv',
  wmv: 'wmv',
  ttf: 'ttf',
  otf: 'otf',
  woff: 'woff',
  woff2: 'woff2',
  psd: 'psd',
};

// Throws a 400 when the file's first bytes say it is something else
// than its extension claims. Unknown extensions pass through — the
// engines validate those and fail safely. Bytes that match nothing
// at all are rejected too: a renamed .exe (or random text) with a
// .pdf name is not a PDF. Empty files still pass — the engines
// reject them and fail safely. Text formats never reach here: they
// have no magic bytes and are not in CLAIMED_FORMAT.
function assertFileType(buffer, claimedExt) {
  const expected = CLAIMED_FORMAT[String(claimedExt || '').toLowerCase()];
  if (!expected) return;
  const sniffed = sniffedFormat(buffer);
  if (sniffed === expected) return;
  if (!sniffed && (!buffer || buffer.length === 0)) return;
  throw fileTypeError(`This file does not look like a .${claimedExt} file`);
}

function makeUpload(rules, message, maxBytes = MAX_FILE_BYTES) {
  return multer({
    storage: diskStorage,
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
  multer({ storage: diskStorage, limits: { fileSize: maxBytes } });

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
      if (err.code === 'LIMIT_TOTAL_SIZE') {
        return res.status(413).json({ error: err.message });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: 'Too many files (max 100)' });
      }
      if (err.status) return res.status(err.status).json({ error: err.message });
      return next(err);
    });
  };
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
// Exported for the SEO routes (server/seo.js), which give every
// pair its own pretty URL like /pdf-to-word.
export const CONVERTER_FAMILIES = [
  {
    slug: 'convert-documents',
    name: 'Document Converter',
    description:
      'Word, PowerPoint, text, HTML, Markdown and email files — convert between PDF, Word, PowerPoint, text, HTML and EPUB.',
    note: 'EPUB and MSG files cannot be converted in. PDF to PowerPoint makes image slides, so the text is not editable; Word to PowerPoint keeps editable text. PDF to Word here is the same engine as the standalone PDF to Word tool.',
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

export function convertRouter(db, { sessionSecret = '', jobQueue } = {}) {
  const router = Router();
  // Read here, not at module load, so tests can set it before creating
  // the app.
  const limit = Number(process.env.CONVERT_RATE_LIMIT_PER_HOUR) || 20;

  // ONE bucket shared by every heavy endpoint, not one per endpoint:
  // with a bucket per route a single IP could fire 20 requests an
  // hour at each of the seven heavy routes. The daily tier limits
  // (5/15/100 per family) still cap what one visitor can do in a day.
  const heavyRateLimit = createRateLimiter(limit);

  // Turn a request away before its upload is read when the conversion
  // queue is completely full (all slots running, line full). The
  // handler still runs its work through the queue, which re-checks —
  // this gate only saves the server from buffering a big upload it
  // is about to refuse anyway.
  function requireQueueRoom(req, res, next) {
    if (jobQueue && jobQueue.isFull()) {
      jobQueue.noteRejectedBusy();
      return res.status(503).json({ error: new ServerBusyError().message });
    }
    next();
  }

  // Runs the heavy work in a queue slot. A full queue answers 503
  // ("busy, try again in a minute"); a timed-out job answers 400
  // ("Conversion timed out") through the usual error mapping below.
  function runQueued(fn, options) {
    if (!jobQueue) return fn();
    return jobQueue.run(fn, options);
  }

  function busyResponse(res, err) {
    if (err instanceof ServerBusyError) {
      return res.status(err.status).json({ error: err.message });
    }
    return null;
  }

  // A job that ran past the queue's hard timeout. The message is
  // safe to show as-is — it says nothing about the server.
  function timeoutResponse(res, err) {
    if (err && err.message === 'Conversion timed out') {
      return res.status(400).json({ error: 'Conversion timed out' });
    }
    return null;
  }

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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(pdfUpload.single('file')),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('pdf-to-word', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, 'pdf');
        const docx = await runQueued(() => pdfToDocx(buffer));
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
        if (busyResponse(res, err)) return;
        recordEvent('pdf-to-word', false);
        if (timeoutResponse(res, err)) return;
        if (err.status) return res.status(err.status).json({ error: err.message });
        res.status(400).json({ error: 'Could not read this PDF file' });
      }
    },
  );

  router.post(
    '/ocr',
    requireEnabled('ocr'),
    requireDailyLimit('ocr'),
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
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
      // Shared with the queued job below: if the queue times the job
      // out, the handler gives up here, but the worker may still be
      // reading — the flag tells the job to stop and the finally
      // below terminates the worker either way.
      const ocrJob = { worker: null, cancelled: false };
      try {
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, isPdf ? 'pdf' : extOf(file.originalname));
        const { text, pages } = await runQueued(async () => {
          let images;
          let pages;
          if (isPdf) {
            const pdf = await pdfjsLib
              .getDocument({ data: Uint8Array.from(buffer), disableWorker: true })
              .promise;
            if (pdf.numPages > MAX_OCR_PAGES) {
              throw fileTypeError('PDFs over 10 pages are not supported for OCR');
            }
            pages = pdf.numPages;
            images = [];
            for (let i = 1; i <= pdf.numPages; i += 1) {
              if (ocrJob.cancelled) throw new Error('Conversion timed out');
              images.push(await renderPageToPng(pdf, i));
            }
          } else {
            pages = 1;
            images = [buffer];
          }
          ocrJob.worker = await Tesseract.createWorker(lang, undefined, {
            cachePath: tessCache,
          });
          const texts = [];
          for (const image of images) {
            if (ocrJob.cancelled) throw new Error('Conversion timed out');
            const { data } = await ocrJob.worker.recognize(image);
            texts.push((data.text || '').trim());
          }
          return { text: texts.join('\n\n'), pages };
        });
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
        ocrJob.cancelled = true;
        console.error(err);
        if (busyResponse(res, err)) return;
        recordEvent('ocr', false);
        if (err.status) return res.status(err.status).json({ error: err.message });
        if (timeoutResponse(res, err)) return;
        res.status(500).json({ error: 'Something went wrong' });
      } finally {
        if (ocrJob.worker) await ocrJob.worker.terminate().catch(() => {});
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
        // Each pair carries its own direct URL (e.g. /pdf-to-word)
        // so the category pages can link every pair to its own page.
        pairs: family.pairs.map((pair) => ({
          ...pair,
          url: deepUrlFor(pair.from, pair.to),
        })),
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
    // The file's first bytes must match what its extension claims —
    // a renamed executable is not a Word document.
    try {
      assertFileType(uploadedBuffer(file), from);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      throw err;
    }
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    resolveConvertPair,
    requireConvertFamily,
    async (req, res) => {
      const family = req.convertFamily;
      const pair = req.convertPair;
      try {
        const result = await runQueued(() =>
          family.engine.convertFile({
            buffer: uploadedBuffer(req.file),
            fromExt: pair.from,
            toExt: pair.to,
          }),
        );
        recordEvent(family.slug, true);
        recordToolUse(db, req.toolIdentity, family.slug);
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        if (busyResponse(res, err)) return;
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(
      multer({
        // Total cap is enforced while the files are still streaming
        // in (see cappedDiskStorage) — the engine's own 100 MB check
        // runs after upload, which is too late to save the disk.
        storage: cappedDiskStorage(archivesEngine.MAX_INPUT_BYTES),
        limits: { fileSize: MAX_CONVERT_BYTES },
      }).array('files', 100),
      MAX_CONVERT_BYTES,
    ),
    async (req, res) => {
      const files = (req.files || []).map((file) => ({
        name: file.originalname,
        buffer: uploadedBuffer(file),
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
        const result = await runQueued(() => archivesEngine.createArchive({ files, format }));
        recordEvent('convert-archives', true);
        recordToolUse(db, req.toolIdentity, 'convert-archives');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        if (busyResponse(res, err)) return;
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-archives', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, extOf(file.originalname));
        const result = await runQueued(() =>
          archivesEngine.extractArchive({
            buffer,
            fromExt: extOf(file.originalname),
          }),
        );
        recordEvent('convert-archives', true);
        recordToolUse(db, req.toolIdentity, 'convert-archives');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        if (busyResponse(res, err)) return;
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-images', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, extOf(file.originalname));
        const result = await runQueued(() =>
          imagesEngine.compressImage({
            buffer,
            fromExt: extOf(file.originalname),
            quality: Number(req.body?.quality) || 80,
            maxWidth: req.body?.maxWidth ? Number(req.body.maxWidth) : undefined,
            maxHeight: req.body?.maxHeight ? Number(req.body.maxHeight) : undefined,
          }),
        );
        recordEvent('convert-images', true);
        recordToolUse(db, req.toolIdentity, 'convert-images');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        if (busyResponse(res, err)) return;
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
    handleUpload(anyFileUpload().single('file'), MAX_CONVERT_BYTES),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        recordEvent('convert-media', false);
        return res.status(400).json({ error: 'No file uploaded' });
      }
      try {
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, extOf(file.originalname));
        const result = await runQueued(() =>
          mediaEngine.compressVideo({
            buffer,
            fromExt: extOf(file.originalname),
          }),
        );
        recordEvent('convert-media', true);
        recordToolUse(db, req.toolIdentity, 'convert-media');
        sendConverted(res, result);
      } catch (err) {
        console.error(err);
        if (busyResponse(res, err)) return;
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
    heavyRateLimit,
    requireQueueRoom,
    uploadDirMiddleware,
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
        const buffer = uploadedBuffer(file);
        assertFileType(buffer, extOf(file.originalname));
        // Speech is the slowest job on the server (the model runs on
        // CPU), so it gets the longest queue timeout — 11 minutes,
        // matching the socket timeout above.
        const { text, language } = await runQueued(
          () =>
            speechEngine.transcribe({
              buffer,
              fromExt: extOf(file.originalname),
            }),
          { timeoutMs: 660000 },
        );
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
        if (busyResponse(res, err)) return;
        recordEvent('speech-to-text', false);
        res.status(400).json({ error: clientErrorMessage(err) });
      }
    },
  );

  return router;
}
