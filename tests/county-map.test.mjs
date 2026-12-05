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

import { visiblePlaces, placeInScope } from "../county-map.js";
const catalog = [
  { id: "cn-460000", type: "region", name: "海南省", countryCode: "CN" },
  { id: "cn-360000", type: "region", name: "江西省", countryCode: "CN" },
  {
    id: "cn-460100",
    type: "prefecture",
    name: "海口市",
    countryCode: "CN",
    tourist: true,
  },
  {
    id: "cn-360100",
    type: "prefecture",
    name: "南昌市",
    countryCode: "CN",
    tourist: true,
  },
  {
    id: "cn-469028",
    type: "county",
    name: "陵水黎族自治县",
    countryCode: "CN",
    parent: "海南省",
  },
  { id: "cn-810000", type: "region", countryCode: "CN" },
  {
    id: "taibei",
    type: "prefecture",
    taiwan: true,
    countryCode: "TW",
    tourist: true,
  },
  { id: "macao", type: "city", countryCode: "MO", tourist: true },
  { id: "hk", type: "city", countryCode: "HK", tourist: true },
  { id: "osaka", type: "city", countryCode: "JP", tourist: true },
  { id: "museum", type: "sight", countryCode: "FR" },
  { id: "country-CN", type: "country", countryCode: "CN" },
  { id: "country-FR", type: "country", countryCode: "FR" },
];
const byId = new Map(catalog.map((p) => [p.id, p]));
const records = {
  osaka: { status: "wish" },
  museum: { status: "visited" },
  "cn-469028": { status: "visited" },
  "country-CN": { status: "visited" },
};
const visible = (scope, layer, zoom, statusFilter = "all") =>
  visiblePlaces(byId, { scope, layer, records, statusFilter }, zoom, null).map(
    (p) => p.id,
  );

test("China and Overseas are disjoint for countries, city markers, queries and stats records, including Hong Kong, Macao and Taiwan", () => {
  assert.deepEqual(visible("world", "country", 2), ["country-FR"]);
  assert.deepEqual(visible("china", "country", 2), ["country-CN"]);
  assert.deepEqual(visible("world", "city", 5), ["osaka"]);
  assert.deepEqual(visible("world", "records", 3), ["osaka", "museum"]);
  assert.deepEqual(visible("china", "records", 3), ["cn-469028", "country-CN"]);
  assert(placeInScope({ country: "中国" }, "china"));
});
test("prefecture browsing drills from provinces uniformly; Hainan direct counties remain selectable only in district browsing", () => {
  assert.deepEqual(visible("china", "prefecture", 2.5), [
    "cn-460000",
    "cn-360000",
    "cn-810000",
  ]);
  const prefectures = visible("china", "prefecture", 5.6);
  assert(
    prefectures.includes("cn-460100") && prefectures.includes("cn-360100"),
  );
  assert(!prefectures.includes("cn-469028"));
  assert(visible("china", "county", 6).includes("cn-469028"));
  assert(visible("china", "county", 6).includes("taibei"));
});
test("a selected record status spans every geography type and never restores unmatched selectable overlays", () => {
  assert.deepEqual(visible("world", "country", 2, "wish"), ["osaka"]);
  assert.deepEqual(visible("world", "city", 2, "visited"), ["museum"]);
  assert.deepEqual(visible("china", "prefecture", 2, "visited"), [
    "cn-469028",
    "country-CN",
  ]);
  assert.deepEqual(visible("china", "county", 2, "wish"), []);
});

import { readFileSync } from "node:fs";
import { createScopeIndex, splitRailByScope } from "../county-map.js";
test("Hong Kong and Macau city centres use their WGS84 coastlines, while overseas metros stay outside", () => {
  const coast = JSON.parse(
    readFileSync(new URL("../china-coasts.json", import.meta.url)),
  );
  const index = createScopeIndex(coast);
  for (const xy of [
    [114.161, 22.282],
    [114.174, 22.303],
    [113.53967, 22.19341],
    [113.54117, 22.19746],
  ])
    assert.equal(index.point(xy), "china");
  for (const xy of [
    [127.0, 37.5],
    [103.8, 1.33],
    [-122.4, 37.79],
  ])
    assert.equal(index.point(xy), "world");
});
test("uniform viewports bypass per-feature geometry tests and a viewport containing an island always checks the border", () => {
  const box = [
      [0, 0],
      [8, 0],
      [8, 8],
      [0, 8],
      [0, 0],
    ],
    hole = [
      [2, 2],
      [4, 2],
      [4, 4],
      [2, 4],
      [2, 2],
    ];
  const g = createScopeIndex({ type: "Polygon", coordinates: [box, hole] });
  assert.equal(g.extent([5, 5, 6, 6]), "china");
  assert.equal(g.extent([2.3, 2.3, 3.2, 3.2]), "world");
  assert.equal(g.extent([-1, -1, 9, 9]), "mixed");
  assert.equal(g.extent([7, 7, 10, 10]), "mixed");
  assert.equal(g.extent([10, 10, 12, 12]), "world");
  const parts = splitRailByScope(
    {
      features: [
        {
          geometry: {
            type: "LineString",
            coordinates: [
              [-3, 5],
              [-2, 5],
              [1, 5],
              [2, 5],
              [4, 5],
            ],
          },
        },
      ],
    },
    g.point,
  );
  assert.deepEqual(parts.features.map((f) => f.properties.scope).sort(), [
    "china",
    "world",
  ]);
  assert.equal(
    parts.features.reduce(
      (n, f) =>
        n + f.geometry.coordinates.reduce((a, line) => a + line.length - 1, 0),
      0,
    ),
    4,
  );
});
