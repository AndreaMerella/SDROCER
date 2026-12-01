// WAXTRACE Service Worker
// - App shell: stale-while-revalidate (instant load, picks up new versions on next launch)
// - Cover art: cache-first runtime cache so the crate looks right offline
// - Shazam API: network only, never cached
const SHELL_CACHE = 'waxtrace-shell-v1';
const ART_CACHE   = 'waxtrace-art-v1';
const ART_MAX     = 200;
const PRECACHE    = ['./', './index.html', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(SHELL_CACHE)
            .then(cache => cache.addAll(PRECACHE).catch(() => {}))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== SHELL_CACHE && k !== ART_CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

async function trimArt() {
    const cache = await caches.open(ART_CACHE);
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - ART_MAX; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;                       // POST to Shazam etc. → straight to network
    const url = new URL(req.url);

    if (url.hostname.endsWith('rapidapi.com')) return;     // never cache API responses

    if (url.hostname.endsWith('mzstatic.com')) {            // Apple/Shazam cover art
        event.respondWith(
            caches.open(ART_CACHE).then(async cache => {
                const hit = await cache.match(req);
                if (hit) return hit;
                const res = await fetch(req);
                if (res.ok || res.type === 'opaque') { cache.put(req, res.clone()); trimArt(); }
                return res;
            }).catch(() => fetch(req))
        );
        return;
    }

    if (url.origin === self.location.origin) {
        event.respondWith(
            caches.open(SHELL_CACHE).then(async cache => {
                const cached = await cache.match(req, { ignoreSearch: true });
                const network = fetch(req).then(res => {
                    if (res.ok) cache.put(req, res.clone());
                    return res;
                }).catch(() => cached);
                return cached || network;
            })
        );
    }
});
