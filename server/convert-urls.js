// Pretty URLs for the converter: one direct link per conversion,
// like /pdf-to-word or /mp4-to-mp3. This module is the single place
// that turns a (from, to) pair into its URL slug and its display
// names, so the sitemap, the supported-pairs API and the pair links
// on the category pages can never drift apart.
//
// Two extensions can share a word (doc and docx are both "Word",
// xls and xlsx are both "Excel", jpg and jpeg are both "JPG"), so
// two pairs can land on the same slug. When that happens the
// everyday format wins (docx over doc, xlsx over xls, jpg over
// jpeg); the other pair is still reachable at
// /tools/convert.html?cat=<family>&from=<ext>&to=<ext>.

export const EXT_NAME = {
  pdf: 'PDF',
  docx: 'Word',
  doc: 'Word',
  odt: 'ODT',
  rtf: 'RTF',
  txt: 'Text',
  html: 'HTML',
  md: 'Markdown',
  eml: 'Email',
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

// The word each extension uses inside a URL slug.
const EXT_SLUG = {
  pdf: 'pdf',
  docx: 'word',
  doc: 'word',
  odt: 'odt',
  rtf: 'rtf',
  txt: 'txt',
  html: 'html',
  md: 'markdown',
  eml: 'eml',
  pptx: 'ppt',
  xls: 'excel',
  xlsx: 'excel',
  csv: 'csv',
  json: 'json',
  xml: 'xml',
  sql: 'sql',
  epub: 'epub',
  jpg: 'jpg',
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  tiff: 'tiff',
  bmp: 'bmp',
  gif: 'gif',
  heic: 'heic',
  mp4: 'mp4',
  mkv: 'mkv',
  avi: 'avi',
  mov: 'mov',
  wmv: 'wmv',
  webm: 'webm',
  mp3: 'mp3',
  wav: 'wav',
  aac: 'aac',
  flac: 'flac',
  ogg: 'ogg',
  m4a: 'm4a',
  zip: 'zip',
  '7z': '7z',
  tar: 'tar',
  gz: 'gz',
  rar: 'rar',
  psd: 'psd',
  svg: 'svg',
  ai: 'ai',
  kml: 'kml',
  kmz: 'kmz',
  gpx: 'gpx',
  obj: 'obj',
  stl: 'stl',
  srt: 'srt',
  vtt: 'vtt',
  ass: 'ass',
  ttf: 'ttf',
  otf: 'otf',
  woff: 'woff',
  woff2: 'woff2',
};

// Which extension wins when two share a slug (lower wins).
const EXT_RANK = { docx: 0, doc: 1, xlsx: 0, xls: 1, jpg: 0, jpeg: 1 };

export function extSlug(ext) {
  return EXT_SLUG[ext] || ext;
}

export function pairSlug(from, to) {
  return `${extSlug(from)}-to-${extSlug(to)}`;
}

export function deepUrlFor(from, to) {
  return `/${pairSlug(from, to)}`;
}

export function pairRank(from, to) {
  return (EXT_RANK[from] ?? 0) + (EXT_RANK[to] ?? 0);
}

// "PDF to Word" — the human name of a conversion.
export function pairLabel(from, to) {
  return `${EXT_NAME[from] || from.toUpperCase()} to ${EXT_NAME[to] || to.toUpperCase()}`;
}
