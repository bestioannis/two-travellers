import test from "node:test";
import assert from "node:assert/strict";
import { airportLabel } from "../flight-panel.js";
import { selectFlightRoutes } from "../flights.js";

const airport = (name, city, market, lon, lat, group, label) => [
  name,
  city,
  market,
  lon,
  lat,
  group,
  label,
];
const fixtures = {
  generated: "2026-11-27",
  directed: true,
  airports: {
    HND: airport("Tokyo Haneda", "Ota", "JP", 139.78, 35.55, "TYO", "东京"),
    NRT: airport("Narita", "Narita", "JP", 140.38, 35.76, "TYO", "东京"),
    HNL: airport(
      "Daniel K Inouye",
      "Honolulu",
      "US",
      -157.92,
      21.32,
      "HNL",
      "檀香山",
    ),
    ITM: airport("Osaka Itami", "Osaka", "JP", 135.44, 34.79, "OSA", "大阪"),
    OKA: airport("Naha", "Naha", "JP", 127.65, 26.2, "OKA", "那霸"),
    CKG: airport(
      "Chongqing Jiangbei",
      "Chongqing",
      "CN",
      106.64,
      29.72,
      "CKG",
      "重庆",
    ),
    HKG: airport(
      "Hong Kong International",
      "Hong Kong",
      "HK",
      113.92,
      22.31,
      "HKG",
      "香港",
    ),
    PEK: airport(
      "Beijing Capital",
      "Beijing",
      "CN",
      116.6,
      40.08,
      "BJS",
      "北京",
    ),
    // The city has no curated override; exact alias and co-terminal matching apply.
    AAA: airport("Metro Main", "Exemple", "FR", 2.3, 48.5, "MET", "样例城"),
    AAB: airport("Metro West", "West suburb", "FR", 2.2, 48.6, "MET", "样例城"),
    AAC: airport("Unrelated", "Other", "FR", 2.4, 48.4, "OTH", "另一城"),
  },
  routes: [
    ["HND", "HNL"],
    ["NRT", "HNL"],
    ["HND", "ITM"],
    ["OKA", "NRT"],
    ["CKG", "PEK"],
    ["CKG", "HKG"],
    ["AAA", "HKG"],
    ["AAB", "HKG"],
  ],
};
const networkModule = async () => {
  // Each test gets a fresh lazy network cache. No network, filesystem fixtures or credentials.
  const { routesForCity: load } = await import(
    "../flights.js?test=" + crypto.randomUUID()
  );
  return load;
};
async function fixtureNetwork(t) {
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => fixtures,
  }));
  return networkModule();
}

test("multi-airport city keeps both departing routes, counts a shared destination once and excludes inbound-only routes", async (t) => {
  const load = await fixtureNetwork(t);
  const network = await load({
    name: "东京",
    countryCode: "JP",
    lon: 139.7,
    lat: 35.7,
  });
  assert.deepEqual(new Set(network.codes), new Set(["HND", "NRT"]));
  assert.deepEqual(network.counts, { domestic: 1, international: 1 });
  const international = selectFlightRoutes(network, "international");
  assert.equal(international.routes.features.length, 2);
  assert.deepEqual(
    international.rows.map((r) => r.code),
    ["HNL"],
  );
  assert.deepEqual(international.rows[0].from, ["HND", "NRT"]);
  assert.equal(international.airports.features[0].properties.name, "檀香山");
  assert.equal(
    airportLabel(international.airports.features[0]),
    "檀香山 · Daniel K Inouye（HNL）",
  );
  assert.deepEqual(network.origins.features.map(airportLabel), [
    "东京 · Tokyo Haneda（HND）",
    "东京 · Narita（NRT）",
  ]);
  const domestic = selectFlightRoutes(network, "domestic");
  assert.deepEqual(
    domestic.rows.map((r) => r.code),
    ["ITM"],
  );
});

test("great circles join both sides of the date line continuously and retain both airport coordinates", async (t) => {
  const load = await fixtureNetwork(t);
  const network = await load({
    name: "东京",
    countryCode: "JP",
    lon: 139.7,
    lat: 35.7,
  });
  const { geometry } = network.routes.features.find(
    (r) => r.properties.from === "HND" && r.properties.to === "HNL",
  );
  const [west, east] = geometry.coordinates;
  assert.equal(geometry.coordinates.length, 2);
  assert.equal(west.at(-1)[0], 180);
  assert.equal(east[0][0], -180);
  assert.equal(west.at(-1)[1], east[0][1]);
  for (const segment of geometry.coordinates)
    segment.forEach(([lon, lat], i) => {
      assert(Number.isFinite(lon) && Number.isFinite(lat));
      if (i) assert(Math.abs(lon - segment[i - 1][0]) <= 180);
    });
  const near = (actual, expected) =>
    actual.forEach((n, i) => assert(Math.abs(n - expected[i]) < 1e-7));
  near(west[0], [139.78, 35.55]);
  near(east.at(-1), [-157.92, 21.32]);
});

test("mainland departures partition domestic and Hong Kong regional airports without overlaps", async (t) => {
  const load = await fixtureNetwork(t);
  const network = await load({
    name: "重庆市",
    countryCode: "CN",
    lon: 106.55,
    lat: 29.56,
  });
  assert.deepEqual(network.codes, ["CKG"]);
  assert.deepEqual(
    selectFlightRoutes(network, "domestic").rows.map((r) => r.code),
    ["PEK"],
  );
  assert.deepEqual(
    selectFlightRoutes(network, "international").rows.map((r) => r.code),
    ["HKG"],
  );
});

test("an uncataloged gateway groups co-terminal airports only in the same market", async (t) => {
  const load = await fixtureNetwork(t);
  const data = await load({
    name: "样例城",
    alias: "Exemple",
    countryCode: "FR",
    lon: 2.4,
    lat: 48.4,
  });
  assert.deepEqual(new Set(data.codes), new Set(["AAA", "AAB"]));
  const unrelated = await load({
    name: "远城",
    countryCode: "FR",
    lon: 0,
    lat: 10,
  });
  assert.equal(unrelated.codes.length, 0);
});

test("overseas route counts, arcs, list and airport pins all omit Chinese destinations; Chinese origins keep their global schedules", async (t) => {
  const load = await fixtureNetwork(t);
  const paris = { name: "Exemple", countryCode: "FR", lon: 2.3, lat: 48.5 };
  const global = await load(paris, [], undefined);
  assert(global.rows.some((row) => row.code === "HKG"));
  const overseas = await load(paris, [], "world");
  assert.deepEqual(overseas.counts, { domestic: 0, international: 0 });
  const filtered = selectFlightRoutes(overseas, "international");
  assert.deepEqual(
    [
      filtered.rows.length,
      filtered.routes.features.length,
      filtered.airports.features.length,
    ],
    [0, 0, 0],
  );
  const chongqing = await load(
    { name: "重庆", countryCode: "CN", lon: 106.5, lat: 29.5 },
    [],
    "china",
  );
  assert.deepEqual(chongqing.counts, { domestic: 1, international: 1 });
});
