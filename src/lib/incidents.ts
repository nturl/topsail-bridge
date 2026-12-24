// Turns the DriveNC event feed and the WZDx work-zone feed into the incident
// list. Pure functions, no fetching, so the parsing rules can be tested.
import type { Incident } from "./types";

type Box = { minLng: number; maxLng: number; minLat: number; maxLat: number };
// Everything a Topsail driver would care about: the island, NC-50 and NC-210 to
// Holly Ridge and Sneads Ferry, and US-17 through Hampstead.
const AREA: Box = { minLng: -77.72, maxLng: -77.36, minLat: 34.34, maxLat: 34.57 };
// The measured stretch: Topsail Beach, the Surf City bridge, Hampstead.
const CORRIDOR: Box = { minLng: -77.72, maxLng: -77.52, minLat: 34.34, maxLat: 34.47 };

// Whether a point or line touches the box. Lines are tested segment by segment
// (by bounding box), because a long straight closure can cross the whole area
// without a single vertex inside it.
export function touches(lines: [number, number][][], b: Box): boolean {
  return lines.some((pts) =>
    pts.some(([lng, lat], i) => {
      const [lng2, lat2] = pts[i + 1] ?? [lng, lat];
      return (
        Math.max(lng, lng2) >= b.minLng &&
        Math.min(lng, lng2) <= b.maxLng &&
        Math.max(lat, lat2) >= b.minLat &&
        Math.min(lat, lat2) <= b.maxLat
      );
    }),
  );
}

function titleCase(s: string): string {
  return s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function labelType(t: string): string {
  const map: Record<string, string> = {
    roadwork: "Roadwork",
    accident: "Accident",
    accidentsAndIncidents: "Crash or incident",
    specialEvents: "Special event",
    congestion: "Heavy traffic",
    closure: "Closure",
    closures: "Closure",
    disabledVehicle: "Disabled vehicle",
    weatherCondition: "Weather",
  };
  return map[t] ?? titleCase(t);
}

// --- DriveNC schedule handling ---------------------------------------------
// Event records carry epoch StartDate/PlannedEndDate plus RecurrenceSchedules
// (date range, days of week, time-of-day windows). Season-long records like
// "Friday concerts on Roland Ave" or overnight-only roadwork are only real
// for a few hours a week — without honoring the schedule they sit in the
// alert list around the clock.

export type RecurrenceSchedule = {
  StartDate?: string; // "7/3/2026 8:00:00 AM-04:00:00"
  EndDate?: string;
  Times?: Array<{ StartTime?: string; EndTime?: string }>; // "16:00:00-04:00:00"
  DaysOfWeek?: string[];
};

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// The trailing "-04:00:00" is a UTC offset. Returns signed seconds, or null.
function parseOffset(s: string): number | null {
  const m = s.match(/([+-])(\d{2}):(\d{2})(?::\d{2})?$/);
  return m ? (Number(m[2]) * 3600 + Number(m[3]) * 60) * (m[1] === "-" ? -1 : 1) : null;
}

function schedDateEpoch(s?: string): number | null {
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)/);
  if (!m) return null;
  let h = Number(m[4]) % 12;
  if (m[7] === "PM") h += 12;
  const offset = parseOffset(s) ?? -4 * 3600;
  return Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), h, Number(m[5]), Number(m[6])) / 1000 - offset;
}

