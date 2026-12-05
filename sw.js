const version="e29dd770f4e054";
const files=["./app.js","./assets/apple-touch-icon.png","./assets/icon-192.png","./assets/icon-512.png","./atlas.json","./catalog.js","./china-coasts.json","./china-localities.json","./config.js","./county-map.js","./extra.json","./flight-panel.js","./flights.js","./globe.js","./index.html","./journal-stats.js","./mainland-names.js","./manifest.webmanifest","./maplibre-gl-worker.mjs","./maplibre-gl.css","./maplibre-gl.mjs","./normal-style.json","./places-guide.js","./starfield.jpg","./store.js","./style.css","./tourist-cities.json","./travel-pals.png","./travel-tips.json","./travel-ui.css","./trip-editor.css","./trip-editor.js"];
const optional=["./SOURCES.md","./counties-11.json","./counties-12.json","./counties-13.json","./counties-14.json","./counties-15.json","./counties-21.json","./counties-22.json","./counties-23.json","./counties-31.json","./counties-32.json","./counties-33.json","./counties-34.json","./counties-35.json","./counties-36.json","./counties-37.json","./counties-41.json","./counties-42.json","./counties-43.json","./counties-44.json","./counties-45.json","./counties-46.json","./counties-50.json","./counties-51.json","./counties-52.json","./counties-53.json","./counties-54.json","./counties-61.json","./counties-62.json","./counties-63.json","./counties-64.json","./counties-65.json","./detail/index.json","./detail/p-00.json","./detail/p-01.json","./detail/p-02.json","./detail/p-03.json","./detail/p-04.json","./detail/p-05.json","./detail/r-00.json","./detail/r-01.json","./detail/r-02.json","./detail/r-03.json","./detail/r-04.json","./detail/r-05.json","./detail/r-06.json","./detail/r-07.json","./detail/r-08.json","./detail/r-09.json","./detail/r-10.json","./detail/r-11.json","./detail/r-12.json","./detail/r-13.json","./detail/r-14.json","./detail/r-15.json","./detail/w-00.json","./detail/w-01.json","./detail/w-02.json","./detail/w-03.json","./detail/w-04.json","./detail/w-05.json","./detail/w-06.json","./detail/w-07.json","./flight-network.json","./metro-002fe75ac9.json","./metro-2015e3c247.json","./metro-2272ff74da.json","./metro-229e1d6ab9.json","./metro-33bf7ccaff.json","./metro-580c27be64.json","./metro-5d2e3d3b1d.json","./metro-6159e61e40.json","./metro-82bfc7a2ef.json","./metro-9f98a8b3bd.json","./metro-c84b46e43f.json","./metro-cd0cfa3e58.json","./metro-cfc2965e7b.json","./metro-d3257ce563.json","./metro-dde46c069d.json","./metro-f03cf9e172.json","./metro-f1ab4130ae.json","./metro-index.json","./place-reading.json","./railways-overview.json"];

const prefix = 'two-travellers:' + self.registration.scope + ':';
const cacheName = prefix + version;
const shell = new Set(files);
const onDemand = new Set(optional);
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  await cache.addAll(files.map(path => new Request(path, {cache: 'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys())
    if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path = './' + new URL(request.url).pathname.slice(new URL(self.registration.scope).pathname.length);
  const key = request.mode === 'navigate' && (path === './' || path === './index.html') ? './index.html' : path;
  if (!shell.has(key) && !onDemand.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (key !== './config.js') {
      const cached = await cache.match(key);
      if (cached) return cached;
    }
    let response;
    try { response = await fetch(request); }
    catch (e) {
      const saved = await cache.match(key);
      if (saved) return saved;
      throw e;
    }
    if (response.ok) {
      try { await cache.put(key, response.clone()); } catch {}
    }
    return response;
  })());
});
