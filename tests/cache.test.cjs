const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, statSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const dir = path.resolve(__dirname, "..");
const scope = "https://example.test/two-travellers/";
function harness() {
  const handlers = {},
    saved = new Map(),
    cacheKeys = [],
    deleted = [];
  const cache = {
    addAll: async (requests) => {
      for (const r of requests) cacheKeys.push(r.url);
    },
    match: async (key) => saved.get(key),
    put: async (key, value) => saved.set(key, value),
  };
  const context = {
    URL,
    Set,
    Request: class {
      constructor(url) {
        this.url = url;
      }
    },
    self: {
      registration: { scope },
      addEventListener: (k, fn) => (handlers[k] = fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cache,
      keys: async () => [
        "two-travellers:" + scope + ":obsolete",
        "another-site",
      ],
      delete: async (k) => deleted.push(k),
    },
    fetch: async () => {
      throw Error("offline");
    },
  };
  vm.runInNewContext(readFileSync(path.join(dir, "sw.js"), "utf8"), context);
  return { handlers, cacheKeys, deleted, saved };
}
test("installed bundle excludes obsolete engines, unvisited detailed maps and travel photos", async () => {
  const h = harness();
  let work;
  h.handlers.install({ waitUntil: (p) => (work = p) });
  await work;
  assert.ok(h.cacheKeys.includes("./china-localities.json"));
  assert.ok(h.cacheKeys.includes("./trip-editor.js"));
  assert.ok(h.cacheKeys.includes("./atlas.json"));
  assert.equal(
    h.cacheKeys.filter((k) =>
      /physical\/|vendor\/street\/|counties-\d+|assets\/.+\.jpg|\/(map|street|metro)\.js$|flight-network|world\.json/.test(
        k,
      ),
    ).length,
    0,
  );
  for (const k of h.cacheKeys) assert.ok(statSync(path.join(dir, k)).size > 0);
  h.handlers.activate({ waitUntil: (p) => (work = p) });
  await work;
  assert.deepEqual(h.deleted, ["two-travellers:" + scope + ":obsolete"]);
});
test("offline launch and a visited county use the app cache; private and external requests bypass it", async () => {
  const h = harness();
  h.saved.set("./index.html", "app");
  h.saved.set("./counties-46.json", "Hainan polygons");
  function intercept(url, mode = "cors", method = "GET") {
    let response;
    h.handlers.fetch({
      request: { url, method, mode },
      respondWith: (p) => (response = p),
    });
    return response;
  }
  assert.equal(await intercept(scope, "navigate"), "app");
  assert.equal(await intercept(scope + "counties-46.json"), "Hainan polygons");
  assert.equal(intercept(scope + "local-travel-backup.json"), undefined);
  assert.equal(
    intercept("https://project.supabase.co/rest/v1/travel_entries"),
    undefined,
  );
  assert.equal(intercept(scope + "app.js", "cors", "POST"), undefined);
});
