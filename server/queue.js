// A small queue for the heavy server-side work — conversions, OCR,
// speech to text. The box that runs this site has limited CPU and
// RAM (the planned VPS is 1 vCPU / 4 GB), so only a couple of
// conversions run at once and the rest wait in line. When the line is
// full the request gets a clean "busy" answer instead of piling up
// until the server runs out of memory or stops answering.
//
// The queue is also the backstop for a job that hangs: every job gets
// a hard timeout (longer than the engines' own timeouts — LibreOffice
// kills itself after 2 minutes, ffmpeg after 5 — so this only fires
// for work that hangs in plain JavaScript). On timeout the slot is
// freed and the request gets "Conversion timed out"; the job itself
// keeps running in the background until it finishes or its engine
// kills it, but its result is thrown away.

export class ServerBusyError extends Error {
  constructor() {
    super('Server is busy right now — please try again in a minute');
    this.name = 'ServerBusyError';
    this.status = 503;
  }
}

export function createJobQueue({
  maxConcurrent = 2,
  maxQueue = 20,
  jobTimeoutMs = 360000,
} = {}) {
  const startedAt = Date.now();
  let active = 0;
  const waiting = [];
  let completed = 0;
  let timedOut = 0;
  let rejectedBusy = 0;

  // What the admin dashboard and /api/health show.
  function status() {
    return {
      active,
      queued: waiting.length,
      maxConcurrent,
      maxQueue,
      completed,
      timedOut,
      rejectedBusy,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    };
  }

  // True when no slot is running and the line is full — used to turn
  // a request away before its upload is even read.
  function isFull() {
    return active >= maxConcurrent && waiting.length >= maxQueue;
  }

  function pump() {
    while (active < maxConcurrent && waiting.length > 0) {
      start(waiting.shift());
    }
  }

  function start(job) {
    active += 1;
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      timedOut += 1;
      active -= 1;
      pump();
      console.error(`[queue] job timed out after ${job.timeoutMs} ms — slot freed`);
      job.reject(new Error('Conversion timed out'));
    }, job.timeoutMs);
    // The timer alone must never keep the process alive.
    timer.unref();
    // Promise.resolve() around the call, so a job that returns a
    // plain value (or throws straight away) behaves like an async one.
    Promise.resolve()
      .then(job.run)
      .then((result) => {
        if (done) return; // already timed out — result is discarded
        done = true;
        clearTimeout(timer);
        completed += 1;
        active -= 1;
        pump();
        job.resolve(result);
      })
      .catch((err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        active -= 1;
        pump();
        job.reject(err);
      });
  }

  // Runs fn in a queue slot. Resolves with fn's result, or rejects
  // with ServerBusyError when the line is full, or with
  // 'Conversion timed out' when the job runs past timeoutMs.
  function run(fn, { timeoutMs = jobTimeoutMs } = {}) {
    return new Promise((resolve, reject) => {
      const job = { run: fn, timeoutMs, resolve, reject };
      if (active < maxConcurrent) return start(job);
      if (waiting.length >= maxQueue) {
        rejectedBusy += 1;
        return reject(new ServerBusyError());
      }
      waiting.push(job);
    });
  }

  // Called when a request is turned away before reaching run() (the
  // gate in routes-convert.js answers before the upload is read) —
  // same counter, so the admin dashboard shows one honest number.
  function noteRejectedBusy() {
    rejectedBusy += 1;
  }

  return { run, status, isFull, noteRejectedBusy };
}
