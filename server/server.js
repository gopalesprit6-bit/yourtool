import compression from 'compression';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultDbPath, openDatabase } from './db.js';
import { publicRouter } from './routes-public.js';
import { convertRouter, CONVERTER_FAMILIES } from './routes-convert.js';
import { createJobQueue } from './queue.js';
import { seoRouter, siteUrl } from './seo.js';
import { adminRouter } from './routes-admin.js';
import { authRouter } from './routes-auth.js';
import { aiRouter } from './routes-ai.js';
import { paymentsRouter } from './routes-payments.js';
import { readBrand } from './brand.js';
import { loadEnv } from './env.js';
import { projectRoot } from './paths.js';

const publicDir = path.join(projectRoot, 'public');

// Content-Security-Policy: everything comes from our own origin.
// 'unsafe-inline' is allowed for scripts and styles because the tool
// pages and admin pages use small inline handlers. blob: is needed for
// workers (the PDF libraries run in a worker) and for the object URLs
// tools create for downloads. object-src 'none' blocks plugins outright.
//
// The custom ad panel (public/js/custom-ad.js) is the one exception:
// it reads its config from firestore.googleapis.com and shows media
// from any https: URL — the media URL comes from the site owner's own
// Firestore document (which nobody but the console can write), never
// from a visitor. The Firebase SDK itself is vendored in public/vendor/,
// so no CDN host is needed here.
//
// Razorpay Checkout (checkout.razorpay.com) is the second exception:
// the account page loads it only when a signed-in user clicks Buy,
// and only once payments are configured. Nothing else loads it.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; " +
  "connect-src 'self' https://firestore.googleapis.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'";

// Builds the app without starting it, so tests can import it and listen
// on an ephemeral port. The database handle is kept on app.locals.db.
export function createApp({ dbPath = defaultDbPath, sessionSecret } = {}) {
  loadEnv();
  const secret = sessionSecret ?? process.env.SESSION_SECRET ?? '';
  const port = Number(process.env.PORT) || 3000;
  const db = openDatabase(dbPath);

  const app = express();
  app.locals.db = db;
  app.disable('x-powered-by');

  // One queue for every heavy job on the server (conversions, OCR,
  // speech). Two at a time is safe on a 4 GB box; the rest wait in
  // line, and when the line is full the request gets a clean "busy"
  // answer instead of piling up until the server runs out of memory.
  // Read here, not at module load, so tests can set the env first.
  const jobQueue = createJobQueue({
    maxConcurrent: Number(process.env.CONVERT_MAX_CONCURRENT) || 2,
    maxQueue: Number(process.env.CONVERT_MAX_QUEUE) || 20,
    jobTimeoutMs: Number(process.env.CONVERT_JOB_TIMEOUT_MS) || 360000,
  });
  app.locals.jobQueue = jobQueue;

  // gzip for text responses (HTML, CSS, JS, JSON). Downloads
  // (PDFs, zips, media) are already compressed or binary, so the
  // filter leaves them alone. threshold 1 KB: tiny responses are not
  // worth compressing.
  app.use(compression({ threshold: 1024 }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', CSP);
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  // Serve HTML pages with the brand name filled in. Other files fall
  // through to express.static unchanged.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const page = req.path === '/' ? '/index.html' : req.path;
    if (!page.endsWith('.html')) return next();
    const file = path.resolve(publicDir, `.${page}`);
    if (!file.startsWith(publicDir + path.sep)) return next();
    fs.readFile(file, 'utf8', (err, html) => {
      if (err) return next();
      const brand = readBrand();
      let out = html
        .replaceAll('{{BRAND_NAME}}', brand.name)
        .replaceAll('{{BRAND_TAGLINE}}', brand.tagline);
      // The converter category page is one file serving ten families;
      // its canonical address carries the family in the query string.
      if (page === '/tools/convert.html') {
        const cat = String(req.query.cat || '');
        if (CONVERTER_FAMILIES.some((family) => family.slug === cat)) {
          out = out.replace(
            '</head>',
            `<link rel="canonical" href="${siteUrl()}/tools/convert.html?cat=${cat}">\n</head>`,
          );
        }
      }
      res.type('html').send(out);
    });
  });
  // Static files: the browser libraries in public/vendor/ change only
  // when a dependency is bumped, so they get a week; everything else
  // (CSS, JS) gets an hour, so a deploy reaches visitors quickly.
  // HTML pages are served by the middleware above, never from here.
  app.use(
    express.static(publicDir, {
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}vendor${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=604800');
        }
      },
    }),
  );

  // Pretty URLs for every tool and converter pair (/pdf-to-word,
  // /word-to-ppt, ...), plus /sitemap.xml and /robots.txt. These are
  // not files on disk, so they fall through the static middleware
  // above and land here. Unknown paths fall through to the 404.
  app.use(seoRouter());

  app.use('/api', publicRouter(db, { jobQueue }));
  app.use('/api', convertRouter(db, { sessionSecret: secret, jobQueue }));
  app.use('/api', authRouter(db, { sessionSecret: secret }));
  app.use('/api', aiRouter(db, { sessionSecret: secret }));
  app.use('/api', paymentsRouter(db, { sessionSecret: secret }));
  app.use('/api/admin', adminRouter(db, { sessionSecret: secret, dbPath, port }));

  // Never leak internals to the client — log the real error here and
  // send a generic message instead.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(status).json({ error: 'Something went wrong' });
  });

  return app;
}

// Only listen when this file is run directly (node server/server.js),
// not when it is imported.
const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  // HOST is for hosts that need a specific bind address. The default
  // (0.0.0.0) listens on every interface, which is what local runs and
  // most PaaS hosts expect. Set HOST=127.0.0.1 to keep the site local-only.
  const host = process.env.HOST || '0.0.0.0';
  const app = createApp();
  // Behind a proxy (Render, Railway, nginx…) the real client IP arrives
  // in X-Forwarded-For. Trusting one proxy hop keeps the rate limiter
  // and the daily limits keyed to real visitors instead of the proxy.
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.listen(port, host, () => {
    console.log(`${readBrand().name} listening on http://localhost:${port}`);
  });
}
