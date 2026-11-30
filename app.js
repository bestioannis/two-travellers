import { knownAirportCodes, routesForCity } from "./flights.js";
import { createFlightPanel } from "./flight-panel.js";
import { localizePlaces, loadReading, guideSections } from "./places-guide.js";
const $ = (id) => document.getElementById(id);
const paths = {
  bag: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M7 8v12m10-12v12m-5-9 2 2-2 2-2-2z"/>',
  map: '<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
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
  prefecture: "地市及直辖县",
  county: "区 / 县",
  sight: "主要景点",
};
const titles = {
  map: [
    "OUR TRAVEL ATLAS",
    "我们的旅行地图",
    "一起去过的地方，和下一次想抵达的远方。",
  ],
  journal: [
    "TRAVEL JOURNAL",
    "足迹手记",
    "翻看共同的回忆，也为下一趟旅行留个位置。",
  ],
  stats: [
    "TRAVEL STATISTICS",
    "旅行统计",
    "数一数，我们一起走过了多大的世界。",
  ],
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
  statsController,
  worldShapes,
  statsScope = "world",
  scope = "world",
  transit = true,
  railway = false,
  basemap = "satellite",
  flightRequest = 0,
  layer = "country",
  selected = "",
  filter = "visited",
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
  let keys =
    scope === "world"
      ? ["country", "city", "region"]
      : ["prefecture", "county", "region", "sight", "city"];
  $("layer").innerHTML = keys
    .map((k) => '<option value="' + k + '">' + types[k] + "</option>")
    .join("");
  $("layer").value = layer;
  document
    .querySelectorAll("[data-scope]")
    .forEach((b) => b.classList.toggle("active", b.dataset.scope === scope));
}
function mapUpdate() {
  controller?.update({
    scope,
    layer,
    transit,
    railway,
    basemap,
    records: S.records(),
    selected,
  });
}
document.querySelectorAll("[data-scope]").forEach(
  (b) =>
    (b.onclick = () => {
      closeFlights();
      $("sheet").close();
      scope = b.dataset.scope;
      $("search").value = "";
      $("results").hidden = true;
      layer = scope === "world" ? "country" : "prefecture";
      selected = "";
      layers();
      mapUpdate();
      controller?.reset();
    }),
);
$("layer").onchange = (e) => {
  closeFlights();
  $("sheet").close();
  layer = e.target.value;
  selected = "";
  mapUpdate();
};
$("transit").onclick = () => {
  transit = !transit;
  $("transit").setAttribute("aria-pressed", String(transit));
  if (transit) notify("地铁按线路颜色显示，放大可查看站名");
  mapUpdate();
};
$("basemap").onchange = () => {
  basemap = $("basemap").value;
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
  if (!Object.hasOwn(titles, page)) page = "map";
  if (page !== previousPage) {
    closeFlights();
    $("sheet").close();
  }
  document.body.dataset.view = page;
  const [k, h, p] = titles[page];
  $("kicker").textContent = k;
  $("page-title").innerHTML = h + "<span>.</span>";
  $("subtitle").textContent = p;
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
    esc(r.note.slice(0, 80)) +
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
function refreshStatsMap(records) {
  if (!worldShapes) return;
  if (!statsController)
    statsController = TravelMap.mount($("stats-atlas"), {
      places,
      world: worldShapes,
      stats: true,
      onSelect: (id) => showPlace(id),
    });
  const selection = $("stat-filter").value;
  const matching = Object.fromEntries(
    Object.entries(records).filter(
      ([id, r]) =>
        byId.has(id) &&
        (selection === "all" || r.status === selection) &&
        (statsScope === "world" || byId.get(id).country === "中国"),
    ),
  );
  statsController.update({
    scope: statsScope,
    layer: "records",
    records: matching,
    selected: "",
  });
  const empty = !Object.keys(matching).length;
  $("stat-empty").hidden = !empty;
  $("stat-empty").textContent = empty
    ? "当前范围还没有符合条件的标记。去旅行地图记下一站吧。"
    : "";
  document
    .querySelectorAll("[data-stat-scope]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.statScope === statsScope),
    );
}
document.querySelectorAll("[data-stat-scope]").forEach(
  (b) =>
    (b.onclick = () => {
      statsScope = b.dataset.statScope;
      refreshStatsMap(S.records());
    }),
);
$("stat-filter").onchange = () => refreshStatsMap(S.records());
$("stats-plus").onclick = () => statsController?.zoom(1.55);
$("stats-minus").onclick = () => statsController?.zoom(1 / 1.55);
$("stats-reset").onclick = () => statsController?.reset();
function refresh() {
  const records = S.records(),
    items = Object.entries(records).filter(([id]) => byId.has(id)),
    visited = items.filter(([, r]) => r.status === "visited"),
    wish = items.filter(([, r]) => r.status === "wish");

  if (page === "map") mapUpdate();
  if (page === "journal") {
    document
      .querySelectorAll("[data-filter]")
      .forEach((b) =>
        b.classList.toggle("active", b.dataset.filter === filter),
      );
    const rows = (filter === "visited" ? visited : wish).sort(
      (a, b) =>
        b[1].date.localeCompare(a[1].date) ||
        byId.get(a[0]).name.localeCompare(byId.get(b[0]).name, "zh"),
    );
    $("journal").innerHTML =
      rows.map(([id, r]) => entry(byId.get(id), r)).join("") ||
      '<div class="box empty">' +
        (filter === "visited"
          ? "你的第一篇旅行手记，从地图上的一个地点开始。"
          : "在地图上选一个想一起去的地方吧。") +
        ' <a href="#map">打开地图 ↗</a></div>';
  }
  if (page === "stats") {
    const counts = Object.keys(types).map((k) => [
      types[k],
      visited.filter(([id]) => byId.get(id).type === k).length,
    ]);
    const countries = new Set(
      visited.map(([id]) => byId.get(id).countryCode || byId.get(id).country),
    );
    $("stats").innerHTML =
      '<div class="stats-grid">' +
      [
        [visited.length, "去过的地点"],
        [wish.length, "想去的地点"],
        [countries.size, "到访国家及地区"],
      ]
        .map(
          ([n, t]) =>
            '<div class="box"><strong class="stat-number">' +
            n +
            "</strong>" +
            t +
            "</div>",
        )
        .join("") +
      "</div>";
    refreshStatsMap(records);
    $("stats-breakdown").innerHTML =
      '<section class="box"><h2>足迹分布</h2>' +
      counts
        .map(
          ([t, n]) =>
            '<div class="bar-row"><span>' +
            t +
            '</span><div><em style="width:' +
            (100 * n) / Math.max(1, ...counts.map((r) => r[1])) +
            '%"></em></div><b>' +
            n +
            "</b></div>",
        )
        .join("") +
      "</section>";
  }
}
window.addEventListener("travelstore:change", () => {
  refresh();
  if ($("sheet").open && $("place-body") && byId.has(selected))
    updateStatusButtons(selected);
  if (
    $("sheet").open &&
    $("dialog-label").textContent === "SHARED PASSPORT" &&
    !$("loginForm")
  )
    account();
});
document.querySelectorAll("[data-filter]").forEach(
  (b) =>
    (b.onclick = () => {
      filter = b.dataset.filter;
      refresh();
    }),
);
const statusLabel = { visited: "去过", wish: "想去" };
function sameRecord(a, b) {
  if (!a || !b) return a === b;
  return a.status === b.status && a.date === b.date && a.note === b.note;
}
async function changeMark(id, next) {
  const previous = S.records()[id] || null;
  await S.save(id, next);
  const name = byId.get(id).name;
  notify(
    name +
      (next
        ? " · 已保存到" +
          (next.status === "visited" ? "足迹手记" : "旅行心愿单")
        : " · 已取消标记"),
    async () => {
      if (!sameRecord(S.records()[id] || null, next))
        return notify("记录已有新修改");
      await S.save(id, previous);
      if ($("sheet").open && selected === id && $("note")) {
        $("note").value = previous?.note || "";
        $("trip-date").value = previous?.date || "";
      }
      notify("已撤销");
    },
  );
}
function chooseOnMap(id) {
  showPlace(id);
}
function updateStatusButtons(id) {
  const current = S.records()[id];
  $("record-state").textContent = current
    ? "已加入" + (current.status === "wish" ? "旅行心愿单" : "足迹手记")
    : "我的旅行标记";
  for (const key of ["visited", "wish"]) {
    $(key).setAttribute("aria-pressed", current?.status === key);
  }
  $("remove").hidden = !current;
  $("save").hidden = !current;
  $("note-hint").hidden = !!current;
}
function countryJournal(p) {
  if (p.type !== "country") return "";
  const records = Object.entries(S.records()).filter(([id]) => {
    const child = byId.get(id);
    return (
      child && child.type !== "country" && child.countryCode === p.countryCode
    );
  });
  const rows = records.sort((a, b) => b[1].date.localeCompare(a[1].date));
  const visited = rows.filter(([, r]) => r.status === "visited").length;
  return (
    '<section class="country-journal"><h3>在' +
    esc(p.name) +
    "的旅行记录</h3>" +
    (rows.length
      ? "<p>" +
        visited +
        " 个去过 · " +
        (rows.length - visited) +
        " 个想去</p>" +
        rows.map(([id, r]) => entry(byId.get(id), r)).join("")
      : "<p>在这里标过的城市、地区和景点会汇集在这张卡片。</p>") +
    "</section>"
  );
}
function showPlace(id, fly = false, moveCamera = true) {
  const p = byId.get(id);
  if (!p) return;
  closeFlights();
  selected = id;
  $("results").hidden = true;
  if (fly) {
    location.hash = "map";
    scope = p.country === "中国" && p.type !== "country" ? "china" : "world";
    layer = p.tourist ? "city" : p.type;
    layers();
    navigate();
  } else mapUpdate();
  if (moveCamera) controller?.focus(id);
  const record = S.records()[id];
  const canFly =
    p.tourist ||
    p.type === "city" ||
    p.type === "prefecture" ||
    !!knownAirportCodes(p).length;
  const title = types[p.tourist ? "city" : p.type] + "  /  " + countryLabel(p);
  showSheet(title, true);
  $("detail").innerHTML =
    '<div id="place-body"><h2>' +
    esc(p.name) +
    "</h2>" +
    '<div class="mark-header"><span id="record-state" aria-live="polite"></span><button type="button" id="remove" class="unmark" hidden>取消标记</button></div>' +
    '<div class="quick-status actions" role="group" aria-label="旅行标记">' +
    btn("visited", "✓ 去过") +
    btn("wish", "♡ 想去") +
    "</div>" +
    '<div id="remove-prompt" hidden><p>取消后，这条记录的日期和手记也会移除。</p>' +
    btn("confirm-remove", "移除这条记录") +
    btn("keep-record", "保留记录") +
    "</div>" +
    (canFly
      ? '<section class="route-entry"><div class="route-entry-head"><b>直飞航线</b><span id="route-count" role="status">读取时刻表…</span></div><div class="route-buttons"><button type="button" data-open-routes="domestic" disabled>国内</button><button type="button" data-open-routes="international" disabled>国际及地区</button></div></section>'
      : "") +
    '<div class="read-choices">' +
    btn("read-geo", "地理与历史") +
    btn("read-travel", "旅行指南") +
    "</div>" +
    '<details class="edit-trip"><summary>日期和手记</summary><label for="trip-date">旅行日期</label><input type="date" id="trip-date"><label for="note">旅行手记</label><textarea rows="3" maxlength="10000" id="note"></textarea><p id="note-hint">点「去过」或「想去」保存日期和手记。</p>' +
    btn("save", "保存手记", "primary") +
    "</details>" +
    countryJournal(p) +
    (p.type === "country" ? "" : btn("street-view", "放大查看周边")) +
    '</div><div id="place-reader" hidden><button type="button" class="reader-back">‹ 返回地点</button><article></article></div>';
  $("sheet").scrollTop = 0;
  $("note").value = record?.note || "";
  $("trip-date").value = record?.date || "";
  updateStatusButtons(id);

  for (const key of ["visited", "wish", "save"]) {
    $(key).onclick = async () => {
      const status = key === "save" ? S.records()[id]?.status : key;
      if (!status) return;
      try {
        $("remove-prompt").hidden = true;
        await changeMark(id, {
          status,
          note: $("note").value,
          date: $("trip-date").value,
        });
      } catch (e) {
        handle(e);
      }
    };
  }
  async function remove() {
    try {
      await changeMark(id, null);
      if (selected !== id || !$("note")) return;
      $("note").value = $("trip-date").value = "";
      $("remove-prompt").hidden = true;
    } catch (e) {
      handle(e);
    }
  }
  $("remove").onclick = () => {
    const latest = S.records()[id];
    if (
      latest?.note ||
      latest?.date ||
      $("note").value ||
      $("trip-date").value
    ) {
      $("remove-prompt").hidden = false;
      $("keep-record").focus({ preventScroll: true });
    } else remove();
  };
  $("confirm-remove").onclick = remove;
  $("keep-record").onclick = () => {
    $("remove-prompt").hidden = true;
    $("remove").focus();
  };
  if (canFly) prepareRoutes(p);
  for (const key of ["geo", "travel"])
    $("read-" + key).onclick = () => showReading(p, key, title);
  if ($("street-view"))
    $("street-view").onclick = () => {
      $("sheet").close();
      location.hash = "map";
      scope = p.country === "中国" ? "china" : "world";
      layer = p.tourist ? "city" : p.type;
      layers();
      navigate();
      controller?.focus(id, { street: true });
    };
}
async function prepareRoutes(place) {
  const token = ++flightRequest;
  const count = $("route-count");
  const buttons = [...document.querySelectorAll("[data-open-routes]")];
  try {
    const network = await routesForCity(place, places);
    if (token !== flightRequest || !count.isConnected) return;
    count.textContent = network.codes.join(" / ") || "暂无匹配机场";
    for (const button of buttons) {
      const mode = button.dataset.openRoutes;
      button.disabled = !network.codes.length;
      button.textContent =
        (mode === "domestic" ? "国内" : "国际及地区") +
        " · " +
        network.counts[mode];
      button.onclick = () => {
        $("sheet").close();
        scope = "world";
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
  if (b) showPlace(b.dataset.place, true);
  if (!e.target.closest(".search-wrap")) $("results").hidden = true;
});
function search() {
  const q = $("search").value.trim().toLowerCase();
  if (!q) {
    $("results").hidden = true;
    return;
  }
  const saved = S.records();
  const rows = places
    .filter(
      (p) =>
        p.lookup.includes(q) && (p.type !== "city" || p.tourist || saved[p.id]),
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
            types[p.tourist ? "city" : p.type] +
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
function account() {
  const a = S.state();
  showSheet("SHARED PASSPORT");
  $("detail").innerHTML =
    "<h2>双人空间</h2><p>" +
    esc(a.email || "本机旅行护照") +
    "</p>" +
    (a.email
      ? "<p>" +
        esc(
          a.syncing
            ? "正在同步…"
            : a.error ||
                "待同步 " +
                  a.pending +
                  " 条" +
                  (a.lastSync
                    ? " · 最近同步 " +
                      new Date(a.lastSync).toLocaleString("zh-CN")
                    : ""),
        ) +
        '</p><div class="actions">' +
        btn("sync", "立即同步", "primary") +
        btn("logout", "退出账号") +
        "</div>"
      : a.configured
        ? '<form id="loginForm"><label for="email">邮箱</label><input id="email" required type="email" autocomplete="username"><label for="password">密码</label><input id="password" required type="password" autocomplete="current-password"><div class="actions"><button class="action primary">登录并同步</button></div></form>'
        : "<p>当前记录保存在这台设备。连接项目的 Supabase 后，两个人可用各自的账号登录，共享标记和手记。</p>") +
    '<h3>个人数据存在哪里？</h3><p>用 iPhone 的 Safari 打开时，标记、日期和手记存在这台手机的 Safari「网站数据」里。关闭网页后仍会保留。要看占用空间，可到「设置 → App → Safari → 高级 → 网站数据」搜索 bestioannis.github.io。显示的大小包含离线地图和网页缓存。它们不会提交到 GitHub，也不会自动生成「文件」中的文档。清除网站数据可能删除记录，想留一份独立文件可点「导出备份」。街道底图按当前视野从 OpenFreeMap 加载公开图块。请求中只有地图区域，不包含手记、日期或标记状态。开通同步并登录后，记录也会保存在你们的 Supabase 数据库，仅两位获准成员可通过应用访问。GitHub 公开托管网页代码和地图资料。导出的备份由你保管。</p><h3>备份与恢复</h3><p>导出 JSON 可留存整本护照。导入会合并地点，相同地点使用备份中的记录。</p><div class="actions">' +
    btn("export", "导出备份") +
    btn("import", "导入备份") +
    '</div><input type="file" accept=".json,application/json" id="file" hidden><p id="account-msg" role="status"></p><h3>装到 iPhone</h3><p>在 Safari 打开网站，点分享菜单，选择「添加到主屏幕」。</p><p><a href="SOURCES.md" target="_blank" rel="noopener">地图与目的地资料来源 ↗</a></p>';
  async function perform(fn) {
    try {
      await fn();
      account();
      $("account-msg").textContent = "操作完成";
    } catch (e) {
      $("account-msg").textContent = e.message;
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
    const [atlas, world, extra, tips, tourist] = await Promise.all(
      [
        "atlas.json",
        "world.json",
        "extra.json",
        "travel-tips.json",
        "tourist-cities.json",
      ].map(async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw Error(url);
        return r.json();
      }),
    );
    places = [...new Map([...atlas, ...extra].map((p) => [p.id, p])).values()];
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
    worldShapes = world;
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
    controller = TravelMap.mount($("atlas"), {
      places,
      world,
      onSelect: chooseOnMap,
    });

    $("loading").hidden = true;
    refresh();
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("./sw.js").catch(() => {});
  } catch (e) {
    $("loading").textContent = "地图载入失败，请联网刷新。";
    console.error(e);
  }
}
boot();
