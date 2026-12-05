import { mainlandMapLabel } from "./places-guide.js";
import {
  viewportBounds,
  bufferBounds,
  containsBounds,
  intersectsBounds,
  createCountyCache,
  inRing,
  createScopeIndex,
  splitRailByScope,
  placeInScope,
  visiblePlaces,
  isProvinceOverview,
  prefectureDetailZoom,
  countyDetailZoom,
} from "./county-map.js";
import * as maplibregl from "./maplibre-gl.mjs";
const collection = (features) => ({ type: "FeatureCollection", features });
const feature = (geometry, properties = {}) => ({
  type: "Feature",
  geometry,
  properties,
});
const empty = () => collection([]);
const detailed = new Map(),
  pending = new Map();
const getJSON = (url, options) =>
  fetch(url, options).then((r) => {
    if (!r.ok) throw Error(url);
    return r.json();
  });
// Indexes are only needed when the map is zoomed into the relevant layer.
const detailIndex = () => fetchDetailIndex("./detail/index.json");
const metroIndex = () => fetchDetailIndex("./metro-index.json");
const indexRequests = new Map();
function fetchDetailIndex(url) {
  if (!indexRequests.has(url)) {
    indexRequests.set(
      url,
      getJSON(url).catch((error) => {
        indexRequests.delete(url);
        throw error;
      }),
    );
  }
  return indexRequests.get(url);
}
const streetTileJSON = "https://tiles.openfreemap.org/planet";
// A local, valid TileJSON avoids waiting for an unreachable remote manifest on offline launch.
const offlineTileJSON =
  "data:application/json," +
  encodeURIComponent(
    JSON.stringify({
      tilejson: "3.0.0",
      tiles: ["data:application/x-protobuf;base64,"],
      minzoom: 0,
      maxzoom: 0,
    }),
  );
