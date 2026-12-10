/* Service Worker – Offline-Modus für Hörsaal und Mathematisches Institut.
   Seiten: zuerst Netz (max. 3 s), sonst Zwischenspeicher – so erscheinen neue Tafelbilder sofort.
   CSS, JS, Schriften, Bilder: Stale-While-Revalidate (sofort aus dem Speicher, im Hintergrund aktualisiert).
   PDFs (keine ZIPs): werden beim ersten Öffnen gespeichert und sind danach auch offline verfügbar. */
var VERSION = 'v2026-12-10b';
var CORE = 'core-' + VERSION, RUNTIME = 'runtime-' + VERSION, DOCS = 'docs-v1';

var PRECACHE = [
  '/', '/analysis-3', '/lineare-algebra-1', '/analysis-1', '/analysis-2', '/tipps', '/datenschutz', '/404',
  '/assets/css/fonts.css', '/assets/css/style.css',
  '/assets/js/main.js', '/assets/js/komfort.js', '/assets/js/lernen.js',
  '/assets/vendor/katex/katex.min.css', '/assets/vendor/katex/katex.min.js', '/assets/vendor/katex/contrib/auto-render.min.js',
  '/assets/fonts/cormorant-garamond-normal-latin-74db058f.woff2', '/assets/fonts/inter-normal-latin-f11d729b.woff2',
  '/assets/img/logo-512.png', '/assets/img/favicon-32.png', '/manifest.json'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CORE).then(function (c) {
    return Promise.all(PRECACHE.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CORE && k !== RUNTIME && k !== DOCS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function timeout(ms, p) {
  return new Promise(function (res, rej) {
    var t = setTimeout(function () { rej(new Error('timeout')); }, ms);
    p.then(function (v) { clearTimeout(t); res(v); }, function (err) { clearTimeout(t); rej(err); });
  });
}

function networkFirst(req) {
  return timeout(3000, fetch(req)).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(RUNTIME).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) {
      return hit || caches.match(new URL(req.url).pathname.replace(/\.html$/, ''), { ignoreSearch: true });
    }).then(function (hit) {
      return hit || caches.match('/404');
    }).then(function (hit) {
      return hit || new Response('<!doctype html><meta charset="utf-8"><title>Offline</title><p style="font-family:sans-serif;padding:2rem">Du bist offline, und diese Seite wurde noch nicht gespeichert.</p>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    });
  });
}

function staleWhileRevalidate(req, cacheName) {
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(cacheName).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req)); return; }
  if (/\.pdf$/i.test(url.pathname)) { e.respondWith(staleWhileRevalidate(req, DOCS)); return; }
  if (/^\/(assets\/|manifest\.json)/.test(url.pathname)) { e.respondWith(staleWhileRevalidate(req, RUNTIME)); }
});
