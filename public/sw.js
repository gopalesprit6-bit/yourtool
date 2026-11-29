// PDFKaro service worker.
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
// Cache version: bump CACHE when the shell files change, so an
// update replaces the old cache instead of serving stale files.
// v2 (Phase 7): style.css gained the .seo-content rules, and the
// static-asset cache is cache-first, so the old cache would keep
// serving the pre-Phase-7 stylesheet.
const CACHE = 'pdfkaro-v2';
const SHELL = [
  '/',
  '/index.html',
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
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {
        // A missing shell file must not break the install; the
        // runtime cache below still fills in on later visits.
      })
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
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API calls are never cached: a conversion or a usage check must
  // always reach the server. Offline, answer 503 with a plain
  // message instead of letting the fetch fail silently.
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

  // Pages: try the network first (so a new deploy shows at once),
  // fall back to the cache, and for a navigation fall back to the
  // cached home page when nothing else is stored.
  if (request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return res;
        })
        .catch(() =>
          caches.match(request).then((hit) => hit || caches.match('/index.html')),
        ),
    );
    return;
  }

  // Static assets: serve from cache when present, fetch and store
  // in the background otherwise.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            return res;
          }),
      ),
    );
  }
});
