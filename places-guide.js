import { displayById, tileNames } from "./mainland-names.js";

export function localizePlaces(places) {
  const countries = new Map(
    places
      .filter((p) => p.type === "country")
      .map((p) => [
        p.countryCode,
        displayById[p.id] || tileNames[p.name] || p.name,
      ]),
  );
  for (const place of places) {
    place.originalName = place.name;
    place.originalCountry = place.country;
    place.name = displayById[place.id] || tileNames[place.name] || place.name;
    // Keep places indexed under the same country as their existing travel records.
    place.country =
      place.country === "中国"
        ? place.country
        : countries.get(place.countryCode) ||
          tileNames[place.country] ||
          place.country;
    for (const field of ["parent", "region"])
      if (place[field]) place[field] = tileNames[place[field]] || place[field];
  }
}

export const mainlandMapLabel = [
  "let",
  "label",
  ["coalesce", ["get", "name:zh-Hans"], ["get", "name:zh"], ["get", "name"]],
  [
    "coalesce",
    ["get", ["to-string", ["var", "label"]], ["literal", tileNames]],
    ["var", "label"],
  ],
];

let reading;
export async function loadReading() {
  reading ??= fetch("./place-reading.json")
    .then((r) => {
      if (!r.ok) throw new Error("无法读取目的地资料");
      return r.json();
    })
    .catch((e) => {
      reading = undefined;
      throw e;
    });
  return reading;
}

export function guideSections(place, category, library) {
  const revision = library?.places[place.id];
  const article = library?.articles[revision];
  const sections = article?.sections || {};
  const rows = [];
  function add(label, text) {
    if (text && !rows.some((row) => row[1] === text)) rows.push([label, text]);
  }
  if (category === "geo") {
    add("地理环境", sections["地理环境"]);
    add("历史沿革", sections["历史沿革"]);
    if (!rows.length) add("地点概况", place.overview);
    if (!rows.length)
      add(
        "地理位置",
        [place.country, place.parent, place.name].filter(Boolean).join(" · "),
      );
  } else {
    add("游览线索", sections["游览线索"]);
    add("景点与周边", place.sights);
    add("市内交通", sections["市内交通"]);
    add("旅行提示", place.tip);
    if (!rows.length) add("地点概况", place.overview);
    if (!rows.length)
      add(
        "地点资料",
        [place.country, place.parent, place.name].filter(Boolean).join(" · "),
      );
  }
  return { rows, article, revision };
}
