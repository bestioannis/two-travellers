(() => {
  "use strict";
  const config = window.TRAVEL_CONFIG || {};
  const url = (config.url || "").replace(/\/+$/, "");
  const key = config.publishableKey || "";
  const configured =
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) &&
    (key.startsWith("sb_publishable_") || isLegacyAnon(key));
  const prefix =
    "two-travellers/v1/" + new URL("./", location.href).pathname + "/";
  const guest = prefix + "local";
  const sessionKey = prefix + url + "/session";
  const activity = { syncing: false, lastSync: "", error: "" };
  let currentSync;
  let wakeup;
  const localLocks = new Map();

  function isLegacyAnon(token) {
    try {
      return (
        JSON.parse(
          atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
        ).role === "anon"
      );
    } catch {
      return false;
    }
  }
  function read(key, fallback) {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  }
  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function lock(name, fn) {
    if (navigator.locks) return navigator.locks.request(name, fn);
    const work = (localLocks.get(name) || Promise.resolve())
      .catch(() => {})
      .then(fn);
    localLocks.set(name, work);
    return work;
  }
  function changed() {
    window.dispatchEvent(new Event("travelstore:change"));
  }
  function session() {
    return configured ? read(sessionKey, null) : null;
  }
  function namespace(s = session()) {
    return s ? prefix + url + "/" + s.id : guest;
  }
  const members = ["a", "b"];
  // A second independent mark keeps an existing Muir record and a former
  // shared record at the same place, including wishes which are not visits.
  const sharedPrefix = "shared/";
  const sharedMark = sharedPrefix + "mark";
  const primary = "mark";
  const stampPattern =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[a-f\d-]{36}$/;
  const eventPattern =
    /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;
  const cache = new Map();
  let dataRevision = 0;
  let viewCache;

  function rowKey(member, id, entryId) {
    return JSON.stringify([member, id, entryId]);
  }
  function rowIdentity(row) {
    return rowKey(row.member, row.place_id, row.entry_id);
  }
  function freshSnapshot() {
    return { version: 3, rows: {}, pending: {}, lastSync: "" };
  }
  function ownedRow(row) {
    return row.member === "legacy"
      ? { ...row, member: "a", entry_id: sharedPrefix + row.entry_id }
      : row;
  }
  // The wire format remains compatible with installations running V2 SQL.
  function wireRow(row) {
    return row.member === "a" && row.entry_id.startsWith(sharedPrefix)
      ? {
          ...row,
          member: "legacy",
          entry_id: row.entry_id.slice(sharedPrefix.length),
        }
      : row;
  }
  function mergeOlderStorage(ns, data) {
    let edited = false;
    const v2 = read(ns + "/v2", null);
    const v1 = read(ns, null);
    for (const [old, memberAware] of [
      [v1, false],
      [v2, true],
    ]) {
      if (!old) continue;
      for (const source of Object.values(old.rows || {})) {
        const wire = memberAware
          ? source
          : { ...source, member: "legacy", entry_id: primary };
        const row = ownedRow(wire),
          key = rowIdentity(row);
        if (data.rows[key] && data.rows[key].stamp >= row.stamp) continue;
        data.rows[key] = row;
        delete data.pending[key];
        const previousKey = memberAware ? rowIdentity(wire) : source.place_id;
        if (old.pending?.[previousKey]) data.pending[key] = row.stamp;
        edited = true;
      }
      if ((old.lastSync || "") > data.lastSync) data.lastSync = old.lastSync;
    }
    return edited;
  }
  const scheduledUpgrades = new Set();
  function snapshot(ns = namespace(), reread = false) {
    if (!reread && cache.has(ns)) return cache.get(ns);
    const stored = read(ns + "/v3", null);
    const data = stored || freshSnapshot();
    // An older tab can still edit V1 or V2. Inspect those keys at startup and
    // on storage changes; per-row stamps also protect later V3 deletions.
    if (
      (!stored || !cache.has(ns) || scheduledUpgrades.has(ns)) &&
      mergeOlderStorage(ns, data) &&
      !scheduledUpgrades.has(ns)
    ) {
      scheduledUpgrades.add(ns);
      // First-paint reads are synchronous. Re-read under the editing lock
      // before persisting in case another tab wrote in the meantime.
      Promise.resolve()
        .then(() => update(ns, () => false))
        .catch(() => {})
        .finally(() => scheduledUpgrades.delete(ns));
    }
    cache.set(ns, data);
    return data;
  }
  function invalidate() {
    ++dataRevision;
    viewCache = undefined;
  }
  function update(ns, fn) {
    return lock(ns, () => {
      // Re-read under the cross-tab lock. A storage event may still be in transit.
      const data = snapshot(ns, true);
      const result = fn(data);
      try {
        write(ns + "/v3", data);
      } catch (error) {
        cache.delete(ns);
        invalidate();
        throw error;
      }
      if (result !== false) invalidate();
      changed();
      return result;
    });
  }
  function safeId(id) {
    return (
      typeof id === "string" &&
      id.length > 0 &&
      id.length <= 240 &&
      !Object.hasOwn(Object.prototype, id) &&
      !/[\u0000-\u001f]/.test(id)
    );
  }
  function member() {
    const s = session();
    const active = read(namespace(s) + "/member", null);
    return active === "a" || active === "b"
      ? active
      : s?.slot === 2
        ? "b"
        : "a";
  }
  function setMember(value) {
    if (value !== "a" && value !== "b") throw new Error("请选择一位旅行者。");
    write(namespace() + "/member", value);
    changed();
  }
  function checkTarget(id, actor) {
    if (!safeId(id) || !members.includes(actor))
      throw new Error("地点或旅行者编号无效。");
  }
  function validate(value) {
    if (
      !value ||
      !["visited", "wish"].includes(value.status) ||
      (value.note != null &&
        (typeof value.note !== "string" || value.note.length > 10000)) ||
      (value.date != null &&
        (typeof value.date !== "string" ||
          (value.date && !/^\d{4}-\d{2}-\d{2}$/.test(value.date))))
    ) {
      throw new Error("记录格式无效，或笔记超过 10,000 字。");
    }
    return {
      status: value.status,
      note: value.note || "",
      date: value.date || "",
    };
  }
  function visitFields(value) {
    return validate({ ...value, status: "visited" });
  }
  function isVisitId(id) {
    return (
      typeof id === "string" &&
      eventPattern.test(
        id.startsWith(sharedPrefix) ? id.slice(sharedPrefix.length) : id,
      )
    );
  }
  function recordFields(value) {
    const main = validate(value);
    if (value.sharedMain === true) main.sharedMain = true;
    if (Object.hasOwn(value, "previousMark"))
      main.previousMark =
        value.previousMark === null ? null : validate(value.previousMark);
    if (value.visits === undefined) return main;
    if (!Array.isArray(value.visits)) throw new Error("重访记录格式无效。");
    const seen = new Set();
    main.visits = value.visits.map((v) => {
      if (!v || !isVisitId(v.id) || seen.has(v.id))
        throw new Error("重访编号无效或重复。");
      seen.add(v.id);
      const { date, note } = visitFields(v);
      return { id: v.id, date, note };
    });
    return main;
  }
  function setRow(data, id, actor, entryId, value, queue) {
    const key = rowKey(actor, id, entryId);
    const old = data.rows[key];
    const { status, note, date } = value || {
      status: "deleted",
      note: "",
      date: "",
    };
    if (
      (!old && !value) ||
      (old && old.status === status && old.date === date && old.note === note)
    )
      return false;
    const time = Math.max(
      Date.now(),
      old ? Date.parse(old.stamp.slice(0, 24)) + 1 : 0,
    );
    const stamp = new Date(time).toISOString() + "_" + crypto.randomUUID();
    data.rows[key] = {
      place_id: id,
      member: actor,
      entry_id: entryId,
      status,
      note,
      date,
      stamp,
    };
    if (queue) data.pending[key] = stamp;
    return true;
  }
  function liveRow(data, actor, id, entryId) {
    const r = data.rows[rowKey(actor, id, entryId)];
    return r && r.status !== "deleted" ? r : null;
  }
  function mainEntry(data, actor, id) {
    return actor === "a" &&
      !liveRow(data, actor, id, primary) &&
      liveRow(data, actor, id, sharedMark)
      ? sharedMark
      : primary;
  }
  function putRecord(data, id, actor, value, queue, source) {
    const oldShared = source === "legacy";
    const hasPrevious = value && Object.hasOwn(value, "previousMark");
    let mainId = mainEntry(data, actor, id);
    if (oldShared || (value?.sharedMain && actor === "a")) mainId = sharedMark;
    else if (source || value?.previousMark) mainId = primary;
    let edited = setRow(data, id, actor, mainId, value, queue);
    if (actor === "a") {
      if (!value || (hasPrevious && mainId === primary)) {
        if (
          setRow(
            data,
            id,
            actor,
            sharedMark,
            value?.previousMark || null,
            queue,
          )
        )
          edited = true;
      } else if (source === "v3" && mainId === sharedMark) {
        if (setRow(data, id, actor, primary, null, queue)) edited = true;
      }
    }
    if (value && !value.visits) return edited;
    const keep = new Set([primary, sharedMark]);
    for (const visit of value?.visits || []) {
      const entryId = oldShared ? sharedPrefix + visit.id : visit.id;
      keep.add(entryId);
      if (setRow(data, id, actor, entryId, visitFields(visit), queue))
        edited = true;
    }
    for (const old of Object.values(data.rows)) {
      if (
        old.member !== actor ||
        old.place_id !== id ||
        keep.has(old.entry_id) ||
        old.status === "deleted"
      )
        continue;
      // A V2 backup may contain A and the former shared member separately.
      if (
        (oldShared || source === "v2") &&
        old.entry_id.startsWith(sharedPrefix) !== oldShared
      )
        continue;
      if (setRow(data, id, actor, old.entry_id, null, queue)) edited = true;
    }
    return edited;
  }
  function records(actor) {
    const ns = namespace();
    if (actor === "legacy") return Object.create(null);
    if (actor !== undefined && !members.includes(actor))
      throw new Error("未知旅行者。");
    if (!viewCache || viewCache.ns !== ns) {
      const views = Object.fromEntries(
        [...members, "all"].map((k) => [k, Object.create(null)]),
      );
      for (const row of Object.values(snapshot(ns).rows)) {
        if (!members.includes(row.member) || row.status === "deleted") continue;
        const bucket = views[row.member];
        const record = (bucket[row.place_id] ||= {
          status: "visited",
          date: "",
          note: "",
          visits: [],
        });
        if (row.entry_id === primary || row.entry_id === sharedMark) {
          const data = snapshot(ns);
          const { status, date, note } = row;
          if (
            row.entry_id === sharedMark &&
            liveRow(data, "a", row.place_id, primary)
          )
            record.previousMark = { status, date, note };
          else {
            Object.assign(record, { status, date, note });
            if (row.entry_id === sharedMark) record.sharedMain = true;
          }
        } else {
          record.visits.push({
            id: row.entry_id,
            date: row.date,
            note: row.note,
          });
        }
      }
      for (const bucket of members) {
        for (const [id, r] of Object.entries(views[bucket])) {
          r.visits.sort(
            (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
          );
          const previous = views.all[id];
          if (
            !previous ||
            (r.status === "visited" && previous.status !== "visited") ||
            (r.status === previous.status && r.date > previous.date)
          )
            views.all[id] = r;
        }
      }
      viewCache = { ns, views };
    }
    return viewCache.views[actor || "all"];
  }
  function state() {
    const s = session();
    const data = snapshot(namespace(s));
    return {
      ...activity,
      lastSync: data.lastSync,
      configured,
      email: s?.email || "",
      pending: Object.keys(data.pending).length,
      member: member(),
    };
  }
  function schedule() {
    clearTimeout(wakeup);
    if (session()) wakeup = setTimeout(() => sync().catch(() => {}), 600);
  }
  async function save(id, value, actor = member()) {
    checkTarget(id, actor);
    const clean = value === null ? null : recordFields(value);
    const ns = namespace();
    await update(ns, (d) => {
      const current = liveRow(d, actor, id, mainEntry(d, actor, id));
      if (clean && current) {
        if (!Object.hasOwn(value, "note")) clean.note = current.note;
        if (!Object.hasOwn(value, "date")) clean.date = current.date;
      }
      return putRecord(d, id, actor, clean, ns !== guest);
    });
    schedule();
  }
  async function addVisit(id, value, actor = member()) {
    checkTarget(id, actor);
    const fields = visitFields(value);
    const visitId = crypto.randomUUID(),
      ns = namespace();
    await update(ns, (d) => {
      const mainId = mainEntry(d, actor, id);
      const old = d.rows[rowKey(actor, id, mainId)];
      if (!old || old.status !== "visited") {
        setRow(
          d,
          id,
          actor,
          mainId,
          { status: "visited", date: old?.date || "", note: old?.note || "" },
          ns !== guest,
        );
      }
      return setRow(d, id, actor, visitId, fields, ns !== guest);
    });
    schedule();
    return visitId;
  }
  async function saveVisit(id, visitId, value, actor = member()) {
    checkTarget(id, actor);
    if (!isVisitId(visitId)) throw new Error("重访编号无效。");
    const clean = value === null ? null : visitFields(value);
    const ns = namespace();
    await update(ns, (d) => {
      const old = d.rows[rowKey(actor, id, visitId)];
      if (!old || old.status === "deleted") throw new Error("这次重访已移除。");
      return setRow(d, id, actor, visitId, clean, ns !== guest);
    });
    schedule();
  }
  function exportBackup() {
    const profiles = Object.fromEntries(members.map((m) => [m, records(m)]));
    return JSON.stringify(
      {
        format: "two-travellers",
        version: 3,
        exportedAt: new Date().toISOString(),
        profiles,
      },
      null,
      2,
    );
  }
  function plainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
  async function importBackup(input) {
    let b;
    try {
      b = JSON.parse(input);
    } catch {
      throw new Error("无法读取备份文件。");
    }
    if (b?.format !== "two-travellers" || ![1, 2, 3].includes(b.version))
      throw new Error("需要双人地图导出的 JSON 备份。");
    const profiles = b.version === 1 ? { legacy: b.records } : b.profiles;
    if (!plainObject(profiles) || !Object.keys(profiles).length)
      throw new Error("备份格式无效。");
    const entries = [];
    for (const [actor, rows] of Object.entries(profiles)) {
      if (
        !(members.includes(actor) || (b.version < 3 && actor === "legacy")) ||
        !plainObject(rows)
      )
        throw new Error("备份包含无效的旅行者或记录。");
      for (const [id, r] of Object.entries(rows)) {
        const owner = actor === "legacy" ? "a" : actor;
        checkTarget(id, owner);
        const record = recordFields(r);
        if (
          b.version < 3 &&
          record.visits?.some((v) => !eventPattern.test(v.id))
        )
          throw new Error("旧备份中的重访编号无效。");
        if (
          owner === "b" &&
          (record.sharedMain ||
            record.previousMark ||
            record.visits?.some((v) => v.id.startsWith(sharedPrefix)))
        )
          throw new Error("备份中的旅行者编号无效。");
        if (b.version === 3) {
          if (record.sharedMain && record.previousMark)
            throw new Error("备份包含冲突的标记。");
          record.previousMark ??= null;
          record.visits ??= [];
        }
        entries.push([
          id,
          owner,
          record,
          b.version === 3 ? "v3" : actor === "legacy" ? "legacy" : "v2",
        ]);
      }
    }
    const ns = namespace();
    await update(ns, (d) => {
      let edited = false;
      for (const [id, actor, value, source] of entries)
        if (putRecord(d, id, actor, value, ns !== guest, source)) edited = true;
      return edited;
    });
    schedule();
    return entries.length;
  }

  async function api(path, token, body, headers = {}) {
    if (!configured) throw new Error("当前护照仅保存在本机。");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          apikey: key,
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      const text = await response.text();
      let result;
      try {
        result = text ? JSON.parse(text) : null;
      } catch {
        result = null;
      }
      if (!response.ok) {
        const error = new Error(
          result?.message ||
            result?.msg ||
            result?.error_description ||
            "云端请求失败 (" + response.status + ")",
        );
        error.status = response.status;
        throw error;
      }
      return result;
    } catch (error) {
      if (!error.status) throw new Error("网络连接中断或超时，请联网后重试。");
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function authSession(result) {
    return {
      id: result.user.id,
      email: result.user.email,
      access: result.access_token,
      refresh: result.refresh_token,
      expires:
        result.expires_at || Math.floor(Date.now() / 1000) + result.expires_in,
    };
  }
  async function fresh(id) {
    return lock(sessionKey, async () => {
      let s = session();
      if (!s || s.id !== id) throw new Error("登录状态已变更。");
      if (s.expires * 1000 <= Date.now() + 60000) {
        const slot = s.slot;
        s = authSession(
          await api("/auth/v1/token?grant_type=refresh_token", null, {
            refresh_token: s.refresh,
          }),
        );
        s.slot = slot;
        write(sessionKey, s);
      }
      return s;
    });
  }
  async function checkMember(s) {
    const members = await api(
      "/rest/v1/travel_members?select=user_id,slot&user_id=eq." +
        encodeURIComponent(s.id),
      s.access,
    );
    if (!Array.isArray(members) || !members.length)
      throw new Error("此账号尚未加入双人旅行地图。");
    return Number(members[0].slot);
  }
  async function login(email, password) {
    if (!configured) throw new Error("请先配置 Supabase。");
    const s = authSession(
      await api("/auth/v1/token?grant_type=password", null, {
        email: email.trim(),
        password,
      }),
    );
    s.slot = await checkMember(s);
    // Guest edits move into the shared journal only after membership succeeds.
    await lock(sessionKey, () =>
      lock(guest, async () => {
        const local = snapshot(guest, true);
        await update(namespace(s), (d) => {
          let imported = false;
          for (const r of Object.values(local.rows)) {
            const key = rowIdentity(r);
            if (
              r.status !== "deleted" &&
              (!d.rows[key] || d.rows[key].stamp < r.stamp)
            ) {
              d.rows[key] = r;
              d.pending[key] = r.stamp;
              imported = true;
            }
          }
          return imported;
        });
        write(sessionKey, s);
        localStorage.removeItem(guest);
        localStorage.removeItem(guest + "/v2");
        localStorage.removeItem(guest + "/v3");
        localStorage.removeItem(guest + "/member");
        cache.delete(guest);
        invalidate();
      }),
    );
    activity.error = "";
    changed();
    schedule();
  }
  async function logout() {
    const s = await lock(sessionKey, () => {
      const previous = session();
      localStorage.removeItem(sessionKey);
      invalidate();
      return previous;
    });
    activity.error = "";
    changed();
    if (s)
      await api("/auth/v1/logout?scope=local", s.access, {}).catch(() => {});
  }
  async function exchange(id) {
    const s = await fresh(id);
    const ns = namespace(s);
    await checkMember(s);
    const initial = snapshot(ns);
    const edits = Object.keys(initial.pending).map((k) => initial.rows[k]);
    for (let start = 0; start < edits.length; start += 100) {
      const batch = edits.slice(start, start + 100);
      await api("/rest/v1/rpc/travel_apply_entries", (await fresh(id)).access, {
        changes: batch.map(wireRow),
      });
      await update(ns, (d) => {
        for (const r of batch) {
          const key = rowIdentity(r);
          if (d.pending[key] === r.stamp) delete d.pending[key];
        }
        return false;
      });
    }
    let cursor = 0;
    for (;;) {
      const params = new URLSearchParams({
        select: "row_id,place_id,member,entry_id,status,note,date,stamp",
        order: "row_id.asc",
        limit: "250",
        row_id: "gt." + cursor,
      });
      const page = await api(
        "/rest/v1/travel_entries?" + params,
        (await fresh(id)).access,
      );
      if (!Array.isArray(page)) throw new Error("云端返回了无法读取的数据。");
      if (!page.length) break;
      await update(ns, (d) => {
        let edited = false;
        for (const { row_id: unused, ...raw } of page) {
          const r = ownedRow(raw);
          if (
            !safeId(r.place_id) ||
            !members.includes(r.member) ||
            !(raw.entry_id === primary || eventPattern.test(raw.entry_id)) ||
            !stampPattern.test(r.stamp)
          )
            throw new Error("云端记录格式无效。");
          const key = rowIdentity(r),
            old = d.rows[key];
          if (!old || r.stamp > old.stamp) {
            d.rows[key] = r;
            delete d.pending[key];
            edited = true;
          }
        }
        return edited;
      });
      const next = Number(page[page.length - 1].row_id);
      if (!Number.isSafeInteger(next) || next <= cursor)
        throw new Error("云端分页编号无效。");
      cursor = next;
    }
    await update(ns, (d) => {
      d.lastSync = new Date().toISOString();
      return false;
    });
  }
  async function sync() {
    if (currentSync) return currentSync;
    const s = session();
    if (!s) return;
    activity.syncing = true;
    activity.error = "";
    currentSync = exchange(s.id)
      .catch((err) => {
        if (session()?.id === s.id) activity.error = err.message;
        throw err;
      })
      .finally(() => {
        currentSync = null;
        activity.syncing = false;
        changed();
        const now = session();
        if (now && (now.id !== s.id || (!activity.error && state().pending)))
          schedule();
      });
    changed();
    return currentSync;
  }
  window.TravelStore = {
    records,
    member,
    setMember,
    addVisit,
    saveVisit,
    revision: () => dataRevision,
    save,
    state,
    exportBackup,
    importBackup,
    login,
    logout,
    sync,
  };
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key.startsWith(prefix)) {
      cache.clear();
      invalidate();
      changed();
      if (e.key === sessionKey) schedule();
    }
  });
  window.addEventListener("online", schedule);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) schedule();
  });
  setInterval(() => {
    if (session() && !document.hidden && navigator.onLine !== false) schedule();
  }, 30000);
  schedule();
})();
