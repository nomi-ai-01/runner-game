// Trackoo service worker (v79): the game is downloaded on the first online visit and then works offline.
// `npm run build` writes dist/precache.json ({ core, rest }) and replaces __BUILD__ below.
const CACHE = 'trackoo-__BUILD__';
const scope = self.registration.scope;
const url = (f) => new URL(f, scope).href;

async function lists() {
  const r = await fetch(url('precache.json'), { cache: 'no-store' });
  return r.json();
}

/** download what is still missing, each file up to three times; returns how many could not be saved */
async function fill(files) {
  const cache = await caches.open(CACHE);
  let i = 0;
  let missing = 0;
  const worker = async () => {
    while (i < files.length) {
      const u = url(files[i++]);
      if (await cache.match(u)) continue;
      let ok = false;
      for (let n = 0; n < 3 && !ok; n++) {
        try { await cache.add(new Request(u, { cache: 'reload' })); ok = true; } catch (err) { /* weak network: try again */ }
      }
      if (!ok) missing++;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return missing;
}

/** download everything; the previous version's files are only removed once this one is complete */
async function complete() {
  const l = await lists();
  const missing = await fill([...l.core, ...l.rest]);
  if (missing === 0) {
    for (const k of await caches.keys()) if (k.startsWith('trackoo-') && k !== CACHE) await caches.delete(k);
  }
  for (const c of await self.clients.matchAll()) c.postMessage({ type: 'offline', missing });
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(lists().then((l) => fill(l.core)).catch(() => {}));
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'cache-rest') e.waitUntil(complete().catch(() => {}));
});

/** this version first; without internet any older copy is better than an error */
const offline = async (key) => (await (await caches.open(CACHE)).match(key, { ignoreSearch: true })) || caches.match(key, { ignoreSearch: true });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (new URL(req.url).pathname.endsWith('/precache.json')) return;
  const save = (key, res) => {
    if (res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)).catch(() => {}); }
    return res;
  };
  if (req.mode === 'navigate' || req.destination === 'document') {
    // page: network first (gets updates quickly), the saved copy when offline
    e.respondWith(fetch(req).then((res) => save(url('./'), res)).catch(() => offline(url('./'))));
    return;
  }
  e.respondWith(
    (async () => {
      const hit = await (await caches.open(CACHE)).match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return save(req, await fetch(req));
      } catch (err) {
        const old = await caches.match(req, { ignoreSearch: true });
        if (old) return old;
        throw err;
      }
    })(),
  );
});
