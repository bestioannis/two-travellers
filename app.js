import { mountMarkPicker } from "./trip-editor.js";
import { catalogCoverage, people, renderStatistics } from "./journal-stats.js";
import { createFootprintIndex, projectFootprints } from "./footprints.js";
import {
  isHainanDirectCounty,
  matchesMapLayer,
  placeInScope,
} from "./county-map.js";
import { combineCatalog, markedPlaces } from "./catalog.js";
import { knownAirportCodes, routesForCity } from "./flights.js";
import { airportLabel, createFlightPanel } from "./flight-panel.js";
import { localizePlaces, loadReading, guideSections } from "./places-guide.js";
const $ = (id) => document.getElementById(id);
const paths = {
  bag: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M7 8v12m10-12v12m-5-9 2 2-2 2-2-2z"/>',
  map: '<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
  stack: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  book: '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18m3-13h5m-5 4h4"/>',
  chart: '<path d="M3 20h18M6 16v-5m6 5V4m6 12V8"/>',
  users:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m0-15a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
};
document.querySelectorAll("[data-i]").forEach((el) => {
  el.innerHTML =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' +
    paths[el.dataset.i] +
    "</svg>";
});
const types = {
  country: "国家及地区",
  region: "省 / 州",
  city: "旅行城市",
  prefecture: "地级市",
  county: "区 / 县",
  sight: "主要景点",
};
const titles = {
  map: [
    "OUR TRAVEL ATLAS",
    "我们的旅行地图",
    "一起去过的地方，和下一次想抵达的远方。",
  ],
  stats: ["Muir & Nancy", "旅行统计", ""],
};
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const btn = (id, label, cls = "") =>
  '<button type="button" class="action ' +
  cls +
  '" id="' +
  id +
  '">' +
  label +
  "</button>";
let places = [],
  byId = new Map(),
  controller,
  footprintIndex,
  catalog,
  aliases = {},
  editor,
  accountEmail,
  savedMapView,
  mapVersion = 0,
  projectionKey,
  projected = {},
  statsTextRevision = -1,
  statsScope = "china",
  scope = "china",
  mapMember = "a",
  transit = true,
  railway = false,
  flightRequest = 0,
  layer = "prefecture",
  selected = "",
  statusFilter = "marked",
  page = "map";
