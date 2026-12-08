/* Fazlani-System launcher service worker.
   Saves the launcher so it opens without internet. Supabase calls and tool files are never touched here. */
const CACHE = 'fz-launcher-v5';
const SHARE_CACHE = 'fzl-share';   /* holds a file/text shared from WhatsApp until the launcher hands it to Order Hub */
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
const OFFLINE_PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>' +
  '<body style="font-family:system-ui;background:#05211a;color:#eaf5f0;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">' +
  '<div><h2>You are offline</h2><p style="color:#9bbdb0;line-height:1.6">Open this app once with internet to enable offline mode, then try again.</p></div>';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.allSettled(FILES.map(f => c.add(new Request(f, { cache: 'reload' }))));      // one missing file must not break the others
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== SHARE_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Share target: WhatsApp (or any app) -> Share -> Fazlani Tools. The shared files/text are stored, then the launcher opens and passes them to Order Hub. */
async function takeShare(r) {
  const scope = self.registration.scope;
  try {
    const fd = await r.formData();
    const cache = await caches.open(SHARE_CACHE);
    for (const k of await cache.keys()) await cache.delete(k);
    const parts = [];
    ['title', 'text', 'url'].forEach(n => { const v = fd.get(n); if (typeof v === 'string' && v.trim() && parts.indexOf(v.trim()) < 0) parts.push(v.trim()); });
    const meta = { text: parts.join('\n'), files: [] };
    let i = 0;
    for (const f of fd.getAll('files')) {
      if (!f || typeof f === 'string') continue;
      const key = '__share/file/' + (i++);
      await cache.put(new URL(key, scope).href, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
      meta.files.push({ key, name: f.name || ('shared-' + i), type: f.type || '', size: f.size });
    }
    await cache.put(new URL('__share/meta', scope).href, new Response(JSON.stringify(meta)));
  } catch (err) { /* if anything fails the app still opens normally */ }
  return Response.redirect(new URL('./?shared=1', scope).href, 303);
}
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share-target')) { e.respondWith(takeShare(r)); return; }
  if (r.method !== 'GET' || u.origin !== location.origin) return;           // ignore Supabase and other sites
  if (u.pathname.endsWith('/manifest.webmanifest')) {                        // manifest: ALWAYS network first, otherwise Chrome never sees manifest changes (e.g. share_target)
    e.respondWith(fetch(r, { cache: 'reload' }).then(res => { if (res.ok) caches.open(CACHE).then(c => c.put(r, res.clone())); return res; }).catch(() => caches.match(r)));
    return;
  }
  const page = r.mode === 'navigate' || u.pathname.endsWith('/index.html') || u.pathname.endsWith('/');
  if (page) {                                                                // network first; saved copy if net is dead or slow
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const net = fetch(r).then(res => { if (res.ok) cache.put(r, res.clone()); return res; });
      const saved = (await cache.match(r)) || (await cache.match('index.html')) || (await cache.match('./'));
      if (!saved) return net.catch(() => new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      return Promise.race([net.catch(() => saved), new Promise(ok => setTimeout(() => ok(saved), 3000))]);
    })());
  } else {                                                                   // icons etc: saved copy first
    e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => { if (res.ok) caches.open(CACHE).then(c => c.put(r, res.clone())); return res; })));
  }
});
