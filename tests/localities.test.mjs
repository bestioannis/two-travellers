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
  assert.equal(original.get(index.aliases["wh-439"]).name,"沈阳故宫");
  assert.equal(index.sights.find(p=>p.id==="poi-bj-forbidden-city").parent,"东城区");
  const id = index.aliases["wh-880"];
  assert.equal(original.get(id).name,"颐和园");
  const active = [...original.values()].filter(p => !index.aliases[p.id]);
  assert.equal(active.filter(p=>p.type==="sight" && p.name.includes("颐和园")).length,1);
  assert.doesNotMatch(index.patches[id].sights,/颐和园/);
  for (const p of [...active.filter(p=>p.type==="sight"), ...index.sights]) assert.ok(index.parents[p.id]?.provinceId,p.name);
  for (const p of index.sights) {
    assert.ok(["cn-500000","cn-420000","cn-110000"].includes(p.provinceId));
    assert.ok(p.countyId && p.overview && p.tip && p.guideUrl, p.name);
  }
  assert.equal(index.sights.find(p=>p.name==="洪崖洞").countyId,"cn-500103");
  assert.equal(index.sights.find(p=>p.name==="磁器口古镇").countyId,"cn-500106");
  assert.equal(index.parents["poi-a3a14766b24e"].countyId,"cn-110108");
});


test("all mapped sights retain valid geographic coordinates and identifiable map sources",()=>{
  const sights = [...original.values(), ...index.sights].filter(p => p.type === "sight" && !index.aliases[p.id]);
  for (const base of sights) {
    const p = {...base,...index.patches[base.id],...index.parents[base.id]};
    assert.ok(Number.isFinite(p.lon) && Number.isFinite(p.lat) && p.lon > 73 && p.lon < 135 && p.lat > 17 && p.lat < 54,p.id);
    assert.ok(/^cn-\d{6}$/.test(p.provinceId),p.name);
    assert.ok(p.coordinateSource || p.guideUrl || p.heritageUrl,p.id);
    if (p.mapAnchor) assert.match(p.coordinateSource,/^https:\/\//);
  }
  const museum=index.patches["poi-e20946cfce13"], haihun=index.patches["poi-2e5d1570f330"];
  assert.equal(index.parents["poi-e20946cfce13"].countyId,"cn-360113");
  assert.equal(index.parents["poi-2e5d1570f330"].countyId,"cn-360112");
  assert.ok(Math.abs(museum.lat-28.70924)<0.0001 && Math.abs(museum.lon-115.87696)<0.0001);
  assert.ok(Math.abs(haihun.lat-29.03320)<0.0001 && Math.abs(haihun.lon-115.93496)<0.0001);
  assert.equal(index.parents["poi-4bd9b0a95dce"].prefectureId,"cn-411400");
  assert.equal(index.parents["poi-1baf2d6dfcb4"].prefectureId,"cn-410100");
  assert.equal(index.patches["wh-637"].name,"九寨沟");
  assert.ok(index.patches["wh-637"].alias.includes("九寨沟风景名胜区"));
});

test("Wuhan and other city cards link to distinct selectable local sights",()=>{
  const all=new Map([...original,...index.sights.map(p=>[p.id,p])]);
  for(const [id,patch] of Object.entries(index.patches)){
    if(!patch.sightIds) continue;
    assert.equal(all.get(id).type,"prefecture");
    assert.equal(new Set(patch.sightIds).size,patch.sightIds.length);
    for(const sight of patch.sightIds)assert.ok(all.get(sight)?.type==="sight" && !index.aliases[sight],sight);
  }
  const wuhan=index.patches["cn-420100"].sightIds;
  assert.ok(wuhan.length>=8);
  assert.equal(all.get(wuhan[0]).name,"黄鹤楼");
  assert.equal(all.get(wuhan[1]).name,"湖北省博物馆");
  assert.ok(wuhan.every(id=>index.parents[id].prefectureId==="cn-420100"));
});
