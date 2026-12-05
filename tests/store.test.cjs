/* Run with node --test tests/store.test.cjs. All storage and HTTP are local fakes. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { webcrypto } = require("node:crypto");
const source = fs.readFileSync(path.join(__dirname, "..", "store.js"), "utf8");
const guestKey = "two-travellers/v1//trip//local";
function catalogServer() {
  const rows = new Map();
  const server = {
    rows,
    offline: false,
    uploads: 0,
    async request(url, options) {
      if (server.offline) throw Error("offline");
      const u = new URL(url),
        user = options.headers.Authorization?.slice(7);
      const body = options.body && JSON.parse(options.body);
      let result,
        status = 200;
      if (u.pathname.endsWith("/token")) {
        result = {
          user: { id: body.email, email: body.email },
          access_token: body.email,
          refresh_token: "session",
          expires_in: 3600,
        };
      } else if (u.pathname.endsWith("/travel_members")) {
        result = ["a", "b"].includes(user)
          ? [{ user_id: user, slot: user === "a" ? 1 : 2 }]
          : [];
      } else if (u.pathname.endsWith("/travel_apply_entries")) {
        server.uploads++;
        if (server.beforeUpload) await server.beforeUpload(body.changes);
        for (const r of body.changes) {
          const key = JSON.stringify([r.member, r.place_id, r.entry_id]),
            old = rows.get(key);
          if (!old || r.stamp > old.stamp)
            rows.set(key, { ...r, row_id: old?.row_id || rows.size + 1 });
        }
        result = null;
      } else if (u.pathname.endsWith("/travel_entries")) {
        const after = Number(u.searchParams.get("row_id").slice(3));
        result = [...rows.values()]
          .sort((a, b) => a.row_id - b.row_id)
          .filter((r) => r.row_id > after)
          .slice(0, 250);
      } else if (u.pathname.endsWith("/logout")) result = null;
      else {
        status = 404;
        result = { message: "unknown endpoint" };
      }
      return new Response(JSON.stringify(result), { status });
    },
  };
  return server;
}
function openDevice({
  storage = new Map(),
  server = null,
  clock = Date.now(),
} = {}) {
  const window = new EventTarget();
  window.TRAVEL_CONFIG = server
    ? {
        url: "https://example.supabase.co",
        publishableKey: "sb_publishable_test",
      }
    : {};
  let time = clock;
  class DeviceDate extends Date {
    static now() {
      return time;
    }
  }
  const localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  vm.runInNewContext(source, {
    window,
    document: new EventTarget(),
    localStorage,
    navigator: {},
    location: new URL("https://example.test/trip/"),
    URL,
    URLSearchParams,
    Date: DeviceDate,
    crypto: webcrypto,
    Event,
    fetch: server
      ? server.request
      : () => {
          throw Error("unexpected request");
        },
    AbortController,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
  });
  return {
    S: window.TravelStore,
    storage,
    setTime: (t) => {
      time = t;
    },
  };
}
function legacyBackup(records) {
  return JSON.stringify({ format: "two-travellers", version: 1, records });
}
const wish = { status: "wish", note: "下次去", date: "2024-05-06" };
const visited = { status: "visited", note: "第一次旅行", date: "2025-04-03" };
test("V1 local records migrate to Muir and both profiles survive backup and reload", async () => {
  const stamp = "2025-05-15T00:00:00.000Z_00000000-0000-0000-0000-000000000000";
  const storage = new Map([
    [
      guestKey,
      JSON.stringify({
        rows: { kyoto: { place_id: "kyoto", ...wish, stamp } },
        pending: {},
      }),
    ],
  ]);
  const { S } = openDevice({ storage });
  assert.equal(S.records("a").kyoto.note, wish.note);
  assert.equal(S.records("legacy").kyoto, undefined);
  await S.save("kyoto", visited, "a");
  const id = await S.addVisit(
    "kyoto",
    { date: "2025-11-25", note: "再访" },
    "a",
  );
  S.setMember("b");
  await S.save("kyoto", wish);
  assert.equal(S.records("a").kyoto.visits[0].id, id);
  assert.equal(S.records("b").kyoto.visits.length, 0);
  assert.equal(S.records().kyoto.status, "visited");
  const backup = S.exportBackup(),
    old = S.records("a").kyoto;
  await S.save("kyoto", null, "a");
  assert.equal(S.records().kyoto.status, "wish");
  await S.save("kyoto", old, "a");
  await S.saveVisit("kyoto", id, { date: "2025-11-26", note: "补记" }, "a");
  assert.equal(S.records("a").kyoto.visits[0].note, "补记");
  const other = openDevice().S;
  await other.importBackup(backup);
  assert.equal(other.records("a").kyoto.visits[0].note, "再访");
  assert.equal(other.records("b").kyoto.status, "wish");
  assert.equal(openDevice({ storage }).S.records("a").kyoto.date, visited.date);
  await other.importBackup(legacyBackup({ kyoto: visited }));
  assert.equal(other.records("b").kyoto.note, wish.note);
  assert.equal(other.records("a").kyoto.note, visited.note);
  const bad = JSON.parse(backup);
  bad.profiles.b.other = { status: "unexpected" };
  await assert.rejects(other.importBackup(JSON.stringify(bad)));
  assert.equal(other.records("a").kyoto.note, visited.note);
});
test("denied member cannot move local notes; guests transfer only after membership succeeds", async () => {
  const server = catalogServer(),
    { S, storage } = openDevice({ server });
  await S.save("x", visited);
  await assert.rejects(S.login("outsider", "pw"));
  assert.equal(S.records("a").x.note, visited.note);
  assert.equal(server.uploads, 0);
  await S.login("b", "pw");
  assert.equal(S.member(), "b");
  assert.equal(S.state().pending, 1);
  await S.sync();
  await S.logout();
  assert.equal(S.records().x, undefined);
  assert.equal(
    storage.has(guestKey + "/v2") || storage.has(guestKey + "/v3"),
    false,
  );
});
test("offline edits queue across restart; timestamps reject stale writes, including deletes", async () => {
  const server = catalogServer(),
    storage = new Map(),
    epoch = Date.UTC(2026, 11, 1);
  const a = openDevice({ storage, server, clock: epoch }),
    b = openDevice({ server, clock: epoch + 5000 });
  await a.S.login("a", "pw");
  await b.S.login("b", "pw");
  await a.S.save("cq", visited, "a");
  await a.S.sync();
  await b.S.sync();
  server.offline = true;
  await a.S.save("cq", { ...visited, note: "旧修订" }, "a");
  await assert.rejects(a.S.sync());
  const reopened = openDevice({ storage, server, clock: epoch + 1000 }).S;
  assert.equal(reopened.state().pending, 1);
  await b.S.save("cq", { ...visited, note: "新修订" }, "a");
  await b.S.save("cq", wish, "b");
  server.offline = false;
  await b.S.sync();
  await reopened.sync();
  assert.equal(reopened.records("a").cq.note, "新修订");
  assert.equal(reopened.records("b").cq.status, "wish");
  assert.equal(reopened.state().pending, 0);
  server.offline = true;
  const first = await reopened.addVisit(
    "cq",
    { date: "2026-11-15", note: "a重访" },
    "a",
  );
  const second = await b.S.addVisit(
    "cq",
    { date: "2026-11-22", note: "另一台记录" },
    "a",
  );
  server.offline = false;
  await reopened.sync();
  await b.S.sync();
  await reopened.sync();
  assert.deepEqual(
    [...reopened.records("a").cq.visits.map((v) => v.id)].sort(),
    [first, second].sort(),
  );
  b.setTime(epoch + 20000);
  await b.S.save("cq", null, "a");
  await b.S.sync();
  await reopened.sync();
  assert.equal(reopened.records("a").cq, undefined);
  assert.equal(reopened.records("b").cq.status, "wish");
});
test("an acknowledgement arriving after another local edit does not discard the newer edit", async () => {
  const server = catalogServer(),
    { S } = openDevice({ server });
  await S.login("a", "pw");
  await S.save("paris", wish);
  const before = S.revision();
  let resume, started;
  const inFlight = new Promise((r) => (started = r));
  server.beforeUpload = () =>
    new Promise((r) => {
      started();
      resume = r;
    });
  const exchange = S.sync();
  await inFlight;
  await S.save("paris", visited);
  assert(S.revision() > before);
  resume();
  await exchange;
  assert.equal(S.state().pending, 1);
  assert.equal(S.records("a").paris.note, visited.note);
  delete server.beforeUpload;
  const revision = S.revision();
  await S.sync();
  assert.equal(S.revision(), revision);
  assert.equal(S.state().pending, 0);
  assert.equal([...server.rows.values()][0].note, visited.note);
});

const rowIndex = (r) => JSON.stringify([r.member, r.place_id, r.entry_id]);
const fixedStamp = (n) =>
  "2024-01-01T00:00:0" + n + ".000Z_00000000-0000-0000-0000-000000000000";
function snapshotWith(rows, pending = {}) {
  return JSON.stringify({
    version: 2,
    rows: Object.fromEntries(rows.map((r) => [rowIndex(r), r])),
    pending,
    lastSync: "",
  });
}
const oldMain = {
  place_id: "cq",
  member: "legacy",
  entry_id: "mark",
  ...visited,
  stamp: fixedStamp(1),
};
const muirMain = { ...oldMain, member: "a", ...wish, stamp: fixedStamp(2) };
const nancyMain = {
  ...oldMain,
  member: "b",
  note: "南岸",
  stamp: fixedStamp(3),
};
const uuid = "00000000-0000-4000-8000-000000000000";
const prevVisit = { ...oldMain, entry_id: uuid, note: "历史重访" };
const muirVisit = { ...prevVisit, member: "a", note: "另一次重访" };
const plain = (value) => JSON.parse(JSON.stringify(value));

test("existing Muir mark, shared mark and even colliding visit IDs survive automatic durable ownership migration", async () => {
  const storage = new Map([
    [
      guestKey + "/v2",
      snapshotWith([oldMain, muirMain, nancyMain, prevVisit, muirVisit]),
    ],
  ]);
  const { S } = openDevice({ storage });
  let r = S.records("a").cq;
  assert.equal(r.note, wish.note);
  assert.deepEqual(plain(r.previousMark), visited);
  assert.deepEqual(
    r.visits
      .map((v) => v.note)
      .sort()
      .join("/"),
    "历史重访/另一次重访",
  );
  assert.deepEqual(plain(S.records("legacy")), {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(storage.has(guestKey + "/v3"));
  const ownedRows = Object.values(
    JSON.parse(storage.get(guestKey + "/v3")).rows,
  );
  assert.equal(ownedRows.length, 5);
  assert.ok(ownedRows.every((r) => r.member === "a" || r.member === "b"));
  await S.save("cq", { status: "visited" }, "a");
  assert.equal(S.records("a").cq.note, wish.note);
  assert.equal(S.records("a").cq.date, wish.date);
  const backup = S.exportBackup();
  const other = openDevice().S;
  await other.importBackup(backup);
  assert.deepEqual(plain(other.records("a")), plain(S.records("a")));
  await other.importBackup(backup);
  assert.equal(other.records("a").cq.visits.length, 2);
  await S.save("cq", null, "a");
  assert.equal(openDevice({ storage }).S.records("a").cq, undefined);
  assert.equal(S.records("b").cq.note, "南岸");
});

test("V1 and mixed V2 backup imports preserve Muir’s own wish and both independent visit sources", async () => {
  const { S } = openDevice();
  await S.save("cq", wish, "a");
  await S.importBackup(legacyBackup({ cq: visited }));
  assert.equal(S.records("a").cq.status, "wish");
  assert.deepEqual(plain(S.records("a").cq.previousMark), visited);
  const backup = JSON.stringify({
    format: "two-travellers",
    version: 2,
    profiles: {
      legacy: {
        cq: { ...visited, visits: [{ id: uuid, note: "原先共用", date: "" }] },
      },
      a: {
        cq: { ...wish, visits: [{ id: uuid, note: "原先 Muir", date: "" }] },
      },
      b: { cq: { ...visited, note: "Nancy" } },
    },
  });
  await S.importBackup(backup);
  await S.importBackup(backup);
  assert.equal(S.records("a").cq.visits.length, 2);
  assert.deepEqual(plain(S.records("a").cq.previousMark), visited);
  assert.equal(S.records("b").cq.note, "Nancy");
  const exported = JSON.parse(S.exportBackup());
  assert.equal(exported.version, 3);
  assert.deepEqual(Object.keys(exported.profiles), ["a", "b"]);
});

test("old cloud clients and migrated offline queues merge into Muir without duplicating or overwriting the other source", async () => {
  const server = catalogServer(),
    storage = new Map();
  const { S } = openDevice({ storage, server });
  await S.login("a", "pw");
  const ns = guestKey.replace(/local$/, "https://example.supabase.co/a");
  storage.set(
    ns + "/v2",
    snapshotWith([oldMain], { [rowIndex(oldMain)]: oldMain.stamp }),
  );
  const device = openDevice({ storage, server }).S;
  assert.equal(device.state().pending, 1);
  const second = openDevice({ server }).S;
  await second.login("b", "pw");
  await second.save("cq", wish, "a");
  await second.sync();
  await device.sync();
  assert.equal(device.state().pending, 0);
  assert.deepEqual(plain(device.records("a").cq.previousMark), visited);
  await second.sync();
  assert.deepEqual(plain(device.records("a")), plain(second.records("a")));
  const newer = { ...oldMain, stamp: fixedStamp(8), note: "较早版本离线追加" };
  const current = server.rows.get(rowIndex(oldMain));
  server.rows.set(rowIndex(oldMain), { ...current, ...newer });
  await device.sync();
  assert.equal(device.records("a").cq.note, wish.note);
  assert.equal(device.records("a").cq.previousMark.note, newer.note);
  assert.equal(Object.keys(device.records("legacy")).length, 0);
});
