// YourTool service worker: cache same-origin pages and assets so the
// tools keep working offline after the first visit. Bump the version
// when the shell changes.
const CACHE = 'yourtool-v1';
const CORE = ['./', './index.html', './tools-hub.html', './css/style.css', './css/tools-hub.css',
  './js/site.js', './js/i18n.js', './js/common.js', './js/tools-hub.js', './favicon.svg',
  './i18n/languages.json', './i18n/en.json'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((hit) => {
      const network = fetch(event.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(event.request, copy)); }
        return res;
      }).catch(() => hit);
      return hit || network;
    }),
  );
});
