// What the printable guest card says about one day in one direction, worked out
// from the measured hourly medians. No imports from measured.ts: this runs in
// the browser, and that module carries the whole measured.json with it (the
// type below is erased).
import type { Grid } from "@/lib/measured";

export type HourCell = { h: number; min: number | null };
export type Span = { from: number; to: number }; // whole hours, `to` exclusive

export type DayAdvice = {
  atHour: number | null; // usual minutes at the chosen hour
  lo: number | null; // quickest and slowest measured hours of the day
  hi: number | null;
  flat: boolean; // every hour is close enough that timing doesn't matter
  slow: number[]; // hours clearly slower than the day's quickest
  slowSpans: Span[];
  slowRange: { lo: number; hi: number } | null;
  // The quicker hours near the chosen one, when moving would save real time.
  easier: (Span & { lo: number; hi: number }) | null;
  allSlowNearby: boolean; // every measured hour near the chosen one is slow
};

// /best-time-to-leave calls an hour busy past base + 3 minutes; same line here.
// Any lower and it warns people off noon for being a minute slower than 11.
const SLOW_BY = 4;
const NEARBY_HOURS = 3;
const WORTH_MOVING = 2;
// Below this many measured hours we can't claim anything about the whole day.
const MIN_HOURS = 12;

export function dayAdvice(cells: HourCell[], hour: number): DayAdvice {
  const known = cells.flatMap((c) => (c.min == null ? [] : [{ h: c.h, min: c.min }]));
  const at = known.find((c) => c.h === hour)?.min ?? null;
  const none = { flat: false, slow: [], slowSpans: [], slowRange: null, easier: null, allSlowNearby: false };
  if (known.length < MIN_HOURS) return { atHour: at, lo: null, hi: null, ...none };

  const mins = known.map((c) => c.min);
  const lo = Math.min(...mins);
  const hi = Math.max(...mins);
  if (hi - lo < SLOW_BY) return { atHour: at, lo, hi, ...none, flat: true };

  const slowCells = known.filter((c) => c.min >= lo + SLOW_BY);
  const slow = slowCells.map((c) => c.h);
  const slowSpans: Span[] = [];
  for (const h of slow) {
    const last = slowSpans[slowSpans.length - 1];
    if (last?.to === h) last.to = h + 1;
    else slowSpans.push({ from: h, to: h + 1 });
  }
  const near = known.filter((c) => Math.abs(c.h - hour) <= NEARBY_HOURS);
  const allSlowNearby = near.length > 0 && near.every((c) => c.min >= lo + SLOW_BY);

  return {
    atHour: at,
    lo,
    hi,
    flat: false,
    slow,
    slowSpans,
    slowRange: { lo: Math.min(...slowCells.map((c) => c.min)), hi },
    // Never call an hour easiest and slow on the same card.
    easier: at == null || allSlowNearby ? null : easierNear(near, hour, at, lo + SLOW_BY),
    allSlowNearby,
  };
}

function easierNear(near: { h: number; min: number }[], hour: number, at: number, slowFrom: number): DayAdvice["easier"] {
  const best = Math.min(...near.map((c) => c.min));
  if (at - best < WORTH_MOVING) return null;
  // Closest of the quickest hours, widened while the next hour is about as good.
  // Ties go to the earlier hour: near is in hour order.
  const start = near
    .filter((c) => c.min === best)
    .reduce((a, b) => (Math.abs(b.h - hour) < Math.abs(a.h - hour) ? b : a));
  const run = [start];
  const good = (h: number) => near.find((c) => c.h === h && c.min <= best + 1 && c.min < slowFrom && at - c.min >= WORTH_MOVING);
  for (let c = good(start.h - 1); c; c = good(c.h - 1)) run.unshift(c);
  for (let c = good(start.h + 1); c; c = good(c.h + 1)) run.push(c);
  const mins = run.map((c) => c.min);
  return { from: run[0].h, to: run[run.length - 1].h + 1, lo: Math.min(...mins), hi: Math.max(...mins) };
}

