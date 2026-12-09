// Offline režim: aplikace se vždy zkusí načíst z internetu (aby byla nejnovější),
// a když internet není, použije poslední uloženou verzi. API (/api/…) se nikdy neukládá.
const CACHE = 'jiri-v1';
const FILES = ['/', '/zahrabros.png', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = r.mode === 'navigate' ? '/' : u.pathname;
  if (r.mode !== 'navigate' && !FILES.includes(key)) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key).then(m => m || Response.error()))
  );
});
