"""Regenerate the installed shell and the version for on-demand public map data."""
from hashlib import sha256
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
shell = sorted("""
index.html manifest.webmanifest style.css travel-ui.css trip-editor.css maplibre-gl.css
app.js globe.js county-map.js catalog.js footprints.js footprint-regions.js store.js config.js update-client.js trip-editor.js journal-stats.js
flights.js flight-panel.js places-guide.js mainland-names.js maplibre-gl.mjs maplibre-gl-worker.mjs
atlas.json extra.json china-localities.json china-coasts.json tourist-cities.json travel-tips.json starfield.jpg travel-pals.png
assets/apple-touch-icon.png assets/icon-192.png assets/icon-512.png
""".split())
optional = sorted({
    p.relative_to(root).as_posix()
    for pattern in ("counties-*.json", "detail/*.json", "metro-*.json", "railways-overview.json",
                    "flight-network.json", "place-reading.json", "SOURCES.md")
    for p in root.glob(pattern)
})
worker = """
const scope = self.registration.scope;
const prefix = 'two-travellers:' + scope + ':';
const cacheName = prefix + version;
const onDemand = new Set(optional);

async function validFile(response, expected) {
  if (!response || !response.ok) return false;
  const bytes = await response.clone().arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === expected;
}

async function downloadFile(path) {
  const url = new URL(path, scope);
  url.searchParams.set('asset', files[path]);
  const response = await fetch(url, {cache: 'no-store'});
  if (!await validFile(response, files[path])) throw Error('Incomplete release: ' + path);
  return response;
}

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  const priorNames = (await caches.keys()).reverse().filter(name => name.startsWith(prefix) && name !== cacheName);
  const priorCaches = await Promise.all(priorNames.map(name => caches.open(name)));
  const paths = Object.keys(files);
  // Keep incomplete downloads in this version's cache so a retry can resume.
  // Existing clients keep their active worker and its complete cache until activation.
  async function stage(path) {
    if (await validFile(await cache.match(path), files[path])) return;
    for (const prior of priorCaches) {
      const response = await prior.match(path);
      if (await validFile(response, files[path])) {
        await cache.put(path, response);
        return;
      }
    }
    await cache.put(path, await downloadFile(path));
  }
  for (let start = 0; start < paths.length; start += 4)
    await Promise.all(paths.slice(start, start + 4).map(stage));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys())
    if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'travel-version') event.ports[0]?.postMessage({version});
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = './' + new URL(request.url).pathname.slice(new URL(scope).pathname.length);
  const key = request.mode === 'navigate' && (path === './' || path === './index.html') ? './index.html' : path;
  if (!files[key] && !onDemand.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (key !== './config.js') {
      const cached = await cache.match(key);
      if (cached) return cached;
    }
    let response;
    try {
      response = files[key] && key !== './config.js' ? await downloadFile(key) : await fetch(request);
    }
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
file_hashes = {"./" + name: sha256((root / name).read_bytes()).hexdigest() for name in shell}
shell_manifest = json.dumps(file_hashes, separators=(",", ":"))
digest = sha256(worker.encode() + shell_manifest.encode())
for name in optional:
    digest.update(name.encode())
    digest.update((root / name).read_bytes())
def paths(names):
    return json.dumps(["./" + name for name in names], separators=(",", ":"))
version = digest.hexdigest()[:14]
(root / "release.json").write_text(json.dumps({"version": version}) + "\n", encoding="utf-8")
(root / "sw.js").write_text(
    f'const version="{version}";\nconst files={shell_manifest};\n'
    f'const optional={paths(optional)};\n' + worker, encoding="utf-8"
)
print(f"Precache {len(shell)} files, {sum((root / f).stat().st_size for f in shell):,} bytes")
