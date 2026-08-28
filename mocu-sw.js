// mocu-sw.js — makes the page work with no network after the first load.
//
// WHY A SERVICE WORKER AND NOT JUST HTTP CACHE. The brief requires the page to work offline, and
// an ordinary cache gives no guarantee: it can be evicted, and a cold navigation with no signal
// shows the browser's offline page instead of the injection walkthrough. A sitter who cannot get
// signal in the house still needs the eleven steps and the emergency numbers.
//
// SCOPE OF THE CACHE, deliberately narrow: the page and the nine leaflet figures. The API is
// NEVER cached — a stale dose log is the one thing on this page that would actively mislead, so
// /api/mocu-log always goes to the network and the page falls back to its own localStorage copy
// when that fails.
//
// Bump CACHE when mocu-sitter-app.html or the figures change, or a phone that already has the old
// version will keep serving it. That is the standing hazard with any service worker and the
// reason the version string is the first line of the file.

const CACHE = "mocu-template-v2";

const ASSETS = [
  './mocu-sitter-app.html',
  './mocu-manifest.json',
  './mocu-icon-180.png',
  './mocu-icon-192.png',
  './mocu-icon-512.png',
  'figures/01-pen-anatomy.jpg',
  'figures/02-needle-parts.jpg',
  'figures/03-fig-a-attach.jpg',
  'figures/04-fig-c-dial-2.jpg',
  'figures/05-fig-d-caps.jpg',
  'figures/06-fig-e-safety-test.jpg',
  'figures/07-fig-f-dose-window.jpg',
  'figures/08-fig-g-insert.jpg',
  'figures/09-fig-h-10sec.jpg',
];

self.addEventListener('install', (e) => {
  // addAll rejects the whole install if any one asset 404s, which is the behaviour we want:
  // a half-cached walkthrough is worse than none, because it looks complete.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;   // never cached, see the note above

  // Network first so a redeploy is picked up, cache as the fallback when there is no signal.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('./mocu-sitter-app.html'))),
  );
});
