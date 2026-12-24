// Audio/video conversion engine, backed by ffmpeg.
//
// The coordinator calls convertFile() with an in-memory upload and gets
// an in-memory result back. ffmpeg runs on temp files under `workdir`
// (or the OS temp dir); every temp file is deleted in a finally block,
// so a failed conversion leaves nothing behind.
//
// Limits (enforced here, not just in the route):
//   - video inputs over 10 minutes are rejected (ffprobe first)
//   - audio inputs over 60 minutes are rejected
//   - mp4/webm -> gif is capped at the first 10 seconds, 480 px wide
//   - every ffmpeg run has a 300 s timeout
//
// ffmpeg must be on PATH (Windows: `winget install Gyan.FFmpeg`).
// Override the binary with FFMPEG_BIN / FFPROBE_BIN if needed.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_BIN || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_BIN || 'ffprobe';
const TIMEOUT_MS = 300 * 1000; // 5 minutes per conversion
export const MAX_VIDEO_SECONDS = 600; // 10 minutes
export const MAX_AUDIO_SECONDS = 3600; // 60 minutes
export const MAX_GIF_SECONDS = 10;
export const GIF_WIDTH = 480;

export const VIDEO_EXTS = new Set(['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm']);
export const AUDIO_EXTS = new Set(['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a']);

const MIME = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
  wmv: 'video/x-ms-wmv',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  gif: 'image/gif',
};

// Codec choices, one per output container. These are the defaults the
// sweep verified on real fixtures (ffmpeg 8.1.2): libx264 + AAC for the
// MP4-family containers, MPEG-4 + MP3 for AVI, WMV2 + WMAV2 for WMV,
// VP9 + Opus for WebM.
function videoArgs(toExt) {
  switch (toExt) {
    case 'mp4':
      return ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'];
    case 'mov':
    case 'mkv':
      return ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
    case 'avi':
      return ['-c:v', 'mpeg4', '-c:a', 'libmp3lame'];
    case 'wmv':
      return ['-c:v', 'wmv2', '-c:a', 'wmav2'];
    case 'webm':
      return ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-c:a', 'libopus'];
    default:
      return null;
  }
}

function audioArgs(toExt) {
  switch (toExt) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-q:a', '4'];
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'aac':
      return ['-c:a', 'aac', '-b:a', '128k'];
    case 'flac':
      return ['-c:a', 'flac'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-q:a', '4'];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', '128k'];
    default:
      return null;
  }
}

// Every pair below was verified with a real fixture on this VM
// (2 s testsrc video / sine audio, all 30 video pairs + 30 audio pairs
// + the cross pairs). Identity pairs (mp4 -> mp4) are not listed: use
// compressVideo() for a same-container re-encode.
export const SUPPORTED = [
  ...[...VIDEO_EXTS].flatMap((from) =>
    [...VIDEO_EXTS].filter((to) => to !== from).map((to) => ({ from, to, mime: MIME[to] })),
  ),
  ...[...AUDIO_EXTS].flatMap((from) =>
    [...AUDIO_EXTS].filter((to) => to !== from).map((to) => ({ from, to, mime: MIME[to] })),
  ),
  // Cross: pull the audio track out of a video, or turn a clip into a GIF.
  ...[...VIDEO_EXTS].map((from) => ({ from, to: 'mp3', mime: MIME.mp3 })),
  ...['mp4', 'webm', 'mov', 'mkv'].map((from) => ({ from, to: 'gif', mime: MIME.gif })),
];

