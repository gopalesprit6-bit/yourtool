// Archive engine, backed by the 7z command line.
//
// createArchive() packs files into zip / 7z / tar / tar.gz, and
// extractArchive() unpacks zip / 7z / tar / tar.gz / rar and returns the
// contents re-packed as a zip (plus the file list), so the coordinator
// can serve one file either way. convertFile() is archive-to-archive:
// extract, then re-pack in the target format.
//
// Limits: 100 files / 100 MB total going in, 500 files / 200 MB total
// coming out of an extract (archive-bomb guard). Every 7z run has a
// 60 s timeout; all temp files are deleted in a finally block.
//
// 7z must be on PATH (Windows: `winget install 7zip.7zip`).
// Override the binary with SEVEN_ZIP_BIN if needed.
//
// Deliberately NOT offered: RAR creation (proprietary — no free tool
// creates RAR archives) and ISO creation (no genisoimage/xorriso on
// this VM, and no free built-in ISO CLI on Windows).
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SEVEN_ZIP = process.env.SEVEN_ZIP_BIN || '7z';
const TIMEOUT_MS = 60 * 1000;
export const MAX_INPUT_FILES = 100;
export const MAX_INPUT_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_EXTRACTED_FILES = 500;
export const MAX_EXTRACTED_BYTES = 200 * 1024 * 1024; // 200 MB

const FORMAT = {
  zip: { type: 'zip', ext: 'zip', mime: 'application/zip' },
  '7z': { type: '7z', ext: '7z', mime: 'application/x-7z-compressed' },
  tar: { type: 'tar', ext: 'tar', mime: 'application/x-tar' },
  gz: { type: 'gzip', ext: 'tar.gz', mime: 'application/gzip' },
};
const EXTRACTABLE = new Set(['zip', '7z', 'tar', 'gz', 'rar']);
const EXTRACT_MIME = { rar: 'application/vnd.rar' };

// Archive-to-archive pairs actually verified with real fixtures:
// every extractable format to every creatable format (rar is
// extract-only, never a target).
export const SUPPORTED = [...EXTRACTABLE].flatMap((from) =>
  Object.keys(FORMAT).map((to) => ({ from, to, mime: FORMAT[to].mime })),
);
const SUPPORTED_SET = new Set(SUPPORTED.map((pair) => `${pair.from}>${pair.to}`));

function normaliseExt(ext) {
  return String(ext || '')
    .toLowerCase()
    .replace(/^\./, '');
}

// Strip anything that could escape the staging dir: drive letters,
// backslashes, absolute paths, '.' and '..' segments. Returns a safe
// relative path, or 'file' when nothing is left.
function sanitiseName(name) {
  const parts = String(name || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .map((part) => part.replace(/[<>:"|?*]/g, '_'));
  return parts.length ? parts.join('/') : 'file';
}

async function run7z(args, cwd) {
  try {
    await execFileAsync(SEVEN_ZIP, args, { timeout: TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024, cwd });
  } catch (err) {
    if (err?.killed || err?.code === 'ETIMEDOUT') {
      throw new Error('Archive operation timed out');
    }
    const detail = String(err?.stderr || err?.message || '').split('\n').find((line) => line.trim());
    throw new Error(detail ? `Archive operation failed: ${detail.trim()}` : 'Archive operation failed');
  }
}

// Recursively list files under dir, as forward-slash relative paths,
// enforcing the extraction caps as it goes.
async function listFiles(dir, base = dir, out = [], total = { bytes: 0 }) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await listFiles(full, base, out, total);
    } else if (entry.isFile()) {
      const info = await stat(full);
      total.bytes += info.size;
      if (total.bytes > MAX_EXTRACTED_BYTES) {
        throw new Error('Archive extracts to over the 200 MB limit');
      }
      out.push(path.relative(base, full).split(path.sep).join('/'));
      if (out.length > MAX_EXTRACTED_FILES) {
        throw new Error('Archive contains over 500 files');
      }
    }
  }
  return out;
}

// Reads the archive listing (no extraction) and adds up the unpacked
// sizes. Rejects anything over the same caps listFiles enforces after
// extraction — the listing is the cheap check, listFiles stays as the
// backstop for formats whose listing hides the real size (a .tar.gz
// lists only the .tar inside it).
async function checkArchiveSize(inputPath) {
  let stdout;
  try {
    ({ stdout } = await execFileAsync(SEVEN_ZIP, ['l', '-slt', inputPath], {
      timeout: TIMEOUT_MS,
      maxBuffer: 10 * 1024 * 1024,
    }));
  } catch (err) {
    if (err?.killed || err?.code === 'ETIMEDOUT') {
      throw new Error('Archive operation timed out');
    }
    throw new Error('Could not read this archive file');
  }
  let entries = 0;
  let totalBytes = 0;
  for (const line of String(stdout).split('\n')) {
    if (line.startsWith('Path = ')) entries += 1;
    if (line.startsWith('Size = ')) {
      const size = Number(line.slice('Size = '.length).trim());
      if (Number.isFinite(size)) totalBytes += size;
    }
  }
  if (entries > MAX_EXTRACTED_FILES) throw new Error('Archive contains over 500 files');
  if (totalBytes > MAX_EXTRACTED_BYTES) {
    throw new Error('Archive extracts to over the 200 MB limit');
  }
}

// Removes symlinks from an extracted tree before anything reads or
// re-packs it. A link could point outside the staging dir (for
// example at the project .env), and the re-pack step would follow it.
async function stripSymlinks(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      await rm(full, { force: true });
    } else if (entry.isDirectory()) {
      await stripSymlinks(full);
    }
  }
}

