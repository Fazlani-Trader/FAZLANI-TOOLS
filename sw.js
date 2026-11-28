/* Fazlani-System launcher service worker.
   Caches only the launcher shell. Supabase calls and tool files are never touched here. */
const CACHE = 'fz-launcher-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;          // ignore Supabase and other sites
  const page = r.mode === 'navigate' || u.pathname.endsWith('/index.html') || u.pathname.endsWith('/');
  if (page) {                                                              // network first, so launcher updates arrive
    e.respondWith(fetch(r).then(res => { caches.open(CACHE).then(c => c.put(r, res.clone())); return res; })
      .catch(() => caches.match(r).then(m => m || caches.match('index.html'))));
  } else {                                                                 // icons etc: cache first
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { caches.open(CACHE).then(c => c.put(r, res.clone())); return res; })));
  }
});
