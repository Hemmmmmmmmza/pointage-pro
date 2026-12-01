/* Bump this version whenever an application asset changes. */
const APP_VERSION = '1.0.0';
const CACHE_PREFIX = `pointage-pro:${encodeURIComponent(self.registration.scope)}:`;
const CACHE_NAME = `${CACHE_PREFIX}${APP_VERSION}`;
const REQUIRED_ASSETS = [
  './Index.html',
  './index.html',
  './pwa.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './vendor/html2canvas.min.js',
  './vendor/html2pdf.bundle.min.js'
].map(path => new URL(path, self.registration.scope).href);
const APP_URL = new URL('./Index.html', self.registration.scope).href;
const ENTRY_PATHS = new Set([
  new URL(self.registration.scope).pathname,
  new URL('./Index.html', self.registration.scope).pathname,
  new URL('./index.html', self.registration.scope).pathname
]);
const ASSET_URLS = new Set(REQUIRED_ASSETS);

async function prepareCache() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(REQUIRED_ASSETS.map(url => new Request(url, { cache: 'reload' })));
}

self.addEventListener('install', event => {
  // Cache.addAll is atomic: a failed download prevents a partially ready app.
  // Do not skipWaiting: a field session must not be replaced while it is open.
  event.waitUntil(prepareCache());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const assetUrl = `${url.origin}${url.pathname}`;
  const isAppNavigation = request.mode === 'navigate' && ENTRY_PATHS.has(url.pathname);
  if (!ASSET_URLS.has(assetUrl) && !isAppNavigation) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Use this release's whole app shell together. Query strings (e.g. a demo
    // switch) are kept in the address bar, but never create duplicate caches.
    const cached = await cache.match(isAppNavigation ? APP_URL : assetUrl);
    if (cached) return cached;
    // Browser storage eviction can remove assets. A network fallback repairs
    // availability while the readiness check accurately reports missing files.
    return fetch(request);
  })());
});

self.addEventListener('message', event => {
  if (!event.data || !['POINTAGE_CACHE_STATUS', 'POINTAGE_PREPARE_OFFLINE'].includes(event.data.type) || !event.ports[0]) return;
  const port = event.ports[0];
  event.waitUntil((async () => {
    try {
      if (event.data.type === 'POINTAGE_PREPARE_OFFLINE') await prepareCache();
      const cache = await caches.open(CACHE_NAME);
      const responses = await Promise.all(REQUIRED_ASSETS.map(url => cache.match(url)));
      port.postMessage({
        type: 'POINTAGE_CACHE_STATUS',
        version: APP_VERSION,
        ready: responses.every(Boolean)
      });
    } catch (_) {
      port.postMessage({ type: 'POINTAGE_CACHE_STATUS', version: APP_VERSION, ready: false });
    }
  })());
});
