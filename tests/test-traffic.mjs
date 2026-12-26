// Heavy-traffic checks: the conversion queue, the shared rate limit,
// gzip + cache headers, /api/health, and a load test that fires 20
// concurrent conversions at a real server. Starts the real app on
// ephemeral ports with temporary databases — never the real .env or
// the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-traffic.mjs
//
// The load test converts real text files with LibreOffice, so it
// needs soffice on PATH (skipped gracefully without it, like the
// other converter suites).
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createJobQueue, ServerBusyError } from '../server/queue.js';
import { createApp } from '../server/server.js';

const execFileAsync = promisify(execFile);
const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startApp(dbPath, secret) {
  const app = createApp({ dbPath, sessionSecret: secret });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { app, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopApp({ app, server }) {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
}

function postConvert(base, text, filename, to) {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/plain' }), filename);
  form.append('to', to);
  return fetch(`${base}/api/convert`, { method: 'POST', body: form });
}

// --- Queue unit checks (no server) ---

{
  // Two at a time: three slow jobs, the third waits for a slot.
  const queue = createJobQueue({ maxConcurrent: 2, maxQueue: 2, jobTimeoutMs: 5000 });
  let running = 0;
  let maxSeen = 0;
  const slowJob = async () => {
    running += 1;
    maxSeen = Math.max(maxSeen, running);
    await sleep(100);
    running -= 1;
    return 'done';
  };
  const results = await Promise.all([
    queue.run(slowJob),
    queue.run(slowJob),
    queue.run(slowJob),
  ]);
  check('queue: all three jobs complete', results.join(','), 'done,done,done');
  check('queue: never more than 2 running', maxSeen, 2);
  check('queue: status counts the completions', queue.status().completed, 3);
}

{
  // Full line: 1 running + 1 waiting, the third is turned away.
  const queue = createJobQueue({ maxConcurrent: 1, maxQueue: 1, jobTimeoutMs: 5000 });
  const blocking = queue.run(() => sleep(200));
  const queued = queue.run(() => 'second');
  let busyError = null;
  try {
    await queue.run(() => 'third');
  } catch (err) {
    busyError = err;
  }
  check('queue: full line rejects with ServerBusyError', busyError instanceof ServerBusyError, true);
  check('queue: busy error is a 503', busyError?.status, 503);
  check('queue: busy error message', busyError?.message, 'Server is busy right now — please try again in a minute');
  check('queue: rejectedBusy counts it', queue.status().rejectedBusy, 1);
  check('queue: isFull while the line is full', queue.isFull(), true);
  await Promise.all([blocking, queued]);
  check('queue: a slot frees up afterwards', queue.isFull(), false);
}

{
  // Timeout: a job that never finishes is answered, and its slot frees.
  const queue = createJobQueue({ maxConcurrent: 1, maxQueue: 1, jobTimeoutMs: 150 });
  let timedOut = null;
  try {
    await queue.run(() => sleep(5000));
  } catch (err) {
    timedOut = err;
  }
  check('queue: timeout rejects with the timeout message', timedOut?.message, 'Conversion timed out');
  check('queue: timedOut counts it', queue.status().timedOut, 1);
  const after = await queue.run(async () => 'after-timeout');
  check('queue: slot is free after a timeout', after, 'after-timeout');
}

// --- HTTP checks ---

const tmp = await mkdtemp(path.join(os.tmpdir(), 'yourtool-traffic-test-'));
try {
  const secret = 'test-secret-not-a-real-one';

  // Health + compression + cache headers, on a plain app.
  const plain = await startApp(path.join(tmp, 'yourtool-health.db'), secret);
  const health = await fetch(`${plain.base}/api/health`);
  check('health: 200', health.status, 200);
  const healthBody = await health.json();
  check('health: ok is true', healthBody.ok, true);
  check('health: queue reports maxConcurrent 2', healthBody.queue.maxConcurrent, 2);
  check('health: queue reports maxQueue 20', healthBody.queue.maxQueue, 20);
  check('health: queue starts idle', healthBody.queue.active, 0);
  check('health: uptimeSeconds is a number', typeof healthBody.uptimeSeconds, 'number');

  const gzipped = await fetch(`${plain.base}/js/common.js`, {
    headers: { 'Accept-Encoding': 'gzip' },
  });
  check('gzip: js is served gzipped', gzipped.headers.get('content-encoding'), 'gzip');
  await gzipped.arrayBuffer();

  const css = await fetch(`${plain.base}/css/style.css`);
  check('cache: css has a 1h cache header', css.headers.get('cache-control'), 'public, max-age=3600');
  await css.arrayBuffer();

  const vendor = await fetch(`${plain.base}/vendor/jszip.min.js`);
  check('cache: vendor js has a 7d cache header', vendor.headers.get('cache-control'), 'public, max-age=604800');
  await vendor.arrayBuffer();
  await stopApp(plain);

  // Shared rate limit: one bucket across endpoints. Two requests to
  // PDF to Word use the whole bucket of 2, so a conversion to a
  // different endpoint is refused too.
  process.env.CONVERT_RATE_LIMIT_PER_HOUR = '2';
  const limitedDbPath = path.join(tmp, 'yourtool-traffic-rate.db');
  const limited = await startApp(limitedDbPath, secret);
  limited.app.locals.db
    .prepare("UPDATE settings SET value = '100' WHERE key = 'anon_daily_limit'")
    .run();
  const { PDFDocument, StandardFonts, rgb } = await import('@cantoo/pdf-lib');
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.drawText('Hello', {
    x: 72,
    y: 720,
    size: 12,
    font: await doc.embedFont(StandardFonts.Helvetica),
    color: rgb(0, 0, 0),
  });
  const pdfBlob = new Blob([await doc.save()], { type: 'application/pdf' });
  const pdfForm = () => {
    const form = new FormData();
    form.append('file', pdfBlob, 'hello.pdf');
    return form;
  };
  const first = await fetch(`${limited.base}/api/convert/pdf-to-word`, {
    method: 'POST',
    body: pdfForm(),
  });
  check('shared limit: pdf-to-word 1st -> 200', first.status, 200);
  await first.arrayBuffer();
  const second = await fetch(`${limited.base}/api/convert/pdf-to-word`, {
    method: 'POST',
    body: pdfForm(),
  });
  check('shared limit: pdf-to-word 2nd -> 200', second.status, 200);
  await second.arrayBuffer();
  const third = await postConvert(limited.base, 'hello', 'hello.txt', 'pdf');
  check('shared limit: convert after 2 pdf-to-word -> 429', third.status, 429);
  await third.arrayBuffer();
  await stopApp(limited);
  delete process.env.CONVERT_RATE_LIMIT_PER_HOUR;

  // Busy behaviour: 1 slot, 1 waiting — 4 at once means 2 convert
  // and 2 get the clean "busy" answer, and the server stays up.
  process.env.CONVERT_MAX_CONCURRENT = '1';
  process.env.CONVERT_MAX_QUEUE = '1';
  process.env.CONVERT_RATE_LIMIT_PER_HOUR = '1000';
  const busyApp = await startApp(path.join(tmp, 'yourtool-traffic-busy.db'), secret);
  const busyResults = await Promise.allSettled([
    postConvert(busyApp.base, 'one', 'one.txt', 'pdf'),
    postConvert(busyApp.base, 'two', 'two.txt', 'pdf'),
    postConvert(busyApp.base, 'three', 'three.txt', 'pdf'),
    postConvert(busyApp.base, 'four', 'four.txt', 'pdf'),
  ]);
  const statuses = busyResults.map((result) =>
    result.status === 'fulfilled' ? result.value.status : 'rejected',
  );
  const okCount = statuses.filter((status) => status === 200).length;
  const busyCount = statuses.filter((status) => status === 503).length;
  check('busy: 2 of 4 convert', okCount, 2);
  check('busy: 2 of 4 get 503', busyCount, 2);
  // Read each body once: the 503s as JSON, the 200s as bytes.
  const busyBodies = [];
  for (const result of busyResults) {
    if (result.status !== 'fulfilled') continue;
    if (result.value.status === 503) busyBodies.push(await result.value.json());
    else await result.value.arrayBuffer();
  }
  check(
    'busy: 503 says the server is busy',
    busyBodies.length === 2 && busyBodies.every((body) => /busy/i.test(body.error || '')),
    true,
  );
  const afterHealth = await fetch(`${busyApp.base}/api/health`);
  check('busy: server still answers afterwards', afterHealth.status, 200);
  const afterBody = await afterHealth.json();
  check('busy: health counts the completions', afterBody.queue.completed >= 2, true);
  check('busy: health counts the rejections', afterBody.queue.rejectedBusy >= 2, true);
  await stopApp(busyApp);
  delete process.env.CONVERT_MAX_CONCURRENT;
  delete process.env.CONVERT_MAX_QUEUE;
  delete process.env.CONVERT_RATE_LIMIT_PER_HOUR;

  // --- Load test: 20 concurrent real conversions ---
  // txt -> pdf runs through LibreOffice, the heaviest path. With 2
  // slots and a line of 20, all 20 must finish and the server must
  // stay up — none may hang or come back 500.
  let hasSoffice = true;
  try {
    await execFileAsync('soffice', ['--version']);
  } catch {
    hasSoffice = false;
  }
  if (!hasSoffice) {
    console.log('SKIP  load test: soffice is not on PATH here');
  } else {
    process.env.CONVERT_RATE_LIMIT_PER_HOUR = '1000';
    const loadApp = await startApp(path.join(tmp, 'yourtool-traffic-load.db'), secret);
    loadApp.app.locals.db
      .prepare("UPDATE settings SET value = '100' WHERE key = 'anon_daily_limit'")
      .run();
    const started = Date.now();
    const loadResults = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        postConvert(loadApp.base, `Load test file number ${i + 1}.`, `load-${i + 1}.txt`, 'pdf'),
      ),
    );
    const elapsedMs = Date.now() - started;
    const loadStatuses = loadResults.map((result) =>
      result.status === 'fulfilled' ? result.value.status : 'rejected',
    );
    const loadOk = loadStatuses.filter((status) => status === 200).length;
    const loadBad = loadStatuses.filter((status) => status !== 200).length;
    check('load: all 20 concurrent conversions -> 200', loadOk, 20);
    check('load: none failed or hung', loadBad, 0);
    for (const result of loadResults) {
      if (result.status === 'fulfilled') await result.value.arrayBuffer();
    }
    const loadHealth = await (await fetch(`${loadApp.base}/api/health`)).json();
    check('load: health counts all 20 completions', loadHealth.queue.completed >= 20, true);
    console.log(
      `load: 20 concurrent txt->pdf conversions finished in ${(elapsedMs / 1000).toFixed(1)}s ` +
        `(2 at a time, ${(20 / (elapsedMs / 1000)).toFixed(1)} conversions/second)`,
    );
    await stopApp(loadApp);
    delete process.env.CONVERT_RATE_LIMIT_PER_HOUR;
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll traffic checks passed.');
