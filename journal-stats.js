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
export const people = { a: "旅行者 A", b: "旅行者 B", legacy: "旧版记录" };
const keys = Object.keys(people);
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
    world: new Set(continent.keys()),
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
export function coverage(catalog, records) {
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
    if (!p || r.status !== "visited") continue;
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
export function journalRows(profiles, byId, tab, member, query) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const rows = [];
  for (const actor of keys) {
    if (member !== "all" && member !== actor) continue;
    for (const [id, r] of Object.entries(profiles[actor])) {
      const place = byId.get(id);
      if (!place) continue;
      const visits = [
        { id: "", date: r.date, note: r.note, status: r.status },
        ...r.visits.map((v) => ({ ...v, status: "visited" })),
      ];
      for (const v of visits) {
        if (
          !v.id &&
          v.status === "visited" &&
          !v.date &&
          !v.note &&
          r.visits.length
        )
          continue;
        const bucket =
          v.status === "wish"
            ? "wish"
            : v.date || v.note || v.id
              ? "timeline"
              : "unwritten";
        if (bucket !== tab) continue;
        const haystack = [
          place.name,
          place.parent,
          place.country,
          place.alias,
          people[actor],
          v.date,
          v.note,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase();
        if (words.every((w) => haystack.includes(w)))
          rows.push({ place, actor, ...v });
      }
    }
  }
  return rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.place.name.localeCompare(b.place.name, "zh-CN") ||
      a.actor.localeCompare(b.actor),
  );
}
export function renderJournal(rows, tab, esc, searching) {
  const empty = {
    timeline:
      "还没有带日期或文字的手记。在地点卡片写下旅行日期或回忆，就会出现在这里。",
    wish: "标为「想去」的地方会出现在心愿单。",
    unwritten: "这里会列出已标为「去过」、还没写日期或手记的地点。",
  };
  if (!rows.length)
    return (
      '<div class="box empty">' +
      (searching ? "没有符合筛选条件的记录。" : empty[tab]) +
      "</div>"
    );
  let year = "",
    html = "";
  for (const r of rows) {
    const group = tab === "timeline" ? r.date.slice(0, 4) || "日期待补" : "";
    if (group !== year) {
      year = group;
      html += '<h2 class="timeline-year">' + esc(year) + "</h2>";
    }
    const sub = [
      r.place.parent || r.place.country,
      people[r.actor],
      r.id ? "重访" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    html +=
      '<button class="timeline-entry" data-place="' +
      esc(r.place.id) +
      '" data-author="' +
      r.actor +
      '" data-entry="' +
      esc(r.id) +
      '"><time>' +
      esc(
        r.date
          ? tab === "timeline"
            ? r.date.slice(5).replace("-", " / ")
            : r.date
          : "—",
      ) +
      "</time><span><strong>" +
      esc(r.place.name) +
      "</strong><small>" +
      esc(sub) +
      "</small>" +
      (r.note ? '<span class="note-excerpt">' + esc(r.note) + "</span>" : "") +
      "</span></button>";
  }
  return html;
}
export function renderStatistics(
  catalog,
  records,
  profiles,
  esc,
  aliases = {},
) {
  const reached = coverage(catalog, records);
  const titles = {
    world: "世界国家",
    provinces: "中国省级行政区",
    prefectures: "内地地级行政区",
    counties: "内地县级行政区",
  };
  const meters = Object.entries(titles)
    .map(([key, title]) => {
      const count = reached[key].size,
        total = catalog.denominator[key].size;
      const percent = total ? (100 * count) / total : 0;
      const label =
        percent && percent < 0.1 ? "<0.1" : Number(percent.toFixed(1));
      return (
        '<div class="coverage-meter"><div><strong>' +
        title +
        "</strong><span>" +
        count +
        " / " +
        total +
        " <b>" +
        esc(label) +
        '%</b></span></div><progress aria-label="' +
        title +
        '" value="' +
        count +
        '" max="' +
        (total || 1) +
        '"></progress></div>'
      );
    })
    .join("");
  const summary =
    '<section class="box coverage"><h2>足迹覆盖率</h2>' +
    meters +
    "<details><summary>统计口径</summary><p>世界按 193 个联合国会员国及 2 个观察员国统计。省级包含港澳台。地级与县级按本地图收录的内地行政区，直辖市不重复计作地级市。已知归属的下级地点向上计入，同一行政区只计一次。</p></details></section>";
  function visitedBy(person) {
    return new Set(
      Object.entries(profiles[person])
        .filter(([, r]) => r.status === "visited" || r.visits.length)
        .map(([id]) => aliases[id] || id)
        .filter((id) => catalog.byId.has(id)),
    );
  }
  const a = visitedBy("a"),
    b = visitedBy("b");
  const both = [...a].filter((k) => b.has(k)).length;
  const compare =
    '<section class="box"><h2>两人的足迹</h2><div class="pair-counts">' +
    [
      [both, "两人都去过"],
      [a.size - both, "仅 A 去过"],
      [b.size - both, "仅 B 去过"],
    ]
      .map(([n, t]) => "<div><b>" + n + "</b><span>" + t + "</span></div>")
      .join("") +
    '</div><p class="stat-caption">按标记地点比较，旧版未署名记录仅计入覆盖率。</p></section>';
  const continents = Object.keys(countriesByContinent)
    .map((name) => [
      name,
      [...reached.world].filter((c) => continent.get(c) === name).length,
    ])
    .filter((x) => x[1]);
  const yearly = new Map();
  for (const actor of keys)
    for (const [id, r] of Object.entries(profiles[actor])) {
      const canonical = aliases[id] || id;
      if (!catalog.byId.has(canonical)) continue;
      for (const v of [...(r.status === "visited" ? [r] : []), ...r.visits]) {
        if (!v.date) continue;
        const year = v.date.slice(0, 4);
        if (!yearly.has(year)) yearly.set(year, new Set());
        yearly.get(year).add(canonical);
      }
    }
  const detail =
    (continents.length
      ? '<section class="box"><h2>到访国家的大洲分布</h2>' +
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
      : "") +
    (yearly.size
      ? '<section class="box"><h2>年度足迹</h2>' +
        [...yearly]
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
      : "");
  return { summary, details: compare + detail };
}