function hmsSeconds(s?: string): number | null {
  const m = s?.match(/^(\d{2}):(\d{2}):(\d{2})/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const NY_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function isActiveNow(schedules: RecurrenceSchedule[] | undefined, nowSec: number): boolean {
  if (!Array.isArray(schedules) || schedules.length === 0) return true;
  // Day and time of day are Eastern wall-clock values. The "-04:00:00" stored
  // with them is whatever offset applied when the record was made, so a
  // schedule entered in summer must not run an hour off all winter.
  const p = Object.fromEntries(NY_DATE.formatToParts(new Date(nowSec * 1000)).map((x) => [x.type, x.value]));
  const sod = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
  const today = DAY_NAMES.indexOf(p.weekday);
  for (const s of schedules) {
    const from = schedDateEpoch(s.StartDate);
    const to = schedDateEpoch(s.EndDate);
    if (from != null && nowSec < from) continue;
    if (to != null && nowSec > to) continue;
    const runs = (dow: number) => !s.DaysOfWeek?.length || s.DaysOfWeek.includes(DAY_NAMES[(dow + 7) % 7]);
    if (!s.Times?.length) {
      if (runs(today)) return true;
      continue;
    }
    for (const t of s.Times) {
      const a = hmsSeconds(t.StartTime);
      const b = hmsSeconds(t.EndTime);
      if (a == null || b == null) {
        if (runs(today)) return true;
      } else if (a <= b) {
        if (runs(today) && sod >= a && sod <= b) return true;
      } else if ((runs(today) && sod >= a) || (runs(today - 1) && sod <= b)) {
        // Overnight: the hours after midnight belong to the night before.
        return true;
      }
    }
  }
  return false;
}

// "Fri 8:00a – 11:00p" in Eastern time, for labeling upcoming windows.
export function windowLabel(startSec: number, endSec?: number): string {
  const part = (sec: number, withDay: boolean) => {
    const d = new Date(sec * 1000);
    const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(d);
    const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })
      .format(d)
      .toLowerCase()
      .replace(/\s?([ap])m/, "$1");
    // Weeks away, "Fri" alone would read as this Friday.
    const date =
      Math.abs(sec - Date.now() / 1000) > 6 * 86_400
        ? ` ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(d)}`
        : "";
    return withDay ? `${day}${date} ${time}` : time;
  };
  if (!endSec || endSec <= startSec) return part(startSec, true);
  // Compare calendar days in Eastern time, not the server's timezone.
  const dayKey = (sec: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", dateStyle: "short" }).format(new Date(sec * 1000));
  const sameDay = dayKey(startSec) === dayKey(endSec);
  return `${part(startSec, true)} – ${part(endSec, !sameDay)}`;
}

// Severe first, then what's on the measured stretch, then what's happening now
// before what's upcoming.
function ranked(list: Iterable<Incident>): Incident[] {
  return [...list].sort(
    (a, b) =>
      Number(!!b.severe) - Number(!!a.severe) ||
      Number(!!b.near) - Number(!!a.near) ||
      Number(!!a.when) - Number(!!b.when),
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped upstream feed
export function parseDriveNC(arr: any[], now: number): Incident[] {
  const seen = new Map<string, Incident>();
  for (const e of arr) {
    const lat = Number(e.Latitude);
    const lng = Number(e.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ) continue;
    if (!touches([[[lng, lat]]], AREA)) continue;
    if (typeof e.PlannedEndDate === "number" && e.PlannedEndDate > 0 && e.PlannedEndDate < now) continue;

    // Only show what's real right now — plus a labeled heads-up for events
    // starting within 48h (e.g. a July 4th closure the day before).
    let when: string | null = null;
    const started = typeof e.StartDate !== "number" || e.StartDate <= now;
    if (!started) {
      if (e.StartDate - now > 48 * 3600) continue;
      when = windowLabel(e.StartDate, typeof e.PlannedEndDate === "number" ? e.PlannedEndDate : undefined);
    } else if (!isActiveNow(e.RecurrenceSchedules, now)) {
      continue;
    }

    const description = String(e.Description ?? "").replace(/\s+/g, " ").trim();
    const roads = e.RoadwayName ? [String(e.RoadwayName)] : [];
    const type = String(e.EventType ?? "event");
    const key = `${roads.join(",")}|${description}`;
    if (seen.has(key)) continue;
    const severe = type === "accident" || type === "accidentsAndIncidents" || type === "closure" || type === "closures" || e.IsFullClosure === true;
    seen.set(key, {
      id: String(e.ID ?? key),
      type: labelType(type),
      roads,
      direction: e.DirectionOfTravel ?? null,
      description,
      severe,
      near: touches([[[lng, lat]]], CORRIDOR),
      when,
    });
  }
  return ranked(seen.values());
}

type Geo = { type?: string; coordinates?: unknown };
function linesOf(g: Geo): [number, number][][] {
  if (!g?.coordinates) return [];
  const c = g.coordinates;
  if (g.type === "Point") return [[c as [number, number]]];
  if (g.type === "MultiPoint" || g.type === "LineString") return [c as [number, number][]];
  if (g.type === "MultiLineString") return c as [number, number][][];
  return [];
}

// Work zones only: this feed never carries crashes.
export function parseWzdx(features: unknown[], nowMs: number): Incident[] {
  const seen = new Map<string, Incident>();
  for (const f of features) {
    const feat = f as {
      id?: string;
      geometry?: Geo;
      properties?: {
        core_details?: Record<string, unknown>;
        start_date?: string;
        end_date?: string;
        vehicle_impact?: string;
      };
    };
    const lines = linesOf(feat.geometry ?? {});
    if (!touches(lines, AREA)) continue;
    // Work zones carry ISO start/end dates; skip ended or far-future ones.
    const start = Date.parse(feat.properties?.start_date ?? "");
    const end = Date.parse(feat.properties?.end_date ?? "");
    if (Number.isFinite(end) && end < nowMs) continue;
    if (Number.isFinite(start) && start - nowMs > 48 * 3600 * 1000) continue;
    const upcoming = Number.isFinite(start) && start > nowMs;
    const closed = feat.properties?.vehicle_impact === "all-lanes-closed";
    const cd = feat.properties?.core_details ?? {};
    const description = String(cd.description ?? "").replace(/\s+/g, " ").trim();
    const roads = (cd.road_names as string[]) ?? [];
    const key = `${roads.join(",")}|${description}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      id: String(feat.id ?? key),
      type: closed ? "Closure" : "Roadwork",
      roads,
      direction: (cd.direction as string) ?? null,
      description,
      severe: closed,
      near: touches(lines, CORRIDOR),
      when: upcoming ? windowLabel(start / 1000, Number.isFinite(end) ? end / 1000 : undefined) : null,
    });
  }
  return ranked(seen.values());
}
