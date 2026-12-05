import { placeInScope } from "./county-map.js";
import { hasMark } from "./catalog.js";
// UN member states and the two observer states, grouped geographically (UN M49).
const countriesByContinent = {
  亚洲: "AF AM AZ BH BD BT BN KH CN CY GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE",
  欧洲: "AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA",
  非洲: "DZ AO BJ BW BF BI CV CM CF TD KM CG CD DJ EG GQ ER SZ ET GA GM GH GN GW CI KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW",
  北美洲:
    "AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US",
  南美洲: "AR BO BR CL CO EC GY PY PE SR UY VE",
  大洋洲: "AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU",
};
const continent = new Map(
  Object.entries(countriesByContinent).flatMap(([name, list]) =>
    list.split(" ").map((code) => [code, name]),
  ),
);
export const people = { a: "Muir", b: "Nancy" };
const municipalities = new Set([
  "cn-110100",
  "cn-120100",
  "cn-310100",
  "cn-500100",
]);
const isMainlandPrefecture = (p) =>
  p.type === "prefecture" &&
  /^cn-\d{6}$/.test(p.id) &&
  !municipalities.has(p.id);
const mainlandCounty = (p) =>
  p.type === "county" &&
  /^cn-\d{6}$/.test(p.id) &&
  !/^cn-(71|81|82)/.test(p.id);
const worldCode = (p) =>
  ["HK", "MO", "TW"].includes(p.countryCode) ? "CN" : p.countryCode;

export function catalogCoverage(places) {
  const denominator = {
    world: new Set([...continent.keys()].filter((code) => code !== "CN")),
    provinces: new Set(
      places
        .filter((p) => p.type === "region" && /^cn-\d{6}$/.test(p.id))
        .map((p) => p.id),
    ),
    prefectures: new Set(places.filter(isMainlandPrefecture).map((p) => p.id)),
    counties: new Set(places.filter(mainlandCounty).map((p) => p.id)),
  };
  return { denominator, byId: new Map(places.map((p) => [p.id, p])) };
}
export function coverage(catalog, records, status = "visited") {
  const reached = {
    world: new Set(),
    provinces: new Set(),
    prefectures: new Set(),
    counties: new Set(),
  };
  function add(level, id) {
    if (id && catalog.denominator[level].has(id)) reached[level].add(id);
  }
  for (const [id, r] of Object.entries(records)) {
    const p = catalog.byId.get(id);
    if (!p || !hasMark(r, status)) continue;
    add("world", worldCode(p));
    if (p.countryCode !== "CN") continue;
    const numeric = p.id.match(/^cn-(\d{6})$/)?.[1];
    add(
      "provinces",
      p.provinceId ||
        (p.taiwan
          ? "cn-710000"
          : numeric && "cn-" + numeric.slice(0, 2) + "0000"),
    );
    add(
      "prefectures",
      p.prefectureId || (numeric && "cn-" + numeric.slice(0, 4) + "00"),
    );
    add("counties", p.countyId || p.id);
  }
  return reached;
}
export function renderStatistics(
  catalog,
  records,
  profiles,
  esc,
  aliases,
  scope,
  status,
) {
  const wish = status === "wish",
    filter = wish ? "wish" : "visited";
  const reached = coverage(catalog, records, filter);
  const titles =
    scope === "china"
      ? {
          provinces: "省级行政区",
          prefectures: "内地地级行政区",
          counties: "内地县级行政区",
        }
      : { world: "海外国家" };
  const meters = Object.entries(titles)
    .map(([key, title]) => {
      const n = reached[key].size,
        total = catalog.denominator[key].size,
        pct = total ? (100 * n) / total : 0;
      const label =
        pct && pct < 0.1 ? "&lt;0.1" : String(Number(pct.toFixed(1)));
      return (
        '<div class="coverage-meter"><div><strong>' +
        title +
        "</strong><span>" +
        n +
        " / " +
        total +
        " <b>" +
        label +
        '%</b></span></div><progress aria-label="' +
        title +
        '" value="' +
        n +
        '" max="' +
        total +
        '"></progress></div>'
      );
    })
    .join("");
  const definition =
    scope === "china"
      ? "省级包含港澳台。地级与县级按图册收录的内地行政区统计。已知归属的下级地点向上计入，每个行政区只算一次。"
      : "按联合国会员国和两个观察员国中的 194 个海外国家计算。标记同一国家里的多个地点，只计一次。";
  const summary =
    '<section class="box coverage"><h2>' +
    (wish ? "想去的地方" : "到访覆盖率") +
    "</h2>" +
    meters +
    "<details><summary>统计口径</summary><p>" +
    definition +
    "</p></details></section>";
  function here(id) {
    const p = catalog.byId.get(aliases[id] || id);
    return p && placeInScope(p, scope);
  }
  function markedBy(person) {
    return new Set(
      Object.entries(profiles[person])
        .filter(([id, r]) => here(id) && hasMark(r, filter))
        .map(([id]) => aliases[id] || id),
    );
  }
  const a = markedBy("a"),
    b = markedBy("b"),
    both = [...a].filter((k) => b.has(k)).length;
  const word = wish ? "想去" : "去过";
  const compare =
    '<section class="box"><h2>两人的' +
    (wish ? "心愿" : "足迹") +
    '</h2><div class="pair-counts">' +
    [
      [both, "两人都" + word],
      [a.size - both, "仅 Muir " + word],
      [b.size - both, "仅 Nancy " + word],
    ]
      .map(([n, t]) => "<div><b>" + n + "</b><span>" + t + "</span></div>")
      .join("") +
    "</div></section>";
  const continents = Object.keys(countriesByContinent)
    .map((name) => [
      name,
      [...reached.world].filter((c) => continent.get(c) === name).length,
    ])
    .filter((x) => x[1]);
  const continentDetail =
    scope === "world" && continents.length
      ? '<section class="box"><h2>大洲分布</h2>' +
        continents
          .map(
            ([name, n]) =>
              '<p class="stat-row"><span>' +
              name +
              "</span><b>" +
              n +
              " 国</b></p>",
          )
          .join("") +
        "</section>"
      : "";
  const years = new Map();
  if (!wish)
    for (const profile of Object.values(profiles))
      for (const [id, r] of Object.entries(profile)) {
        if (!here(id)) continue;
        const dates = [
          ...(r.status === "visited" ? [r] : []),
          ...(r.previousMark?.status === "visited" ? [r.previousMark] : []),
          ...(r.visits || []),
        ];
        for (const v of dates) {
          if (!v.date) continue;
          const year = v.date.slice(0, 4);
          if (!years.has(year)) years.set(year, new Set());
          years.get(year).add(aliases[id] || id);
        }
      }
  const yearDetail = years.size
    ? '<section class="box"><h2>年度足迹</h2>' +
      [...years]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(
          ([year, ids]) =>
            '<p class="stat-row"><span>' +
            esc(year) +
            "</span><b>" +
            ids.size +
            " 个到访地点</b></p>",
        )
        .join("") +
      "</section>"
    : "";
  return { summary, details: compare + continentDetail + yearDetail };
}
