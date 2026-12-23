// Offline copy of the game, for the home screen web app (and any browser).
//
// Every file the page loads is kept in a cache as it is fetched:
// - files whose address carries a content stamp (?v=… from tools/build.js)
//   never change, so the cached copy is used at once; when a new stamp of the
//   same file is stored, the older ones are dropped;
// - everything else (the page itself, and the unbuilt files during
//   development) comes from the network first and from the cache when offline.
// version.json (the build's "is there a newer page?" check) is never cached:
// offline its fetch fails and the page starts as it is.
const CACHE = 'goyomi-v1';
// Fetched on install, so the game works offline after the first visit even if
// a board size was never opened (the network and TensorFlow.js come later, as
// they are loaded).
const CORE = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'icon-180.png', 'icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const stamped = url => url.searchParams.has('v');

async function keep(cache, req, res) {
  if (!res || !res.ok || res.type === 'opaque') return;
  const url = new URL(req.url);
  if (stamped(url)) {
    // An older stamp of the same file (same path and other parameters) is no longer needed.
    for (const old of await cache.keys()) {
      const o = new URL(old.url);
      if (o.pathname !== url.pathname || o.searchParams.get('v') === url.searchParams.get('v')) continue;
      const a = new URLSearchParams(o.search), b = new URLSearchParams(url.search);
      a.delete('v'); b.delete('v');
      if (a.toString() === b.toString()) await cache.delete(old);
    }
  }
  await cache.put(req, res);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/version.json')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // The page: whatever its ?size=, one copy of index.html.
    const nav = req.mode === 'navigate';
    const key = nav ? new Request(new URL('./', self.registration.scope)) : req;
    if (!nav && stamped(url)) {
      const hit = await cache.match(key);
      if (hit) return hit;
      const res = await fetch(req);
      await keep(cache, key, res.clone());
      return res;
    }
    try {
      const res = await fetch(req);
      await keep(cache, key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key) || (nav && await cache.match('index.html', { ignoreSearch: true }));
      if (hit) return hit;
      throw err;
    }
  })());
});
