// Subtitle + font conversion checks. Subtitles are pure JS and always
// run. Font checks need python3 + fontTools (+ brotli for woff2) and
// are skipped gracefully when they are missing. Font fixtures are
// minimal TTF/OTF fonts built programmatically with FontBuilder.
//
//   node tests/test-convert-textfonts.mjs
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const failures = [];
const skipped = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}
function skip(name, reason) {
  skipped.push(name);
  console.log(`SKIP  ${name} (${reason})`);
}

const text = await import('../server/converters/text.js');
const fonts = await import('../server/converters/fonts.js');

// --- subtitle fixtures (inline) ---
const SRT = [
  '1',
  '00:00:01,000 --> 00:00:04,500',
  'Hello world',
  '',
  '2',
  '00:00:05,000 --> 00:00:08,000',
  'Second line',
  'still second cue',
  '',
].join('\n');

const VTT = [
  'WEBVTT',
  '',
  '00:00:01.000 --> 00:00:04.500',
  'Hello world',
  '',
  '00:00:05.000 --> 00:00:08.000',
  'Second line',
  'still second cue',
  '',
].join('\n');

const ASS = [
  '[Script Info]',
  'Title: Test',
  'ScriptType: v4.00+',
  '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1',
  '',
  '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:01.00,0:00:04.50,Default,,0,0,0,,{\\i1}Hello world',
  'Dialogue: 0,0:00:05.00,0:00:08.00,Default,,0,0,0,,Second line\\Nstill second cue',
  '',
].join('\n');

async function convertText(buffer, from, to) {
  return text.convertFile({ buffer, fromExt: from, toExt: to });
}

// --- SUPPORTED list sanity ---
check('subs: srt->vtt listed', text.SUPPORTED.some((p) => p.from === 'srt' && p.to === 'vtt'), true);
check('subs: ass->docx listed', text.SUPPORTED.some((p) => p.from === 'ass' && p.to === 'docx'), true);
check('subs: no srt->srt pair', text.SUPPORTED.some((p) => p.from === 'srt' && p.to === 'srt'), false);
check('subs: no txt input', text.SUPPORTED.some((p) => p.from === 'txt'), false);
check('subs: 12 pairs', text.SUPPORTED.length, 12);