const S = window.TravelStore;
let msgTimer;
function notify(text, undo) {
  $("toast").textContent = text;
  $("toast").className = "show";
  clearTimeout(msgTimer);
  if (undo) {
    const button = document.createElement("button");
    button.textContent = "撤销";
    button.onclick = async () => {
      button.disabled = true;
      try {
        await undo();
      } catch (e) {
        handle(e);
      }
    };
    $("toast").append(" ", button);
  }
  msgTimer = setTimeout(
    () => {
      $("toast").className = "";
      $("toast").replaceChildren();
    },
    undo ? 6500 : 2200,
  );
}
function handle(err) {
  notify(err.message || "操作失败，请重试");
}
function showSheet(label, place = false) {
  if ($("sheet").open) $("sheet").close();
  $("sheet").classList.remove("reader-open");
  $("sheet").classList.toggle("place-sheet", place);
  $("dialog-label").textContent = label;
  if (place) $("sheet").show();
  else $("sheet").showModal();
}
$("close").onclick = () => $("sheet").close();
$("sheet").addEventListener("click", (e) => {
  if (
    e.target === $("sheet") &&
    (e.clientX < $("sheet").getBoundingClientRect().left ||
      e.clientX > $("sheet").getBoundingClientRect().right ||
      e.clientY < $("sheet").getBoundingClientRect().top ||
      e.clientY > $("sheet").getBoundingClientRect().bottom)
  )
    $("sheet").close();
});
function layers() {
  const keys =
    scope === "world"
      ? ["country", "region", "city"]
      : ["region", "prefecture", "county", "city", "sight"];
  $("layer").innerHTML = keys
    .map((k) => '<option value="' + k + '">' + layerName(k) + "</option>")
    .join("");
  $("layer").value = layer;
  document
    .querySelectorAll("[data-map-member]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.mapMember === mapMember)),
    );
  $("search").placeholder =
    scope === "china" ? "搜索中国地点或机场" : "搜索海外地点或机场";
  document
    .querySelectorAll("[data-status]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.status === statusFilter),
    );
  document.querySelectorAll("[data-scope]").forEach((b) => {
    b.classList.toggle("active", b.dataset.scope === scope);
    b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
  });
}
function layerName(key) {
  return scope === "china" && key === "region" ? "省级行政区" : types[key];
}
function footprintRecords() {
  const key = [S.revision(), scope, layer, mapMember, statusFilter].join("|");
  if (projectionKey !== key && footprintIndex) {
    const marks = recordsFor(mapMember, statusFilter);
    projected = projectFootprints(footprintIndex, marks, scope, layer);
    projectionKey = key;
    mapVersion++;
  }
  return projected;
}
function mapUpdate() {
  const records = footprintRecords();
  controller?.update({
    scope,
    layer,
    transit,
    railway,
    records,
    statusFilter,
    recordsVersion: mapVersion,
    selected: statusFilter === "all" || records[selected] ? selected : "",
  });
  const count = Object.keys(records).length;
  $("map-filter-count").textContent = count ? count + " 处" : "暂无足迹";
  $("map-filter-count").hidden = statusFilter === "all";
}
function resetMapSelection() {
  closeFlights();
  $("sheet").close();
  $("results").hidden = true;
  selected = "";
  layers();
  mapUpdate();
}
document.querySelectorAll("[data-status]").forEach((button) => {
  button.onclick = () => {
    statusFilter = button.dataset.status;
    resetMapSelection();
  };
});
document.querySelectorAll("[data-map-member]").forEach((button) => {
  button.onclick = () => {
    mapMember = button.dataset.mapMember;
    resetMapSelection();
  };
});
document.querySelectorAll("[data-scope]").forEach(
  (b) =>
    (b.onclick = () => {
      scope = b.dataset.scope;
      $("search").value = "";
      layer = scope === "world" ? "country" : "prefecture";
      resetMapSelection();
      controller?.reset();
    }),
);
$("layer").onchange = (e) => {
  layer = e.target.value;
  resetMapSelection();
};
$("transit").onclick = () => {
  transit = !transit;
  $("transit").setAttribute("aria-pressed", String(transit));
  if (transit) notify("地铁按线路颜色显示，放大可查看站名");
  mapUpdate();
};
const flightPanel = createFlightPanel(
  $("flight-panel"),
  () => controller,
  () => {
    closeFlights();
    if (selected) showPlace(selected, true);
  },
);
function closeFlights() {
  flightRequest++;
  flightPanel.close();
  document.body.classList.remove("viewing-flights");
}
$("railway").onclick = () => {
  railway = !railway;
  $("railway").setAttribute("aria-pressed", String(railway));
  mapUpdate();
};
$("plus").onclick = () => controller?.zoom(1.55);
$("minus").onclick = () => controller?.zoom(1 / 1.55);
$("reset").onclick = () => controller?.reset();
function navigate() {
  const previousPage = page;
  page = location.hash.slice(1);
  if (!Object.hasOwn(titles, page)) {
    if (page) history.replaceState(null, "", "#map");
    page = "map";
  }
  if (page === "stats" && previousPage !== "stats") {
    statsScope = scope;
    statsTextRevision = -1;
    $("stat-filter").value = statusFilter === "marked" ? "all" : statusFilter;
  }
  if (page !== previousPage || page === "stats") $("map-settings").open = false;
  if (page !== previousPage) {
    closeFlights();
    $("sheet").close();
  }
  document.body.dataset.view = page;
  const [k, h, p] = titles[page];
  $("kicker").textContent = k;
  $("page-title").innerHTML = h + "<span>.</span>";
  if (page === "map") $("subtitle").textContent = p;
  Object.keys(titles).forEach(
    (key) => ($(key + "-page").hidden = key !== page),
  );
  document.querySelectorAll("nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.page === page);
    if (a.dataset.page === page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  refresh();
}
window.addEventListener("hashchange", navigate);
function entry(p, r) {
  return (
    '<button class="entry" data-place="' +
    esc(p.id) +
    '"><em class="dot ' +
    r.status +
    '"></em><span><strong>' +
    esc(p.name) +
    "</strong><small>" +
    esc([countryLabel(p), types[p.type], r.date].filter(Boolean).join(" · ")) +
    "</small>" +
    "</span>↗</button>"
  );
}
function countryLabel(place) {
  const code = place.countryCode || "";
  if (!/^[A-Z]{2}$/.test(code)) return place.country;
  const flag = String.fromCodePoint(
    ...[...code].map((c) => 127397 + c.charCodeAt(0)),
  );
  return flag + " " + place.country;
}
function profiles() {
  return { a: S.records("a"), b: S.records("b") };
}
let cachedMapRevision = -1;
const markCache = new Map();
function recordsFor(member, filter) {
  const status = filter === "marked" ? "all" : filter;
  const key = member + "|" + status;
  if (cachedMapRevision !== S.revision()) {
    markCache.clear();
    cachedMapRevision = S.revision();
  }
  if (!markCache.has(key))
    markCache.set(key, markedPlaces(profiles(), aliases, member, status));
  return markCache.get(key);
}
const mapErrors = new Set();
function openMap(id, options) {
  if (mapErrors.has(id)) return null;
  try {
    return TravelMap.mount($(id), options);
  } catch (err) {
    mapErrors.add(id);
    const root = $(id);
    root.textContent = "地图暂时未能启动，仍可搜索和标记地点。";
    const retry = document.createElement("button");
    retry.textContent = "重新打开地图";
    retry.className = "action";
    retry.onclick = () => {
      mapErrors.delete(id);
      refresh();
    };
    root.append(retry);
    console.warn("Map could not be mounted", err.message);
    return null;
  }
}
function syncMapLifecycle() {
  if (page !== "map" && controller) {
    savedMapView = controller.getView();
    controller.destroy();
    controller = null;
  }
  if (page === "map" && !controller)
    controller = openMap("atlas", {
      places,
      scope,
      view: savedMapView,
      onSelect: (id) => showPlace(id),
    });
}
document.querySelectorAll("[data-stat-scope]").forEach(
  (b) =>
    (b.onclick = () => {
      statsScope = b.dataset.statScope;
      refresh();
    }),
);
$("stat-filter").onchange = refresh;
function refresh() {
  if (!catalog) return;
  syncMapLifecycle();
  if (page === "map") mapUpdate();
  if (page === "stats") {
    const status = $("stat-filter").value,
      summaryStatus = status === "wish" ? "wish" : "visited";
    const statsKey = [S.revision(), statsScope, status].join("|");
    if (statsTextRevision !== statsKey) {
      const stats = renderStatistics(
        catalog,
        recordsFor("all", summaryStatus),
        profiles(),
        esc,
        aliases,
        statsScope,
        status,
      );
      $("stats").innerHTML = stats.summary;
      $("stats-breakdown").innerHTML = stats.details;
      const scopedCount = (key) =>
        Object.keys(recordsFor("all", key)).filter(
          (id) => byId.has(id) && placeInScope(byId.get(id), statsScope),
        ).length;
      $("subtitle").textContent =
        scopedCount("visited") +
        " 个去过的地点 · " +
        scopedCount("wish") +
        " 个想去的地点";
      statsTextRevision = statsKey;
    }
    document
      .querySelectorAll("[data-stat-scope]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(b.dataset.statScope === statsScope),
        ),
      );
  }
}
window.addEventListener("travelstore:change", () => {
  refresh();
  if (!$("sheet").open) return;
  if ($("trip-editor")) {
    editor?.refresh();
    renderFootprintSources(selected);
  }
  if ($("account-msg")) {
    if (S.state().email !== accountEmail) account();
    else updateSyncStatus();
  }
});
function placeType(p) {
  if (isHainanDirectCounty(p)) {
    if (p.name.endsWith("市")) return "省直辖县级市";
    return p.name.endsWith("自治县") ? "省直辖自治县" : "省直辖县";
  }
  return types[p.tourist && layer === "city" ? "city" : p.type];
}
function renderFootprintSources(id) {
  const target = $("footprint-sources");
  if (!target) return;
  const mark = footprintRecords()[id];
  const origins = (mark?.sourceIds || []).filter((source) => source !== id);
  const isCountry = byId.get(id)?.type === "country";
  if (!origins.length) {
    target.textContent = isCountry
      ? people[mapMember] + " 在这个国家还没有符合筛选的下级地点标记。"
      : "";
    return;
  }
  const records = recordsFor(mapMember, statusFilter);
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "足迹来自 " + origins.length + " 个下级地点";
  details.append(summary);
  details.insertAdjacentHTML(
    "beforeend",
    origins
      .map((source) =>
        byId.has(source) && records[source]
          ? entry(byId.get(source), records[source])
          : "",
      )
      .join(""),
  );
  target.replaceChildren(details);
}
function placeButtons(title, list, openLayer = "") {
  if (!list.length) return "";
  const buttons = list
    .map(
      (p) =>
        '<button type="button" data-open-layer="' +
        esc(openLayer) +
        '" data-place="' +
        esc(p.id) +
        '">' +
        esc(p.name) +
        ' <span aria-hidden="true">↗</span></button>',
    )
    .join("");
  return (
    '<section class="sight-links"><h3>' +
    esc(title) +
    "</h3><div>" +
    buttons +
    "</div></section>"
  );
}
function hainanPlaces(p) {
  if (p.id !== "cn-460000") return "";
  const cities = places.filter(
    (p) => /^cn-46[0-9]{2}00$/.test(p.id) && p.type === "prefecture",
  );
  return (
    placeButtons("海南地级市", cities, "prefecture") +
    placeButtons(
      "省直辖县级市、县及自治县",
      places.filter(isHainanDirectCounty),
      "prefecture",
    )
  );
}
function showPlace(sourceId, fly = false, moveCamera = true) {
  const id = aliases[sourceId] || sourceId;
  const p = byId.get(id);
  if (!p || (p.type === "country" && placeInScope(p, "china"))) return;
  closeFlights();
  selected = id;
  $("results").hidden = true;
  if (fly) {
    location.hash = "map";
    scope = placeInScope(p, "china") ? "china" : "world";
    if (!matchesMapLayer(p, layer)) layer = p.tourist ? "city" : p.type;
    if (statusFilter !== "all" && !footprintRecords()[id]) statusFilter = "all";
    layers();
    navigate();
  } else mapUpdate();
  if (moveCamera) controller?.focus(id);
  const canFly =
    p.tourist ||
    p.type === "city" ||
    p.type === "prefecture" ||
    !!knownAirportCodes(p).length;
  const title = placeType(p) + "  /  " + countryLabel(p);
  editor?.destroy();
  showSheet(title, true);
  const saved = S.records(mapMember);
  const versions = [
    id,
    ...Object.keys(aliases).filter((key) => aliases[key] === id),
  ].filter((key) => saved[key]);
  const entryId = sourceId !== id || saved[id] ? sourceId : versions[0] || id;
  $("detail").innerHTML =
    '<div id="place-body"><h2>' +
    esc(p.name) +
    "</h2>" +
    (p.mapAnchor
      ? '<p class="pin-anchor">地图标记 · ' + esc(p.mapAnchor) + "</p>"
      : "") +
    (versions.length > 1
      ? '<div class="merged-marks"><span>这个景点合并前的记录</span>' +
        versions
          .map(
            (key, i) =>
              '<button data-source-id="' +
              esc(key) +
              '" aria-pressed="' +
              (key === entryId) +
              '">记录 ' +
              (i + 1) +
              "</button>",
          )
          .join("") +
        "</div>"
      : "") +
    '<section id="trip-editor"></section>' +
    '<div id="footprint-sources"></div>' +
    hainanPlaces(p) +
    sightLinks(p) +
    (canFly
      ? '<section class="route-entry"><div class="route-entry-head"><b>直飞航线</b><span id="route-count" role="status">读取时刻表…</span></div><div class="route-buttons"><button type="button" data-open-routes="domestic" disabled>国内</button><button type="button" data-open-routes="international" disabled>国际及地区</button></div></section>'
      : "") +
    '<div class="read-choices">' +
    btn("read-geo", "地理与历史") +
    btn("read-travel", "旅行指南") +
    "</div>" +
    '</div><div id="place-reader" hidden><button type="button" class="reader-back">‹ 返回地点</button><article></article></div>';
  $("sheet").scrollTop = 0;
  editor = mountMarkPicker($("trip-editor"), {
    placeId: entryId,
    member: mapMember,
    store: S,
    notify,
  });
  $("detail")
    .querySelectorAll("[data-source-id]")
    .forEach(
      (b) => (b.onclick = () => showPlace(b.dataset.sourceId, false, false)),
    );
  renderFootprintSources(id);
  if (canFly) prepareRoutes(p);
  for (const key of ["geo", "travel"])
    $("read-" + key).onclick = () => showReading(p, key, title);
}
function sightLinks(p) {
  const sights = (p.sightIds || [])
    .map((id) => byId.get(aliases[id] || id))
    .filter(Boolean);
  return placeButtons("主要景点", sights);
}
async function prepareRoutes(place) {
  const token = ++flightRequest;
  const count = $("route-count");
  const buttons = [...document.querySelectorAll("[data-open-routes]")];
  try {
    const network = await routesForCity(
      place,
      places,
      placeInScope(place, "china") ? "china" : "world",
    );
    if (token !== flightRequest || !count.isConnected) return;
    count.textContent =
      network.origins.features.map(airportLabel).join(" / ") || "暂无匹配机场";
    for (const button of buttons) {
      const mode = button.dataset.openRoutes;
      button.disabled = !network.codes.length;
      button.textContent =
        (mode === "domestic" ? "国内" : "国际及地区") +
        " · " +
        network.counts[mode];
      button.onclick = () => {
        $("sheet").close();
        scope = placeInScope(place, "china") ? "china" : "world";
        layer = "city";
        location.hash = "map";
        layers();
        navigate();
        mapUpdate();
        document.body.classList.add("viewing-flights");
        flightPanel.open(place, network, mode);
      };
    }
  } catch (e) {
    if (token !== flightRequest || !count.isConnected) return;
    count.replaceChildren();
    const retry = document.createElement("button");
    retry.textContent = "重新加载";
    retry.onclick = () => prepareRoutes(place);
    count.append(retry);
  }
}
async function showReading(place, key, label) {
  const reader = $("place-reader"),
    article = reader.querySelector("article");
  $("place-body").hidden = true;
  reader.hidden = false;
  reader.dataset.category = key;
  $("sheet").classList.add("reader-open");
  $("sheet").scrollTop = 0;
  $("dialog-label").textContent = place.name;
  const back = reader.querySelector("button");
  back.focus({ preventScroll: true });
  back.onclick = () => {
    reader.hidden = true;
    $("place-body").hidden = false;
    $("sheet").classList.remove("reader-open");
    $("dialog-label").textContent = label;
    $("sheet").scrollTop = 0;
    $("read-" + key).focus({ preventScroll: true });
  };
  const render = (library) => {
    const info = guideSections(place, key, library);
    const urls = new Set();
    const refs = [];
    function cite(name, url) {
      if (!url?.startsWith("https://") || urls.has(url)) return;
      urls.add(url);
      refs.push(
        '<a href="' +
          esc(url) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(name) +
          "</a>",
      );
    }
    if (info.article)
      cite(
        "维基导游 · " + info.article.title + "（修订版）",
        "https://zh.wikivoyage.org/w/index.php?oldid=" +
          encodeURIComponent(info.revision),
      );
    cite(place.tipSourceLabel || "旅行提示来源", place.tipSource);
    cite("地点背景来源", place.contextUrl || place.sourceUrl);
    cite("地图标记位置", place.coordinateSource);
    cite("遗产资料来源", place.heritageUrl);
    if (!refs.length) cite("目的地资料来源", place.guideUrl || place.wiki);
    article.innerHTML =
      "<h2>" +
      esc(key === "geo" ? "地理与历史" : "旅行指南") +
      "</h2>" +
      info.rows
        .map(
          ([title, text]) =>
            "<h3>" + esc(title) + "</h3><p>" + esc(text) + "</p>",
        )
        .join("") +
      (refs.length
        ? '<details class="sources"><summary>资料来源</summary>' +
          refs.join(" · ") +
          "</details>"
        : "");
  };
  render(null);
  try {
    const library = await loadReading();
    if (reader.isConnected && !reader.hidden && reader.dataset.category === key)
      render(library);
  } catch {}
}
document.body.addEventListener("click", (e) => {
  const b = e.target.closest("[data-place]");
  if (b) {
    if (b.dataset.openLayer) layer = b.dataset.openLayer;
    showPlace(b.dataset.place, true);
  }
  if (!e.target.closest(".map-settings")) $("map-settings").open = false;
  if (!e.target.closest(".search-wrap")) $("results").hidden = true;
});
function search() {
  const q = $("search").value.trim().toLowerCase();
  if (!q) {
    $("results").hidden = true;
    return;
  }
  const saved = recordsFor(mapMember, "all");
  const rows = places
    .filter(
      (p) =>
        placeInScope(p, scope) &&
        !(p.type === "country" && scope === "china") &&
        p.lookup.includes(q) &&
        (p.type !== "city" || p.tourist || saved[p.id]),
    )
    .sort(
      (a, b) =>
        (b.name.toLowerCase() === q) - (a.name.toLowerCase() === q) ||
        (b.type === "country") - (a.type === "country") ||
        Number(b.tourist) - Number(a.tourist) ||
        (b.type === "city") - (a.type === "city"),
    )
    .slice(0, 35);
  $("results").innerHTML = rows.length
    ? rows
        .map(
          (p) =>
            '<button data-place="' +
            esc(p.id) +
            '"><strong>' +
            esc(p.name) +
            "</strong><small>" +
            esc(countryLabel(p)) +
            " · " +
            esc([placeType(p), p.parent].filter(Boolean).join(" · ")) +
            "</small></button>",
        )
        .join("")
    : '<div class="empty">没有找到匹配地点</div>';
  $("results").hidden = false;
}
$("search").oninput = search;
$("search").onfocus = search;
$("search").onkeydown = (e) => {
  if (e.key === "Escape") $("results").hidden = true;
  if (e.key === "Enter") $("results").querySelector("button")?.click();
};
function updateSyncStatus() {
  const a = S.state(),
    status = $("account-sync-status");
  if (status)
    status.textContent = a.syncing
      ? "正在同步…"
      : a.error ||
        "待同步 " +
          a.pending +
          " 条" +
          (a.lastSync
            ? " · 最近同步 " + new Date(a.lastSync).toLocaleString("zh-CN")
            : "");
}
function account() {
  const a = S.state();
  editor?.destroy();
  editor = undefined;
  accountEmail = a.email;
  if (!$("sheet").open || !$("account-msg")) showSheet("SHARED PASSPORT");
  $("detail").innerHTML =
    '<div class="account-intro"><img src="travel-pals.png" alt="" width="94" height="64"><div><h2>双人空间</h2><p>Muir &amp; Nancy</p></div></div><p>' +
    esc(a.email || "本机旅行护照") +
    "</p>" +
    (a.email
      ? '<p id="account-sync-status" aria-live="polite"></p><div class="actions">' +
        btn("sync", "立即同步", "primary") +
        btn("logout", "退出账号") +
        "</div>"
      : a.configured
        ? '<form id="loginForm"><label for="email">邮箱</label><input id="email" required type="email" autocomplete="username"><label for="password">密码</label><input id="password" required type="password" autocomplete="current-password"><div class="actions"><button class="action primary">登录并同步</button></div></form>'
        : "<p>当前记录保存在这台设备。连接项目的 Supabase 后，两个人可用各自的账号登录，同步地图标记。</p>") +
    '<h3>个人数据存在哪里？</h3><p>用 iPhone 的 Safari 打开时，两人的地点标记和旧版记录存在这台手机的 Safari「网站数据」里。关闭网页后仍会保留。要看占用空间，可到「设置 → App → Safari → 高级 → 网站数据」搜索 bestioannis.github.io。显示的大小包含离线地图和网页缓存。它们不会提交到 GitHub，也不会自动生成「文件」中的文档。清除网站数据可能删除记录，想留一份独立文件可点「导出备份」。卫星影像和公共交通地图数据按当前视野加载。请求中只有地图区域，不会附带个人记录。开通同步并登录后，记录也会保存在你们的 Supabase 数据库，仅两位获准成员可通过应用访问。GitHub 公开托管网页代码和地图资料。导出的备份由你保管。</p><h3>备份与恢复</h3><p>导出 JSON 可保存两人的标记及旧版记录。导入会合并地点，相同旅行者和地点使用备份中的记录。旧版共同标记会归入 Muir，原有日期和文字也会随备份保留。</p><div class="actions">' +
    btn("export", "导出备份") +
    btn("import", "导入备份") +
    '</div><input type="file" accept=".json,application/json" id="file" hidden><p id="account-msg" role="status"></p><h3>iPhone 应用</h3><p>在 Safari 的分享菜单中选择「添加到主屏幕」。从主屏幕安装的旅图有独立的网站数据，请在平常记录旅行的入口更新。</p><p><a href="./update.html">检查应用更新</a></p><p><a href="SOURCES.md" target="_blank" rel="noopener">地图与目的地资料来源 ↗</a></p>';
  updateSyncStatus();
  async function perform(fn) {
    try {
      await fn();
      if ($("account-msg")) $("account-msg").textContent = "操作完成";
    } catch (e) {
      if ($("account-msg")) $("account-msg").textContent = e.message;
    }
  }
  if ($("loginForm"))
    $("loginForm").onsubmit = (e) => {
      e.preventDefault();
      perform(() => S.login($("email").value, $("password").value));
    };
  if ($("sync")) $("sync").onclick = () => perform(() => S.sync());
  if ($("logout")) $("logout").onclick = () => perform(() => S.logout());
  $("export").onclick = () => {
    const url = URL.createObjectURL(
      new Blob([S.exportBackup()], { type: "application/json" }),
    );
    const el = document.createElement("a");
    el.href = url;
    el.download = "双人旅图-" + new Date().toISOString().slice(0, 10) + ".json";
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  $("import").onclick = () => $("file").click();
  $("file").onchange = async (e) => {
    const f = e.target.files[0];
    if (f)
      await perform(async () => {
        await S.importBackup(await f.text());
      });
  };
}
$("account").onclick = account;
async function boot() {
  layers();
  navigate();
  try {
    const [atlas, localities, extra, tips, tourist] = await Promise.all(
      [
        "atlas.json",
        "china-localities.json",
        "extra.json",
        "travel-tips.json",
        "tourist-cities.json",
      ].map(async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw Error(url);
        return r.json();
      }),
    );
    aliases = localities.aliases;
    places = combineCatalog(atlas, extra, localities);
    localizePlaces(places);
    const touristIds = new Set(tourist.cities);
    for (const p of places) p.tourist = touristIds.has(p.id);
    const frequencies = new Map();
    for (const p of places)
      if (p.tip) frequencies.set(p.tip, (frequencies.get(p.tip) || 0) + 1);
    for (const p of places) {
      const reviewed = tips[p.id];
      if (reviewed) {
        p.tip = reviewed.text;
        p.tipSource = reviewed.source;
        p.tipSourceLabel = reviewed.sourceLabel;
      } else if ((frequencies.get(p.tip) || 0) > 30) p.tip = "";
    }

    for (const p of places) {
      byId.set(p.id, p);
      p.lookup = [
        p.name,
        p.originalName,
        p.alias,
        p.country,
        p.originalCountry,
        p.parent,
        p.region,
        ...(p.tourist || p.type === "city" ? knownAirportCodes(p) : []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    }
    for (const [oldId, canonical] of Object.entries(aliases)) {
      const p = byId.get(canonical);
      if (p) byId.set(oldId, { ...p, id: oldId, canonicalId: canonical });
    }
    footprintIndex = createFootprintIndex(places);
    catalog = catalogCoverage(places);

    $("loading").hidden = true;
    refresh();
  } catch (e) {
    $("loading").textContent = "地图载入失败，请联网刷新。";
    console.error(e);
  }
}
boot();
