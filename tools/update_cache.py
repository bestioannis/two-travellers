"""Regenerate the installed shell and the version for on-demand public map data."""
from hashlib import sha256
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
shell = sorted("""
index.html manifest.webmanifest style.css travel-ui.css trip-editor.css maplibre-gl.css
app.js globe.js county-map.js catalog.js store.js config.js trip-editor.js journal-stats.js
flights.js flight-panel.js places-guide.js mainland-names.js maplibre-gl.mjs maplibre-gl-worker.mjs
atlas.json extra.json china-localities.json china-coasts.json normal-style.json tourist-cities.json travel-tips.json starfield.jpg travel-pals.png
assets/apple-touch-icon.png assets/icon-192.png assets/icon-512.png
""".split())
optional = sorted({
    p.relative_to(root).as_posix()
    for pattern in ("counties-*.json", "detail/*.json", "metro-*.json", "railways-overview.json",
                    "flight-network.json", "place-reading.json", "SOURCES.md")
    for p in root.glob(pattern)
})
worker = """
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
"""
digest = sha256(worker.encode())
for name in shell + optional:
    digest.update(name.encode())
    digest.update((root / name).read_bytes())
def paths(names):
    return json.dumps(["./" + name for name in names], separators=(",", ":"))
(root / "sw.js").write_text(
    f'const version="{digest.hexdigest()[:14]}";\nconst files={paths(shell)};\n'
    f'const optional={paths(optional)};\n' + worker, encoding="utf-8"
)
print(f"Precache {len(shell)} files, {sum((root / f).stat().st_size for f in shell):,} bytes")
