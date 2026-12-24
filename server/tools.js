// The tools YourTool offers. The slugs are part of the public API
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
  // Phase 4 — universal file converter, one slug per family so the
  // admin can switch each family off and the daily limits apply per
  // family, not per format pair.
  { slug: 'convert-documents', name: 'Document Converter' },
  { slug: 'convert-spreadsheets', name: 'Spreadsheet & Data Converter' },
  { slug: 'convert-images', name: 'Image Converter' },
  { slug: 'convert-media', name: 'Audio & Video Converter' },
  { slug: 'convert-archives', name: 'Archive Converter' },
  { slug: 'convert-design', name: 'Design File Converter' },
  { slug: 'convert-maps', name: 'Maps & 3D Converter' },
  { slug: 'convert-subtitles', name: 'Subtitle Converter' },
  { slug: 'convert-fonts', name: 'Font Converter' },
  { slug: 'speech-to-text', name: 'Speech to Text' },
];

export const TOOL_SLUGS = new Set(TOOLS.map((tool) => tool.slug));
