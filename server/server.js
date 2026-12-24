import compression from 'compression';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defaultDbPath, openDatabase } from './db.js';
import { publicRouter } from './routes-public.js';
import { convertRouter, CONVERTER_FAMILIES } from './routes-convert.js';
import { createJobQueue } from './queue.js';
import { seoRouter, siteUrl, applyBrand, localiseHtml, applyServerI18n, addHreflang, categorySeo, categoryHeadExtras, categoryPairsHtml, localisedStaticPageSeo, injectAdvertiseFooterLink } from './seo.js';
import { adminOrdersRouter } from './routes-admin-orders.js';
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
//
// Google AdSense (public/js/adsense.js) is the third exception, and
// only for Google's own ad domains — nothing here is loosened for
// arbitrary networks. The loader comes from pagead2.googlesyndication.com;
// the ads themselves run in iframes from googleads.g.doubleclick.net
// and tpc.googlesyndication.com and phone home to those same hosts,
// so frame-src and connect-src list them too. Ad images are already
// covered by the https: in img-src, and AdSense's inline styles by
// the 'unsafe-inline' in style-src. Any other network's snippet
// (pasted as custom ad code in the admin portal) is still blocked
// by this policy unless its domains are added here first — the
// admin help text says so, and the README's AdSense section too.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net; style-src 'self' 'unsafe-inline'; " +
  "connect-src 'self' https://firestore.googleapis.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net; frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; worker-src 'self' blob:; object-src 'none'; " +
  "base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

// State-changing calls to the admin and payment APIs must come from
// our own pages. A browser always sends Origin (or Referer) on a
// fetch/POST, so a page on another site cannot drive these endpoints
// in a signed-in visitor's browser. Requests with neither header
// (curl, tests, non-browser clients) are let through — this is a
// browser-attack check, not authentication.
function sameOriginOnly(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next();
  }
  const origin = req.get('origin') || req.get('referer') || '';
  if (!origin) return next();
  const host = req.get('host') || '';
  let ok = false;
  try {
    ok = new URL(origin).origin === `${req.protocol}://${host}`;
  } catch {
    ok = false;
  }
  if (!ok) return res.status(403).json({ error: 'Forbidden' });
  next();
}

