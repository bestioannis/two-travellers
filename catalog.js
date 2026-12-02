// Keep legacy record IDs available in the journal while showing one marker per landmark.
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
export function markedPlaces(profiles, aliases, actor = "all", status = "all") {
  const marks = Object.create(null);
  for (const [author, records] of Object.entries(profiles)) {
    if (actor !== "all" && author !== actor) continue;
    for (const [source, record] of Object.entries(records)) {
      const visited = record.status === "visited" || record.visits?.length > 0;
      if (
        (status === "visited" && !visited) ||
        (status === "wish" && record.status !== "wish")
      )
        continue;
      const value =
        visited && record.status !== "visited" && status !== "wish"
          ? { ...record, status: "visited" }
          : record;
      const id = aliases[source] || source,
        previous = marks[id];
      if (
        !previous ||
        (value.status === "visited" && previous.status !== "visited") ||
        (value.status === previous.status && value.date > previous.date)
      )
        marks[id] = value;
    }
  }
  return marks;
}
