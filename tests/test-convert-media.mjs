// Audio/video converter checks: every SUPPORTED pair converts a real
// fixture and the output has the right magic bytes. Fixtures are
// generated here with ffmpeg (2 s testsrc video / sine audio) into
// tests/fixtures/ and reused across runs. Skips cleanly when ffmpeg
// is not on PATH.
//
//   node tests/test-convert-media.mjs
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SUPPORTED, compressVideo, convertFile } from '../server/converters/media.js';

const execFileAsync = promisify(execFile);
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

async function hasBinary(name) {
  try {
    await execFileAsync(name, ['-version'], { timeout: 10 * 1000 });
    return true;
  } catch {
    return false;
  }
}

if (!(await hasBinary('ffmpeg')) || !(await hasBinary('ffprobe'))) {
  console.log('SKIP  ffmpeg/ffprobe not on PATH — media tests skipped');
  process.exit(0);
}

// --- Fixtures (2 s, 320x240 testsrc + 440 Hz sine) ---
async function fixture(name, args) {
  const target = path.join(fixturesDir, name);
  try {
    if ((await stat(target)).size > 0) return target;
  } catch {
    // Missing — generate it below.
  }
  await execFileAsync('ffmpeg', ['-y', '-v', 'error', ...args, target], {
    timeout: 60 * 1000,
  });
  return target;
}

const videoArgs = (vCodec, aCodec) => [
  '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
  '-c:v', vCodec, '-pix_fmt', 'yuv420p', '-c:a', aCodec, '-shortest',
];
const audioArgs = (aCodec) => [
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', aCodec,
];

const videoFixtures = {
  mp4: await fixture('conv-video.mp4', videoArgs('libx264', 'aac')),
  mkv: await fixture('conv-video.mkv', videoArgs('libx264', 'aac')),
  avi: await fixture('conv-video.avi', [
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'mpeg4', '-c:a', 'libmp3lame', '-shortest',
  ]),
  mov: await fixture('conv-video.mov', videoArgs('libx264', 'aac')),
  wmv: await fixture('conv-video.wmv', [
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=256x192:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'wmv2', '-b:v', '100k', '-c:a', 'wmav2', '-shortest',
  ]),
  webm: await fixture('conv-video.webm', [
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libvpx-vp9', '-b:v', '200k', '-c:a', 'libopus', '-shortest',
  ]),
};
const audioFixtures = {
  mp3: await fixture('conv-audio.mp3', audioArgs('libmp3lame')),
  wav: await fixture('conv-audio.wav', [
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-ar', '22050', '-ac', '1', '-c:a', 'pcm_s16le',
  ]),
  aac: await fixture('conv-audio.aac', audioArgs('aac')),
  flac: await fixture('conv-audio.flac', audioArgs('flac')),
  ogg: await fixture('conv-audio.ogg', audioArgs('libvorbis')),
  m4a: await fixture('conv-audio.m4a', audioArgs('aac')),
};
for (const [ext, file] of [...Object.entries(videoFixtures), ...Object.entries(audioFixtures)]) {
  const size = (await stat(file)).size;
  check(`fixture: ${ext} under 100 KB`, size > 0 && size < 100 * 1024, true);
}

