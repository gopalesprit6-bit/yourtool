// Server-side tools: PDF to Word and OCR. Unlike the twelve browser
// tools, these two need the server — rebuilding a .docx and reading text
// out of images can't be done well with the libraries we ship to the
// browser. Uploads are held in memory only and never written to disk.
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
import { dailyRemaining, recordDailyUse } from './limits.js';
import { projectRoot } from './paths.js';

// Where tesseract keeps its language data. Under data/ (gitignored) so
// a stray .traineddata file never lands in the project root or the repo,
// and the download only happens once per machine.
const tessCache = path.join(projectRoot, 'data', 'tesseract');

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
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

function makeUpload(rules, message) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE_BYTES },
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
function handleUpload(upload) {
  return (req, res, next) => {
    upload(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File is over the 25 MB limit' });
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

export function convertRouter(db) {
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

  // Daily allowance for the server-side tools (free vs premium limits,
  // set in the admin dashboard). Only checks here — the use is recorded
  // after a successful conversion, so a failed request costs nothing.
  function requireDailyLimit(slug) {
    return (req, res, next) => {
      const result = dailyRemaining(db, req.ip, slug);
      if (!result.allowed) {
        return res.status(429).json({
          error: `Daily limit reached for this tool (${result.limit} per day). Try again tomorrow.`,
        });
      }
      next();
    };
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
        recordDailyUse(db, req.ip, 'pdf-to-word');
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
        recordEvent('ocr', true);
        recordDailyUse(db, req.ip, 'ocr');
        res.json({ text: texts.join('\n\n'), pages, language: lang });
      } catch (err) {
        console.error(err);
        recordEvent('ocr', false);
        res.status(500).json({ error: 'Something went wrong' });
      } finally {
        if (worker) await worker.terminate().catch(() => {});
      }
    },
  );

  return router;
}
