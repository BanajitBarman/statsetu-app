// Uses the network when it is available and the saved copy when it is not, so updates arrive at once.
const CACHE = 'statsetu-11', FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/data.js', 'js/sav.js', 'js/xlsx.js', 'js/dist.js', 'js/stats.js', 'js/procs.js', 'js/charts.js', 'js/scan.js', 'js/ocr.js', 'js/scanui.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
const KEEP = new Set(FILES.map(f => new URL(f, self.registration.scope).href));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('statsetu-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
// The text reader is large, so it is saved the first time someone scans a table, and then used from the saved copy.
const READER = 'reader-7.0.0';
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.url.startsWith(new URL('vendor/', self.registration.scope).href)) { e.respondWith(caches.open(READER).then(async c => { const k = await c.match(e.request); if (k) return k; const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r; })); return; }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && KEEP.has(e.request.url)) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(k => k.put(e.request, c))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r ?? Response.error())));
});
