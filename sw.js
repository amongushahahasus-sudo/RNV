// Bump this version whenever the bundled app or timetable data is released.
const scope = new URL(self.registration.scope);
const cachePrefix = `mangonavi-offline-${encodeURIComponent(scope.pathname)}-`;
const appCache = `${cachePrefix}v2026-12-07.9`;
const shell = [
  '/index.html',
  '/styles.css',
  '/christmas.css',
  '/manifest.webmanifest',
  '/install.js',
  '/google-login.js',
  '/email-login.js',
  '/timetable-feedback.js',
  '/backend.js',
  '/app.js',
  '/christmas.js',
  '/data.js',
  '/gtfs-timetables.js',
  '/gtfs-data.js',
  '/rail-city-data.js',
  '/national.js',
  '/national-data.json',
  '/photos.js',
  '/akechi-data.js',
  '/aonami-data.js',
  '/jr-data.js',
  '/kintetsu-data.js',
  '/meitetsu-data.js',
  '/national-timetable-a.js',
  '/national-timetable-b.js',
  '/shinkansen-central.js',
  '/shinkansen-east.js',
  '/shinkansen-hokkaido.js',
  '/shinkansen-west.js',
  '/status-lines.js',
  '/subway-data.js',
  '/toyotetsu-data.js',
  '/assets/favicon.svg',
  '/assets/app-icon-192.png',
  '/assets/app-icon-512.png',
  '/assets/app-icon-maskable-512.png',
  '/assets/apple-touch-icon.png',
  '/assets/christmas-ornaments.webp',
  '/assets/vehicle-chubu-315.webp',
  '/assets/vehicle-hokkaido-261.webp',
  '/assets/vehicle-hokkaido-789.webp',
  '/assets/vehicle-hokkaido-h100.webp',
  '/assets/vehicle-kanto-e233.webp',
  '/assets/vehicle-kanto-e235.webp',
  '/assets/vehicle-kanto-e5-h5.webp',
  '/assets/vehicle-kansai-223.webp',
  '/assets/vehicle-kansai-225.webp',
  '/assets/vehicle-kansai-hankyu.webp',
  '/assets/vehicle-kyushu-787.webp',
  '/assets/vehicle-kyushu-813.webp',
  '/assets/vehicle-kyushu-885.webp',
];
const shellUrls = new Map(shell.map((path) => [path.slice(1), new URL(path.slice(1), scope).href]));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(appCache);
    // addAll stores the complete batch together. A failed download keeps the prior version active.
    await cache.addAll([...shellUrls.values()].map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(cachePrefix) && name !== appCache)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);

  // Disruptions must come from the network. Let the page handle a failed connection.
  if (path === 'api/status' || path === 'api/national-status' || /^status\/(?:local|area-\d+)\.json$/.test(path)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  const cachedUrl = shellUrls.get(path || 'index.html');
  if (!cachedUrl) return;

  // Read the HTML, scripts, and data from the same installed version.
  event.respondWith((async () => {
    const cache = await caches.open(appCache);
    return (await cache.match(cachedUrl)) ?? fetch(request);
  })());
});
