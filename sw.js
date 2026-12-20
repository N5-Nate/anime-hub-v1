// Bump the cache key on every app release so installed PWAs install the new worker.
const CACHE = 'mugenate-release-20261220-v16';
const CACHE_PREFIX = 'mugenate-';
const FILES = ['./', './index.html', './styles.css', './styles.css?v=20261220-owner-identity1', './app.js', './app.js?v=20261220-owner-identity1', './feedback.js', './feedback.js?v=20261219-author1', './beta-recognition.js?v=20261220-owner-identity1', './manifest.webmanifest', './assets/brand/mugenate-emblem-transparent.png', './assets/brand/mugenate-wordmark-transparent.png', './assets/brand/mugenate-app-icon-1024.png', './assets/brand/apple-touch-icon-180.png', './assets/brand/favicon-32.png', './assets/brand/favicon-64.png', './assets/brand/pwa-icon-192.png', './assets/brand/pwa-icon-512.png', './assets/brand/approved-design-reference.png', './assets/brand/mugenate-brand-preview.jpg'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => (key.startsWith(CACHE_PREFIX) || key.startsWith('anime-hub-')) && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return (await caches.match('./index.html')) || Response.error();
        }
        return new Response('MUGENATE is offline and this item is not cached.', {
          status: 503,
          statusText: 'Offline',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })
  );
});
