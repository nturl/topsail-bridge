import type { LngLat, Place } from "./types";
import { ISLAND_PRESETS } from "./places";

export type SavedRoute = { origin: Place; dest: Place };

function validPlace(p: unknown): p is Place {
  const x = p as Partial<Place> | null | undefined;
  return (
    !!x &&
    typeof x === "object" &&
    typeof x.lng === "number" &&
    Number.isFinite(x.lng) &&
    typeof x.lat === "number" &&
    Number.isFinite(x.lat) &&
    typeof x.label === "string"
  );
}

// The route this device saved on the home page. Same key and checks as
// HomePage, read-only: this module never writes it.
export function loadSavedRoute(): SavedRoute | null {
  try {
    const r = JSON.parse(localStorage.getItem("bw.route.v1") ?? "null") as SavedRoute | null;
    if (validPlace(r?.origin) && validPlace(r?.dest)) return r;
  } catch {
    /* blocked storage or bad JSON: same as nothing saved */
  }
  return null;
}

// Within ~3 km of the line through the island's town points. Hampstead, Holly
// Ridge and Sneads Ferry are all further off than that.
function onIsland(p: LngLat): boolean {
  const kx = 111.32 * Math.cos((34.45 * Math.PI) / 180);
  const pts = [ISLAND_PRESETS[1], ISLAND_PRESETS[0], ISLAND_PRESETS[2]].map((q) => ({
    x: (q.lng - p.lng) * kx,
    y: (q.lat - p.lat) * 110.57,
  }));
  return pts.slice(1).some((b, i) => {
    const a = pts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy)));
    return Math.hypot(a.x + t * dx, a.y + t * dy) < 3;
  });
}

// Which end of a saved route is on the island. The editor lets people save it
// either way round, or with neither end there, so the labels have to check.
export function islandEnd(r: SavedRoute): "origin" | "dest" | null {
  const o = onIsland(r.origin);
  const d = onIsland(r.dest);
  return o === d ? null : o ? "origin" : "dest";
}
