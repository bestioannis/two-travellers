// Keep old record IDs accessible while showing one marker per landmark.
export function combineCatalog(atlas, extra, localities) {
  const byId = new Map(
    [...atlas, ...extra, ...localities.sights].map((place) => [
      place.id,
      place,
    ]),
  );
  for (const county of localities.counties) {
    const existing = byId.get(county.id);
    byId.set(county.id, {
      ...existing,
      ...county,
      parent: county.parent || county.parentName || existing?.parent,
    });
  }
  for (const [id, patch] of Object.entries(localities.patches || {}))
    if (byId.has(id)) Object.assign(byId.get(id), patch);
  for (const [id, parents] of Object.entries(localities.parents))
    if (byId.has(id)) Object.assign(byId.get(id), parents);
  for (const [alias, canonical] of Object.entries(localities.aliases)) {
    const p = byId.get(canonical),
      duplicate = byId.get(alias);
    if (!p || !duplicate) continue;
    p.alias = [p.alias, duplicate.name, duplicate.alias]
      .filter(Boolean)
      .join(" ");
    byId.delete(alias);
  }
  return [...byId.values()];
}
export function hasMark(record, status) {
  if (!record) return false;
  return (
    record.status === status ||
    record.previousMark?.status === status ||
    (status === "visited" && !!record.visits?.length)
  );
}
export function markedPlaces(profiles, aliases, actor = "all", status = "all") {
  const marks = Object.create(null);
  for (const [author, records] of Object.entries(profiles)) {
    if (actor !== "all" && author !== actor) continue;
    for (const [source, r] of Object.entries(records)) {
      if (status !== "all" && !hasMark(r, status)) continue;
      const visible =
        status === "all"
          ? hasMark(r, "visited")
            ? "visited"
            : "wish"
          : status;
      const id = aliases[source] || source,
        old = marks[id];
      if (
        !old ||
        (visible === "visited" && old.status !== "visited") ||
        (old.status === visible && r.date > old.date)
      )
        marks[id] = r.status === visible ? r : { ...r, status: visible };
    }
  }
  return marks;
}
