import { selectFlightRoutes } from "./flights.js";

export function createFlightPanel(root, getMap, onClose) {
  const find = (selector) => root.querySelector(selector);
  const controls = [...root.querySelectorAll("[data-flight-mode]")];
  const details = find("details"),
    list = find(".flight-list"),
    summary = find("summary");
  const focus = find(".flight-focus");
  let place, data, group;
  function selectDestination(code, moveMap = true) {
    const row = group?.rows.find((row) => row.code === code);
    if (moveMap) getMap()?.focusFlight(row?.code || null);
    focus.hidden = !row;
    if (!row) return;
    find(".flight-itinerary").textContent =
      row.from.join(" / ") + " → " + row.code;
    find(".flight-distance").textContent =
      row.city + " · " + row.distanceKm.toLocaleString("zh-CN") + " 公里";
    details.open = false;
  }
  function chooseMode(mode) {
    group = selectFlightRoutes(data, mode);
    for (const button of controls)
      button.setAttribute("aria-pressed", button.dataset.flightMode === mode);
    details.open = false;
    focus.hidden = true;
    summary.textContent = "目的地列表（" + group.rows.length + "）";
    list.replaceChildren();
    if (!group.rows.length)
      list.textContent = "本期时刻表未收录这一类直飞航线。";
    for (const row of group.rows) {
      const button = document.createElement("button"),
        city = document.createElement("span"),
        code = document.createElement("b");
      button.type = "button";
      button.dataset.airport = row.code;
      city.textContent = row.city;
      code.textContent = row.code;
      button.append(city, code);
      list.append(button);
    }
    getMap()?.showFlights(group, [+place.lon, +place.lat], {
      onDestination: (code) => selectDestination(code, false),
    });
  }
  controls.forEach(
    (button) => (button.onclick = () => chooseMode(button.dataset.flightMode)),
  );
  list.onclick = (event) => {
    const button = event.target.closest("[data-airport]");
    if (button) selectDestination(button.dataset.airport);
  };
  find(".flight-all").onclick = () => selectDestination(null);
  find(".flight-close").onclick = onClose;
  return {
    open(p, network, mode) {
      find(".flight-meta").open = false;
      place = p;
      data = network;
      root.hidden = false;
      find(".flight-origin").textContent = p.name.replace(/市$/, "") + "出发";
      find(".flight-codes").textContent =
        network.codes.join(" / ") || "暂无匹配机场";
      for (const button of controls)
        button.querySelector("b").textContent =
          network.counts[button.dataset.flightMode];
      find(".flight-date").textContent = "直飞时刻表 · " + data.generated;
      chooseMode(mode);
      find(".flight-close").focus({ preventScroll: true });
    },
    close() {
      root.hidden = true;
      details.open = false;
      group = null;
      data = null;
      getMap()?.clearFlights();
    },
  };
}
