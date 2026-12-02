// Keep a little geometry beyond the screen so small pans reuse the current source.
export function viewportBounds(bounds) {
  return [
    bounds.getWest(),
    bounds.getSouth(),
    bounds.getEast(),
    bounds.getNorth(),
  ];
}

export function bufferBounds([west, south, east, north]) {
  const dx = (east - west) / 5,
    dy = (north - south) / 5;
  return [
    west - dx,
    Math.max(-90, south - dy),
    east + dx,
    Math.min(90, north + dy),
  ];
}

export function containsBounds(outer, box) {
  return (
    outer &&
    outer[0] <= box[0] &&
    outer[1] <= box[1] &&
    outer[2] >= box[2] &&
    outer[3] >= box[3]
  );
}

export function intersectsBounds(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

// Visible packets have priority. Keep at most two extra packets for short return pans.
export function createCountyCache(load, changed) {
  const chunks = new Map(),
    pending = new Map(),
    failed = new Set();
  let visible = new Set(),
    disposed = false;
  function trim() {
    const extras = [...chunks.keys()].filter((file) => !visible.has(file));
    for (const file of extras.slice(0, -2)) chunks.delete(file);
  }
  function pump() {
    if (disposed) return;
    for (const file of visible) {
      if (pending.size >= 2) break;
      if (chunks.has(file) || failed.has(file) || pending.has(file)) continue;
      const controller = new AbortController();
      pending.set(file, controller);
      load(file, { signal: controller.signal })
        .then((data) => {
          if (!disposed) chunks.set(file, data);
        })
        .catch(() => {
          if (!disposed) failed.add(file);
        })
        .finally(() => {
          pending.delete(file);
          if (disposed) return;
          trim();
          if (visible.has(file)) changed();
          pump();
        });
    }
  }
  return {
    visible(files) {
      visible = new Set(files);
      trim();
      pump();
    },
    geometry(place) {
      return chunks.get(place.countyChunk)?.[place.id];
    },
    status() {
      if ([...visible].some((file) => failed.has(file))) return "error";
      if ([...visible].some((file) => !chunks.has(file))) return "loading";
      return "ready";
    },
    retry() {
      failed.clear();
      pump();
    },
    destroy() {
      disposed = true;
      visible.clear();
      chunks.clear();
      for (const controller of pending.values()) controller.abort();
    },
  };
}
