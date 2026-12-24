// Archive converter checks: create / extract / convert for every
// supported format, with real 7z-made fixtures and magic-byte checks.
// Text fixtures live in tests/fixtures/; archives are built fresh in
// a temp dir each run. Skips cleanly when 7z is not on PATH. The RAR
// checks run only when a `rar` binary exists to build the fixture
// (RAR creation itself is never offered — extract only).
//
//   node tests/test-convert-archives.mjs
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  SUPPORTED,
  convertFile,
  createArchive,
  extractArchive,
} from '../server/converters/archives.js';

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
    await execFileAsync('sh', ['-c', `command -v ${name}`], { timeout: 10 * 1000 });
    return true;
  } catch {
    return false;
  }
}

if (!(await hasBinary('7z'))) {
  console.log('SKIP  7z not on PATH — archive tests skipped');
  process.exit(0);
}
const hasRar = await hasBinary('rar');
if (!hasRar) console.log('NOTE  no `rar` binary — RAR extract checks skipped (fixture cannot be built)');

function magicOk(ext, buf) {
  if (!buf.length) return false;
  switch (ext) {
    case 'zip':
      return buf[0] === 0x50 && buf[1] === 0x4b;
    case '7z':
      return buf[0] === 0x37 && buf[1] === 0x7a && buf[2] === 0xbc && buf[3] === 0xaf;
    case 'tar':
      return buf.subarray(257, 262).toString() === 'ustar';
    case 'tar.gz':
      return buf[0] === 0x1f && buf[1] === 0x8b;
    case 'rar':
      // RAR4: Rar!\x1a\x07\x00 — RAR5: Rar!\x1a\x07\x01\x00
      return (
        buf.subarray(0, 7).toString('latin1') === 'Rar!\x1a\x07\x00' ||
        buf.subarray(0, 8).toString('latin1') === 'Rar!\x1a\x07\x01\x00'
      );
    default:
      return false;
  }
}