const [normalLayers, coastalRegions] = await Promise.all([
  getJSON("./normal-style.json"),
  getJSON("./china-coasts.json"),
]);
// MapLibre 6 rasterizes all glyphs locally when a style omits the glyph URL.
const font = ["system-ui", "PingFang SC", "Noto Sans CJK SC", "sans-serif"];
// The existing atlas stores actual coordinates as longitude+180, 90-latitude.
function geometry(path) {
  const rings = (path?.match(/M[^M]+/g) || [])
    .map((s) => {
      const values = s.match(/-?(?:\d*\.)?\d+/g).map(Number),
        ring = [];
      for (let i = 0; i < values.length; i += 2)
        ring.push([values[i] - 180, 90 - values[i + 1]]);
      if (
        ring.length &&
        (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])
      )
        ring.push(ring[0]);
      return ring;
    })
    .filter((r) => r.length >= 4);
  const area = (r) =>
    Math.abs(
      r.reduce(
        (s, p, i) => (i ? s + r[i - 1][0] * p[1] - p[0] * r[i - 1][1] : s),
        0,
      ),
    );
  rings.sort((a, b) => area(b) - area(a));
  const polygons = [];
  for (const ring of rings) {
    const parent = polygons.find((p) => inRing(ring[0], p[0]));
    if (parent) parent.push(ring);
    else polygons.push([ring]);
  }
  return { type: "MultiPolygon", coordinates: polygons };
}
function decodeLine(encoded) {
  let i = 0,
    x = 0,
    y = 0;
  const coordinates = [];
  const delta = () => {
    let n = 0,
      bits = 0,
      v;
    do {
      v = encoded.charCodeAt(i++) - 63;
      n |= (v & 31) << bits;
      bits += 5;
    } while (v >= 32);
    return n & 1 ? ~(n >> 1) : n >> 1;
  };
  while (i < encoded.length) {
    x += delta();
    y += delta();
    coordinates.push([x / 1e5, y / 1e5]);
  }
  return coordinates;
}
function boundsOf(g) {
  let w = 180,
    s = 90,
    e = -180,
    n = -90;
  for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates)
    for (const ring of poly)
      for (const [x, y] of ring) {
        w = Math.min(w, x);
        s = Math.min(s, y);
        e = Math.max(e, x);
        n = Math.max(n, y);
      }
  return [w, s, e, n];
}
const color = [
  "match",
  ["get", "status"],
  "visited",
  "#5ae5b2",
  "wish",
  "#ffb186",
  "#f7e8bd",
];
// Keep overview labels compact, but spell out the full airport on a focused route.
const airportLabel = [
  "case",
  [
    "all",
    ["has", "airportName"],
    ["!=", ["get", "airportName"], ["get", "name"]],
  ],
  [
    "concat",
    ["get", "name"],
    "\n",
    ["get", "airportName"],
    " · ",
    ["get", "code"],
  ],
  ["concat", ["get", "name"], " · ", ["get", "code"]],
];
const instances = new WeakMap();
function mount(root, { places, onSelect, stats = false, view }) {
  instances.get(root)?.destroy();
  root.replaceChildren();
  root.classList.add("globe-atlas");
  let state = {
      scope: view?.scope === "china" ? "china" : "world",
      layer: stats ? "records" : "country",
      records: {},
      statusFilter: "all",
      selected: "",
      transit: !stats,
      railway: false,
      basemap: "satellite",
    },
    loaded = false,
    disposed = false,
    revision = 0,
    metroRevision = 0,
    geometryVersion = 0,
    lastDataKey = "",
    lastModeKey = "",
    metroKey = "",
    railLoaded = false;
  let flightView = null,
    recordsVersion = 0;
  let offline = navigator.onLine === false,
    baseFailures = 0,
    haveOfflineLand = false;
  const byId = new Map(places.map((p) => [p.id, p])),
    coarse = new Map(),
    fine = new Map(),
    metroFiles = new Map();

  let countyViewport = null,
    viewportVersion = 0,
    pendingCountyFrame = 0;
  const counties = createCountyCache(getJSON, () => {
    if (pendingCountyFrame || disposed) return;
    pendingCountyFrame = requestAnimationFrame(() => {
      pendingCountyFrame = 0;
      geometryVersion++;
      render();
    });
  });
  function shape(p) {
    if (p?.countyChunk) {
      const county = counties.geometry(p);
      if (county) return county;
    }
    if (!p?.path) return null;
    if (!coarse.has(p.id)) coarse.set(p.id, geometry(p.path));
    return fine.get(p.id) || coarse.get(p.id);
  }
  const chinaCountry = shape(byId.get("country-CN"));
  const chinaBoundary = chinaCountry && {
    type: "MultiPolygon",
    coordinates: [...chinaCountry.coordinates, ...coastalRegions.coordinates],
  };
  const geography = createScopeIndex(chinaBoundary);
  const boxScope = (box) =>
    geography.point([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
  let sourceScope = "";
  const markedOnly = () =>
    state.layer === "records" || state.statusFilter !== "all";
  const style = {
    version: 8,
    projection: { type: "globe" },
    sources: {
      satellite: {
        type: "raster",
        tiles: [
          "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution:
          "Imagery © Esri, Vantor, Earthstar Geographics, GIS User Community",
      },
      streets: {
        type: "vector",
        url: offline ? offlineTileJSON : streetTileJSON,
        attribution: "© OpenStreetMap · OpenFreeMap",
      },
      land: { type: "geojson", data: empty(), tolerance: 0.8, maxzoom: 8 },
      areas: { type: "geojson", data: empty(), tolerance: 0, maxzoom: 20 },
      pins: { type: "geojson", data: empty() },
      metro: {
        type: "geojson",
        data: empty(),
        tolerance: 0,
        maxzoom: 20,
        attribution: "OSM Subway Validator",
      },
      railwayOverview: { type: "geojson", data: empty(), tolerance: 0.8 },
      flights: { type: "geojson", data: empty(), tolerance: 0.2 },
      airports: { type: "geojson", data: empty() },
      flightHubs: { type: "geojson", data: empty() },
      flightPlane: { type: "geojson", data: empty() },
    },
    layers: [
      {
        id: "space",
        type: "background",
        paint: { "background-color": "#071323" },
      },
      {
        id: "offline-land",
        type: "fill",
        source: "land",
        layout: { visibility: offline ? "visible" : "none" },
        paint: { "fill-color": "#314f52", "fill-outline-color": "#658282" },
      },
      ...normalLayers,
      {
        id: "satellite",
        type: "raster",
        source: "satellite",
        paint: { "raster-fade-duration": 250 },
      },
      {
        id: "roads",
        type: "line",
        source: "streets",
        "source-layer": "transportation",
        minzoom: 12,
        filter: [
          "all",
          [
            "in",
            ["get", "class"],
            [
              "literal",
              ["motorway", "trunk", "primary", "secondary", "tertiary"],
            ],
          ],
          ["!=", ["geometry-type"], "Polygon"],
        ],
        paint: {
          "line-color": "#eee2be",
          "line-opacity": 0.55,
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 18, 2],
        },
      },
      {
        id: "railway-overview",
        type: "line",
        source: "railwayOverview",
        minzoom: 5,
        maxzoom: 9,
        layout: {
          visibility: "none",
          "line-cap": "round",
          "line-join": "round",
        },
        paint: {
          "line-color": "#efb652",
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1, 8, 1.6],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.9, 9, 0],
        },
      },
      {
        id: "railways",
        type: "line",
        source: "streets",
        "source-layer": "transportation",
        minzoom: 5,
        filter: ["==", ["get", "class"], "rail"],
        layout: { visibility: "none", "line-cap": "round" },
        paint: {
          "line-color": "#efb652",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            0.6,
            10,
            1.5,
            17,
            3,
          ],
        },
      },
      {
        id: "area-hit",
        type: "fill",
        source: "areas",
        paint: { "fill-opacity": 0, "fill-color": "#ffffff" },
      },
      {
        id: "area-border",
        type: "line",
        source: "areas",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": color,
          "line-opacity": [
            "case",
            ["get", "selected"],
            1,
            ["!=", ["get", "status"], ""],
            0.9,
            0.32,
          ],
          "line-width": [
            "case",
            ["get", "selected"],
            2.5,
            ["!=", ["get", "status"], ""],
            1.8,
            0.65,
          ],
        },
      },
      {
        id: "metro-casing",
        type: "line",
        source: "metro",
        filter: ["==", ["geometry-type"], "LineString"],
        minzoom: 5,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#faf7e8",
          "line-opacity": 0.7,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            2,
            10,
            4.5,
            16,
            6,
          ],
        },
      },
      {
        id: "metro-lines",
        type: "line",
        source: "metro",
        filter: ["==", ["geometry-type"], "LineString"],
        minzoom: 5,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            1,
            10,
            2.5,
            16,
            4,
          ],
        },
      },
      {
        id: "metro-stations",
        type: "circle",
        source: "metro",
        filter: ["==", ["geometry-type"], "Point"],
        minzoom: 10,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2, 15, 4],
          "circle-color": "#fff9ea",
          "circle-stroke-color": "#333b45",
          "circle-stroke-width": 1,
        },
      },
      {
        id: "metro-labels",
        type: "symbol",
        source: "metro",
        filter: ["==", ["geometry-type"], "Point"],
        minzoom: 11,
        layout: {
          "text-field": ["get", "name"],
          "text-font": font,
          "text-size": 11,
          "text-anchor": "left",
          "text-offset": [0.6, 0],
        },
        paint: {
          "text-color": "#fff",
          "text-halo-color": "#14252c",
          "text-halo-width": 1.4,
        },
      },
      {
        id: "place-labels",
        minzoom: 4,
        type: "symbol",
        source: "streets",
        "source-layer": "place",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["state", "city", "town"]],
        ],
        layout: {
          "text-field": mainlandMapLabel,
          "text-font": font,
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            1,
            11,
            8,
            13,
            14,
            16,
          ],
          "text-max-width": 8,
        },
        paint: {
          "text-color": "#fff7e9",
          "text-halo-color": "#1b2c32",
          "text-halo-width": 1.5,
        },
      },
      {
        id: "railway-stations",
        type: "symbol",
        source: "streets",
        "source-layer": "poi",
        minzoom: 11,
        filter: [
          "all",
          ["==", ["get", "class"], "railway"],
          ["==", ["get", "subclass"], "station"],
        ],
        layout: {
          visibility: "none",
          "text-field": ["coalesce", ["get", "name:zh"], ["get", "name"]],
          "text-font": font,
          "text-size": 11,
        },
        paint: {
          "text-color": "#f4f4ff",
          "text-halo-color": "#1b2c32",
          "text-halo-width": 1.5,
        },
      },
      {
        id: "flight-routes",
        type: "line",
        source: "flights",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#b4e8ef",
          "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.9, 6, 1.45],
          "line-opacity": 0.53,
        },
      },
      {
        id: "flight-focus-glow",
        type: "line",
        source: "flights",
        filter: ["==", ["get", "to"], ""],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#fdc66e",
          "line-opacity": 0.52,
          "line-width": 7,
          "line-blur": 4,
        },
      },
      {
        id: "flight-focus-line",
        type: "line",
        source: "flights",
        filter: ["==", ["get", "to"], ""],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffdb97", "line-width": 2.35 },
      },
      {
        id: "flight-airports",
        type: "circle",
        source: "airports",
        paint: {
          "circle-color": "#c7e9e9",
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            0,
            1.8,
            6,
            3.2,
          ],
          "circle-stroke-color": "#163547",
          "circle-stroke-width": 0.8,
        },
      },
      {
        id: "flight-airport-labels",
        type: "symbol",
        source: "airports",
        layout: {
          "text-field": ["step", ["zoom"], ["get", "name"], 6, airportLabel],
          "text-variable-anchor": ["left", "right", "top", "bottom"],
          "text-radial-offset": 0.6,
          "text-font": font,
          "text-size": 10,
          "text-padding": 3,
          "symbol-sort-key": ["get", "rank"],
        },
        paint: {
          "text-color": "#eef9fb",
          "text-halo-color": "#102b37",
          "text-halo-width": 1.4,
        },
      },
      {
        id: "flight-endpoint",
        type: "circle",
        source: "airports",
        filter: ["==", ["get", "code"], ""],
        paint: {
          "circle-color": "#112735",
          "circle-stroke-color": "#ffda99",
          "circle-stroke-width": 2.0,
          "circle-radius": 4.5,
        },
      },
      {
        id: "flight-endpoint-label",
        type: "symbol",
        source: "airports",
        filter: ["==", ["get", "code"], ""],
        layout: {
          "text-field": airportLabel,
          "text-max-width": 18,
          "text-font": font,
          "text-size": 13,
          "text-letter-spacing": 0.02,
          "text-offset": [0, -1.12],
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#fff6e2",
          "text-halo-color": "#182633",
          "text-halo-width": 2,
        },
      },
      {
        id: "flight-hub-aura",
        type: "circle",
        source: "flightHubs",
        paint: {
          "circle-radius": 13,
          "circle-color": "#ffc46e",
          "circle-opacity": 0.25,
          "circle-blur": 0.55,
        },
      },
      {
        id: "flight-hub",
        type: "circle",
        source: "flightHubs",
        paint: {
          "circle-color": "#ffcc73",
          "circle-radius": 5.0,
          "circle-stroke-color": "#1e2d38",
          "circle-stroke-width": 1.8,
        },
      },
      {
        id: "flight-hub-label",
        type: "symbol",
        source: "flightHubs",
        layout: {
          "text-field": [
            "step",
            ["zoom"],
            ["concat", ["get", "name"], " · ", ["get", "code"]],
            6,
            airportLabel,
          ],
          "text-max-width": 18,
          "text-font": font,
          "text-size": 13,
          "text-offset": [0, 1.15],
          "text-letter-spacing": 0.02,
          "text-padding": 2,
        },
        paint: {
          "text-color": "#ffe4af",
          "text-halo-color": "#122632",
          "text-halo-width": 2,
        },
      },
      {
        id: "flight-plane",
        type: "symbol",
        source: "flightPlane",
        layout: {
          "icon-image": "flight-plane-mark",
          "icon-size": 0.8,
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      },
      {
        id: "destination-dots",
        type: "circle",
        source: "pins",
        filter: ["!=", ["get", "kind"], "country"],
        paint: {
          "circle-color": color,
          "circle-radius": [
            "case",
            ["get", "selected"],
            7,
            ["!=", ["get", "status"], ""],
            5,
            2.5,
          ],
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#ffffff",
        },
      },
      {
        id: "destination-names",
        type: "symbol",
        source: "pins",
        layout: {
          "text-field": ["get", "label"],
          "icon-image": ["get", "flag"],
          "icon-optional": true,
          "icon-size": 0.7,
          "text-font": font,
          "text-size": 12,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
          "symbol-sort-key": [
            "case",
            ["get", "selected"],
            0,
            ["!=", ["get", "status"], ""],
            1,
            2,
          ],
        },
        paint: {
          "text-color": "#fff7e9",
          "text-halo-color": "#152d33",
          "text-halo-width": 1.5,
        },
      },
    ],
  };
  if (offline) {
    for (const layer of style.layers) {
      if (
        layer.source === "satellite" ||
        layer.source === "streets" ||
        layer.id.startsWith("normal-")
      ) {
        layer.layout = { ...layer.layout, visibility: "none" };
      }
    }
  }
  let map;
  try {
    map = new maplibregl.Map({
      container: root,
      style,
      center: view?.center || (state.scope === "china" ? [104, 35] : [15, 30]),
      zoom: view?.zoom ?? (state.scope === "china" ? 2.5 : 0.8),
      maxZoom: 19,
      minZoom: 0,
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      maxTileCacheSize: 80,
      attributionControl: { compact: true },
      canvasContextAttributes: { antialias: true },
      renderWorldCopies: false,
    });
  } catch (error) {
    root.textContent =
      "设备未能启动立体地图，请在 Safari 中开启 WebGL 并重新打开。";
    throw error;
  }
  map.touchZoomRotate.disableRotation();
  map.dragRotate.disable();
  map.touchPitch.disable();
  map.keyboard.disableRotation();
  const note = document.createElement("div");
  note.className = "offline-map-note";
  note.setAttribute("role", "status");
  const message = document.createElement("span"),
    retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "重试";
  note.append(message, retry);
  root.append(note);
  const countyNote = document.createElement("div");
  countyNote.className = "offline-map-note county-map-note";
  countyNote.setAttribute("role", "status");
  countyNote.hidden = true;
  const countyMessage = document.createElement("span"),
    retryCounty = document.createElement("button");
  retryCounty.type = "button";
  retryCounty.textContent = "重试";
  retryCounty.onclick = () => {
    counties.retry();
    updateCountyNotice();
  };
  countyNote.append(countyMessage, retryCounty);
  root.append(countyNote);
  function updateCountyNotice() {
    const overview = isProvinceOverview(state.layer, map.getZoom());
    const status = counties.status();
    countyNote.hidden =
      offline ||
      flightView ||
      markedOnly() ||
      (state.layer !== "county" &&
        !(state.layer === "prefecture" && overview)) ||
      (!overview && status === "ready");
    if (countyNote.hidden) return;
    countyMessage.textContent = overview
      ? state.layer === "prefecture"
        ? "点选省份或放大地图，展开地级市"
        : "点选省份或放大地图，展开区县"
      : status === "error"
        ? "部分区县边界暂时无法载入，可点选地名标记"
        : "正在载入区县边界…";
    retryCounty.hidden = overview || status !== "error";
  }
  function updateNotice() {
    note.hidden = !offline;
    updateCountyNotice();
    message.textContent =
      navigator.onLine === false
        ? "离线地图 · 显示本机边界与地点"
        : "底图暂时无法载入 · 显示本机边界与地点";
    retry.hidden = navigator.onLine === false;
  }
  function connectivityChanged() {
    baseFailures = 0;
    offline = navigator.onLine === false;
    updateNotice();
    if (!offline) {
      map.getSource("streets")?.setUrl(streetTileJSON);
      counties.retry();
    }
    render();
  }
  retry.onclick = connectivityChanged;
  window.addEventListener("offline", connectivityChanged);
  window.addEventListener("online", connectivityChanged);
  updateNotice();
  // Browsers can report "online" even when the tile server cannot be reached.
  map.on("error", (e) => {
    const activeBase = state.basemap === "normal" ? "streets" : "satellite";
    if (disposed || offline || e.sourceId !== activeBase) return;
    if (e.error?.status === 404 || e.error?.name === "AbortError") return;
    if (
      ++baseFailures >= 3 ||
      (e.sourceId === "streets" && !e.tile && state.basemap === "normal")
    ) {
      offline = true;
      updateNotice();
      render();
    }
  });
  map.on("sourcedata", (e) => {
    if (
      !offline &&
      e.tile &&
      e.sourceId === (state.basemap === "normal" ? "streets" : "satellite")
    )
      baseFailures = 0;
  });
  const observer = new ResizeObserver(() => {
    if (!disposed) map.resize();
  });
  observer.observe(root);
  const reduced = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function listed() {
    return visiblePlaces(byId, state, map.getZoom(), countyViewport);
  }

  // Filter the annotations using the country's real multipolygon. The underlying
  // satellite and physical map stay continuous across political borders.
  const scopedLayers = style.layers
    .filter(
      (layer) =>
        layer.id.startsWith("metro-") ||
        [
          "place-labels",
          "railways",
          "railway-overview",
          "railway-stations",
        ].includes(layer.id),
    )
    .map(({ id, filter }) => ({ id, filter }));
  let geographicWindow, windowScope, filterKey;
  function updateSourceScope() {
    if (!loaded || disposed || !chinaBoundary) return;
    if (sourceScope !== state.scope) {
      sourceScope = state.scope;
      for (const { id, filter } of scopedLayers) {
        if (!id.startsWith("metro-") && id !== "railway-overview") continue;
        const rule = ["==", ["get", "scope"], state.scope];
        map.setFilter(id, filter ? ["all", filter, rule] : rule);
      }
    }
    // Most street tiles are wholly inside or outside China. Only ask a vector
    // worker to evaluate the outline when the map actually straddles a border.
    const bounds = viewportBounds(map.getBounds());
    if (
      !containsBounds(geographicWindow, bounds) ||
      geographicWindow[2] - geographicWindow[0] > (bounds[2] - bounds[0]) * 2
    ) {
      geographicWindow = bufferBounds(bounds);
      windowScope = geography.extent(geographicWindow);
    }
    const key = [windowScope, state.scope].join("|");
    if (key === filterKey) return;
    filterKey = key;
    const rule =
      windowScope === "mixed"
        ? state.scope === "china"
          ? ["within", chinaBoundary]
          : ["!", ["within", chinaBoundary]]
        : windowScope === state.scope
          ? null
          : ["==", 1, 0];
    for (const { id, filter } of scopedLayers) {
      if (id.startsWith("metro-") || id === "railway-overview") continue;
      map.setFilter(
        id,
        rule && filter ? ["all", filter, rule] : rule || filter || null,
      );
    }
  }
  function render() {
    if (!loaded || disposed) return;
    const modeKey = [
      state.scope,
      state.layer,
      state.basemap,
      state.transit,
      state.railway,
      Boolean(flightView),
      offline,
    ].join("|");
    if (modeKey !== lastModeKey) {
      lastModeKey = modeKey;
      const normal = state.basemap === "normal" && !offline;
      map.setLayoutProperty(
        "offline-land",
        "visibility",
        offline ? "visible" : "none",
      );
      if (offline && !haveOfflineLand) {
        haveOfflineLand = true;
        const countries = places.filter((p) => p.type === "country" && p.path);
        map
          .getSource("land")
          .setData(collection(countries.map((p) => feature(shape(p)))));
      }
      updateSourceScope();
      const displayScope = flightView ? "world" : state.scope;
      if (root.dataset.scope !== displayScope)
        map.setProjection({
          type: displayScope === "china" ? "mercator" : "globe",
        });
      root.dataset.scope = displayScope;
      // Province names are supplied by the selectable overview. Delay the extra
      // basemap city labels consistently across provinces, including Hainan.
      map.setLayerZoomRange(
        "place-labels",
        state.scope === "china" &&
          ["county", "prefecture"].includes(state.layer)
          ? 6
          : 4,
        24,
      );
      map.setLayoutProperty(
        "satellite",
        "visibility",
        offline || normal ? "none" : "visible",
      );
      for (const layer of normalLayers)
        map.setLayoutProperty(
          layer.id,
          "visibility",
          normal ? "visible" : "none",
        );
      for (const id of [
        "destination-dots",
        "destination-names",
        "area-hit",
        "area-border",
        "place-labels",
        "roads",
      ]) {
        map.setLayoutProperty(
          id,
          "visibility",
          flightView || (offline && (id === "place-labels" || id === "roads"))
            ? "none"
            : "visible",
        );
      }
      map.setPaintProperty(
        "satellite",
        "raster-saturation",
        flightView ? -0.54 : 0,
      );
      map.setPaintProperty(
        "satellite",
        "raster-brightness-max",
        flightView ? 0.64 : 1,
      );
      if (flightView) styleFlights();
      for (const id of ["railways", "railway-overview", "railway-stations"])
        map.setLayoutProperty(
          id,
          "visibility",
          state.railway &&
            !flightView &&
            (!offline || id === "railway-overview")
            ? "visible"
            : "none",
        );
      for (const id of [
        "metro-casing",
        "metro-lines",
        "metro-stations",
        "metro-labels",
      ])
        map.setLayoutProperty(
          id,
          "visibility",
          state.transit && !flightView ? "visible" : "none",
        );
      for (const id of ["place-labels", "destination-names"]) {
        map.setPaintProperty(id, "text-color", normal ? "#213f4b" : "#fff7e9");
        map.setPaintProperty(
          id,
          "text-halo-color",
          normal ? "#fffdf6" : "#152d33",
        );
      }
      if (state.railway && !flightView && !railLoaded) {
        railLoaded = true;
        getJSON("./railways-overview.json")
          .then((data) => {
            if (!disposed)
              map
                .getSource("railwayOverview")
                .setData(splitRailByScope(data, geography.point));
          })
          .catch(() => {
            railLoaded = false;
          });
      }
    }
    if (flightView) {
      counties.visible([]);
      countyNote.hidden = true;
      return;
    }
    const countyDetail = map.getZoom() >= countyDetailZoom;
    const overview =
      !markedOnly() && isProvinceOverview(state.layer, map.getZoom());
    if ((state.layer === "county" || markedOnly()) && countyDetail) {
      const box = viewportBounds(map.getBounds());
      // At closer scales drop the previously loaded large window, even if it contains this one.
      if (
        !containsBounds(countyViewport, box) ||
        countyViewport[2] - countyViewport[0] > (box[2] - box[0]) * 2
      ) {
        countyViewport = bufferBounds(box);
        viewportVersion++;
      }
    }
    const band = Math.min(5, Math.floor(map.getZoom()));
    const key = [
      state.scope,
      state.layer,
      state.statusFilter,
      state.selected,
      recordsVersion,
      geometryVersion,
      viewportVersion,
      countyDetail,
      overview,
      band,
    ].join("|");
    if (key === lastDataKey) return;
    lastDataKey = key;
    const polygons = [],
      points = [];
    const candidates = listed();
    // Country-scale records use center marks. Detailed packets are downloaded only in view.
    const inRange = (p) =>
      p.countyChunk &&
      countyDetail &&
      countyViewport &&
      intersectsBounds(p.bbox, countyViewport);
    counties.visible(candidates.filter(inRange).map((p) => p.countyChunk));
    updateCountyNotice();
    for (const p of candidates) {
      const drill = overview;
      const countyPin = p.countyChunk && !inRange(p);
      const props = {
        id: p.id,
        name: p.name,
        kind: p.type,
        status: drill ? "" : state.records[p.id]?.status || "",
        drill,
        selected: state.selected === p.id,
        label: p.name,
        flag:
          p.type === "country" && /^[A-Z]{2}$/.test(p.countryCode)
            ? "flag-" + p.countryCode
            : "",
      };
      // Cities are point destinations even when they also have an administrative record.
      const cityPoint = !markedOnly() && state.layer === "city";
      const g = cityPoint || countyPin ? null : shape(p);
      if (g) polygons.push(feature(g, props));
      if (
        (p.type === "country" && (p.labelRank || 5) <= Math.max(2, band + 1)) ||
        (!g && p.type !== "country") ||
        (!markedOnly() && state.layer === "county" && countyDetail) ||
        drill ||
        props.status ||
        props.selected ||
        (p.type !== "country" && band > 4)
      )
        points.push(
          feature({ type: "Point", coordinates: [+p.lon, +p.lat] }, props),
        );
    }
    map.getSource("areas").setData(collection(polygons));
    map.getSource("pins").setData(collection(points));
  }
  function overlaps(box) {
    const b = map.getBounds();
    return (
      box[2] >= b.getWest() &&
      box[0] <= b.getEast() &&
      box[3] >= b.getSouth() &&
      box[1] <= b.getNorth()
    );
  }
  async function fetchDetail(file) {
    if (detailed.has(file)) return detailed.get(file);
    if (!pending.has(file))
      pending.set(
        file,
        getJSON(file)
          .then((data) => {
            detailed.set(file, data);
            if (detailed.size > 12)
              detailed.delete(detailed.keys().next().value);
            return data;
          })
          .finally(() => pending.delete(file)),
      );
    return pending.get(file);
  }
  async function refine() {
    if (
      !loaded ||
      disposed ||
      flightView ||
      ["city", "county", "sight"].includes(state.layer) ||
      map.getZoom() < 4
    )
      return;
    const token = ++revision;
    try {
      const index = await detailIndex();
      const list = listed().filter(
        (p) =>
          !fine.has(p.id) && (p.id === state.selected || map.getZoom() >= 6),
      );
      const ids = new Set(list.map((p) => p.id)),
        worldIds = new Set(list.flatMap((p) => p.worldIds || []));
      const entries = [
        ...index.world.filter((e) => worldIds.has(e.id)),
        ...index.regions.filter((e) => ids.has(e.id)),
        ...index.prefectures.filter((e) => ids.has(e.id)),
      ]
        .filter((e) => overlaps(e.bbox))
        .slice(0, 24);
      const files = [...new Set(entries.map((e) => e.file))];
      let changed = false;
      for (let i = 0; i < files.length; i += 2) {
        const data = await Promise.all(files.slice(i, i + 2).map(fetchDetail));
        if (disposed || token !== revision) {
          if (changed && !disposed) {
            geometryVersion++;
            render();
          }
          return;
        }
        const wanted = new Set(entries.map((e) => e.id));
        for (const chunk of data)
          for (const [id, path] of Object.entries(chunk))
            if (ids.has(id) && wanted.has(id) && !fine.has(id)) {
              fine.set(id, geometry(path));
              changed = true;
            }
      }
      for (const p of list.filter((p) => p.worldIds)) {
        const paths = p.worldIds
          .map((id) => {
            const meta = index.world.find((e) => e.id === id);
            return meta && detailed.get(meta.file)?.[id];
          })
          .filter(Boolean);
        if (paths.length === p.worldIds.length) {
          fine.set(p.id, geometry(paths.join("")));
          changed = true;
        }
      }
      if (changed) {
        geometryVersion++;
        render();
      }
    } catch (error) {
      console.warn("Detailed boundaries unavailable", error.message);
    }
  }
  async function metros() {
    if (
      !loaded ||
      !state.transit ||
      disposed ||
      flightView ||
      map.getZoom() < 5
    )
      return;
    const token = ++metroRevision;
    try {
      const index = await metroIndex();
      const files = index
        .filter(([, boxes]) =>
          boxes.some((box) => overlaps(box) && boxScope(box) === state.scope),
        )
        .map(([file]) => file);
      const key = files.join("|");
      if (key === metroKey) return;
      await Promise.all(
        files.map(async (file) => {
          if (!metroFiles.has(file))
            metroFiles.set(
              file,
              getJSON(file)
                .then((cities) =>
                  collection(
                    cities.flatMap(([, box, lines, stations]) => {
                      const scope = boxScope(box);
                      return [
                        ...lines.map(([, color, ref, line]) =>
                          feature(
                            {
                              type: "LineString",
                              coordinates: decodeLine(line),
                            },
                            { scope, color: color || "#999fa3", ref },
                          ),
                        ),
                        ...stations.map(([lon, lat, name]) =>
                          feature(
                            { type: "Point", coordinates: [lon, lat] },
                            { scope, name },
                          ),
                        ),
                      ];
                    }),
                  ),
                )
                .catch((error) => {
                  metroFiles.delete(file);
                  throw error;
                }),
            );
          await metroFiles.get(file);
        }),
      );
      if (disposed || token !== metroRevision) return;
      const data = await Promise.all(files.map((file) => metroFiles.get(file)));
      metroKey = key;
      map
        .getSource("metro")
        .setData(collection(data.flatMap((d) => d.features)));
      for (const file of metroFiles.keys())
        if (metroFiles.size > 6 && !files.includes(file))
          metroFiles.delete(file);
    } catch (error) {
      console.warn("Metro network unavailable", error.message);
    }
  }
  function reset() {
    if (flightView) {
      focusFlight(null);
      return;
    }
    map.flyTo({
      center: state.scope === "china" ? [104, 35] : [15, 30],
      zoom: state.scope === "china" ? 2.5 : 0.8,
      pitch: 0,
      bearing: 0,
      padding: 0,
      duration: reduced() ? 0 : 800,
    });
  }
  function focus(id, { street = false } = {}) {
    const p = byId.get(id);
    if (!p || !placeInScope(p, state.scope)) return;
    state.selected = id;
    render();
    let g = shape(p);
    if (p.type === "country" && g) {
      const candidates = g.coordinates.map((poly) => ({
        poly,
        b: boundsOf({ coordinates: [poly] }),
      }));
      candidates.sort(
        (a, b) =>
          (b.b[2] - b.b[0]) *
            (b.b[3] - b.b[1]) *
            Math.cos(((b.b[1] + b.b[3]) * Math.PI) / 360) -
          (a.b[2] - a.b[0]) *
            (a.b[3] - a.b[1]) *
            Math.cos(((a.b[1] + a.b[3]) * Math.PI) / 360),
      );
      g = { type: "MultiPolygon", coordinates: [candidates[0].poly] };
    }
    const padding = {
      top: 145,
      bottom: root.clientHeight > 600 ? 260 : 70,
      left: 35,
      right: 35,
    };
    let target = {
      center: [+p.lon, +p.lat],
      zoom: street ? 15 : p.type === "sight" ? 13 : 10,
    };
    if (
      (g || p.countyChunk) &&
      !street &&
      (p.type === "country" || state.layer !== "city")
    ) {
      const b = p.countyChunk ? p.bbox : boundsOf(g);
      if (b[2] - b[0] < 300) {
        // Compute a stable extent fit even while the globe is facing another continent.
        const mercY = (lat) =>
          Math.log(
            Math.tan(
              Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360,
            ),
          );
        const y1 = mercY(b[1]),
          y2 = mercY(b[3]);
        const width = Math.max(
          100,
          root.clientWidth - padding.left - padding.right,
        );
        const height = Math.max(
          100,
          root.clientHeight - padding.top - padding.bottom,
        );
        const zx = Math.log2(
          width / (512 * Math.max(0.00001, (b[2] - b[0]) / 360)),
        );
        const zy = Math.log2(
          height / (512 * Math.max(0.00001, (y2 - y1) / (2 * Math.PI))),
        );
        target = {
          center: [
            (b[0] + b[2]) / 2,
            ((2 * Math.atan(Math.exp((y1 + y2) / 2)) - Math.PI / 2) * 180) /
              Math.PI,
          ],
          zoom: Math.max(
            0,
            Math.min(zx, zy, p.type === "country" ? 5 : 11) - 0.15,
          ),
        };
      }
    }
    map.flyTo({
      ...target,
      padding,
      retainPadding: false,
      duration: reduced() ? 0 : 1000,
      curve: 1.45,
      pitch: 0,
      bearing: 0,
      essential: false,
    });
  }
  function styleFlights() {
    if (!loaded || !flightView) return;
    const light = !offline && state.basemap === "normal",
      data = flightView.data,
      destination = flightView.destination;
    const domestic = data.mode === "domestic";
    const ink = light
      ? domestic
        ? "#246b77"
        : "#4d588b"
      : domestic
        ? "#a5ddd2"
        : "#c7cdf7";
    const accent = light ? "#ab501d" : "#ffdb97";
    map.setPaintProperty("flight-routes", "line-color", ink);
    map.setPaintProperty(
      "flight-routes",
      "line-opacity",
      destination
        ? 0.12
        : Math.max(
            0.28,
            Math.min(0.65, 4.4 / Math.sqrt(data.routes.features.length || 1)),
          ),
    );
    map.setPaintProperty(
      "flight-airports",
      "circle-color",
      light ? "#fffdf5" : "#dbeef2",
    );
    map.setPaintProperty(
      "flight-airports",
      "circle-stroke-color",
      light ? ink : "#263b48",
    );
    map.setPaintProperty(
      "flight-airports",
      "circle-opacity",
      destination ? 0.34 : 0.95,
    );
    map.setPaintProperty(
      "flight-airports",
      "circle-stroke-opacity",
      destination ? 0.25 : 0.9,
    );
    map.setPaintProperty(
      "flight-airport-labels",
      "text-color",
      light ? "#304f62" : "#ecf4f7",
    );
    map.setPaintProperty(
      "flight-airport-labels",
      "text-halo-color",
      light ? "#fffcf7" : "#122632",
    );
    map.setLayoutProperty(
      "flight-airport-labels",
      "visibility",
      destination ? "none" : "visible",
    );
    map.setPaintProperty("flight-focus-line", "line-color", accent);
    map.setPaintProperty("flight-endpoint", "circle-stroke-color", accent);
    for (const id of ["flight-focus-line", "flight-focus-glow"])
      map.setFilter(id, ["==", ["get", "to"], destination || ""]);
    for (const id of ["flight-endpoint", "flight-endpoint-label"])
      map.setFilter(id, ["==", ["get", "code"], destination || ""]);
  }
  function frameFlights() {
    const { data, center, destination } = flightView;
    const selected =
      destination &&
      data.routes.features.find((route) => route.properties.to === destination);
    const coords = selected
      ? selected.geometry.coordinates.flat()
      : data.airports.features.map((airport) => airport.geometry.coordinates);
    const home = data.origins.features[0]?.geometry.coordinates || center;
    // Unwrap around the departure meridian to fit Pacific networks without jumping to Europe.
    const wrap = (lon) => ((lon + 540) % 360) - 180;
    const xs = [
      home[0],
      ...coords.map(([lon]) => home[0] + wrap(lon - home[0])),
    ];
    const ys = [home[1], ...coords.map(([, lat]) => lat)];
    const west = Math.min(...xs),
      east = Math.max(...xs),
      south = Math.min(...ys),
      north = Math.max(...ys);
    const padding = {
      top: Math.min(145, Math.round(root.clientHeight * 0.18)),
      bottom: Math.min(185, Math.round(root.clientHeight * 0.22)),
      left: 25,
      right: 25,
    };
    const width = Math.max(90, root.clientWidth - 50),
      height = Math.max(90, root.clientHeight - padding.top - padding.bottom);
    let target;
    if (east - west > 150 && !selected) {
      target = {
        center: home,
        zoom: Math.max(
          0.2,
          Math.min(2.4, Math.log2(Math.min(width, height) / 160)),
        ),
      };
    } else {
      const mercY = (lat) =>
        Math.log(
          Math.tan(
            Math.PI / 4 + (Math.max(-83, Math.min(83, lat)) * Math.PI) / 360,
          ),
        );
      const top = mercY(north),
        bottom = mercY(south);
      const zx = Math.log2(
        width / (512 * Math.max(0.001, (east - west) / 360)),
      );
      const zy = Math.log2(
        height / (512 * Math.max(0.001, (top - bottom) / (2 * Math.PI))),
      );
      target = {
        center: [
          wrap((east + west) / 2),
          ((2 * Math.atan(Math.exp((top + bottom) / 2)) - Math.PI / 2) * 180) /
            Math.PI,
        ],
        zoom: Math.min(
          selected ? 8 : 6,
          Math.max(0.55, Math.min(zx, zy) - 0.15),
        ),
      };
      if (!coords.length) target = { center: home, zoom: 4 };
    }
    map.flyTo({
      ...target,
      padding,
      retainPadding: false,
      pitch: 0,
      bearing: 0,
      duration: reduced() ? 0 : 760,
    });
  }
  function focusFlight(code) {
    if (!flightView || !loaded) return;
    const route =
      code &&
      flightView.data.routes.features.find((f) => f.properties.to === code);
    flightView.destination = route ? code : null;
    const planes = [];
    if (route) {
      const path = route.geometry.coordinates.flat(),
        half = Math.floor(path.length / 2);
      const current = path[half],
        next = path[Math.min(path.length - 1, half + 1)];
      const rad = Math.PI / 180,
        dl = (next[0] - current[0]) * rad,
        lat = current[1] * rad,
        lat2 = next[1] * rad;
      const bearing =
        Math.atan2(
          Math.sin(dl) * Math.cos(lat2),
          Math.cos(lat) * Math.sin(lat2) -
            Math.sin(lat) * Math.cos(lat2) * Math.cos(dl),
        ) / rad;
      planes.push(
        feature({ type: "Point", coordinates: current }, { bearing }),
      );
    }
    map.getSource("flightPlane").setData(collection(planes));
    styleFlights();
    frameFlights();
  }
  function showFlights(data, center, options = {}) {
    flightView = {
      data,
      center,
      onDestination: options.onDestination,
      destination: null,
    };
    if (!loaded) return;
    map.getSource("flights").setData(data.routes);
    map.getSource("airports").setData(data.airports);
    map.getSource("flightHubs").setData(data.origins);
    map.getSource("flightPlane").setData(empty());
    render();
    styleFlights();
    frameFlights();
  }
  function clearFlights() {
    if (!flightView) return;
    flightView = null;
    if (!loaded) return;
    for (const id of ["flights", "airports", "flightHubs", "flightPlane"])
      map.getSource(id).setData(empty());
    render();
    metros();
  }
  function hitFlight(point) {
    const radius = 10;
    const hits = map.queryRenderedFeatures(
      [
        [point.x - radius, point.y - radius],
        [point.x + radius, point.y + radius],
      ],
      {
        layers: ["flight-airports", "flight-airport-labels", "flight-endpoint"],
      },
    );
    if (!hits.length) return null;
    // Nearby points often overlap at world scale. Pick the nearest screen coordinate.
    return hits
      .map((hit) => {
        const p = map.project(hit.geometry.coordinates);
        return {
          code: hit.properties.code,
          distance: Math.hypot(p.x - point.x, p.y - point.y),
        };
      })
      .sort((a, b) => a.distance - b.distance)[0].code;
  }
  // The application layers only require a parsed style. Waiting for "load" blocks
  // offline marks on remote tile requests during a cold start or network transition.
  map.once("style.load", () => {
    if (disposed) return;
    loaded = true;
    const flagCanvas = document.createElement("canvas");
    flagCanvas.width = 64;
    flagCanvas.height = 48;
    const flagContext = flagCanvas.getContext("2d");
    flagContext.font = "40px system-ui";
    flagContext.textAlign = "center";
    flagContext.textBaseline = "middle";
    for (const p of places.filter(
      (p) => p.type === "country" && /^[A-Z]{2}$/.test(p.countryCode),
    )) {
      const id = "flag-" + p.countryCode;
      if (map.hasImage(id)) continue;
      flagContext.clearRect(0, 0, 64, 48);
      flagContext.fillText(
        String.fromCodePoint(
          ...[...p.countryCode].map((c) => 127397 + c.charCodeAt(0)),
        ),
        32,
        25,
      );
      map.addImage(id, flagContext.getImageData(0, 0, 64, 48), {
        pixelRatio: 2,
      });
    }
    const plane = document.createElement("canvas");
    plane.width = plane.height = 48;
    const ctx = plane.getContext("2d");
    const silhouette = new Path2D(
      "M24 3 Q26 4 26.5 10 L27 18 L42 28 L42 31 L27 26 L26 36 L32 41 L32 43 L24 40 L16 43 L16 41 L22 36 L21 26 L6 31 L6 28 L21 18 L21.5 10 Q22 4 24 3 Z",
    );
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#182b35";
    ctx.fillStyle = "#fff4d7";
    ctx.stroke(silhouette);
    ctx.fill(silhouette);
    map.addImage("flight-plane-mark", ctx.getImageData(0, 0, 48, 48), {
      pixelRatio: 2,
    });
    if (flightView)
      showFlights(flightView.data, flightView.center, {
        onDestination: flightView.onDestination,
      });
    else render();
    refine();
    metros();
  });
  map.on("move", updateSourceScope);
  map.on("moveend", () => {
    render();
    refine();
    metros();
  });
  map.on("click", (e) => {
    if (flightView) {
      const code = hitFlight(e.point);
      if (code) {
        focusFlight(code);
        flightView.onDestination?.(code);
      }
      return;
    }
    const hits = map.queryRenderedFeatures(e.point, {
      layers: ["destination-dots", "destination-names", "area-hit"],
    });
    if (!hits.length) return;
    // A neighboring label may overlap the polygon being tapped at district scale.
    const polygon =
      !markedOnly() &&
      state.layer === "county" &&
      map.getZoom() >= countyDetailZoom &&
      hits.find((hit) => hit.layer.id === "area-hit");
    const target = polygon || hits[0];
    if (target.properties.drill === true) {
      map.flyTo({
        center: e.lngLat,
        zoom: Math.max(
          state.layer === "prefecture"
            ? prefectureDetailZoom + 1
            : countyDetailZoom + 1,
          map.getZoom() + 1.6,
        ),
        duration: reduced() ? 0 : 700,
      });
      return;
    }
    onSelect?.(target.properties.id);
  });
  map.on("mousemove", (e) => {
    if (map.isMoving()) return;
    if (flightView) {
      map.getCanvas().style.cursor = hitFlight(e.point) ? "pointer" : "";
      return;
    }
    map.getCanvas().style.cursor = map.queryRenderedFeatures(e.point, {
      layers: ["destination-dots", "area-hit"],
    }).length
      ? "pointer"
      : "";
  });
  const instance = {
    update(next) {
      if (disposed) return;
      if (Number.isFinite(next.recordsVersion))
        recordsVersion = next.recordsVersion;
      else if (next.records && next.records !== state.records) recordsVersion++;
      const changed = next.scope && next.scope !== state.scope;
      const switchBase = next.basemap && next.basemap !== state.basemap;
      state = { ...state, ...next };
      if (switchBase && offline && navigator.onLine !== false)
        connectivityChanged();
      render();
      if (changed) reset();
      refine();
      metros();
    },
    getView() {
      if (disposed || flightView) return null;
      const { lng, lat } = map.getCenter();
      return { center: [lng, lat], zoom: map.getZoom(), scope: state.scope };
    },
    focus,
    reset,
    showFlights,
    focusFlight,
    clearFlights,
    zoom(k) {
      map.zoomTo(map.getZoom() + Math.log2(k), { duration: 300 });
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      window.removeEventListener("online", connectivityChanged);
      window.removeEventListener("offline", connectivityChanged);
      note.remove();
      countyNote.remove();
      cancelAnimationFrame(pendingCountyFrame);
      counties.destroy();
      map.remove();
      instances.delete(root);
      delete root.dataset.scope;
    },
  };
  instances.set(root, instance);
  return instance;
}
window.TravelMap = { mount };
