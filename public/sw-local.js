// Usado só pelo programa instalado, no lugar do sw.js do site.
// Guarda apenas os mapas já vistos: os arquivos do programa são sempre lidos da pasta,
// para que qualquer mudança neles apareça na hora.
const CACHE = 'mapas';
const MAX = 3000;
const TILES =
  /^https:\/\/(server\.arcgisonline\.com\/ArcGIS\/rest\/services|tile\.openstreetmap\.org)\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

let writes = 0;
async function store(request, response) {
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
  if (++writes % 100 === 0) {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX)).map((k) => cache.delete(k)));
  }
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !TILES.test(e.request.url)) return;
  e.respondWith(
    caches.match(e.request).then(async (hit) => {
      if (hit) return hit;
      const response = await fetch(e.request);
      if (response.status === 200) e.waitUntil(store(e.request, response.clone()).catch(() => {}));
      return response;
    })
  );
});
