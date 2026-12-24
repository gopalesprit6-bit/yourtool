// Font conversions for YourTool Phase 4, via fontTools (python3).
//
// How each pair works:
//   - ttf/woff/woff2 <-> woff/woff2: a flavour change only (fontTools
//     ttLib `flavor`), so the outlines are untouched. woff2 needs the
//     `brotli` Python package; without it fontTools raises and the
//     conversion fails with a clear message.
//   - otf -> ttf: real CFF -> glyf conversion. Each CFF charstring is
//     redrawn through fontTools' Cu2QuPen (cubic -> quadratic) into a
//     TTGlyphPen, the CFF table is dropped and the sfnt version is set
//     to TrueType. Verified on a minimal CFF font built with
//     FontBuilder; real-world OTFs with exotic hinting, subroutines or
//     composite glyphs may convert imperfectly — that is a limit of the
//     outline conversion, not of a particular file.
//   - otf -> woff/woff2 and woff/woff2 (CFF) -> otf: flavour change,
//     CFF outlines preserved.
//   - woff/woff2 (CFF) -> ttf: same CFF -> glyf conversion as otf->ttf.
//   - ttf -> otf is NOT supported: it needs a glyf -> CFF rebuild,
//     which fontTools does not do on a flavour change, and it is not
//     implemented here.
//
// The Python call runs with a 30s timeout and all temp files are
// removed in a finally block. The PC needs Python + fontTools (+ brotli
// for woff2) pip-installed; the coordinator handles that setup.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Windows ships Python as `python`, not `python3` (and the `python3`
// name there can be a Microsoft Store stub), so pick by platform.
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';

const MIME = {
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

const CONVERT_SCRIPT = `
import sys
from fontTools.ttLib import TTFont, newTable
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

src, dst, to_ext = sys.argv[1:4]
FLAVOR = {'ttf': None, 'otf': None, 'woff': 'woff', 'woff2': 'woff2'}

def cff_to_glyf(font):
    # A TrueType-flavoured file wearing an .otf name has no CFF table;
    # just fix the version stamp and keep the glyf outlines as-is.
    if 'CFF ' not in font:
        font.sfntVersion = '\\x00\\x01\\x00\\x00'
        return
    glyph_order = font.getGlyphOrder()
    glyf = newTable('glyf')
    glyf.glyphs = {}
    charstrings = font['CFF '].cff.topDictIndex[0].CharStrings
    for name in glyph_order:
        pen = TTGlyphPen(glyph_order)
        charstrings[name].draw(Cu2QuPen(pen, 1.0))
        glyf.glyphs[name] = pen.glyph()
    glyf.glyphOrder = glyph_order
    font['glyf'] = glyf
    del font['CFF ']
    font.sfntVersion = '\\x00\\x01\\x00\\x00'
    font['maxp'].version = 0x00010000
    font['maxp'].numGlyphs = len(glyph_order)
    font['loca'] = newTable('loca')

font = TTFont(src)
if to_ext == 'ttf' and font.sfntVersion == 'OTTO':
    cff_to_glyf(font)
elif to_ext == 'otf' and font.sfntVersion != 'OTTO':
    raise SystemExit('ERROR: this font has TrueType outlines and cannot be saved as OTF')
font.flavor = FLAVOR[to_ext]
font.save(dst)
`;

const MAGIC = {
  ttf: Buffer.from([0x00, 0x01, 0x00, 0x00]),
  otf: Buffer.from('OTTO', 'ascii'),
  woff: Buffer.from('wOFF', 'ascii'),
  woff2: Buffer.from('wOF2', 'ascii'),
};

export const SUPPORTED = [
  { from: 'ttf', to: 'woff', mime: MIME.woff },
  { from: 'ttf', to: 'woff2', mime: MIME.woff2 },
  { from: 'otf', to: 'ttf', mime: MIME.ttf },
  { from: 'otf', to: 'woff', mime: MIME.woff },
  { from: 'otf', to: 'woff2', mime: MIME.woff2 },
  { from: 'woff', to: 'ttf', mime: MIME.ttf },
  { from: 'woff', to: 'otf', mime: MIME.otf },
  { from: 'woff', to: 'woff2', mime: MIME.woff2 },
  { from: 'woff2', to: 'ttf', mime: MIME.ttf },
  { from: 'woff2', to: 'otf', mime: MIME.otf },
  { from: 'woff2', to: 'woff', mime: MIME.woff },
];

const SUPPORTED_SET = new Set(SUPPORTED.map((p) => `${p.from}>${p.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '')
    .trim();
}

export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('No file data supplied');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }
  const tmpDir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-font-'));
  const scriptPath = path.join(tmpDir, 'convert.py');
  const inPath = path.join(tmpDir, `input.${from}`);
  const outPath = path.join(tmpDir, `output.${to}`);
  try {
    await writeFile(scriptPath, CONVERT_SCRIPT, 'utf8');
    await writeFile(inPath, buffer);
    try {
      await execFileAsync(PYTHON, [scriptPath, inPath, outPath, to], {
        timeout: 30000,
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new Error('Font conversion needs Python 3, which is not installed');
      }
      const detail = String(err.stderr || err.stdout || err.message || '').trim();
      if (/brotli/i.test(detail)) {
        throw new Error('WOFF2 output needs the Python brotli package, which is not installed');
      }
      if (/cannot be saved as OTF/i.test(detail)) {
        throw new Error('This font has TrueType outlines and cannot be converted to OTF');
      }
      throw new Error(`Could not convert this font file: ${detail.slice(0, 200)}`);
    }
    const out = await readFile(outPath);
    if (!out.length) throw new Error('Conversion produced no output');
    if (!out.subarray(0, 4).equals(MAGIC[to])) {
      throw new Error('Conversion produced an invalid font file');
    }
    return { buffer: out, filename: `converted.${to}`, mime: MIME[to] };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}
