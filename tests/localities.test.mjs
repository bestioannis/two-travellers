import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const load = (name) => JSON.parse(readFileSync(new URL("../" + name, import.meta.url), "utf8"));
const index = load("china-localities.json");
const original = new Map([...load("atlas.json"), ...load("extra.json")].map(p => [p.id,p]));

test("province shards contain a closed polygon for each listed mainland county, and no unlisted polygon", () => {
  const ids = new Set();
  const byChunk = Map.groupBy(index.counties, c => c.countyChunk);
  assert.equal(byChunk.size, 31);
  for (const [file, counties] of byChunk) {
    const shapes = load(file);
    assert.equal(Object.keys(shapes).length, counties.length);
    for (const county of counties) {
      assert.equal(ids.has(county.id), false);
      ids.add(county.id);
      assert.equal(county.provinceId, county.id.slice(0,5)+"0000");
      assert.ok(original.has(county.provinceId));
      if (county.prefectureId) assert.ok(original.has(county.prefectureId));
      const shape = shapes[county.id];
      assert.ok(shape?.type === "Polygon" || shape?.type === "MultiPolygon", county.id);
      const polygons = shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates;
      const [west, south, east, north] = county.bbox;
      assert.ok(west < east && south < north, county.id);
      assert.ok(polygons.length, county.id);
      for (const rings of polygons) {
        assert.ok(rings.length, county.id);
        for (const ring of rings) {
          assert.ok(ring.length >= 4, county.id);
          assert.deepEqual(ring[0], ring.at(-1), county.id);
        }
      }
    }
  }
  assert.equal(ids.size, 2844);
  for (const id of ["cn-469028","cn-419001","cn-659010","cn-110101","cn-500103","cn-510104"]) assert.ok(ids.has(id),id);
  for (const id of ["cn-441900","cn-442000","cn-460400","cn-620200"]) assert.ok(!ids.has(id),id);
});

test("Lingshui retains its searchable old identifier and its seat falls in its detailed polygon", () => {
  const c = index.counties.find(p=>p.id==="cn-469028");
  assert.ok(original.get(c.id).alias.includes("陵水县"));
  const shape = load(c.countyChunk)[c.id];
  const polygons = shape.type === "Polygon" ? [shape.coordinates] : shape.coordinates;
  function inside(ring) {
    let count=0;
    for (let i=1;i<ring.length;i++) {
      const [x1,y1]=ring[i-1], [x2,y2]=ring[i];
      if ((y1>c.lat)!==(y2>c.lat) && c.lon < x1+(x2-x1)*(c.lat-y1)/(y2-y1)) count++;
    }
    return count%2===1;
  }
  assert.ok(polygons.some(([outer,...holes]) => inside(outer) && !holes.some(inside)));
  assert.ok(polygons.some(([outer]) => outer.length>100));
});

test("sight aliases point straight to one canonical attraction and preserve heritage metadata", () => {
  for (const [oldId,id] of Object.entries(index.aliases)) {
    assert.ok(original.has(oldId));
    assert.ok(original.has(id));
    assert.equal(index.aliases[id], undefined);
    assert.ok(index.patches[id].heritageUrl.startsWith("https://whc.unesco.org/"));
  }
  const id = index.aliases["wh-880"];
  assert.equal(original.get(id).name,"颐和园");
  const active = [...original.values()].filter(p => !index.aliases[p.id]);
  assert.equal(active.filter(p=>p.type==="sight" && p.name.includes("颐和园")).length,1);
  assert.doesNotMatch(index.patches[id].sights,/颐和园/);
  for (const p of [...active.filter(p=>p.type==="sight"), ...index.sights]) assert.ok(index.parents[p.id]?.provinceId,p.name);
  for (const p of index.sights) {
    assert.equal(p.provinceId,"cn-500000");
    assert.ok(p.countyId && p.overview && p.tip && p.guideUrl, p.name);
  }
  assert.equal(index.sights.find(p=>p.name==="洪崖洞").countyId,"cn-500103");
  assert.equal(index.sights.find(p=>p.name==="磁器口古镇").countyId,"cn-500106");
  assert.equal(index.parents["poi-a3a14766b24e"].countyId,"cn-110108");
});
