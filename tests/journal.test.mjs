import { test } from "node:test";
import assert from "node:assert/strict";
import {
  catalogCoverage,
  coverage,
  journalRows,
  renderJournal,
  renderStatistics,
} from "../journal-stats.js";
import { combineCatalog, markedPlaces } from "../catalog.js";

const province = {
  id: "cn-110000",
  type: "region",
  countryCode: "CN",
  name: "北京市",
};
const county = {
  id: "cn-110108",
  type: "county",
  provinceId: province.id,
  countryCode: "CN",
  name: "海淀区",
};
const sight = {
  id: "garden",
  type: "sight",
  countryCode: "CN",
  name: "颐和园",
};
const catalog = combineCatalog(
  [province, county, sight, { ...sight, id: "old", name: "皇家园林" }],
  [],
  {
    counties: [],
    sights: [],
    parents: { garden: { provinceId: province.id, countyId: county.id } },
    aliases: { old: "garden" },
  },
);
const byId = new Map(catalog.map((p) => [p.id, p]));
byId.set("old", { ...byId.get("garden"), id: "old" });
const visit = (status, note, date, visits = []) => ({
  status,
  note,
  date,
  visits,
});
const profiles = {
  a: {
    garden: visit("wish", "想去看冰", "", [
      { id: "again", date: "2023-09-02", note: "昆明湖日落" },
    ]),
  },
  b: { garden: visit("visited", "林间散步", "2025-04-02") },
  legacy: { old: visit("visited", "一起坐船", "2022-05-07") },
};
test("merged sights keep both authors and historical sources, each footprint counts once", () => {
  assert.equal(catalog.filter((p) => p.type === "sight").length, 1);
  assert.match(byId.get("garden").alias, /皇家园林/);
  const marks = markedPlaces(profiles, { old: "garden" });
  assert.deepEqual(Object.keys(marks), ["garden"]);
  const index = catalogCoverage(catalog);
  assert.equal(index.denominator.world.size, 195);
  assert.deepEqual([...coverage(index, marks).counties], ["cn-110108"]);
  assert.deepEqual([...coverage(index, marks).provinces], ["cn-110000"]);
  assert.deepEqual([...coverage(index, marks).world], ["CN"]);
  const stats = renderStatistics(index, marks, profiles, String, {
    old: "garden",
  });
  assert.match(stats.details, /<b>1<\/b><span>两人都去过/);
  for (const year of ["2022", "2023", "2025"])
    assert.match(stats.details, new RegExp(year));
  assert.equal(
    markedPlaces(profiles, { old: "garden" }, "a", "wish").garden.status,
    "wish",
  );
  assert.equal(
    markedPlaces(profiles, { old: "garden" }, "a", "visited").garden.status,
    "visited",
  );
});
test("journal searches notes across visits and opens the original authored entry", () => {
  const rows = journalRows(profiles, byId, "timeline", "all", "");
  assert.deepEqual(
    rows.map((r) => r.date),
    ["2025-04-02", "2023-09-02", "2022-05-07"],
  );
  assert.match(
    renderJournal(rows, "timeline", String, false),
    /data-place="old" data-author="legacy"/,
  );
  const found = journalRows(profiles, byId, "timeline", "a", "颐和园 日落");
  assert.deepEqual(
    found.map((r) => r.id),
    ["again"],
  );
  assert.deepEqual(journalRows(profiles, byId, "timeline", "b", "日落"), []);
  assert.equal(journalRows(profiles, byId, "wish", "a", "看冰").length, 1);
});
