// Phase 7 SEO content: which pages get the rich treatment, and how
// they link to each other.
//
// The prose itself lives in public/i18n/*.json under seo.* keys —
// English and Hindi are real translations; the other 20 languages
// carry the English text as a documented fallback (same pattern as
// the 28 legal-body keys). This file holds only structure: the i18n
// key prefix for each page and its related-tool links. Nothing here
// duplicates a string from the i18n files, so the two can never drift.
//
// Tool pages: all 14 get a "When to use it" paragraph and 3 FAQs.
// Pair pages: the 6 most-searched pairs get the same; every other
// pair gets related links + HowTo/Breadcrumb structured data only —
// templated FAQs for 240 pairs would be duplicate content, which is
// worse for ranking than no FAQ at all.

// Related links per tool page, as [href, i18n key for the link text].
// The link text reuses the existing page.*.title keys (already
// translated), so no new strings are needed for the link labels.
export const TOOL_SEO = {
  'merge-pdf': {
    prefix: 'merge',
    related: [
      ['/split-pdf', 'page.split.title'],
      ['/compress-pdf', 'page.compress.title'],
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/word-to-pdf', null, 'Word to PDF'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'split-pdf': {
    prefix: 'split',
    related: [
      ['/merge-pdf', 'page.merge.title'],
      ['/extract-pages', 'page.extract.title'],
      ['/reorder-pages', 'page.reorder.title'],
      ['/pdf-to-jpg', 'page.pdfToJpg.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'compress-pdf': {
    prefix: 'compress',
    related: [
      ['/merge-pdf', 'page.merge.title'],
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/jpg-to-pdf', 'page.jpgToPdf.title'],
      ['/pdf-to-jpg', 'page.pdfToJpg.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'rotate-pdf': {
    prefix: 'rotate',
    related: [
      ['/reorder-pages', 'page.reorder.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/split-pdf', 'page.split.title'],
      ['/page-numbers', 'page.pageNumbers.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'jpg-to-pdf': {
    prefix: 'jpgToPdf',
    related: [
      ['/pdf-to-jpg', 'page.pdfToJpg.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/compress-pdf', 'page.compress.title'],
      ['/jpg-to-png', null, 'JPG to PNG'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'pdf-to-jpg': {
    prefix: 'pdfToJpg',
    related: [
      ['/jpg-to-pdf', 'page.jpgToPdf.title'],
      ['/extract-pages', 'page.extract.title'],
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/jpg-to-png', null, 'JPG to PNG'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'watermark-pdf': {
    prefix: 'watermark',
    related: [
      ['/protect-pdf', 'page.protect.title'],
      ['/page-numbers', 'page.pageNumbers.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'page-numbers': {
    prefix: 'pageNumbers',
    related: [
      ['/watermark-pdf', 'page.watermark.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/reorder-pages', 'page.reorder.title'],
      ['/extract-pages', 'page.extract.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'protect-pdf': {
    prefix: 'protect',
    related: [
      ['/unlock-pdf', 'page.unlock.title'],
      ['/watermark-pdf', 'page.watermark.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/compress-pdf', 'page.compress.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'unlock-pdf': {
    prefix: 'unlock',
    related: [
      ['/protect-pdf', 'page.protect.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/split-pdf', 'page.split.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'extract-pages': {
    prefix: 'extract',
    related: [
      ['/split-pdf', 'page.split.title'],
      ['/pdf-to-jpg', 'page.pdfToJpg.title'],
      ['/reorder-pages', 'page.reorder.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'reorder-pages': {
    prefix: 'reorder',
    related: [
      ['/rotate-pdf', 'page.rotate.title'],
      ['/split-pdf', 'page.split.title'],
      ['/extract-pages', 'page.extract.title'],
      ['/page-numbers', 'page.pageNumbers.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  'pdf-to-word': {
    prefix: 'pdfToWord',
    related: [
      ['/word-to-pdf', null, 'Word to PDF'],
      ['/pdf-to-txt', null, 'PDF to Text'],
      ['/pdf-to-ppt', null, 'PDF to PowerPoint'],
      ['/ocr', 'page.ocr.title'],
      ['/compress-pdf', 'page.compress.title'],
      ['/merge-pdf', 'page.merge.title'],
      ['/convert.html', 'nav.converter'],
    ],
  },
  ocr: {
    prefix: 'ocr',
    related: [
      ['/pdf-to-word', 'page.pdfToWord.title'],
      ['/pdf-to-txt', null, 'PDF to Text'],
      ['/jpg-to-pdf', 'page.jpgToPdf.title'],
      ['/mp3-to-txt', null, 'MP3 to Text'],
      ['/convert.html', 'nav.converter'],
    ],
  },
};

// The 6 most-searched converter pairs, keyed by canonical path.
// Pair link labels are format names ("Word to PDF"), which stay
// as-is in every language — the same rule as the tool titles.
export const PAIR_SEO = {
  '/pdf-to-word': { prefix: 'pair.pdfToWord', related: [['/word-to-pdf', 'Word to PDF'], ['/pdf-to-txt', 'PDF to Text'], ['/pdf-to-ppt', 'PDF to PowerPoint'], ['/ocr', 'OCR — Image to Text'], ['/compress-pdf', 'Compress PDF'], ['/merge-pdf', 'Merge PDF']] },
  '/word-to-pdf': { prefix: 'pair.wordToPdf', related: [['/pdf-to-word', 'PDF to Word'], ['/pdf-to-ppt', 'PDF to PowerPoint'], ['/word-to-ppt', 'Word to PowerPoint'], ['/word-to-txt', 'Word to Text']] },
  '/pdf-to-ppt': { prefix: 'pair.pdfToPpt', related: [['/word-to-ppt', 'Word to PowerPoint'], ['/pdf-to-word', 'PDF to Word'], ['/ppt-to-pdf', 'PowerPoint to PDF'], ['/pdf-to-txt', 'PDF to Text']] },
  '/mp4-to-mp3': { prefix: 'pair.mp4ToMp3', related: [['/mp3-to-wav', 'MP3 to WAV'], ['/mp4-to-gif', 'MP4 to GIF'], ['/mp4-to-mkv', 'MP4 to MKV'], ['/wav-to-mp3', 'WAV to MP3']] },
  '/jpg-to-png': { prefix: 'pair.jpgToPng', related: [['/png-to-jpg', 'PNG to JPG'], ['/png-to-webp', 'PNG to WebP'], ['/jpg-to-pdf', 'JPG to PDF'], ['/webp-to-png', 'WebP to PNG']] },
  '/pdf-to-txt': { prefix: 'pair.pdfToTxt', related: [['/pdf-to-word', 'PDF to Word'], ['/ocr', 'OCR — Image to Text'], ['/word-to-txt', 'Word to Text'], ['/txt-to-pdf', 'Text to PDF']] },
  '/files-to-zip': { prefix: 'pair.filesToZip', related: [['/files-to-7z', 'Files to 7Z'], ['/zip-to-7z', 'ZIP to 7Z'], ['/word-to-pdf', 'Word to PDF'], ['/pdf-to-word', 'PDF to Word']] },
};

// Hindi format names, for the generic Hindi title/meta of the other
// ~240 pair pages (the 6 top pairs above have hand-written Hindi
// titles instead). A pair page in Hindi therefore still gets a real
// Hindi title and description server-side, e.g. "CSV को Excel में
// बदलें — मुफ्त ऑनलाइन | YourTool". Unknown formats fall back to
// their English name.
export const HI_FORMAT_NAME = {
  pdf: 'PDF',
  docx: 'Word',
  doc: 'Word',
  odt: 'ODT',
  rtf: 'RTF',
  txt: 'Text',
  html: 'HTML',
  md: 'Markdown',
  eml: 'ईमेल',
  pptx: 'PowerPoint',
  xls: 'Excel',
  xlsx: 'Excel',
  csv: 'CSV',
  json: 'JSON',
  xml: 'XML',
  sql: 'SQL',
  epub: 'EPUB',
  jpg: 'JPG',
  jpeg: 'JPG',
  png: 'PNG',
  webp: 'WebP',
  tiff: 'TIFF',
  bmp: 'BMP',
  gif: 'GIF',
  heic: 'HEIC',
  mp4: 'MP4',
  mkv: 'MKV',
  avi: 'AVI',
  mov: 'MOV',
  wmv: 'WMV',
  webm: 'WebM',
  mp3: 'MP3',
  wav: 'WAV',
  aac: 'AAC',
  flac: 'FLAC',
  ogg: 'OGG',
  m4a: 'M4A',
  zip: 'ZIP',
  '7z': '7Z',
  tar: 'TAR',
  gz: 'TAR.GZ',
  rar: 'RAR',
  psd: 'PSD',
  svg: 'SVG',
  ai: 'AI',
  kml: 'KML',
  kmz: 'KMZ',
  gpx: 'GPX',
  obj: 'OBJ',
  stl: 'STL',
  srt: 'SRT',
  vtt: 'VTT',
  ass: 'ASS',
  ttf: 'TTF',
  otf: 'OTF',
  woff: 'WOFF',
  woff2: 'WOFF2',
};

// Generic Hindi title/meta for a pair page without hand-written
// Hindi copy. from/to are the extension codes (pdf, docx, ...).
export function hindiPairTitle(from, to) {
  const fromName = HI_FORMAT_NAME[from] || String(from).toUpperCase();
  const toName = HI_FORMAT_NAME[to] || String(to).toUpperCase();
  return `${fromName} को ${toName} में बदलें — मुफ्त ऑनलाइन | YourTool`;
}

export function hindiPairMeta(from, to) {
  const fromName = HI_FORMAT_NAME[from] || String(from).toUpperCase();
  const toName = HI_FORMAT_NAME[to] || String(to).toUpperCase();
  return `${fromName} ko ${toName} me badle — ${fromName} फाइल को मुफ्त ऑनलाइन ${toName} में बदलें। बिना साइन-अप।`;
}
