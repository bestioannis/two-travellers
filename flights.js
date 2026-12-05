import { placeInScope } from "./county-map.js";
let networkPromise;
const normalize = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ city$|市$/g, "")
    .replace(/[^a-z0-9\u3400-\u9fff]/g, "");
const radians = (value) => (value * Math.PI) / 180;
function distance(a, b) {
  const dlat = radians(b[1] - a[1]),
    dlon = radians(b[0] - a[0]);
  return (
    6371 *
    2 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(dlat / 2) ** 2 +
            Math.cos(radians(a[1])) *
              Math.cos(radians(b[1])) *
              Math.sin(dlon / 2) ** 2,
        ),
      ),
    )
  );
}
// Airport systems which serve the named city, including shared gateways and outlying airports.
const gateways = {
  CN: {
    重庆: ["CKG"],
    北京: ["PEK", "PKX"],
    上海: ["SHA", "PVG"],
    成都: ["TFU", "CTU"],
    深圳: ["SZX"],
    广州: ["CAN"],
    西安: ["XIY"],
    杭州: ["HGH"],
    厦门: ["XMN"],
    南京: ["NKG"],
    海口: ["HAK"],
    三亚: ["SYX"],
    昆明: ["KMG"],
    武汉: ["WUH"],
    长沙: ["CSX"],
    贵阳: ["KWE"],
    南宁: ["NNG"],
    南昌: ["KHN"],
    天津: ["TSN"],
    青岛: ["TAO"],
    济南: ["TNA"],
    郑州: ["CGO"],
    合肥: ["HFE"],
    福州: ["FOC"],
    宁波: ["NGB"],
    温州: ["WNZ"],
    无锡: ["WUX"],
    常州: ["CZX"],
    桂林: ["KWL"],
    拉萨: ["LXA"],
    林芝: ["LZY"],
    乌鲁木齐: ["URC"],
    西宁: ["XNN"],
    兰州: ["LHW"],
    银川: ["INC"],
    太原: ["TYN"],
    石家庄: ["SJW"],
    呼和浩特: ["HET"],
    沈阳: ["SHE"],
    大连: ["DLC"],
    长春: ["CGQ"],
    哈尔滨: ["HRB"],
    丽江: ["LJG"],
    大理: ["DLU"],
    珠海: ["ZUH"],
    张家界: ["DYG"],
    黄山: ["TXN"],
    敦煌: ["DNH"],
  },
  HK: { 香港: ["HKG"] },
  MO: { 澳门: ["MFM"] },
  TW: { 台北: ["TPE", "TSA"], 高雄: ["KHH"], 台中: ["RMQ"] },
  JP: {
    东京: ["HND", "NRT"],
    大阪: ["KIX", "ITM", "UKB"],
    京都: ["ITM", "KIX"],
    札幌: ["CTS", "OKD"],
  },
  KR: { 首尔: ["ICN", "GMP"] },
  TH: { 曼谷: ["BKK", "DMK"] },
  MY: { 吉隆坡: ["KUL", "SZB"] },
  GB: { 伦敦: ["LHR", "LGW", "STN", "LTN", "LCY", "SEN"] },
  FR: { 巴黎: ["CDG", "ORY", "BVA"] },
  US: {
    纽约: ["JFK", "LGA", "EWR"],
    芝加哥: ["ORD", "MDW"],
    华盛顿: ["DCA", "IAD", "BWI"],
    休斯敦: ["IAH", "HOU"],
    达拉斯: ["DFW", "DAL"],
  },
  CA: { 多伦多: ["YYZ", "YTZ"] },
  IT: { 米兰: ["MXP", "LIN", "BGY"], 罗马: ["FCO", "CIA"] },
  TR: { 伊斯坦布尔: ["IST", "SAW"] },
  SE: { 斯德哥尔摩: ["ARN", "BMA", "NYO", "VST"] },
  AR: { 布宜诺斯艾利斯: ["EZE", "AEP"] },
  BR: { 圣保罗: ["GRU", "CGH", "VCP"], 里约热内卢: ["GIG", "SDU"] },
};
function airportMarket(place) {
  if (place.taiwan) return "TW";
  if (place.countryCode === "CN" && place.name === "香港") return "HK";
  if (place.countryCode === "CN" && place.name === "澳门") return "MO";
  return place.countryCode;
}
export function knownAirportCodes(place) {
  return gateways[airportMarket(place)]?.[place.name.replace(/市$/, "")] || [];
}
const localizedGateways = new Map();
for (const cities of Object.values(gateways)) {
  for (const [city, codes] of Object.entries(cities)) {
    for (const code of codes)
      if (!localizedGateways.has(code)) localizedGateways.set(code, city);
  }
}
function arc(from, to) {
  const vector = ([lon, lat]) => [
    Math.cos(radians(lat)) * Math.cos(radians(lon)),
    Math.cos(radians(lat)) * Math.sin(radians(lon)),
    Math.sin(radians(lat)),
  ];
  const a = vector(from),
    b = vector(to),
    angle = Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          a.reduce((sum, v, i) => sum + v * b[i], 0),
        ),
      ),
    ),
    sin = Math.sin(angle),
    segments = [[]];
  const steps = Math.max(12, Math.ceil(angle * 36));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      wa = sin > 1e-6 ? Math.sin((1 - t) * angle) / sin : 1 - t,
      wb = sin > 1e-6 ? Math.sin(t * angle) / sin : t,
      v = a.map((x, j) => x * wa + b[j] * wb);
    const p = [
      (Math.atan2(v[1], v[0]) * 180) / Math.PI,
      (Math.atan2(v[2], Math.hypot(v[0], v[1])) * 180) / Math.PI,
    ];
    let line = segments.at(-1),
      prev = line.at(-1);
    if (prev && Math.abs(p[0] - prev[0]) > 180) {
      const sign = prev[0] > 0 ? 1 : -1,
        other = p[0] + sign * 360,
        f = (sign * 180 - prev[0]) / (other - prev[0]),
        lat = prev[1] + f * (p[1] - prev[1]);
      line.push([sign * 180, lat]);
      line = [[-sign * 180, lat]];
      segments.push(line);
    }
    line.push(p);
  }
  return {
    type: "MultiLineString",
    coordinates: segments.filter((line) => line.length > 1),
  };
}
const collection = (features) => ({ type: "FeatureCollection", features });
function point(code, name, coordinates, properties = {}) {
  return {
    type: "Feature",
    properties: { code, name, ...properties },
    geometry: { type: "Point", coordinates },
  };
}
function identifyAirports(place, airports) {
  const market = airportMarket(place),
    center = [+place.lon, +place.lat];
  const explicit = knownAirportCodes(place).filter(
    (code) =>
      airports[code] && distance(center, airports[code].slice(3, 5)) <= 150,
  );
  if (explicit.length) return explicit;
  const local = Object.entries(airports)
    .filter(([, a]) => a[2] === market)
    .map(([code, a]) => ({ code, a, km: distance(center, a.slice(3, 5)) }))
    .filter(({ km }) => km <= 120)
    .sort((a, b) => a.km - b.km);
  const names = new Set(
    [place.alias, place.name].filter(Boolean).map(normalize),
  );
  const matched = local.filter(
    ({ a }) =>
      names.has(normalize(a[1])) || (a[6] && names.has(normalize(a[6]))),
  );
  const seed = matched[0] || local.find(({ km }) => km <= 65);
  if (!seed) return [];
  return local
    .filter(
      ({ code, a }) =>
        code === seed.code ||
        matched.some((item) => item.code === code) ||
        (seed.a[5] && a[5] === seed.a[5]) ||
        (seed.a[1] && a[1] === seed.a[1]),
    )
    .map(({ code }) => code);
}
let catalogRef,
  cityNames = new Map();
