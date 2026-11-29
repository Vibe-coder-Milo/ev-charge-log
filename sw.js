// Service worker: offline app shell.
// - App shell (same origin): cache-first, precached on install.
// - Navigations: network-first, falling back to the cached shell when offline.
// - Firebase / Google APIs: never intercepted (Firestore handles its own offline cache).
// - Exceptions: Chart.js and the Firebase 11.0.2 module files are cache-first so the shell boots offline.
const VERSION = 'v10';
const CACHE_PREFIX = 'charge-log-';
const CACHE = `${CACHE_PREFIX}${VERSION}`;

const SHELL = [
  'index.html',
  'css/app.css', 'css/dashboard.css', 'css/sessions.css', 'css/sheet.css', 'css/menu.css',
  'js/app.js', 'js/model.js', 'js/store.js', 'js/store-demo.js',
  'js/firebase.js', 'js/firebase-config.js',
  'js/ui/dashboard.js', 'js/ui/sessions.js', 'js/ui/sheet.js', 'js/ui/menu.js', 'js/ui/toast.js',
  'manifest.webmanifest',
  'icons/battery-192.png', 'icons/battery-512.png', 'icons/battery-maskable-512.png',
  'icons/battery-180.png', 'icons/icon.svg',
];

const CHART_URL = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';
const FIREBASE_PREFIX = 'https://www.gstatic.com/firebasejs/11.0.2/';

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const SHELL_URLS = SHELL.map(scopeUrl);
const SHELL_SET = new Set(SHELL_URLS);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL_URLS);
    // Best-effort precache of cross-origin files so the first visit can boot offline.
    // Chart.js is a non-CORS <script>, so its response is opaque (status hidden); it is cached on purpose.
    await Promise.all([
      fetch(CHART_URL, { mode: 'no-cors' }).then((r) => r.type === 'opaque' || r.ok ? cache.put(CHART_URL, r) : null).catch(() => {}),
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isCdnCacheable = (url) => url.href === CHART_URL || (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/11.0.2/'));

async function cacheFirst(request, cacheKey, allowOpaque = false) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.status === 200 || (allowOpaque && response.type === 'opaque')) {
    cache.put(cacheKey, response.clone()).catch(() => {});
  }
  return response;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.status === 200) cache.put(request.url, response.clone()).catch(() => {});
    return response;
  } catch (err) {
    return (await cache.match(request.url, { ignoreSearch: true })) || (await cache.match(scopeUrl('index.html'))) || Promise.reject(err);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Only GET is ever cached or intercepted.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.origin === self.location.origin) {
    if (SHELL_SET.has(url.href)) {
      event.respondWith(cacheFirst(request, url.href));
    }
    return;
  }

  if (isCdnCacheable(url)) {
    event.respondWith(cacheFirst(request, url.href, url.href === CHART_URL));
  }
  // Every other cross-origin request (Firebase, googleapis, ...) goes straight to the network.
});
