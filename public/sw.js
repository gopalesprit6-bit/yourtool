// YourTool service worker.
//
// What it does:
//   - Precaches the app shell (home, Tools Hub, offline page, styles,
//     scripts, icons, English strings) so the site opens offline.
//   - Pages a visitor opens are cached as they go (runtime cache), so
//     a tool used once keeps working without a connection. There are
//     over a hundred tool pages; precaching all of them up front would
//     waste the visitor's data, so they are cached on first use.
//   - Page navigations are network-first, so visitors always get the
//     newest page when they are online; the cache (or the offline
//     page) is only a fallback.
//   - Static assets are stale-while-revalidate: instant from cache,
//     refreshed in the background.
//
// Updating: bump VERSION whenever the shell changes. The new worker
// waits instead of taking over mid-task; site.js shows an "Update
// available" button, and only when the visitor taps it does this
// worker skip waiting and the page reload. Old caches are deleted on
// activation.

const VERSION = 'v14';
const SHELL_CACHE = `yourtool-shell-${VERSION}`;
const RUNTIME_CACHE = `yourtool-runtime-${VERSION}`;
const OFFLINE_URL = './offline.html';

const CORE = [
  './',
  './index.html',
  './tools-hub.html',
  './offline.html',
  './about.html',
  './advertise.html',
  './privacy.html',
  './manifest.json',
  './favicon.svg',
  './logo.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './css/style.css',
  './css/tools-hub.css',
  './js/site.js',
  './js/site-config.js',
  './js/analytics.js',
  './js/campaigns.js',
  './js/i18n.js',
  './js/common.js',
  './js/tools-hub.js',
  './js/custom-ad.js',
  './i18n/languages.json',
  './i18n/en.json',
  // Priority tool pages precached so the installed app is genuinely
  // useful offline on first launch (store minimum-functionality):
  // the most-used PDF, image, conversion and calculator tools.
  // Their scripts are included; heavy libraries still load on demand
  // and are runtime-cached after first online use.
  './tools/merge.html',
  './tools/compress.html',
  './tools/split.html',
  './tools/protect.html',
  './tools/jpg-to-pdf.html',
  './tools/pdf-editor.html',
  './tools/pdf-to-word.html',
  './tools/word-to-pdf.html',
  './tools/image-compressor.html',
  './tools/image-editor.html',
  './tools/universal-file-opener.html',
  './tools/emi-calculator.html',
  './tools/age-calculator.html',
  './tools/qr-code-generator.html',
  './tools/ocr.html',
  './tools/cgpa-calculator.html',
  './tools/percentage-calculator.html',
  './tools/student-dashboard.html',
  './tools/word-counter.html',
  './tools/password-generator.html',
  './js/pdf-ops.js',
  './js/tools/merge.js',
  './js/tools/compress.js',
  './js/tools/split.js',
  './js/tools/protect.js',
  './js/tools/jpg-to-pdf.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Cache each file on its own: one missing file (for example an
      // icon that has not been generated yet) must not fail the whole
      // install and take offline support down with it.
      Promise.all(CORE.map((url) => cache.add(url).catch(() => {}))),
    ),
  );
  // No skipWaiting here: an update waits for the visitor to accept it
  // (site.js posts SKIP_WAITING), so a tool in use is never reloaded
  // underneath them. A first install has no old worker, so it
  // activates straight away regardless.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Keep the runtime cache bounded so the installed app does not grow
// without limit on a phone: oldest entries are dropped first.
const RUNTIME_MAX_ENTRIES = 300;
async function trimRuntimeCache(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - RUNTIME_MAX_ENTRIES; i++) {
    await cache.delete(keys[i]);
  }
}

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      await cache.put(request, response.clone());
      trimRuntimeCache(cache);
    }
    return response;
  } catch {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response('You are offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleAsset(event) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(event.request);
  const network = fetch(event.request)
    .then((response) => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    })
    .catch(() => cached);
  if (cached) {
    // Serve the cached copy now, refresh it in the background.
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Only same-origin requests are cached. Analytics, ad networks and
  // library CDNs always go to the network, exactly as they would
  // without a service worker.
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
  } else {
    event.respondWith(handleAsset(event));
  }
});
