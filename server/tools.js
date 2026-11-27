// The tools PDFKaro offers. The slugs are part of the public API
// (GET /api/tools, POST /api/events) and must match the frontend, so keep
// this list in one place: the database is seeded from it on first run.
export const TOOLS = [
  { slug: 'merge', name: 'Merge PDF' },
  { slug: 'split', name: 'Split PDF' },
  { slug: 'compress', name: 'Compress PDF' },
  { slug: 'rotate', name: 'Rotate PDF' },
  { slug: 'jpg-to-pdf', name: 'JPG to PDF' },
  { slug: 'pdf-to-jpg', name: 'PDF to JPG' },
  { slug: 'watermark', name: 'Watermark PDF' },
  { slug: 'page-numbers', name: 'Page Numbers' },
  { slug: 'protect', name: 'Protect PDF' },
  { slug: 'unlock', name: 'Unlock PDF' },
  { slug: 'extract', name: 'Extract Pages' },
  { slug: 'reorder', name: 'Reorder Pages' },
  { slug: 'pdf-to-word', name: 'PDF to Word' },
  { slug: 'ocr', name: 'OCR — Image to Text' },
];

export const TOOL_SLUGS = new Set(TOOLS.map((tool) => tool.slug));
