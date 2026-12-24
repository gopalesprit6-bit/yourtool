// Speech-to-text, backed by faster-whisper (Whisper "tiny" model).
//
// How it works: ffmpeg decodes the upload to 16 kHz mono WAV, then a
// small Python helper reads the samples with the stdlib `wave` module
// and hands the float array straight to faster-whisper. The array path
// matters: faster-whisper's own file decoder goes through PyAV, and
// the PyAV version pip installs today (19.x) no longer accepts the
// `metadata_errors` argument faster-whisper 1.2.1 passes, so passing a
// file path crashes before any transcription happens. Decoding with
// ffmpeg first avoids PyAV entirely.
//
// Verified on this VM: faster-whisper 1.2.1 + tiny model (~75 MB,
// downloaded once to the Hugging Face cache), 10 s tone fixture
// transcribed in under a second on CPU, returning empty text —
// expected for a pure tone, which contains no speech. Word accuracy
// on real speech is NOT verified here (no speech sample was
// available); treat the first real-speech result as a smoke test.
//
// PC requirements (the coordinator's install step): Python 3.10+,
// `pip install faster-whisper`, ffmpeg on PATH, ~100 MB download on
// first run (tiny model) plus a few minutes of CPU time per minute of
// audio on a slow machine. No paid API is used anywhere.
//
// Limits: inputs over 10 minutes are rejected (ffprobe first);
// the Python run has a 600 s timeout so a first-run model download
// can finish. Temp files are deleted in a finally block.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const FFMPEG = process.env.FFMPEG_BIN || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_BIN || 'ffprobe';
const PYTHON =
  process.env.SPEECH_PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
const MODEL = process.env.SPEECH_MODEL || 'tiny';
const TIMEOUT_MS = 600 * 1000; // 10 minutes (covers first-run download)
export const MAX_SECONDS = 600; // 10 minutes of audio

export const INPUT_EXTS = new Set([
  'mp3',
  'wav',
  'aac',
  'flac',
  'ogg',
  'm4a',
  'mp4',
  'mov',
  'mkv',
  'webm',
  'avi',
  'wmv',
]);

// Same shape as the other converters: audio/video in, plain text out.
export const SUPPORTED = [...INPUT_EXTS].map((from) => ({
  from,
  to: 'txt',
  mime: 'text/plain',
}));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '');
}

// The helper is written to the temp dir per call, so the module never
// depends on a file sitting next to it on disk.
const HELPER = `
import json, sys, wave
import numpy as np
from faster_whisper import WhisperModel

wav_path, model_name = sys.argv[1], sys.argv[2]
with wave.open(wav_path, "rb") as w:
    raw = w.readframes(w.getnframes())
audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
model = WhisperModel(model_name, device="cpu", compute_type="int8")
segments, info = model.transcribe(audio, beam_size=1)
text = " ".join(s.text.strip() for s in segments if s.text.strip())
print(json.dumps({"text": text, "language": info.language}))
`;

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
    return null;
  }
}

// Is faster-whisper importable under this Python? Debian's python3
// ships with the user site dir disabled, so a `pip install --user`
// install needs PYTHONPATH pointed at it — retry that way before
// giving up.
async function pythonEnvWithWhisper() {
  const baseEnv = { ...process.env };
  try {
    await execFileAsync(PYTHON, ['-c', 'import faster_whisper'], {
      timeout: 30 * 1000,
      env: baseEnv,
    });
    return baseEnv;
  } catch {
    // Fall through to the PYTHONPATH retry.
  }
  try {
    // `python3 -m site --user-site` prints the path but can exit
    // non-zero when PYTHONNOUSERSITE is set, so read stdout even
    // from the thrown error.
    let userSite = '';
    try {
      const { stdout } = await execFileAsync(PYTHON, ['-m', 'site', '--user-site'], {
        timeout: 30 * 1000,
        env: baseEnv,
      });
      userSite = stdout.trim();
    } catch (err) {
      userSite = String(err?.stdout || '').trim();
    }
    if (!userSite) return null;
    const env = {
      ...baseEnv,
      PYTHONPATH: [userSite, baseEnv.PYTHONPATH].filter(Boolean).join(path.delimiter),
    };
    await execFileAsync(PYTHON, ['-c', 'import faster_whisper'], {
      timeout: 30 * 1000,
      env,
    });
    return env;
  } catch {
    return null;
  }
}

export async function transcribe({ buffer, fromExt, workdir }) {
  const from = normaliseExt(fromExt);
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('No file data');
  }
  if (!INPUT_EXTS.has(from)) {
    throw new Error('Unsupported conversion');
  }
  const env = await pythonEnvWithWhisper();
  if (!env) {
    throw new Error(
      'Speech-to-text is not set up on this server (needs Python 3 and pip install faster-whisper)',
    );
  }

  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-speech-'));
  try {
    const inputPath = path.join(dir, `input.${from}`);
    const wavPath = path.join(dir, 'audio.wav');
    const helperPath = path.join(dir, 'transcribe.py');
    await writeFile(inputPath, buffer);

    const duration = await probeDurationSeconds(inputPath);
    if (duration !== null && duration > MAX_SECONDS) {
      throw new Error('Audio is over the 10 minute limit');
    }

    try {
      await execFileAsync(
        FFMPEG,
        ['-y', '-v', 'error', '-i', inputPath, '-ar', '16000', '-ac', '1', '-f', 'wav', wavPath],
        { timeout: 120 * 1000, maxBuffer: 10 * 1024 * 1024 },
      );
    } catch {
      throw new Error('Could not read this audio file');
    }
    await writeFile(helperPath, HELPER);

    let stdout;
    try {
      ({ stdout } = await execFileAsync(PYTHON, [helperPath, wavPath, MODEL], {
        timeout: TIMEOUT_MS,
        maxBuffer: 10 * 1024 * 1024,
        env,
      }));
    } catch (err) {
      if (err?.killed || err?.code === 'ETIMEDOUT') {
        throw new Error('Transcription timed out');
      }
      throw new Error('Transcription failed');
    }
    let result;
    try {
      result = JSON.parse(stdout.trim().split('\n').at(-1));
    } catch {
      throw new Error('Transcription failed');
    }
    return { text: String(result?.text ?? ''), language: result?.language ?? null };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