// --- SRT conversions ---
const srtToVtt = await convertText(Buffer.from(SRT, 'utf8'), 'srt', 'vtt');
check('srt->vtt: WEBVTT header', srtToVtt.buffer.toString('utf8').startsWith('WEBVTT'), true);
check('srt->vtt: dot separator', srtToVtt.buffer.toString('utf8').includes('00:00:01.000 --> 00:00:04.500'), true);
check('srt->vtt: mime', srtToVtt.mime, 'text/vtt');
const srtToAss = await convertText(Buffer.from(SRT, 'utf8'), 'srt', 'ass');
check('srt->ass: Dialogue lines', srtToAss.buffer.toString('utf8').includes('Dialogue: 0,0:00:01.00,0:00:04.50,Default'), true);
check('srt->ass: [Events] section', srtToAss.buffer.toString('utf8').includes('[Events]'), true);
const srtToTxt = await convertText(Buffer.from(SRT, 'utf8'), 'srt', 'txt');
check('srt->txt: timed lines kept', srtToTxt.buffer.toString('utf8').includes('00:00:01,000 --> 00:00:04,500\nHello world'), true);
const srtToDocx = await convertText(Buffer.from(SRT, 'utf8'), 'srt', 'docx');
check('srt->docx: zip magic (PK)', srtToDocx.buffer.subarray(0, 2).toString('ascii'), 'PK');
check('srt->docx: mime', srtToDocx.mime, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

// --- round-trip: timings and text survive ---
const roundTrip = await convertText(srtToVtt.buffer, 'vtt', 'srt');
check('srt->vtt->srt: text survives', roundTrip.buffer.toString('utf8').includes('Hello world'), true);
check('srt->vtt->srt: timing survives', roundTrip.buffer.toString('utf8').includes('00:00:01,000 --> 00:00:04,500'), true);
check('srt->vtt->srt: multiline survives', roundTrip.buffer.toString('utf8').includes('Second line\nstill second cue'), true);

// --- VTT conversions ---
const vttToSrt = await convertText(Buffer.from(VTT, 'utf8'), 'vtt', 'srt');
check('vtt->srt: comma separator', vttToSrt.buffer.toString('utf8').includes('00:00:01,000 --> 00:00:04,500'), true);
check('vtt->srt: cue numbers', vttToSrt.buffer.toString('utf8').startsWith('1\n'), true);

// --- ASS conversions (styles dropped, tags stripped) ---
const assToSrt = await convertText(Buffer.from(ASS, 'utf8'), 'ass', 'srt');
check('ass->srt: timing survives', assToSrt.buffer.toString('utf8').includes('00:00:01,000 --> 00:00:04,500'), true);
check('ass->srt: override tags stripped', assToSrt.buffer.toString('utf8').includes('{\\i1}'), false);
check('ass->srt: text survives', assToSrt.buffer.toString('utf8').includes('Hello world'), true);
check('ass->srt: \\N becomes newline', assToSrt.buffer.toString('utf8').includes('Second line\nstill second cue'), true);
const assToVtt = await convertText(Buffer.from(ASS, 'utf8'), 'ass', 'vtt');
check('ass->vtt: WEBVTT header', assToVtt.buffer.toString('utf8').startsWith('WEBVTT'), true);
const assToTxt = await convertText(Buffer.from(ASS, 'utf8'), 'ass', 'txt');
check('ass->txt: text survives', assToTxt.buffer.toString('utf8').includes('Hello world'), true);

// --- subtitle errors ---
let threw = null;
try {
  await convertText(Buffer.from(SRT, 'utf8'), 'srt', 'pdf');
} catch (err) {
  threw = err;
}
check('subs errors: srt->pdf rejected', threw?.message, 'Unsupported conversion');
threw = null;
try {
  await convertText(Buffer.from('no subtitles here at all', 'utf8'), 'srt', 'vtt');
} catch (err) {
  threw = err;
}
check('subs errors: garbage file rejected', threw?.message, 'No subtitles found in this file');
threw = null;
try {
  await convertText(Buffer.from('plain text, no timings', 'utf8'), 'txt', 'srt');
} catch (err) {
  threw = err;
}
check('subs errors: txt input rejected', threw?.message, 'Unsupported conversion');

// --- fonts: availability probe ---
let fontToolsOk = false;
let brotliOk = false;
try {
  await execFileAsync('python3', ['-c', 'import fontTools; print("ok")'], { timeout: 10000 });
  fontToolsOk = true;
} catch {
  fontToolsOk = false;
}
try {
  await execFileAsync('python3', ['-c', 'import brotli; print("ok")'], { timeout: 10000 });
  brotliOk = true;
} catch {
  brotliOk = false;
}

if (!fontToolsOk) {
  skip('all font checks', 'python3/fontTools not available');
} else {
  check('fonts: 11 pairs', fonts.SUPPORTED.length, 11);
  check('fonts: no ttf->otf pair', fonts.SUPPORTED.some((p) => p.from === 'ttf' && p.to === 'otf'), false);
  check('fonts: otf->ttf listed', fonts.SUPPORTED.some((p) => p.from === 'otf' && p.to === 'ttf'), true);

  // Build minimal TTF + OTF fixtures with FontBuilder.
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-font-test-'));
  const genScript = path.join(tmpDir, 'gen.py');
  await writeFile(
    genScript,
    [
      'from fontTools.fontBuilder import FontBuilder',
      'from fontTools.pens.ttGlyphPen import TTGlyphPen',
      'from fontTools.pens.t2CharStringPen import T2CharStringPen',
      'import sys',
      'ttf_path, otf_path = sys.argv[1:3]',
      '# minimal TrueType font',
      'fb = FontBuilder(1000, isTTF=True)',
      "fb.setupGlyphOrder(['.notdef', 'A'])",
      'fb.setupCharacterMap({65: "A"})',
      "fb.setupHorizontalMetrics({'.notdef': (500, 0), 'A': (600, 0)})",
      'fb.setupHorizontalHeader(ascent=800, descent=-200)',
      "fb.setupNameTable({'familyName': 'TestTTF', 'styleName': 'Regular'})",
      'fb.setupOS2()',
      'fb.setupPost()',
      'pen = TTGlyphPen(None)',
      'pen.moveTo((50, 0)); pen.lineTo((550, 0)); pen.lineTo((300, 700)); pen.closePath()',
      "glyphs = {'.notdef': TTGlyphPen(None).glyph(), 'A': pen.glyph()}",
      'fb.setupGlyf(glyphs)',
      'fb.setupMaxp()',
      'fb.save(ttf_path)',
      '# minimal CFF (OTF) font',
      'fb = FontBuilder(1000, isTTF=False)',
      "fb.setupGlyphOrder(['.notdef', 'A'])",
      'fb.setupCharacterMap({65: "A"})',
      "fb.setupHorizontalMetrics({'.notdef': (500, 0), 'A': (600, 0)})",
      'fb.setupHorizontalHeader(ascent=800, descent=-200)',
      "fb.setupNameTable({'familyName': 'TestOTF', 'styleName': 'Regular'})",
      'fb.setupOS2()',
      'fb.setupPost()',
      'pen = T2CharStringPen(600, None)',
      'pen.moveTo((50, 0)); pen.lineTo((550, 0)); pen.lineTo((300, 700)); pen.closePath()',
      "charstrings = {'.notdef': T2CharStringPen(500, None).getCharString(), 'A': pen.getCharString()}",
      "fb.setupCFF('TestOTF', {'FullName': 'TestOTF Regular', 'FamilyName': 'TestOTF'}, charstrings, {})",
      'fb.setupMaxp()',
      'fb.save(otf_path)',
      "print('fixtures built')",
    ].join('\n'),
    'utf8',
  );
  const ttfPath = path.join(tmpDir, 'mini.ttf');
  const otfPath = path.join(tmpDir, 'mini.otf');
  await execFileAsync('python3', [genScript, ttfPath, otfPath], { timeout: 30000 });
  const ttf = await readFile(ttfPath);
  const otf = await readFile(otfPath);
  check('font fixtures: ttf non-empty', ttf.length > 100, true);
  check('font fixtures: otf non-empty', otf.length > 100, true);
  check('font fixtures: ttf magic', ttf.subarray(0, 4).equals(Buffer.from([0x00, 0x01, 0x00, 0x00])), true);
  check('font fixtures: otf magic', otf.subarray(0, 4).toString('ascii'), 'OTTO');

  const MAGIC = {
    ttf: Buffer.from([0x00, 0x01, 0x00, 0x00]),
    otf: Buffer.from('OTTO'),
    woff: Buffer.from('wOFF'),
    woff2: Buffer.from('wOF2'),
  };
  async function convertFont(buffer, from, to) {
    return fonts.convertFile({ buffer, fromExt: from, toExt: to });
  }
  async function expectFont(from, buf, to, mime) {
    const out = await convertFont(buf, from, to);
    check(`${from}->${to}: non-empty`, out.buffer.length > 0, true);
    check(`${from}->${to}: magic bytes`, out.buffer.subarray(0, 4).equals(MAGIC[to]), true);
    check(`${from}->${to}: mime`, out.mime, mime);
    check(`${from}->${to}: filename`, out.filename, `converted.${to}`);
    return out;
  }

  // Flavour changes (TrueType outlines).
  const ttfWoff = await expectFont('ttf', ttf, 'woff', 'font/woff');
  await expectFont('woff', ttfWoff.buffer, 'ttf', 'font/ttf');
  await expectFont('woff', ttfWoff.buffer, 'woff2', 'font/woff2');
  if (brotliOk) {
    const ttfWoff2 = await expectFont('ttf', ttf, 'woff2', 'font/woff2');
    await expectFont('woff2', ttfWoff2.buffer, 'ttf', 'font/ttf');
    await expectFont('woff2', ttfWoff2.buffer, 'woff', 'font/woff');
  } else {
    skip('ttf->woff2', 'brotli not installed');
    skip('woff2->ttf', 'brotli not installed');
    skip('woff2->woff', 'brotli not installed');
  }

  // CFF outlines: flavour changes + real CFF -> glyf conversion.
  const otfWoff = await expectFont('otf', otf, 'woff', 'font/woff');
  await expectFont('woff', otfWoff.buffer, 'otf', 'font/otf');
  await expectFont('otf', otf, 'ttf', 'font/ttf');
  if (brotliOk) {
    const otfWoff2 = await expectFont('otf', otf, 'woff2', 'font/woff2');
    await expectFont('woff2', otfWoff2.buffer, 'otf', 'font/otf');
    await expectFont('woff2', otfWoff2.buffer, 'ttf', 'font/ttf');
  } else {
    skip('otf->woff2', 'brotli not installed');
    skip('woff2->otf', 'brotli not installed');
    skip('woff2->ttf (CFF)', 'brotli not installed');
  }

  // Font errors.
  threw = null;
  try {
    await convertFont(ttf, 'ttf', 'otf');
  } catch (err) {
    threw = err;
  }
  check('font errors: ttf->otf rejected', threw?.message, 'Unsupported conversion');
  threw = null;
  try {
    await convertFont(Buffer.from('not a font'), 'ttf', 'woff');
  } catch (err) {
    threw = err;
  }
  check('font errors: garbage font throws', threw instanceof Error, true);
  threw = null;
  try {
    await convertFont(ttf, 'woff', 'pdf');
  } catch (err) {
    threw = err;
  }
  check('font errors: woff->pdf rejected', threw?.message, 'Unsupported conversion');

  await rm(tmpDir, { recursive: true, force: true });
}

console.log(`\nText+Fonts: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}${skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''}`);
if (failures.length > 0) process.exit(1);
