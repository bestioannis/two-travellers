import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { combineCatalog, markedPlaces } from "../catalog.js";
import { createFootprintIndex, projectFootprints } from "../footprints.js";
import { matchesMapLayer, placeInScope } from "../county-map.js";

const read = name => JSON.parse(readFileSync(new URL("../" + name + ".json", import.meta.url)));
const local = read("china-localities");
const places = combineCatalog(read("atlas"), read("extra"), local);
const tourist = new Set(read("tourist-cities").cities);
for (const p of places) p.tourist = tourist.has(p.id);
const byId = new Map(places.map(p => [p.id, p]));
const index = createFootprintIndex(places);
const wuhan = "cn-420100", tower = "poi-wh-yellow-crane", province = "cn-420000";
const profiles = {
  a: {
    [tower]: {status:"visited", note:"private note on the sight"},
    [wuhan]: {status:"wish", note:"explicit city mark"},
    "cn-469028": {status:"wish"},
  },
  b: { [province]: {status:"visited"}, [tower]: {status:"wish"} },
};
function view(who, status, scope, layer) {
  const marks = markedPlaces(profiles, local.aliases, who, status);
  return projectFootprints(index, marks, scope, layer);
}

test("Wuhan sight projects upward separately for each traveler, status and selected level", () => {
  const visited = view("a", "visited", "china", "prefecture");
  assert.deepEqual(Object.keys(visited), [wuhan]);
  assert.deepEqual(visited[wuhan], {status:"visited", direct:false, directStatus:null, sourceIds:[tower]});
  assert.deepEqual(Object.keys(view("a", "visited", "china", "region")), [province]);
  assert.deepEqual(Object.keys(view("a", "visited", "china", "county")), ["cn-420106"]);
  assert.deepEqual(Object.keys(view("a", "visited", "china", "sight")), [tower]);
  assert.deepEqual(Object.keys(view("a", "visited", "china", "city")), []);
  assert.deepEqual(Object.keys(view("b", "visited", "china", "prefecture")), []);
  assert.equal(view("a", "wish", "china", "prefecture")[wuhan].direct, true);
  assert.equal(view("b", "wish", "china", "prefecture")[wuhan].direct, false);
});

test("all statuses use the visited color, retaining any independent direct status and record", () => {
  const p = view("a", "all", "china", "prefecture")[wuhan];
  assert.equal(p.status, "visited");
  assert.equal(p.directStatus, "wish");
  assert.equal(p.note, "explicit city mark");
  assert.deepEqual([...p.sourceIds].sort(), [wuhan, tower].sort());
  assert.equal(profiles.a[wuhan].status, "wish");
  const reversed = projectFootprints(index, Object.fromEntries(Object.entries(profiles.a).reverse()), "china", "prefecture");
  assert.equal(reversed[wuhan].status, "visited");
  assert.equal(reversed[wuhan].directStatus, "wish");
});

test("Hainan direct counties, municipalities, Hong Kong, Macao and Taiwan have valid local parents", () => {
  assert.equal(index.get("cn-469028").prefecture, "cn-469028");
  assert.equal(index.get("cn-469028").region, "cn-460000");
  assert.equal(index.get("cn-460300").prefecture, "cn-460300");
  assert.equal(index.get("cn-500235").prefecture, "cn-500100");
  assert.equal(index.get("cn-810005").prefecture, "cn-810000");
  assert.equal(index.get("wh-1110").region, "cn-820000");
  assert.equal(index.get("tw-sight-379000000a_000217").county, "city-1159151567");
  assert.equal(index.get("city-1159132389").prefecture, "tw-68000");
  assert.deepEqual(Object.keys(view("a", "all", "world", "country")), []);
});

test("overseas cities contribute to their own country and a unique containing region", () => {
  const city = places.find(p => p.name === "东京" && p.type === "city");
  const area = index.get(city.id);
  assert.equal(area.country, "country-JP");
  assert.equal(area.region, "reg-1159311135");
  const iso = projectFootprints(index, {[city.id]:{status:"visited"}}, "world", "country");
  assert.deepEqual(Object.keys(iso), ["country-JP"]);
  assert.equal(iso["country-JP"].direct, false);
  const stray = {id:"no-region", countryCode:"JP", type:"city", provinceId:"cn-460000", tourist:true};
  const incomplete = createFootprintIndex([...places, stray]);
  assert.equal(incomplete.get(stray.id).region, undefined);
  assert.equal(incomplete.get("country-JP").region, undefined);
});

test("every projected catalog entry belongs to the selected scope and a selectable map layer", () => {
  for (const [source, targets] of index) {
    for (const [layer, id] of Object.entries(targets)) {
      if (layer === "scope" || !id) continue;
      const p = byId.get(id);
      assert.ok(p && matchesMapLayer(p, layer) && placeInScope(p, targets.scope), source + " -> " + layer + ": " + id);
    }
  }
});