// Unpack an archive buffer into a fresh dir inside `dir`; returns the
// dir and the relative file list. A .tar.gz unpacks in two steps: 7z
// first yields the .tar, which is then unpacked in place.
async function extractToDir(buffer, fromExt, dir) {
  const inputPath = path.join(dir, `input.${fromExt}`);
  const outDir = path.join(dir, 'extracted');
  await mkdir(outDir, { recursive: true });
  await writeFile(inputPath, buffer);
  // Check the size BEFORE unpacking: the old code extracted first and
  // only counted afterwards, so a small archive could expand to
  // gigabytes on disk before anything stopped it.
  await checkArchiveSize(inputPath);
  await run7z(['x', '-y', inputPath, `-o${outDir}`], dir);
  // gzip holds a single file: if that file is a tar, unpack it too.
  // Only for .gz inputs — a zip that legitimately contains a .tar
  // file must keep it as-is.
  if (fromExt === 'gz') {
    for (let pass = 0; pass < 2; pass += 1) {
      const entries = await readdir(outDir);
      const tar = entries.find((name) => name.toLowerCase().endsWith('.tar'));
      if (!tar) break;
      await run7z(['x', '-y', path.join(outDir, tar), `-o${outDir}`], dir);
      await rm(path.join(outDir, tar), { force: true });
    }
  }
  await stripSymlinks(outDir);
  const files = await listFiles(outDir);
  if (!files.length) throw new Error('Archive is empty');
  return { outDir, files };
}

// Pack already-staged files (cwd = staging dir, '.' = its contents)
// into `outPath` in the given format.
async function packStaged({ format, stageDir, outPath, workdir }) {
  if (format === 'gz') {
    // gzip only holds one file, so tar first, then gzip the tar.
    const tarPath = path.join(workdir, 'archive.tar');
    await run7z(['a', '-ttar', '-y', tarPath, '.'], stageDir);
    await run7z(['a', '-tgzip', '-y', outPath, 'archive.tar'], workdir);
    return;
  }
  await run7z(['a', `-t${FORMAT[format].type}`, '-y', outPath, '.'], stageDir);
}

export async function createArchive({ files, format, workdir }) {
  const fmt = FORMAT[normaliseExt(format)];
  if (!fmt) throw new Error('Unsupported conversion');
  if (!Array.isArray(files) || !files.length) {
    throw new Error('No files to archive');
  }
  if (files.length > MAX_INPUT_FILES) {
    throw new Error('Too many files (max 100)');
  }
  let totalBytes = 0;
  for (const file of files) {
    if (!Buffer.isBuffer(file?.buffer) || !file.buffer.length || typeof file?.name !== 'string') {
      throw new Error('Each file needs a name and data');
    }
    totalBytes += file.buffer.length;
  }
  if (totalBytes > MAX_INPUT_BYTES) {
    throw new Error('Files total over the 100 MB limit');
  }

  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-arch-'));
  try {
    const stageDir = path.join(dir, 'stage');
    await mkdir(stageDir, { recursive: true });
    const usedNames = new Set();
    for (const file of files) {
      let name = sanitiseName(file.name);
      // De-duplicate: two uploads called notes.txt must not overwrite.
      if (usedNames.has(name)) {
        let n = 2;
        let candidate = name;
        while (usedNames.has(candidate)) {
          const dot = name.lastIndexOf('.');
          candidate =
            dot > 0
              ? `${name.slice(0, dot)}_${n}${name.slice(dot)}`
              : `${name}_${n}`;
          n += 1;
        }
        name = candidate;
      }
      usedNames.add(name);
      const dest = path.join(stageDir, name);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, file.buffer);
    }
    const outPath = path.join(dir, `archive.${fmt.ext}`);
    await packStaged({ format: normaliseExt(format), stageDir, outPath, workdir: dir });
    const out = await readFile(outPath);
    if (!out.length) throw new Error('Archive creation produced an empty file');
    return { buffer: out, filename: `archive.${fmt.ext}`, mime: fmt.mime };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function extractArchive({ buffer, fromExt, workdir }) {
  const from = normaliseExt(fromExt);
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('No file data');
  }
  if (!EXTRACTABLE.has(from)) {
    throw new Error('Unsupported conversion');
  }
  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-arch-'));
  try {
    const { outDir, files } = await extractToDir(buffer, from, dir);
    const outPath = path.join(dir, 'extracted.zip');
    await run7z(['a', '-tzip', '-y', outPath, '.'], outDir);
    const out = await readFile(outPath);
    if (!out.length) throw new Error('Extraction produced an empty file');
    return { buffer: out, filename: 'extracted.zip', mime: 'application/zip', files };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Archive-to-archive: extract, then re-pack in the target format.
export async function convertFile({ buffer, fromExt, toExt, workdir }) {
  const from = normaliseExt(fromExt);
  const to = normaliseExt(toExt);
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw new Error('No file data');
  }
  if (!SUPPORTED_SET.has(`${from}>${to}`)) {
    throw new Error('Unsupported conversion');
  }
  const dir = await mkdtemp(path.join(workdir || os.tmpdir(), 'yourtool-arch-'));
  try {
    const { outDir, files } = await extractToDir(buffer, from, dir);
    const inputs = [];
    for (const name of files) {
      inputs.push({ buffer: await readFile(path.join(outDir, name)), name });
    }
    return await createArchive({ files: inputs, format: to, workdir: dir });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export { EXTRACT_MIME };
