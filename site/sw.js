const CACHE_PREFIX = 'everything-class-v';
const CACHE = CACHE_PREFIX + '2';
const ASSETS = [];
const CORE = ['./', './index.html', './manifest.webmanifest', './ys-install.js', './ys-qr.js', './qr.svg',
  './icons/icon-192.png', ...ASSETS];
const scope = new URL(self.registration.scope);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  const immutable = /^catalog-tips\/[a-f0-9]{16}\/\d+\.json$/.test(path)
    || (/^[^/]+\.(?:js|css)$/.test(path) && url.searchParams.has('v'));
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (immutable) {
      const saved = await cache.match(request);
      if (saved) return saved;
    }
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    } catch {
      return await cache.match(request)
        ?? (request.mode === 'navigate' ? await cache.match('./index.html') : undefined)
        ?? Response.error();
    }
  })());
});
