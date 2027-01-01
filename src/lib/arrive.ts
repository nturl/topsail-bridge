import type { HistoryCell } from "./types";

// "Be there by X, so leave by when?" solved over the weekly history grid.
//
// Everything here works in UTC instants and only asks "which Eastern day and
// hour is this?" at the edges, so midnight, week boundaries and DST changes
// need no special cases. Eastern hours start on UTC hour boundaries, which is
// what lets the scan look one grid cell up per UTC hour.

const MIN = 60_000;
const HOUR = 60 * MIN;

export const DAY_COUNT = 14;
export const SLOT_MIN = 15;
export const CUSHIONS = [0, 10, 20, 30] as const;
export const DEFAULT_CUSHION = 10;
export const DEFAULT_BY = 16 * 60; // 4 PM, a usual rental check-in

// --- Eastern wall clock <-> UTC ---

const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type Wall = { y: number; m: number; d: number; h: number; mi: number };

export function easternWall(ms: number): Wall {
  const p = PARTS.formatToParts(ms);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute") };
}

function dowOf(w: { y: number; m: number; d: number }): number {
  return new Date(Date.UTC(w.y, w.m - 1, w.d)).getUTCDay();
}

// The instant an Eastern wall time names. A time that happens twice (fall back)
// means the first one, so nobody is told to leave an hour late; a time that
// never happens (spring forward) returns null.
export function easternInstant(day: string, minutes: number): number | null {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  for (const offset of [4, 5]) {
    const ms = wall + offset * HOUR;
    const w = easternWall(ms);
    if (w.d === d && w.h * 60 + w.mi === minutes) return ms;
  }
  return null;
}

export function easternDay(ms: number, plusDays = 0): string {
  const { y, m, d } = easternWall(ms);
  return new Date(Date.UTC(y, m - 1, d + plusDays)).toISOString().slice(0, 10);
}

// Every 15-minute "be there by" choice that exists on that date.
export function timeSlots(day: string): number[] {
  const all = Array.from({ length: (24 * 60) / SLOT_MIN }, (_, i) => i * SLOT_MIN);
  return all.filter((t) => easternInstant(day, t) != null);
}

// --- URL state ---

// "out" and "back" follow the order a route was saved in, so they mean opposite
// things on two people's routes. The page's own URLs say which way over the
// bridge instead; `dir` is only read, for links from the live page.
export type Toward = "island" | "mainland";

export type PlanQuery = {
  to: Toward | null;
  dir: "out" | "back" | null;
  day: string | null;
  by: number | null;
  cushion: number | null;
  bad: boolean; // something was in the link but unusable (stale day, odd value)
};

export function readQuery(q: { get(name: string): string | null }, now: number): PlanQuery {
  const rawTo = q.get("to");
  const rawDir = q.get("dir");
  const rawDay = q.get("day");
  const rawBy = q.get("by");
  const rawCushion = q.get("cushion");

  const to = rawTo === "island" || rawTo === "mainland" ? rawTo : null;
  const dir = rawDir === "out" || rawDir === "back" ? rawDir : null;

  const days = Array.from({ length: DAY_COUNT }, (_, i) => easternDay(now, i));
  const day = rawDay != null && days.includes(rawDay) ? rawDay : null;

  let by: number | null = null;
  const hm = /^([01]\d|2[0-3])([0-5]\d)$/.exec(rawBy ?? "");
  if (hm && Number(hm[2]) % SLOT_MIN === 0) by = Number(hm[1]) * 60 + Number(hm[2]);

  const cushion = CUSHIONS.find((c) => String(c) === rawCushion) ?? null;

  const bad =
    (rawTo != null && to == null) ||
    (rawDir != null && dir == null) ||
    (rawDay != null && day == null) ||
    (rawBy != null && by == null) ||
    (rawCushion != null && cushion == null);
  return { to, dir, day, by, cushion, bad };
}

export function writeQuery(p: { to: Toward; day: string; by: number; cushion: number }): string {
  const by = `${String(Math.floor(p.by / 60)).padStart(2, "0")}${String(p.by % 60).padStart(2, "0")}`;
  return `to=${p.to}&day=${p.day}&by=${by}&cushion=${p.cushion}`;
}

// --- Drive time by departure ---

export type Estimate = {
  minutes: number;
  source: HistoryCell["source"];
  samples: number;
  dow: number;
  hod: number;
  // Set when the grid has no number for this hour (it only covers 6a to 9p):
  // the hours either side that stood in for it.
  borrowedFrom: number[] | null;
};

export type Lookup = (departMs: number) => Estimate | null;