// Builds the app without starting it, so tests can import it and listen
// on an ephemeral port. The database handle is kept on app.locals.db.
export function createApp({ dbPath = defaultDbPath, sessionSecret } = {}) {
  loadEnv();
  const secret = sessionSecret ?? process.env.SESSION_SECRET ?? '';
  // A short or missing session secret in production would make every
  // login cookie forgeable — refuse to start rather than run exposed.
  if (process.env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters in production');
  }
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
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // HTTPS-only once deployed: a year of HSTS, including subdomains.
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // The Razorpay webhook arrives as a signed JSON body — the raw
  // bytes are what the HMAC is checked against, so this path is
  // parsed as a Buffer before express.json() gets a chance to turn
  // it into an object. (The webhook route itself lives in
  // routes-payments.js.)
  app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

  app.use(express.json({ limit: '100kb' }));

  // Serve HTML pages with the brand name filled in. Other files fall
  // through to express.static unchanged.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const page = req.path === '/' ? '/index.html' : req.path;
    if (!page.endsWith('.html')) return next();
    const file = path.resolve(publicDir, `.${page}`);
    if (!file.startsWith(publicDir + path.sep)) return next();
    // The bare converter page (/tools/convert.html with no query)
    // is the same hub as /convert.html, and /convert.html is the
    // canonical — so the bare address redirects there permanently.
    // A ?cat= family view, or a ?from=&to= query form, is a real
    // page and keeps serving.
    if (page === '/tools/convert.html' && !req.query.cat && !req.query.from && !req.query.to) {
      return res.redirect(301, '/convert.html');
    }
    // The hub ignores ?cat= (it lists every family); a ?cat= on
    // /convert.html is a stale address, so it redirects to the hub
    // itself instead of serving identical content under two URLs.
    if (page === '/convert.html' && req.query.cat) {
      return res.redirect(301, '/convert.html');
    }
    // An unknown ?cat= is not a category page: send the visitor to
    // the converter hub instead of serving the generic converter
    // under a bogus address.
    if (page === '/tools/convert.html') {
      const cat = String(req.query.cat || '');
      if (cat && !CONVERTER_FAMILIES.some((family) => family.slug === cat)) {
        return res.redirect('/convert.html');
      }
    }
    fs.readFile(file, 'utf8', (err, html) => {
      if (err) return next();
      // Everything in this callback is wrapped so a failure while
      // rendering a page (a bad cookie, a broken string file) goes
      // to the error handler as a 500 instead of killing the
      // process — an uncaught throw in a callback has no Express
      // handler to catch it.
      try {
        // applyBrand fills {{BRAND_NAME}}, the tagline, and the
        // legal/contact placeholders — escaped, and the contact lines
        // hide themselves when the value is empty. The db handle is
        // passed so the support email, address and Premium prices
        // come from the settings table, the live source of truth.
        let out = applyBrand(html, db);
        // The footer "Advertise" link is injected at serve time
        // (never edited into the HTML files) and only when
        // ads_sales_enabled is on — before applyServerI18n, so
        // the data-i18n="footer.advertise" text fills.
        out = injectAdvertiseFooterLink(out, db);
        // The visitor's language, from the yourtool_lang cookie or the
        // Accept-Language header — sets <html lang> and dir so the
        // first paint already matches; the browser loader then fills
        // in the translated text from the matching i18n JSON file.
        // applyServerI18n fills the data-i18n elements in the raw HTML
        // (titles, H1s, ledes) so a crawler sees the visitor's language
        // without JavaScript; addHreflang points at the ?lang= variants.
        out = localiseHtml(out, req);
        const lang = out.match(/<html lang="([a-z-]+)"/)?.[1] || 'en';
        out = applyServerI18n(out, lang);
        // The plain static pages (/, /privacy.html, /about.html,
        // /contact.html, /terms.html, /refund.html) already render
        // their body in the visitor's language, but their <title>
        // and meta description stayed English. Serve the localised
        // pair from the seo.* keys when one exists for the page.
        const staticSeo = localisedStaticPageSeo(page === '/index.html' ? '/' : page, lang);
        if (staticSeo) {
          if (staticSeo.title) {
            out = out.replace(/<title>[^<]*<\/title>/, `<title>${staticSeo.title}</title>`);
          }
          if (staticSeo.meta) {
            out = out.replace(
              /<meta name="description" content="[^"]*">/,
              `<meta name="description" content="${staticSeo.meta}">`,
            );
          }
        }
        const canonicalMatch = out.match(/<link rel="canonical" href="([^"]+)">/);
        // The converter category page is one file serving ten families;
        // its canonical address carries the family in the query string,
        // and the hreflang links must point at that same address —
        // so the canonical is settled here, before addHreflang runs.
        const cat =
          page === '/tools/convert.html'
            ? CONVERTER_FAMILIES.find((family) => family.slug === String(req.query.cat || ''))
            : null;
        let canonical = canonicalMatch
          ? canonicalMatch[1]
          : `${siteUrl()}${page === '/index.html' ? '/' : page}`;
        if (cat) canonical = `${siteUrl()}/tools/convert.html?cat=${cat.slug}`;
        // /advertise.html is the file address; the pretty /advertise
        // is the one canonical — the .html copy serves the same
        // canonical, it never claims its own (pair-page alias
        // pattern: one page, one canonical).
        if (page === '/advertise.html') canonical = `${siteUrl()}/advertise`;
        out = addHreflang(out, canonical);
        if (cat) {
          // One distinct title/meta/H1 per family (see seo.js
          // categorySeo), so the ten family views are not ten copies
          // of the same generic page. The browser script re-picks
          // the family from ?cat= on load; this is what a crawler
          // sees in the raw HTML.
          const seo = categorySeo(cat.slug);
          out = out.replace(/<title>[^<]*<\/title>/, `<title>${seo.title}</title>`);
          out = out.replace(
            /<meta name="description" content="[^"]*">/,
            `<meta name="description" content="${seo.meta}">`,
          );
          out = out.replace(
            '<h1 id="family-name">File Converter</h1>',
            `<h1 id="family-name">${seo.h1}</h1>`,
          );
          out = out.replace(
            /<p class="lede" id="family-desc">[^<]*<\/p>/,
            `<p class="lede" id="family-desc">${seo.description}</p>`,
          );
          // og:url + WebApplication + BreadcrumbList, so the
          // category page is a full page for a crawler, not just a
          // title swap on the generic converter file.
          const extras = categoryHeadExtras(canonical, cat.slug, lang);
          if (extras) out = out.replace('</head>', `${extras}\n</head>`);
          // The family's pair links, server-rendered into the
          // #pairs-list the browser script fills from the API — a
          // crawler sees the outbound links without JavaScript.
          // The script re-renders the same list on load, so a
          // visitor never sees the links twice.
          const pairsHtml = categoryPairsHtml(cat.slug);
          if (pairsHtml) {
            out = out.replace('<ul id="pairs-ul"></ul>', pairsHtml);
            out = out.replace('<section id="pairs-list" hidden>', '<section id="pairs-list">');
          }
        }
        // Every served page leaves with exactly one canonical. The
        // category page's canonical (with ?cat=) and the bare
        // converter page's both come from here — the static
        // tools/convert.html file carries no canonical of its own,
        // and appending a second one would leave two.
        const canonicalTag = `<link rel="canonical" href="${canonical}">`;
        out = /<link rel="canonical" href="[^"]+">/.test(out)
          ? out.replace(/<link rel="canonical" href="[^"]+">/, canonicalTag)
          : out.replace('</head>', `${canonicalTag}\n</head>`);
        res.setHeader('Vary', 'Accept-Language, Cookie');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.type('html').send(out);
      } catch (renderErr) {
        // If the response already started there is nothing to send
        // instead — just stop, rather than crashing on headers that
        // are already out.
        if (res.headersSent) return;
        return next(renderErr);
      }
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
  app.use(seoRouter(db));

  app.use('/api', publicRouter(db, { jobQueue }));
  app.use('/api', sameOriginOnly, convertRouter(db, { sessionSecret: secret, jobQueue }));
  app.use('/api', sameOriginOnly, authRouter(db, { sessionSecret: secret }));
  app.use('/api', sameOriginOnly, aiRouter(db, { sessionSecret: secret }));
  app.use('/api', sameOriginOnly, paymentsRouter(db, { sessionSecret: secret }));
  app.use('/api/admin', sameOriginOnly, adminRouter(db, { sessionSecret: secret, dbPath, port }));
  app.use('/api/admin', sameOriginOnly, adminOrdersRouter(db, { sessionSecret: secret }));

  // Unknown /api/* paths answer JSON, not Express's default HTML 404
  // page — every client of this API expects JSON.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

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
  const server = app.listen(port, host, () => {
    console.log(`${readBrand().name} listening on http://localhost:${port}`);
  });
  // Shut down cleanly: stop taking new connections, let running
  // conversions finish, close the database — then exit. If a job is
  // still running after 10 seconds, stop waiting and exit anyway.
  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Stopping (${signal}) — letting running jobs finish...`);
    server.close(() => {
      try {
        app.locals.db.close();
      } catch {
        // Already closed — nothing to do.
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