function catalogCityNames(places) {
  if (catalogRef !== places) {
    cityNames = new Map();
    for (const place of places || []) {
      if (!["city", "prefecture"].includes(place.type) || !place.alias)
        continue;
      const key = airportMarket(place) + ":" + normalize(place.alias);
      if (!cityNames.has(key)) cityNames.set(key, place.name);
    }
    catalogRef = places;
  }
  return cityNames;
}
export async function routesForCity(place, places, scope) {
  networkPromise ||= fetch("./flight-network.json")
    .then((r) => {
      if (!r.ok) throw Error("航线资料暂时无法载入");
      return r.json();
    })
    .catch((error) => {
      networkPromise = null;
      throw error;
    });
  const data = await networkPromise;
  const airports = data.airports,
    codes = identifyAirports(place, airports),
    from = new Set(codes);
  const labels = catalogCityNames(places);
  const origins = codes.map((code) =>
    point(code, place.name, airports[code].slice(3, 5), {
      airportName: airports[code][0],
    }),
  );
  const routes = [],
    destinations = new Map(),
    edges = new Set();
  for (const [a, b] of data.routes) {
    let start = a,
      end = b;
    // Older cached packs contain undirected statistical pairs. Schedule packs are directional.
    if (!data.directed && !from.has(a) && from.has(b)) [start, end] = [b, a];
    if (!from.has(start) || from.has(end)) continue;
    const source = airports[start],
      airport = airports[end],
      edge = start + ":" + end;
    if (!source || !airport || edges.has(edge)) continue;
    if (scope === "world" && !placeInScope({ countryCode: airport[2] }, scope))
      continue;
    edges.add(edge);
    const mode = source[2] === airport[2] ? "domestic" : "international";
    const fromPoint = source.slice(3, 5),
      toPoint = airport.slice(3, 5);
    const km = Math.round(distance(fromPoint, toPoint));
    const city =
      airport[6] ||
      localizedGateways.get(end) ||
      labels.get(airport[2] + ":" + normalize(airport[1])) ||
      airport[1] ||
      airport[0];
    routes.push({
      type: "Feature",
      properties: { from: start, to: end, mode },
      geometry: arc(fromPoint, toPoint),
    });
    if (!destinations.has(end))
      destinations.set(end, {
        code: end,
        city,
        name: airport[0],
        country: airport[2],
        lon: toPoint[0],
        lat: toPoint[1],
        from: [],
        mode,
        distanceKm: km,
      });
    const row = destinations.get(end);
    row.from.push(start);
    row.distanceKm = Math.min(row.distanceKm, km);
  }
  const rows = [...destinations.values()].sort(
    (a, b) =>
      a.city.localeCompare(b.city, "zh-CN") || a.code.localeCompare(b.code),
  );
  const domestic = rows.filter((row) => row.mode === "domestic").length;
  return {
    generated: data.generated,
    codes,
    rows,
    counts: { domestic, international: rows.length - domestic },
    routes: collection(routes),
    origins: collection(origins),
    airports: collection(
      rows.map((r) =>
        point(r.code, r.city, [r.lon, r.lat], {
          mode: r.mode,
          airportName: r.name,
        }),
      ),
    ),
  };
}
// Each tab, count, pin and route uses the same airport-market comparison.
export function selectFlightRoutes(data, mode) {
  const rows = data.rows.filter((row) => row.mode === mode);
  const airports = data.airports.features.filter(
    (f) => f.properties.mode === mode,
  );
  const origins = data.origins.features;
  const reference = origins[0]?.geometry.coordinates;
  const byRange = reference
    ? [...airports].sort(
        (a, b) =>
          distance(reference, b.geometry.coordinates) -
          distance(reference, a.geometry.coordinates),
      )
    : [];
  // Distribute overview labels over the network so dense airport clusters don't fill the globe.
  const priority = new Map(),
    chosen = [];
  const spacing = Math.max(
    150,
    Math.min(
      2300,
      (byRange[0] ? distance(reference, byRange[0].geometry.coordinates) : 0) /
        5,
    ),
  );
  for (const airport of byRange) {
    const coords = airport.geometry.coordinates;
    if (
      distance(reference, coords) > spacing / 2 &&
      chosen.every((p) => distance(p, coords) > spacing)
    ) {
      priority.set(airport.properties.code, chosen.length);
      chosen.push(coords);
      if (chosen.length >= 8) break;
    }
  }
  return {
    ...data,
    mode,
    rows,
    routes: collection(
      data.routes.features.filter((f) => f.properties.mode === mode),
    ),
    airports: collection(
      airports.map((f) => ({
        ...f,
        properties: {
          ...f.properties,
          rank: priority.get(f.properties.code) ?? 99,
        },
      })),
    ),
  };
}
