import { isHainanDirectCounty, placeInScope } from "./county-map.js";
import { cityRegionIds, taiwanCityLocalities } from "./footprint-regions.js";

const sarProvinces = new Set(["cn-810000", "cn-820000"]);
// Municipalities are published with a same-city map feature in the prefecture layer.
const municipalCities = new Map([
  ["cn-110000", "cn-110100"],
  ["cn-120000", "cn-120100"],
  ["cn-310000", "cn-310100"],
  ["cn-500000", "cn-500100"],
]);

export function createFootprintIndex(places) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const countries = new Map();
  const cityForSight = new Map();
  for (const p of places) {
    if (p.type === "country") countries.set(p.countryCode, p.id);
    if (p.type === "prefecture")
      for (const id of p.sightIds || []) cityForSight.set(id, p.id);
  }

  const targets = new Map();
  for (const p of places) {
    const china = placeInScope(p, "china");
    const target = { scope: china ? "china" : "world" };
    targets.set(p.id, target);
    if (p.tourist) target.city = p.id;
    if (p.type === "sight") target.sight = p.id;

    if (!china) {
      target.country = countries.get(p.countryCode);
      const province = byId.get(p.provinceId || cityRegionIds[p.id]);
      if (p.type === "region") target.region = p.id;
      else if (
        province?.type === "region" &&
        province.countryCode === p.countryCode
      )
        target.region = province.id;
      continue;
    }
    if (p.type === "country") continue;

    const code = /^cn-(\d{6})$/.exec(p.id)?.[1];
    const provinceId =
      p.type === "region"
        ? p.id
        : p.provinceId ||
          (p.taiwan ? "cn-710000" : code && "cn-" + code.slice(0, 2) + "0000");
    if (byId.get(provinceId)?.type === "region") target.region = provinceId;

    const county = p.type === "county" ? p : byId.get(p.countyId);
    if (county?.type === "county") target.county = county.id;

    // SARs occupy one selectable slot on this map level. Their districts stay separate below it.
    if (sarProvinces.has(target.region)) {
      target.prefecture = target.region;
      continue;
    }
    if (p.type === "region") continue;
    if (county && isHainanDirectCounty(county)) {
      target.prefecture = county.id;
      continue;
    }
    const prefId =
      p.type === "prefecture"
        ? p.id
        : p.prefectureId ||
          county?.prefectureId ||
          cityForSight.get(p.id) ||
          taiwanCityLocalities[p.id] ||
          municipalCities.get(target.region);
    const prefecture = byId.get(prefId);
    if (prefecture?.type === "prefecture") {
      target.prefecture = prefecture.id;
      if (prefecture.taiwan) target.county = prefecture.id;
    }
  }
  return targets;
}

// The caller filters marks by person and status before projecting to a single layer.
// Only an explicit mark contributes editable record fields to its area's footprint.
export function projectFootprints(index, marks, scope, layer) {
  const result = Object.create(null);
  for (const [sourceId, record] of Object.entries(marks)) {
    const target = index.get(sourceId);
    const id = target?.[layer];
    if (target?.scope !== scope || !id) continue;
    const direct = sourceId === id;
    const existing = result[id];
    const status = existing?.status === "visited" ? "visited" : record.status;
    if (!existing) {
      result[id] = {
        ...(direct ? record : {}),
        status,
        direct,
        directStatus: direct ? record.status : null,
        sourceIds: [sourceId],
      };
    } else {
      if (direct) {
        Object.assign(existing, record);
        existing.direct = true;
        existing.directStatus = record.status;
      }
      existing.status = status;
      existing.sourceIds.push(sourceId);
    }
  }
  return result;
}
