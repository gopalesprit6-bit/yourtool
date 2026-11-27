// PDF to Word, shared by two routes: the standalone PDF-to-Word
// tool (POST /api/convert/pdf-to-word) and the converter hub pair
// pdf -> docx (POST /api/convert). It lives here, not in either
// caller, so the two never drift apart — same engine, same output.
// Rebuilds a .docx from the PDF's text: headings from font size,
// best-effort tables from column positions, everything else as
// paragraphs in reading order. Complex tables, merged cells, and
// exact layout do not survive the trip — that is a limit of
// rebuilding a document from extracted text, not a bug in a
// particular file.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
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

// Pull the text items out of every page, in order. pdf.js detaches
// the buffer it is given, so hand it a copy.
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

// Items on one line share a y position (pdf.js puts the origin at
// the bottom-left, so higher y comes first). Sort top to bottom,
// then left to right within a line.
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

export async function pdfToDocx(buffer) {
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
