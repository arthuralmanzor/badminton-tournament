// The build fills in both values below. A changed file means a new version and a new cache.
const CACHE = 'badminton-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  const fresh = FILES.map((file) => new Request(file, { cache: 'reload' }));
  // Without skipWaiting, one forgotten tab would keep the old version on the phone. An open page has
  // all its code already, so it goes on as it is. src/ui/offline.ts decides when it loads again.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  const clear = async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('badminton-') && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  };
  event.waitUntil(clear());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const answer = async () => {
    const cache = await caches.open(CACHE);
    // Hosts that send "Vary: Origin" would otherwise hide the saved script from the page asking for it.
    const saved = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreVary: true });
    return saved ?? fetch(request);
  };
  event.respondWith(answer());
});