// Days (0 = Sunday) whose summer crossings ran well slower than the year-round
// medians the card prints: at least two daytime hours with a summer median 3+
// minutes higher. Checked against data/log.ndjson, June 7 to Labor Day 2026.
// Only used while measured.json has no summer grids (see summerReadings).
const SUMMER_SLOWER = { out: [0, 4, 5, 6], back: [6] };

export function summerSlower(dir: "out" | "back", dow: number): boolean {
  return SUMMER_SLOWER[dir].includes(dow);
}

export type SummerReadings = { samples: number; firstAt: string; lastAt: string; out: Grid; back: Grid };

// A median of one or two readings is an anecdote, not a usual time.
const MIN_READINGS = 3;

export function usualMinutes(grid: Grid, dow: number, h: number): number | null {
  const c = grid[String(dow)]?.[String(h)];
  return c && Number.isFinite(c.min) && c.min > 0 && c.n >= MIN_READINGS ? c.min : null;
}

// measured.json may carry `seasons.summer`, the same grids from summer readings
// only. Null unless it covers most daytime hours of every day both ways: a card
// labelled summer must not be half empty when the pooled numbers are complete.
export function summerReadings(measured: unknown, hours: number[]): SummerReadings | null {
  const s = (measured as { seasons?: { summer?: Partial<SummerReadings> | null } | null } | null)?.seasons?.summer;
  if (!s || !Number.isFinite(s.samples) || !Number.isFinite(Date.parse(s.firstAt ?? "")) || !Number.isFinite(Date.parse(s.lastAt ?? "")))
    return null;
  for (const grid of [s.out, s.back]) {
    if (!grid || typeof grid !== "object") return null;
    for (let d = 0; d < 7; d++) if (hours.filter((h) => usualMinutes(grid, d, h) != null).length < MIN_HOURS) return null;
  }
  return s as SummerReadings;
}

// "10 am", "10:30 am"; minutes counted from midnight.
export function clockLabel(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

export function spanLabel(s: Span): string {
  return `${clockLabel(s.from * 60)} to ${clockLabel(s.to * 60)}`;
}

export function minutesLabel(lo: number, hi: number): string {
  return lo === hi ? `${lo} min` : `${lo} to ${hi} min`;
}

export type CardForm = {
  name: string;
  note: string;
  outDay: number;
  outTime: number; // minutes from midnight
  inDay: number;
  inTime: number;
  size: "full" | "half";
};

export const NAME_MAX = 60;
export const NOTE_MAX = 240;
const NOTE_LINES = 4;

export const DEFAULT_FORM: CardForm = {
  name: "",
  note: "",
  outDay: 6,
  outTime: 10 * 60,
  inDay: 6,
  inTime: 16 * 60,
  size: "full",
};

// Printed form of the note: a stack of blank lines must not push the card onto
// a second page.
export function noteForPrint(note: string): string {
  const lines = note
    .slice(0, NOTE_MAX)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return [...lines.slice(0, NOTE_LINES - 1), lines.slice(NOTE_LINES - 1).join(" ")].filter(Boolean).join("\n");
}

// Saved forms come back from localStorage, so trust nothing about their shape.
export function parseForm(raw: string | null, times: number[]): CardForm {
  let x: Partial<Record<keyof CardForm, unknown>> = {};
  try {
    const j: unknown = JSON.parse(raw ?? "null");
    if (j && typeof j === "object") x = j;
  } catch {
    /* fall through to the defaults */
  }
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const day = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6 ? (v as number) : d);
  const time = (v: unknown, d: number) => (times.includes(v as number) ? (v as number) : d);
  return {
    name: text(x.name, NAME_MAX),
    note: text(x.note, NOTE_MAX),
    outDay: day(x.outDay, DEFAULT_FORM.outDay),
    outTime: time(x.outTime, DEFAULT_FORM.outTime),
    inDay: day(x.inDay, DEFAULT_FORM.inDay),
    inTime: time(x.inTime, DEFAULT_FORM.inTime),
    size: x.size === "half" ? "half" : "full",
  };
}
