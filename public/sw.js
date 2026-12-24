// YourTool service worker.
//
// What it does: caches the app shell and static assets (CSS, JS,
// vendor libraries, icons, the language files) on first visit, so
// the site loads fast and the browser tools keep working offline
// after that visit. Server-side tools (convert, OCR, PDF to Word)
// need the network — their API calls are never served from cache,
// and when the network is down they get a clean 503 JSON answer
// ("You are offline") instead of a silent failure; the page shows
// the offline banner for it.
//
// Cache version: bump CACHE whenever any shell or static file
// changes — a page, a stylesheet, a script, an icon, a language
// file — so an update replaces the old cache instead of serving
// stale files. The version is the only invalidation this worker
// has: if the cache name does not change, the old files keep
// serving, however small the edit was.
// v6 (Advertise page, 30 Nov 2026): /advertise joins the precache.
// v5 (SEO pass, 29 Nov 2026): static files changed again (pretty
// tool links, localised titles, lazy pdf-lib, ad-slot reservation),
// so the cache name moves with them. v4 (fix round, 29 Nov 2026):
// the pretty tool URLs joined the precache too. v3 only listed the
// /tools/*.html file paths, but visitors open the pretty URLs
// (/merge-pdf, not /tools/merge.html), so an offline reload fell
// back to the home page instead of the tool — the file paths alone
// never match a pretty-URL request.
const CACHE = 'yourtool-v6';
const SHELL = [
  '/',
  '/index.html',
  '/convert.html',
  '/about.html',
  '/account.html',
  '/contact.html',
  '/login.html',
  '/signup.html',
  '/forgot.html',
  '/reset.html',
  '/privacy.html',
  '/terms.html',
  '/refund.html',
  // The canonical /advertise (200). NOT /advertise.html — one
  // precache entry per page, under its canonical address, like the
  // pretty tool URLs below.
  '/advertise',
  '/tools/merge.html',
  '/tools/split.html',
  '/tools/compress.html',
  '/tools/rotate.html',
  '/tools/jpg-to-pdf.html',
  '/tools/pdf-to-jpg.html',
  '/tools/watermark.html',
  '/tools/page-numbers.html',
  '/tools/protect.html',
  '/tools/unlock.html',
  '/tools/extract.html',
  '/tools/reorder.html',
  '/tools/pdf-to-word.html',
  '/tools/ocr.html',
  // NOTE: '/tools/convert.html' is deliberately NOT here. The bare
  // address 301-redirects to /convert.html (same hub, canonical
  // address), and a redirecting entry in this list breaks the whole
  // precache — cache.addAll() fails entirely when one entry fails,
  // which left visitors with an empty cache and no offline pages.
  // /convert.html itself is precached above; the ?cat= category
  // views are cached at runtime when visited, like any page.
  // The pretty URLs visitors actually open (same pages as above —
  // the cache keys on the request URL, so the file path alone never
  // matches a pretty-URL navigation).
  '/merge-pdf',
  '/split-pdf',
  '/compress-pdf',
  '/rotate-pdf',
  '/jpg-to-pdf',
  '/pdf-to-jpg',
  '/watermark-pdf',
  '/page-numbers',
  '/protect-pdf',
  '/unlock-pdf',
  '/extract-pages',
  '/reorder-pages',
  '/pdf-to-word',
  '/ocr',
  '/css/style.css',
  '/js/site.js',
  '/js/i18n.js',
  '/js/common.js',
  '/js/chat.js',
  '/favicon.svg',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/i18n/languages.json',
  '/i18n/en.json',
  // The tool libraries, precached on purpose: pdf-lib and pdf.js are
  // lazy-loaded on the first Run click (not at page load), so without
  // these entries a first run while offline fails — the dynamic
  // import has nothing to fetch from. jszip is the same story for
  // the pdf-to-jpg zip download. Together they are what makes the
  // browser tools genuinely usable offline.
  '/vendor/pdf-lib.esm.js',
  '/vendor/pdf.mjs',
  '/vendor/pdf.worker.mjs',
  '/vendor/jszip.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // One entry at a time, not cache.addAll(): addAll() fails
      // the whole precache when a single entry fails (a redirect,
      // a 404, a slow server) — and a missing shell file must not
      // empty the cache for every page. A failed entry is skipped;
      // the runtime cache below still fills it in on a later visit.
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const OFFLINE_BODY = JSON.stringify({
  error: 'You are offline. Reconnect and try again.',
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/vendor/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/i18n/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/favicon.svg' ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/og.png'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API calls are never cached: a conversion or a usage check must
  // always reach the server. Offline, answer 503 with a plain
  // message instead of letting the fetch fail silently — for GETs
  // and POSTs alike, so a failed upload gets the same clean answer
  // as a failed usage check.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(OFFLINE_BODY, {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    return;
  }

  if (request.method !== 'GET') return;

  // Pages: try the network first (so a new deploy shows at once),
  // fall back to the cache, and for a navigation fall back to the
  // cached home page when nothing else is stored. Only a successful
  // response goes into the cache — storing an error page would keep
  // serving the error after the server recovers.
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(request).then((hit) => hit || caches.match('/index.html')),
        ),
    );
    return;
  }

  // Static assets: serve from cache when present, fetch and store
  // in the background otherwise — again only when the fetch worked.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return res;
          }),
      ),
    );
  }
});