const SUPPORTED_SET = new Set(SUPPORTED.map((pair) => `${pair.from}>${pair.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '');
}

async function probeDurationSeconds(filePath) {
  try {
    const { stdout } = await execFileAsync(
      FFPROBE,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', filePath],
      { timeout: 30 * 1000, maxBuffer: 1024 * 1024 },
    );
    const duration = Number(JSON.parse(stdout)?.format?.duration);
    return Number.isFinite(duration) ? duration : null;
  } catch {
    return null; // A probe failure must not block the conversion itself.
  }
}

async function runFfmpeg(args) {
  try {
    await execFileAsync(FFMPEG, args, { timeout: TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 });
  } catch (err) {
    if (err?.killed || err?.code === 'ETIMEDOUT') {
      throw new Error('Conversion timed out');
    }
    // ffmpeg writes its diagnostics to stderr; keep the message short
    // and never include file contents.
    const detail = String(err?.stderr || err?.message || '').split('\n').at(-2)?.trim();
    throw new Error(detail ? `Conversion failed: ${detail}` : 'Conversion failed');
  }
}

export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('No file data');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }

  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-media-'));
  try {
    const inputPath = path.join(dir, `input.${from}`);
    const outputPath = path.join(dir, `output.${to}`);
    await writeFile(inputPath, buffer);

    // Duration cap, checked before any transcoding work.
    const duration = await probeDurationSeconds(inputPath);
    if (duration !== null) {
      if (VIDEO_EXTS.has(from) && duration > MAX_VIDEO_SECONDS) {
        throw new Error('Video is over the 10 minute limit');
      }
      if (AUDIO_EXTS.has(from) && duration > MAX_AUDIO_SECONDS) {
        throw new Error('Audio is over the 60 minute limit');
      }
    }

    let args;
    if (to === 'gif') {
      // Palette two-pass in a single filter graph; -t caps the clip.
      args = [
        '-y',
        '-i',
        inputPath,
        '-vf',
        `fps=10,scale=${GIF_WIDTH}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-t',
        String(MAX_GIF_SECONDS),
        outputPath,
      ];
    } else if (VIDEO_EXTS.has(from) && to === 'mp3') {
      args = ['-y', '-i', inputPath, '-vn', ...audioArgs('mp3'), outputPath];
    } else if (VIDEO_EXTS.has(from) && VIDEO_EXTS.has(to)) {
      args = ['-y', '-i', inputPath, ...videoArgs(to), outputPath];
    } else if (AUDIO_EXTS.has(from) && AUDIO_EXTS.has(to)) {
      args = ['-y', '-i', inputPath, ...audioArgs(to), outputPath];
    } else {
      throw new Error('Unsupported conversion');
    }
    await runFfmpeg(args);
    const out = await readFile(outputPath);
    if (!out.length) throw new Error('Conversion produced an empty file');
    return { buffer: out, filename: `converted.${to}`, mime: MIME[to] };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Re-encode a video smaller: H.264 CRF 28 for the MP4-family
// containers, VP9 CRF 32 for WebM (same container back). Audio is kept
// as AAC / Opus. Same 10-minute cap and 300 s timeout as convertFile().
export async function compressVideo({ buffer, fromExt, workdir }) {
  const from = normaliseExt(fromExt);
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('No file data');
  }
  if (!VIDEO_EXTS.has(from)) {
    throw new Error('Unsupported conversion');
  }
  const to = from === 'webm' ? 'webm' : 'mp4';
  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-media-'));
  try {
    const inputPath = path.join(dir, `input.${from}`);
    const outputPath = path.join(dir, `output.${to}`);
    await writeFile(inputPath, buffer);
    const duration = await probeDurationSeconds(inputPath);
    if (duration !== null && duration > MAX_VIDEO_SECONDS) {
      throw new Error('Video is over the 10 minute limit');
    }
    const args =
      to === 'webm'
        ? ['-y', '-i', inputPath, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-c:a', 'libopus', outputPath]
        : ['-y', '-i', inputPath, '-c:v', 'libx264', '-crf', '28', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', outputPath];
    await runFfmpeg(args);
    const out = await readFile(outputPath);
    if (!out.length) throw new Error('Compression produced an empty file');
    return { buffer: out, filename: `compressed.${to}`, mime: MIME[to] };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