const workdir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-test-arch-'));
try {
  // --- Text fixtures (committed-style, reused across runs) ---
  await writeFile(path.join(fixturesDir, 'conv-a.txt'), 'hello world\n');
  await writeFile(path.join(fixturesDir, 'conv-b.txt'), 'second file\n');
  const fileA = { buffer: Buffer.from('hello world\n'), name: 'a.txt' };
  const fileB = { buffer: Buffer.from('second file\n'), name: 'sub/b.txt' };
  const files = [fileA, fileB];

  // --- createArchive: every format, magic bytes + mime + filename ---
  const created = {};
  for (const [format, ext, mime] of [
    ['zip', 'zip', 'application/zip'],
    ['7z', '7z', 'application/x-7z-compressed'],
    ['tar', 'tar', 'application/x-tar'],
    ['gz', 'tar.gz', 'application/gzip'],
  ]) {
    const out = await createArchive({ files, format, workdir });
    created[format] = out.buffer;
    check(`create ${format}: non-empty`, out.buffer.length > 0, true);
    check(`create ${format}: magic bytes`, magicOk(ext, out.buffer), true);
    check(`create ${format}: filename`, out.filename, `archive.${ext}`);
    check(`create ${format}: mime`, out.mime, mime);
  }

  // --- createArchive: path traversal in a name is neutralised ---
  const evil = await createArchive({
    files: [{ buffer: Buffer.from('x'), name: '../../evil.txt' }],
    format: 'zip',
    workdir,
  });
  const evilOut = await extractArchive({ buffer: evil.buffer, fromExt: 'zip', workdir });
  check('create: ../ in name is stripped', evilOut.files.includes('evil.txt'), true);
  check('create: no .. in file list', evilOut.files.some((f) => f.includes('..')), false);

  // --- createArchive: duplicates get distinct names ---
  const dup = await createArchive({
    files: [fileA, { buffer: Buffer.from('other\n'), name: 'a.txt' }],
    format: 'zip',
    workdir,
  });
  const dupOut = await extractArchive({ buffer: dup.buffer, fromExt: 'zip', workdir });
  check('create: duplicate names kept apart', dupOut.files.length, 2);

  // --- createArchive: unsupported formats rejected (no ISO, no RAR) ---
  for (const format of ['iso', 'rar', 'exe']) {
    let threw = null;
    try {
      await createArchive({ files, format, workdir });
    } catch (err) {
      threw = err;
    }
    check(`create ${format}: rejected`, threw?.message, 'Unsupported conversion');
  }

  // --- extractArchive: fixtures built with the 7z CLI directly ---
  const srcDir = path.join(workdir, 'src');
  await mkdir(path.join(srcDir, 'sub'), { recursive: true });
  await writeFile(path.join(srcDir, 'a.txt'), 'hello world\n');
  await writeFile(path.join(srcDir, 'sub', 'b.txt'), 'second file\n');
  const archiveFixtures = {};
  for (const [type, ext] of [['zip', 'zip'], ['7z', '7z'], ['tar', 'tar']]) {
    const target = path.join(workdir, `fix.${ext}`);
    await execFileAsync('7z', ['a', `-t${type}`, '-y', target, 'a.txt', 'sub/b.txt'], {
      cwd: srcDir,
      timeout: 30 * 1000,
    });
    archiveFixtures[ext] = await readFile(target);
  }
  {
    const tarPath = path.join(workdir, 'fix.tar');
    await execFileAsync('7z', ['a', '-ttar', '-y', tarPath, 'a.txt', 'sub/b.txt'], {
      cwd: srcDir,
      timeout: 30 * 1000,
    });
    const gzPath = path.join(workdir, 'fix.tar.gz');
    await execFileAsync('7z', ['a', '-tgzip', '-y', gzPath, 'fix.tar'], {
      cwd: workdir,
      timeout: 30 * 1000,
    });
    archiveFixtures.gz = await readFile(gzPath);
  }
  if (hasRar) {
    const rarPath = path.join(workdir, 'fix.rar');
    await execFileAsync('rar', ['a', '-y', rarPath, 'a.txt', 'sub/b.txt'], {
      cwd: srcDir,
      timeout: 30 * 1000,
    });
    archiveFixtures.rar = await readFile(rarPath);
    check('fixture: rar magic', magicOk('rar', archiveFixtures.rar), true);
  }

  for (const [ext, buf] of Object.entries(archiveFixtures)) {
    const out = await extractArchive({ buffer: buf, fromExt: ext, workdir });
    check(`extract ${ext}: zip out`, magicOk('zip', out.buffer), true);
    check(`extract ${ext}: filename`, out.filename, 'extracted.zip');
    check(`extract ${ext}: lists a.txt`, out.files.includes('a.txt'), true);
    check(`extract ${ext}: lists sub/b.txt`, out.files.includes('sub/b.txt'), true);
    // Round-trip the content through the returned zip with 7z.
    const roundDir = path.join(workdir, `round-${ext}`);
    await mkdir(roundDir, { recursive: true });
    const zipPath = path.join(roundDir, 'out.zip');
    await writeFile(zipPath, out.buffer);
    await execFileAsync('7z', ['x', '-y', zipPath], { cwd: roundDir, timeout: 30 * 1000 });
    check(
      `extract ${ext}: a.txt content survives`,
      (await readFile(path.join(roundDir, 'a.txt'), 'utf8')).trim(),
      'hello world',
    );
    check(
      `extract ${ext}: sub/b.txt content survives`,
      (await readFile(path.join(roundDir, 'sub', 'b.txt'), 'utf8')).trim(),
      'second file',
    );
  }

  // --- convertFile: every SUPPORTED pair ---
  check('supported: rar is extract-only', SUPPORTED.every((p) => p.to !== 'rar'), true);
  check('supported: no iso anywhere', SUPPORTED.every((p) => p.from !== 'iso' && p.to !== 'iso'), true);
  console.log(`converting ${SUPPORTED.length} supported archive pairs...`);
  let skipped = 0;
  for (const { from, to, mime } of SUPPORTED) {
    const src = archiveFixtures[from];
    if (!src) {
      skipped += 1;
      continue; // e.g. rar fixture unavailable without the rar binary
    }
    const out = await convertFile({ buffer: src, fromExt: from, toExt: to, workdir });
    const ext = to === 'gz' ? 'tar.gz' : to;
    check(`${from}->${to}: non-empty`, out.buffer.length > 0, true);
    check(`${from}->${to}: magic bytes`, magicOk(ext, out.buffer), true);
    check(`${from}->${to}: mime`, out.mime, mime);
    // The converted archive must still unpack to the same files.
    const back = await extractArchive({ buffer: out.buffer, fromExt: to, workdir });
    check(`${from}->${to}: round-trips both files`, back.files.length, 2);
  }
  if (skipped) console.log(`NOTE  skipped ${skipped} pairs (no fixture for that source format)`);

  // --- convertFile: unsupported pairs throw ---
  for (const [from, to] of [['zip', 'rar'], ['iso', 'zip'], ['zip', 'iso']]) {
    let threw = null;
    try {
      await convertFile({ buffer: created.zip, fromExt: from, toExt: to, workdir });
    } catch (err) {
      threw = err;
    }
    check(`${from}->${to}: rejected`, threw?.message, 'Unsupported conversion');
  }

  // --- No temp dirs left behind ---
  const leftovers = (await readdir(workdir)).filter((name) => name.startsWith('yourtool-arch-'));
  check('cleanup: no temp dirs left', leftovers.length, 0);
} finally {
  await rm(workdir, { recursive: true, force: true });
}

console.log(`\nArchives: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
