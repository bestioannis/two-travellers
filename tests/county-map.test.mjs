import test from "node:test";
import assert from "node:assert/strict";
import {
  bufferBounds,
  containsBounds,
  createCountyCache,
  intersectsBounds,
} from "../county-map.js";

const tick = () => new Promise((resolve) => setImmediate(resolve));
function mockChunks() {
  const calls = [],
    requests = new Map();
  let updates = 0;
  const cache = createCountyCache(
    (file, { signal }) => {
      calls.push(file);
      return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("destroyed")));
        requests.set(file, { resolve, reject, signal });
      });
    },
    () => updates++,
  );
  return { cache, calls, requests, updates: () => updates };
}

test("viewport buffer tolerates a short pan and includes counties that cross the screen edge", () => {
  const window = bufferBounds([116, 39, 117, 40]);
  assert(containsBounds(window, [116.05, 39, 117.05, 40]));
  assert(!containsBounds(window, [118, 39, 119, 40]));
  assert(intersectsBounds([115, 39.1, 115.85, 39.2], window));
  assert(!intersectsBounds([116.4, 41, 116.7, 41.1], window));
});

test("overlapping pans reuse in-flight and completed geometry; at most two packets download at a time", async () => {
  const { cache, calls, requests, updates } = mockChunks();
  cache.visible(["a", "a", "b", "c"]);
  assert.deepEqual(calls, ["a", "b"]);
  assert.equal(cache.status(), "loading");
  cache.visible(["a", "c", "d", "a"]);
  const shape = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 0],
      ],
    ],
  };
  requests.get("a").resolve({ county: shape });
  await tick();
  assert.equal(cache.geometry({ id: "county", countyChunk: "a" }), shape);
  assert.deepEqual(calls, ["a", "b", "c"]);
  requests.get("b").resolve({});
  await tick();
  assert.deepEqual(calls, ["a", "b", "c", "d"]);
  requests.get("c").resolve({});
  requests.get("d").resolve({});
  await tick();
  assert.equal(cache.status(), "ready");
  assert.equal(updates(), 3);
  cache.visible(["d", "a"]);
  assert.equal(calls.length, 4);
  cache.destroy();
});

test("an unavailable province waits for retry; tearing down the map cancels a download and ignores late callbacks", async () => {
  const { cache, calls, requests, updates } = mockChunks();
  cache.visible(["a"]);
  requests.get("a").reject(new Error("offline"));
  await tick();
  cache.visible(["a"]);
  assert.equal(cache.status(), "error");
  assert.equal(calls.length, 1);
  cache.retry();
  assert.equal(calls.length, 2);
  cache.destroy();
  assert(requests.get("a").signal.aborted);
  await tick();
  assert.equal(updates(), 1);
});
