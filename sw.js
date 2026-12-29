// VERSION is stamped by scripts/stamp.mjs from the contents of every cached file.
const VERSION = 'ee380d4418e6';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'fonts/atkinson-next.woff2',
  'js/app.js', 'js/art.js', 'js/merge.js', 'js/engine.js', 'js/explain.js', 'js/bits.js', 'js/cages.js', 'js/lines.js', 'js/store.js', 'js/content.js', 'js/version.js', 'js/review.js', 'js/rewards.js', 'js/boss.js', 'js/symbols.js', 'js/worker.js',
  'js/coach.js', 'js/effects.js', 'js/tour.js', 'js/examples.js', 'js/scan.js', 'js/digits.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
const CACHE = `9x9-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('9x9-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    if (e.request.mode === 'navigate') { const page = await c.match('index.html'); if (page) return page; }
    // Phones can clear a cache to free space. Refill it as files are asked for.
    const res = await fetch(e.request);
    if (res.ok && !res.redirected) c.put(e.request, res.clone());
    return res;
  }));
});
