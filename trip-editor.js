import { people } from "./journal-stats.js";

const statusNames = { visited: "去过", wish: "想去" };

export function mountTripEditor(
  root,
  { placeId, store, initialMember, initialVisit, notify },
) {
  const record = (who) => store.records(who)[placeId] || null;
  const defaultMember = () => store.member();
  let actor = Object.hasOwn(people, initialMember)
    ? initialMember
    : defaultMember();
  if (actor === "legacy" && !record("legacy")) actor = defaultMember();
  let account = store.state().email,
    busy = false,
    destroyed = false,
    removal = null;
  let shownVisits = null,
    renderedActor = null;
  const drafts = new Map();
  function draft() {
    if (!drafts.has(actor))
      drafts.set(actor, { main: {}, visit: {}, entry: null, notesOpen: false });
    return drafts.get(actor);
  }
  if (initialVisit) {
    draft().notesOpen = true;
    if (record(actor)?.visits.some((v) => v.id === initialVisit))
      draft().entry = initialVisit;
  }

  root.classList.add("trip-editor");
  root.innerHTML = `
    <div class="traveller-picker" role="group" aria-label="选择旅行者">
      <button type="button" data-actor="a">旅行者 A<small></small></button>
      <button type="button" data-actor="b">旅行者 B<small></small></button>
      <button type="button" data-actor="legacy">旧版记录<small></small></button>
    </div>
    <div class="trip-actions" role="group" aria-label="旅行标记">
      <button type="button" data-mark="visited">✓ 去过</button>
      <button type="button" data-mark="wish">♡ 想去</button>
      <button type="button" class="unmark" data-action="remove">取消标记</button>
    </div>
    <div class="trip-confirm" hidden>
      <p></p><button type="button" data-action="confirm">确认移除</button>
      <button type="button" data-action="keep">保留记录</button>
    </div>
    <details class="trip-notes">
      <summary></summary>
      <div class="trip-fields">
        <label><span data-date-label></span><input type="date" data-field="date" data-form="main"></label>
        <label><span data-note-label></span><textarea rows="3" maxlength="10000" data-field="note" data-form="main"></textarea></label>
        <button type="button" class="trip-save" data-action="save"></button>
      </div>
    </details>
    <div class="trip-return">
      <button type="button" class="trip-add" data-action="new">＋ 记录重访</button>
      <div class="trip-visits"></div>
      <div class="trip-fields trip-visit-form" hidden>
        <h4></h4>
        <label>重访日期<input type="date" data-field="date" data-form="visit"></label>
        <label>这次重访的手记<textarea rows="3" maxlength="10000" data-field="note" data-form="visit"></textarea></label>
        <div class="trip-edit-actions">
          <button type="button" class="trip-save" data-action="save-visit">保存重访</button>
          <button type="button" data-action="close-visit">收起</button>
          <button type="button" class="unmark" data-action="delete-visit">移除这次重访</button>
        </div>
      </div>
    </div>`;
  const find = (selector) => root.querySelector(selector);
  const action = (name) => find('[data-action="' + name + '"]');
  const fields = [...root.querySelectorAll("[data-field]")];
  const authorButtons = [...root.querySelectorAll("[data-actor]")];
  const markButtons = [...root.querySelectorAll("[data-mark]")];
  const notes = find("details"),
    visitsList = find(".trip-visits"),
    visitForm = find(".trip-visit-form");
  const confirmBox = find(".trip-confirm");

  function rebuildVisits(visits) {
    if (visits === shownVisits) return;
    if (
      visits &&
      shownVisits &&
      visits.length === shownVisits.length &&
      visits.every((v, i) => {
        const previous = shownVisits[i];
        return (
          previous.id === v.id &&
          previous.note === v.note &&
          previous.date === v.date
        );
      })
    )
      return;
    shownVisits = visits;
    const list = document.createDocumentFragment();
    for (const v of [...(visits || [])].reverse()) {
      const button = document.createElement("button");
      const date = document.createElement("b"),
        preview = document.createElement("span");
      button.type = "button";
      button.dataset.visit = v.id;
      date.textContent = v.date || "日期待补";
      preview.textContent = v.note || "查看重访";
      button.append(date, preview);
      list.append(button);
    }
    visitsList.replaceChildren(list);
  }
  function refresh() {
    if (destroyed) return;
    if (account !== store.state().email) {
      account = store.state().email;
      actor = defaultMember();
      removal = null;
      drafts.clear();
      renderedActor = null;
    }
    if (actor === "legacy" && !record(actor)) actor = defaultMember();
    const current = record(actor),
      editing = draft();
    const visit = current?.visits.find((v) => v.id === editing.entry);
    if (editing.entry && editing.entry !== "new" && !visit) {
      editing.entry = Object.keys(editing.visit).length ? "new" : null;
      if (editing.entry)
        notify("这次重访已在其他设备移除，可以将草稿存为新重访。");
    }
    for (const button of authorButtons) {
      const who = button.dataset.actor,
        saved = record(who);
      button.hidden = who === "legacy" && !saved;
      button.setAttribute("aria-pressed", String(who === actor));
      button.querySelector("small").textContent =
        statusNames[saved?.status] || "未标记";
    }
    for (const button of markButtons)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.mark === current?.status),
      );
    action("remove").hidden = !current;
    confirmBox.hidden = !removal;
    if (removal)
      confirmBox.querySelector("p").textContent = removal.visitId
        ? "移除" + people[actor] + "的这次重访？"
        : "移除" + people[actor] + "在这里的标记、手记和重访记录？";
    const wish = current?.status === "wish";
    notes.querySelector("summary").textContent = wish
      ? "旅行计划"
      : "旅行日期与手记";
    find("[data-date-label]").textContent = wish ? "计划日期" : "旅行日期";
    find("[data-note-label]").textContent = wish
      ? "想去的理由与安排"
      : "旅行手记";
    if (renderedActor !== actor) {
      notes.open = editing.notesOpen;
      renderedActor = actor;
    }
    action("save").textContent = current ? "保存修改" : "保存并标为去过";
    for (const input of fields) {
      const { form, field } = input.dataset;
      const source = form === "main" ? current : visit;
      const value = editing[form][field] ?? source?.[field] ?? "";
      if (input.value !== value) input.value = value;
    }
    find(".trip-return").hidden =
      current?.status !== "visited" &&
      !current?.visits.length &&
      !editing.entry;
    rebuildVisits(current?.visits);
    visitForm.hidden = !editing.entry;
    visitForm.querySelector("h4").textContent =
      editing.entry === "new" ? "记录重访" : "编辑重访";
    action("delete-visit").hidden = !visit;
  }
  notes.ontoggle = () => {
    draft().notesOpen = notes.open;
  };
  function onInput(event) {
    const { form, field } = event.target.dataset;
    if (form && field) draft()[form][field] = event.target.value;
  }
  root.addEventListener("input", onInput);
  function visitEditor(entry) {
    if (draft().entry !== entry) {
      draft().entry = entry;
      draft().visit = {};
    }
    removal = null;
    refresh();
    if (entry) visitForm.scrollIntoView({ block: "nearest" });
  }
  function confirmRemoval(visitId) {
    const current = record(actor);
    if (!current) return;
    const snapshot = visitId
      ? current.visits.find((v) => v.id === visitId)
      : current;
    if (!snapshot) return;
    removal = { visitId, snapshot };
    refresh();
    action("keep").focus({ preventScroll: true });
    confirmBox.scrollIntoView({ block: "nearest" });
  }
  async function removeConfirmed() {
    const { visitId, snapshot } = removal;
    const current = record(actor),
      who = actor,
      email = account;
    const latest = visitId
      ? current?.visits.find((v) => v.id === visitId)
      : current;
    if (JSON.stringify(snapshot) !== JSON.stringify(latest)) {
      removal = null;
      notify("记录已有新修改，请重新确认。");
      return;
    }
    if (visitId) {
      await store.saveVisit(placeId, visitId, null, who);
      if (drafts.has(who)) {
        drafts.get(who).entry = null;
        drafts.get(who).visit = {};
      }
      notify("已移除这次重访");
    } else {
      await store.save(placeId, null, who);
      drafts.delete(who);
      notify("已取消" + people[who] + "的标记", async () => {
        if (store.state().email !== email || record(who))
          return notify("这条记录已有变化，无法撤销。");
        await store.save(placeId, snapshot, who);
        notify("已恢复标记和手记");
      });
    }
    removal = null;
  }
  async function onClick(event) {
    const button = event.target.closest("button");
    if (!button || busy) return;
    busy = true;
    try {
      const current = record(actor),
        editing = draft();
      const { actor: switchTo, mark, visit, action: name } = button.dataset;
      if (switchTo) {
        editing.notesOpen = notes.open;
        actor = switchTo;
        removal = null;
        if (actor !== "legacy" && store.member() !== actor)
          store.setMember(actor);
      } else if (mark || name === "save") {
        const status = mark || current?.status || "visited";
        const saving = { ...editing.main };
        await store.save(
          placeId,
          {
            status,
            date: current?.date || "",
            note: current?.note || "",
            ...saving,
          },
          actor,
        );
        for (const [field, value] of Object.entries(saving))
          if (editing.main[field] === value) delete editing.main[field];
        removal = null;
        notify(
          people[actor] +
            (mark ? "已标为「" + statusNames[status] + "」" : "的手记已保存"),
        );
      } else if (visit || name === "new") visitEditor(visit || "new");
      else if (name === "close-visit") visitEditor(null);
      else if (name === "remove") {
        if (
          current &&
          !current.date &&
          !current.note &&
          !current.visits.length &&
          !Object.keys(editing.main).length
        ) {
          removal = { visitId: null, snapshot: current };
          await removeConfirmed();
        } else confirmRemoval(null);
      } else if (name === "delete-visit") confirmRemoval(editing.entry);
      else if (name === "confirm" && removal) await removeConfirmed();
      else if (name === "keep") removal = null;
      else if (name === "save-visit") {
        const v = current?.visits.find((v) => v.id === editing.entry);
        const fields = {
          date: v?.date || "",
          note: v?.note || "",
          ...editing.visit,
        };
        if (!fields.date && !fields.note.trim())
          return notify("请填写重访日期或手记。");
        let visitId = v?.id;
        if (editing.entry === "new")
          visitId = await store.addVisit(placeId, fields, actor);
        else if (v) await store.saveVisit(placeId, v.id, fields, actor);
        else return notify("这次重访已移除。");
        for (const [field, value] of Object.entries(fields))
          if (editing.visit[field] === value) delete editing.visit[field];
        if (Object.keys(editing.visit).length) editing.entry = visitId;
        else visitEditor(null);
        notify(people[actor] + "的重访已保存");
      }
    } catch (err) {
      notify(err.message || "保存时出现问题，请重试。");
    } finally {
      busy = false;
      refresh();
    }
  }
  root.addEventListener("click", onClick);
  refresh();
  if (draft().entry)
    requestAnimationFrame(() => {
      if (!destroyed) visitForm.scrollIntoView({ block: "nearest" });
    });
  return {
    refresh,
    destroy() {
      destroyed = true;
      notes.ontoggle = null;
      root.removeEventListener("input", onInput);
      root.removeEventListener("click", onClick);
    },
  };
}