// --- Magic-byte checks per output format ---
function magicOk(ext, buf) {
  if (!buf.length) return false;
  const head = (n) => buf.subarray(0, n);
  switch (ext) {
    case 'mp4':
    case 'mov':
    case 'm4a':
      return buf.subarray(4, 8).toString() === 'ftyp';
    case 'mkv':
    case 'webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    case 'avi':
      return head(4).toString() === 'RIFF';
    case 'wmv':
      return buf[0] === 0x30 && buf[1] === 0x26 && buf[2] === 0xb2 && buf[3] === 0x75;
    case 'mp3':
      return (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) || head(3).toString() === 'ID3';
    case 'wav':
      return head(4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WAVE';
    case 'aac':
      return buf[0] === 0xff && (buf[1] === 0xf1 || buf[1] === 0xf9);
    case 'flac':
      return head(4).toString() === 'fLaC';
    case 'ogg':
      return head(4).toString() === 'OggS';
    case 'gif':
      return head(4).toString() === 'GIF8';
    default:
      return false;
  }
}

const workdir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-test-media-'));
try {
  // --- Every SUPPORTED pair, with a real fixture ---
  check('supported: lists mp4->webm', SUPPORTED.some((p) => p.from === 'mp4' && p.to === 'webm'), true);
  check('supported: lists mp4->mp3', SUPPORTED.some((p) => p.from === 'mp4' && p.to === 'mp3'), true);
  check('supported: lists mp4->gif', SUPPORTED.some((p) => p.from === 'mp4' && p.to === 'gif'), true);
  check('supported: no identity pairs', SUPPORTED.every((p) => p.from !== p.to), true);
  console.log(`converting ${SUPPORTED.length} supported pairs...`);
  for (const { from, to, mime } of SUPPORTED) {
    const src = videoFixtures[from] ?? audioFixtures[from];
    const input = await readFile(src);
    const out = await convertFile({ buffer: input, fromExt: from, toExt: to, workdir });
    check(`${from}->${to}: non-empty`, out.buffer.length > 0, true);
    check(`${from}->${to}: magic bytes`, magicOk(to, out.buffer), true);
    check(`${from}->${to}: filename`, out.filename, `converted.${to}`);
    check(`${from}->${to}: mime`, out.mime, mime);
  }

  // --- Unsupported pairs throw ---
  for (const [from, to] of [['mp4', 'mp4'], ['mp4', 'exe'], ['txt', 'mp3'], ['zip', 'mp4']]) {
    let threw = null;
    try {
      await convertFile({ buffer: await readFile(videoFixtures.mp4), fromExt: from, toExt: to, workdir });
    } catch (err) {
      threw = err;
    }
    check(`${from}->${to}: rejected`, threw?.message, 'Unsupported conversion');
  }

  // --- 10-minute video cap: a 601 s audio-only mp4 must be refused ---
  const longMp4 = path.join(workdir, 'long.mp4');
  await execFileAsync(
    'ffmpeg',
    ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=601', '-c:a', 'aac', longMp4],
    { timeout: 120 * 1000 },
  );
  let threw = null;
  try {
    await convertFile({ buffer: await readFile(longMp4), fromExt: 'mp4', toExt: 'webm', workdir });
  } catch (err) {
    threw = err;
  }
  check('cap: 601 s video rejected', threw?.message, 'Video is over the 10 minute limit');

  // --- compressVideo ---
  const mp4In = await readFile(videoFixtures.mp4);
  const compressed = await compressVideo({ buffer: mp4In, fromExt: 'mp4', workdir });
  check('compress: mp4 non-empty', compressed.buffer.length > 0, true);
  check('compress: mp4 magic', magicOk('mp4', compressed.buffer), true);
  check('compress: mp4 filename', compressed.filename, 'compressed.mp4');
  const webmIn = await readFile(videoFixtures.webm);
  const compressedWebm = await compressVideo({ buffer: webmIn, fromExt: 'webm', workdir });
  check('compress: webm magic', magicOk('webm', compressedWebm.buffer), true);
  check('compress: webm filename', compressedWebm.filename, 'compressed.webm');
  threw = null;
  try {
    await compressVideo({ buffer: await readFile(audioFixtures.mp3), fromExt: 'mp3', workdir });
  } catch (err) {
    threw = err;
  }
  check('compress: audio rejected', threw?.message, 'Unsupported conversion');

  // --- No temp dirs left behind (converters stage under workdir) ---
  const leftovers = (await readdir(workdir)).filter((name) => name.startsWith('yourtool-media-'));
  check('cleanup: no temp dirs left', leftovers.length, 0);
} finally {
  await rm(workdir, { recursive: true, force: true });
  // Fixtures stay in tests/fixtures/ for the next run; remove the
  // throwaway long clip only if it leaked into the fixtures dir
  // (it lives in workdir, so nothing to do here).
}

console.log(`\nMedia: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
