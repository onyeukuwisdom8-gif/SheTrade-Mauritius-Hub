/* SheTrade Premium Hub service worker — lightweight offline shell.
   Precaches only the app shell (page, manifest, icons). The built JS/CSS
   bundles have hashed names, so they are cached at runtime instead of
   being precached here. API calls (the Pages Functions proxy to the
   backend, including the Clerk auth proxy under /api/__clerk) always go
   to the network and are never cached or intercepted, so sign-in and
   live data keep working. Anything off-origin (Clerk, market data) is
   never touched either. */
const CACHE_NAME = 'shetrade-pwa-v2';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
  '/apple-touch-icon.png',
  '/favicon.svg',
  '/logo.svg',
];

// A new worker waits for the next
// natural navigation instead of taking over and refreshing a live page.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never touch anything off-origin (Clerk, market-data hosts).
  if (url.origin !== self.location.origin) return;
  // Never cache or intercept API calls — auth, accounts, trades and
  // market data must always go to the network.
  if ((/^(\/(api|auth)(\/|$))/.test(url.pathname))) {
    return;
  }
  // Page navigations: network first, cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/')))
    );
    return;
  }
  // Other same-origin files: serve from cache when present, else network,
  // and store the network copy for next time.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
