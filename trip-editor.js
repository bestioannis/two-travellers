import { people } from "./journal-stats.js";

export function mountMarkPicker(root, { placeId, store, notify }) {
  let busy = false,
    confirmation = null;
  const member = () => store.member();
  const saved = (who) => store.records(who)[placeId] || null;
  root.className = "trip-editor";
  root.innerHTML = `<div class="traveller-picker" role="group" aria-label="选择旅行者">
    <button type="button" data-actor="a"><span>Muir</span><small></small></button>
    <button type="button" data-actor="b"><span>Nancy</span><small></small></button>
  </div><div class="trip-actions" role="group" aria-label="地点标记">
    <button type="button" data-mark="visited"><b aria-hidden="true">✓</b> 去过</button>
    <button type="button" data-mark="wish"><b aria-hidden="true">♡</b> 想去</button>
    <button type="button" class="unmark" data-remove>取消标记</button></div>
    <div class="trip-confirm" hidden><p></p><button type="button" data-confirm>确认移除</button><button type="button" data-keep>保留</button></div>`;
  const confirm = root.querySelector(".trip-confirm");
  function refresh() {
    const who = member(),
      r = saved(who);
    for (const button of root.querySelectorAll("[data-actor]")) {
      const id = button.dataset.actor,
        value = saved(id);
      button.setAttribute("aria-pressed", String(id === who));
      button.querySelector("small").textContent =
        value?.status === "visited"
          ? "去过"
          : value?.status === "wish"
            ? "想去"
            : "未标记";
    }
    for (const b of root.querySelectorAll("[data-mark]"))
      b.setAttribute("aria-pressed", String(r?.status === b.dataset.mark));
    root.querySelector("[data-remove]").hidden = !r;
    if (
      confirmation &&
      (confirmation.who !== who || confirmation.email !== store.state().email)
    )
      confirmation = null;
    confirm.hidden = !confirmation;
    if (confirmation)
      confirm.querySelector("p").textContent =
        "取消 " + people[who] + " 的标记，同时移除这个地点保存的历史记录？";
  }
  async function remove(who, old, email) {
    await store.save(placeId, null, who);
    confirmation = null;
    notify("已取消 " + people[who] + " 的标记", async () => {
      if (store.state().email !== email || saved(who))
        return notify("记录已有新修改");
      await store.save(placeId, old, who);
      notify("已恢复标记");
    });
  }
  async function click(e) {
    const b = e.target.closest("button");
    if (!b || busy) return;
    const who = member(),
      r = saved(who),
      email = store.state().email;
    busy = true;
    try {
      if (b.dataset.actor) {
        confirmation = null;
        store.setMember(b.dataset.actor);
      } else if (b.dataset.mark) {
        confirmation = null;
        await store.save(placeId, { status: b.dataset.mark }, who);
        notify(
          people[who] +
            " 已标为「" +
            (b.dataset.mark === "wish" ? "想去" : "去过") +
            "」",
        );
      } else if (b.hasAttribute("data-remove") && r) {
        if (r.date || r.note || r.visits?.length || r.previousMark)
          confirmation = { who, email, record: r };
        else await remove(who, r, email);
      } else if (b.hasAttribute("data-confirm") && confirmation) {
        if (JSON.stringify(r) !== JSON.stringify(confirmation.record))
          notify("标记已更新，请重新确认");
        else await remove(who, r, email);
        confirmation = null;
      } else if (b.hasAttribute("data-keep")) confirmation = null;
    } catch (err) {
      notify(err.message || "保存失败，请重试");
    } finally {
      busy = false;
      refresh();
    }
  }
  refresh();
  root.addEventListener("click", click);
  return {
    refresh,
    destroy() {
      root.removeEventListener("click", click);
    },
  };
}
