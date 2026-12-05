const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const dir = path.resolve(__dirname, "..");
const scope = "https://example.test/two-travellers/";
const prefix = "two-travellers:" + scope + ":";
const release = JSON.parse(readFileSync(path.join(dir, "release.json")));
const currentName = prefix + release.version;
const oldName = prefix + "obsolete";
const file = (key) => readFileSync(path.join(dir, key));

function harness() {
  const handlers = {};
  const stores = new Map();
  const fetched = [];
  const state = { skipWaiting: 0, claimed: 0, online: true, badFile: "" };

  function store(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }

  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    open: async (name) => {
      const saved = store(name);
      return {
        match: async (key) => saved.get(key)?.clone(),
        put: async (key, response) => saved.set(key, response.clone()),
      };
    },
  };
  const context = {
    URL, Response, crypto: webcrypto,
    self: {
      registration: { scope },
      addEventListener: (kind, fn) => (handlers[kind] = fn),
      skipWaiting: async () => state.skipWaiting++,
      clients: { claim: async () => state.claimed++ },
    },
    caches,
    fetch: async (input, options) => {
      if (!state.online) throw Error("offline");
      const url = new URL(input.url || input, scope);
      const key = "./" + url.pathname.slice(new URL(scope).pathname.length);
      fetched.push({ key, hash: url.searchParams.get("asset"), cache: options?.cache });
      return new Response(key === state.badFile ? "stale CDN response" : file(key));
    },
  };
  vm.runInNewContext(file("sw.js").toString(), context);
  function lifecycle(event) {
    let work;
    handlers[event]({ waitUntil: (p) => (work = p) });
    return work;
  }
  function intercept(url, mode = "cors", method = "GET") {
    let response;
    handlers.fetch({
      request: { url, mode, method },
      respondWith: (p) => (response = p),
    });
    return response;
  }
  return { handlers, store, stores, fetched, lifecycle, intercept, state };
}

test("installs a coherent shell, reuses unchanged old assets and scopes cache deletion", async () => {
  const h = harness();
  h.store(oldName).set("./atlas.json", new Response(file("atlas.json")));
  h.store(oldName).set("./index.html", new Response("old homepage"));
  h.store("another-site");
  await h.lifecycle("install");
  assert.equal(h.state.skipWaiting, 1);
  const saved = h.store(currentName);
  for (const key of ["./china-localities.json", "./trip-editor.js", "./atlas.json", "./update-client.js"])
    assert.ok(saved.has(key), key);

  for (const key of saved.keys())
    assert.doesNotMatch(key, /physical\/|vendor\/street\/|counties-\d+|assets\/.+\.jpg|\/(map|street|metro)\.js$|flight-network|world\.json|update\.html|release\.json/);

  assert.ok(!h.fetched.some(({ key }) => key === "./atlas.json"));
  assert.ok(h.fetched.some(({ key }) => key === "./index.html"));
  for (const request of h.fetched) {
    assert.equal(request.hash, createHash("sha256").update(file(request.key)).digest("hex"));
    assert.equal(request.cache, "no-store");
  }
  assert.equal(await saved.get("./index.html").text(), file("index.html").toString());
  await h.lifecycle("activate");
  assert.deepEqual([...h.stores.keys()].sort(), ["another-site", currentName].sort());
  assert.equal(h.state.claimed, 1);
});

test("stale HTTP bytes cannot replace a working installation; retry reuses staged downloads", async () => {
  const h = harness();
  h.store(oldName).set("./index.html", new Response("working old release"));
  h.state.badFile = "./index.html";
  await assert.rejects(h.lifecycle("install"), /Incomplete release/);
  assert.equal(h.state.skipWaiting, 0);
  assert.equal(await h.store(oldName).get("./index.html").clone().text(), "working old release");
  assert.ok(!h.store(currentName).has("./index.html"));
  assert.ok(h.store(currentName).has("./app.js"));
  h.state.badFile = "";
  h.fetched.length = 0;
  await h.lifecycle("install");
  assert.ok(!h.fetched.some(({ key }) => key === "./app.js"));
  assert.ok(h.fetched.some(({ key }) => key === "./index.html"));
  assert.equal(h.state.skipWaiting, 1);
});

test("offline launch and cached maps work, while recovery URLs and private requests bypass the worker", async () => {
  const h = harness();
  h.state.online = false;
  const saved = h.store(currentName);
  saved.set("./index.html", new Response("app"));
  saved.set("./counties-46.json", new Response("Hainan polygons"));
  saved.set("./config.js", new Response("offline configuration"));
  assert.equal(await (await h.intercept(scope, "navigate")).text(), "app");
  assert.equal(await (await h.intercept(scope + "counties-46.json")).text(), "Hainan polygons");
  assert.equal(await (await h.intercept(scope + "config.js")).text(), "offline configuration");
  for (const key of ["update.html", "release.json?check=1", "local-travel-backup.json"])
    assert.equal(h.intercept(scope + key, "navigate"), undefined, key);
  assert.equal(h.intercept("https://project.supabase.co/rest/v1/travel_entries"), undefined);
  assert.equal(h.intercept(scope + "app.js", "cors", "POST"), undefined);
});

test("the installed worker reports the same release as the uncached recovery endpoint", () => {
  const h = harness();
  const replies = [];
  const ports = [{ postMessage: (data) => replies.push(data.version) }];
  h.handlers.message({ data: { type: "unknown" }, ports });
  h.handlers.message({ data: { type: "travel-version" }, ports });
  assert.deepEqual(replies, [release.version]);
});