// How far to look for a neighbor when an hour is missing. The nightly gap is 8
// hours, so 9 reaches across it from either edge; a longer hole than that is
// not something to guess at.
const REACH = 9;

export function driveLookup(cells: HistoryCell[]): Lookup {
  const grid = new Map<number, HistoryCell>();
  for (const c of cells) if (Number.isFinite(c.minutes) && c.minutes > 0) grid.set(c.dow * 24 + c.hod, c);
  const memo = new Map<number, Estimate | null>();

  return (departMs) => {
    const hour = Math.floor(departMs / HOUR);
    const hit = memo.get(hour);
    if (hit !== undefined) return hit;

    const w = easternWall(hour * HOUR);
    const slot = dowOf(w) * 24 + w.h;
    const cell = grid.get(slot);
    let est: Estimate | null = null;
    if (cell) {
      const { minutes, source, samples, dow, hod } = cell;
      est = { minutes, source, samples, dow, hod, borrowedFrom: null };
    } else {
      const near = (step: 1 | -1) => {
        for (let i = 1; i <= REACH; i++) {
          const c = grid.get((slot + step * i + 168) % 168);
          if (c) return c;
        }
        return null;
      };
      const around = [near(-1), near(1)].filter((c): c is HistoryCell => c != null);
      if (around.length) {
        // The slower neighbor: a wrong guess should get someone there early.
        const slow = around.reduce((a, b) => (b.minutes > a.minutes ? b : a));
        est = {
          minutes: slow.minutes,
          source: around.every((c) => c.source === "actual") ? "actual" : "typical",
          samples: 0,
          dow: Math.floor(slot / 24),
          hod: w.h,
          borrowedFrom: around.map((c) => c.hod),
        };
      }
    }
    memo.set(hour, est);
    return est;
  };
}

// --- The solver ---

export type Earlier = { hours: number; leaveAt: number; minutes: number; saves: number };

export type Plan =
  | {
      kind: "leave";
      leaveAt: number;
      arriveAt: number;
      drive: Estimate;
      // Departures 1 and 2 hours before, where they are still ahead of us and
      // backed by the same kind of number (measured is not compared to predicted).
      earlier: Earlier[];
      // The one worth mentioning, if any saves enough to matter.
      better: Earlier | null;
    }
  | { kind: "too-late"; leaveAt: number; drive: Estimate; ifNow: { arriveAt: number; drive: Estimate } | null }
  | { kind: "target-passed" }
  | { kind: "no-data" };

const STEP = 5 * MIN;

// Same bar the live page uses before it says "hold off" (src/lib/call.ts).
export function worthMoving(driveMin: number): number {
  return Math.max(4, Math.round(driveMin * 0.1));
}

export function solveArrival({
  cells,
  targetAt,
  cushion,
  now,
}: {
  cells: HistoryCell[];
  targetAt: number;
  cushion: number;
  now: number;
}): Plan {
  if (targetAt <= now) return { kind: "target-passed" };
  const drive = driveLookup(cells);
  const deadline = targetAt - cushion * MIN;

  // Drive time changes with the departure hour, so there is no closed form:
  // walk back in 5-minute steps to the first departure that makes it. Where an
  // hour is slower than the one after it, that can be the top of the later
  // hour; traffic does not let a later car overtake an earlier one, so anybody
  // leaving sooner makes it too.
  let leaveAt = Math.floor(deadline / STEP) * STEP;
  let est = drive(leaveAt);
  const floor = deadline - 24 * HOUR;
  while (leaveAt > floor && (est == null || leaveAt + est.minutes * MIN > deadline)) {
    leaveAt -= STEP;
    est = drive(leaveAt);
  }
  if (est == null || leaveAt <= floor) return { kind: "no-data" };

  if (leaveAt < now) {
    const d = drive(now);
    return { kind: "too-late", leaveAt, drive: est, ifNow: d && { arriveAt: now + d.minutes * MIN, drive: d } };
  }

  const earlier: Earlier[] = [];
  for (const hours of est.borrowedFrom ? [] : [1, 2]) {
    const at = leaveAt - hours * HOUR;
    const d = at >= now ? drive(at) : null;
    if (d && !d.borrowedFrom && d.source === est.source)
      earlier.push({ hours, leaveAt: at, minutes: d.minutes, saves: est.minutes - d.minutes });
  }
  const bar = worthMoving(est.minutes);
  // Nearest first, and a further one only wins by saving at least 2 min more.
  const better = earlier
    .filter((e) => e.saves >= bar)
    .reduce<Earlier | null>((a, b) => (a && b.saves < a.saves + 2 ? a : b), null);

  return { kind: "leave", leaveAt, arriveAt: leaveAt + est.minutes * MIN, drive: est, earlier, better };
}
