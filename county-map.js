// Keep a little geometry beyond the screen so small pans reuse the current source.
export function viewportBounds(bounds) {
  return [
    bounds.getWest(),
    bounds.getSouth(),
    bounds.getEast(),
    bounds.getNorth(),
  ];
}

export function bufferBounds([west, south, east, north]) {
  const dx = (east - west) / 5,
    dy = (north - south) / 5;
  return [
    west - dx,
    Math.max(-90, south - dy),
    east + dx,
    Math.min(90, north + dy),
  ];
}

export function containsBounds(outer, box) {
  return (
    outer &&
    outer[0] <= box[0] &&
    outer[1] <= box[1] &&
    outer[2] >= box[2] &&
    outer[3] >= box[3]
  );
}

export function intersectsBounds(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

const chinaCodes = new Set(["CN", "HK", "MO", "TW"]);
export function placeInScope(place, scope) {
  const chinese = chinaCodes.has(place.countryCode) || place.country === "中国";
  return scope === "china" ? chinese : !chinese;
}

export function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j],
      [bx, by] = ring[i];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
      inside = !inside;
  }
  return inside;
}

// Index border crossings by latitude. A subway or railway point only needs to
// inspect edges in its latitude band, including holes and offshore islands.
export function createScopeIndex(boundary) {
  const bands = new Map(),
    edgeExtents = [];
  const polygons =
    boundary?.type === "Polygon"
      ? [boundary.coordinates]
      : boundary?.coordinates || [];
  for (const rings of polygons) {
    const edgesByBand = new Map();
    let west = 180,
      east = -180;
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1],
          [bx, by] = ring[i];
        edgeExtents.push([
          Math.min(ax, bx),
          Math.min(ay, by),
          Math.max(ax, bx),
          Math.max(ay, by),
        ]);
        west = Math.min(west, ax, bx);
        east = Math.max(east, ax, bx);
        if (ay === by) continue;
        const edge = [ax, ay, by, (bx - ax) / (by - ay)];
        for (
          let k = Math.floor(Math.min(ay, by));
          k <= Math.floor(Math.max(ay, by));
          k++
        ) {
          if (!edgesByBand.has(k)) edgesByBand.set(k, []);
          edgesByBand.get(k).push(edge);
        }
      }
    }
    for (const [k, edges] of edgesByBand) {
      if (!bands.has(k)) bands.set(k, []);
      bands.get(k).push({ west, east, edges });
    }
  }
  function point([x, y]) {
    const row = bands.get(Math.floor(y));
    if (!row) return "world";
    for (const { west, east, edges } of row) {
      if (x < west || x > east) continue;
      let inside = false;
      for (const [ax, ay, by, slope] of edges)
        if (ay > y !== by > y && x < ax + (y - ay) * slope) inside = !inside;
      if (inside) return "china";
    }
    return "world";
  }
  function extent(box) {
    // Stay conservative around the antimeridian, near coastlines and around holes.
    if (
      box[0] < -180 ||
      box[2] > 180 ||
      box[2] <= box[0] ||
      edgeExtents.some((e) => intersectsBounds(e, box))
    )
      return "mixed";
    return point([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
  }
  return { point, extent };
}
export function splitRailByScope(data, findScope) {
  const groups = { world: [], china: [] };
  for (const feature of data.features) {
    const geo = feature.geometry;
    for (const line of geo.type === "MultiLineString"
      ? geo.coordinates
      : [geo.coordinates]) {
      let lastScope;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i];
        const scope = findScope([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        if (scope !== lastScope) groups[scope].push([a]);
        groups[scope].at(-1).push(b);
        lastScope = scope;
      }
    }
  }
  return {
    type: "FeatureCollection",
    features: Object.entries(groups)
      .filter(([, lines]) => lines.length)
      .map(([scope, coordinates]) => ({
        type: "Feature",
        properties: { scope },
        geometry: { type: "MultiLineString", coordinates },
      })),
  };
}
export const prefectureDetailZoom = 4;
export const countyDetailZoom = 4.5;
const province = (p) => p.type === "region" && /^cn-\d{2}0000$/.test(p.id);
export function isProvinceOverview(layer, zoom) {
  return (
    (layer === "prefecture" && zoom < prefectureDetailZoom) ||
    (layer === "county" && zoom < countyDetailZoom)
  );
}

export function isHainanDirectCounty(place) {
  return place.type === "county" && /^cn-4690\d{2}$/.test(place.id);
}

export function matchesMapLayer(place, layer) {
  if (layer === "prefecture") {
    // Hainan administers 15 county-level places directly alongside its four prefectures.
    return (
      place.type === "prefecture" ||
      isHainanDirectCounty(place) ||
      place.id === "cn-810000" ||
      place.id === "cn-820000"
    );
  }
  if (layer === "county")
    return place.type === "county" || (!!place.taiwan && place.type === "prefecture");
  if (layer === "city") return !!place.tourist;
  return place.type === layer;
}

export function visiblePlaces(byId, state, zoom, countyViewport) {
  const filtered = state.statusFilter && state.statusFilter !== "all";
  if (filtered) {
    return Object.entries(state.records).flatMap(([id, record]) => {
      const p = byId.get(id);
      return p &&
        placeInScope(p, state.scope) &&
        matchesMapLayer(p, state.layer) &&
        (state.statusFilter === "marked" || record.status === state.statusFilter)
        ? [p]
        : [];
    });
  }
  const overview = isProvinceOverview(state.layer, zoom);
  const result = [];
  for (const p of byId.values()) {
    if (!placeInScope(p, state.scope)) continue;
    const inLayer = overview ? province(p) : matchesMapLayer(p, state.layer);
    if (!inLayer) continue;
    if (
      state.layer === "county" && !overview && p.bbox && countyViewport &&
      !intersectsBounds(p.bbox, countyViewport)
    ) continue;
    result.push(p);
  }
  return result;
}

// Visible packets have priority. Keep at most two extra packets for short return pans.
export function createCountyCache(load, changed) {
  const chunks = new Map(),
    pending = new Map(),
    failed = new Set();
  let visible = new Set(),
    disposed = false;
  function trim() {
    const extras = [...chunks.keys()].filter((file) => !visible.has(file));
    for (const file of extras.slice(0, -2)) chunks.delete(file);
  }
  function pump() {
    if (disposed) return;
    for (const file of visible) {
      if (pending.size >= 2) break;
      if (chunks.has(file) || failed.has(file) || pending.has(file)) continue;
      const controller = new AbortController();
      pending.set(file, controller);
      load(file, { signal: controller.signal })
        .then((data) => {
          if (!disposed) chunks.set(file, data);
        })
        .catch(() => {
          if (!disposed) failed.add(file);
        })
        .finally(() => {
          pending.delete(file);
          if (disposed) return;
          trim();
          if (visible.has(file)) changed();
          pump();
        });
    }
  }
  return {
    visible(files) {
      visible = new Set(files);
      trim();
      pump();
    },
    geometry(place) {
      return chunks.get(place.countyChunk)?.[place.id];
    },
    status() {
      if ([...visible].some((file) => failed.has(file))) return "error";
      if ([...visible].some((file) => !chunks.has(file))) return "loading";
      return "ready";
    },
    retry() {
      failed.clear();
      pump();
    },
    destroy() {
      disposed = true;
      visible.clear();
      chunks.clear();
      for (const controller of pending.values()) controller.abort();
    },
  };
}
