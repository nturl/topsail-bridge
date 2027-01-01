import bundledMeasured from "@/data/measured.json";
import { hourLabel } from "@/lib/heat";
import { seasonOf, type Season } from "@/lib/season.mjs";

// Per-hour medians of every logged crossing, by direction, day of week and hour.
export type Grid = Record<string, Record<string, { min: number; n: number }>>;
export type Readings = { samples: number; firstAt: string; lastAt: string; out: Grid; back: Grid };
// Top level: every reading pooled. `seasons` splits the same log into summer
// and the rest of the year; files written before the split don't have it.
export type Measured = Readings & { seasons?: Partial<Record<Season, Readings>> };

export const HOURS = Array.from({ length: 16 }, (_, i) => i + 6); // 6a..9p
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// A median of one or two readings is an anecdote; don't publish it as typical.
export const MIN_READINGS = 3;

const MEASURED_RAW = "https://raw.githubusercontent.com/nturl/topsail-bridge/main/src/data/measured.json";

function validGrid(g: unknown): g is Grid {
  if (!g || typeof g !== "object") return false;
  const cells = Object.values(g).flatMap((day) => Object.values((day ?? {}) as object));
  return (
    cells.length > 0 &&
    cells.every((c) => Number.isFinite(c?.min) && c.min > 0 && Number.isFinite(c?.n) && c.n > 0)
  );
}

function validReadings(r: unknown): r is Readings {
  const x = r as Partial<Readings> | null | undefined;
  return (
    !!x &&
    Number.isFinite(x.samples) &&
    Number.isFinite(Date.parse(x.firstAt ?? "")) &&
    Number.isFinite(Date.parse(x.lastAt ?? "")) &&
    validGrid(x.out) &&
    validGrid(x.back)
  );
}

// Null when the pooled grids are unusable; a broken season is dropped alone.
export function parseMeasured(j: unknown): Measured | null {
  if (!validReadings(j)) return null;
  const { seasons } = j as Measured;
  const ok: Measured["seasons"] = {};
  for (const s of ["summer", "off"] as const) if (validReadings(seasons?.[s])) ok[s] = seasons[s];
  return { ...j, seasons: ok };
}

// The poll workflow refreshes measured.json in the repo through the day, but
// this site only redeploys by hand. Read it live so pages keep up, and fall
// back to the copy bundled at build time when the live one is missing or broken.
export async function loadMeasured(revalidate = 3600): Promise<Measured> {
  try {
    const r = await fetch(MEASURED_RAW, { next: { revalidate }, signal: AbortSignal.timeout(8000) });
    const live = r.ok ? parseMeasured(await r.json()) : null;
    if (live) return live;
  } catch {
    /* raw unavailable: bundled copy */
  }
  return parseMeasured(bundledMeasured) ?? (bundledMeasured as Measured);
}

export function readingsFor(measured: Measured, season: Season): Readings {
  return measured.seasons?.[season] ?? measured;
}

// Readings behind the hours the site shows (6a to 9p), not the overnight ones.
export function shownSamples(grid: Grid): number {
  let n = 0;
  for (let d = 0; d < 7; d++) for (const h of HOURS) n += grid[String(d)]?.[String(h)]?.n ?? 0;
  return n;
}

export function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

// Off-peak baseline: everything before 9am and from 7pm on, across both directions.
export function baseline(r: Readings): number {
  const vals: number[] = [];
  for (const grid of [r.out, r.back]) {
    for (let d = 0; d < 7; d++) for (const h of HOURS) {
      if (h >= 9 && h < 19) continue;
      const c = grid[String(d)]?.[String(h)];
      if (c) vals.push(c.min);
    }
  }
  return median(vals);
}

// The slowest hour for one day (or a set of days), and the stretch around it:
// first to last hour more than 3 minutes over `base`. Null when it never gets
// that slow. Gaps inside the stretch are included, so it never understates.
export type Busy = { from: number; to: number; min: number; hod: number };
export function busySpan(grid: Grid, days: number[], base: number): Busy | null {
  let span: Busy | null = null;
  for (const h of HOURS) {
    const vals = days.flatMap((d) => {
      const c = grid[String(d)]?.[String(h)];
      return c && c.n >= MIN_READINGS ? [c.min] : [];
    });
    if (!vals.length) continue;
    const m = median(vals);
    if (m <= base + 3) continue;
    if (!span) span = { from: h, to: h, min: m, hod: h };
    else {
      span.to = h;
      if (m > span.min) {
        span.min = m;
        span.hod = h;
      }
    }
  }
  return span;
}

export type Slowest = { min: number; dow: number; hod: number; dir: "out" | "back" };
export function slowestHour(r: Readings, days = [0, 1, 2, 3, 4, 5, 6]): Slowest | null {
  let worst: (Slowest & { around: number }) | null = null;
  for (const dir of ["out", "back"] as const) {
    for (const dow of days) for (const hod of HOURS) {
      const day = r[dir][String(dow)];
      const c = day?.[String(hod)];
      if (!c || c.n < MIN_READINGS) continue;
      // Medians are whole minutes, so ties are common: prefer the hour whose
      // neighbors are slow too over whichever happens to be scanned first.
      const around = (day[String(hod - 1)]?.min ?? 0) + (day[String(hod + 1)]?.min ?? 0);
      if (!worst || c.min > worst.min || (c.min === worst.min && around > worst.around))
        worst = { min: c.min, dow, hod, dir, around };
    }
  }
  return worst && { min: worst.min, dow: worst.dow, hod: worst.hod, dir: worst.dir };
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" }): string {
  return new Date(iso).toLocaleDateString("en-US", { ...opts, timeZone: "America/New_York" });
}

// One plain sentence set for the home page's server HTML: the usual crossing
// at this time of year, the slowest summer hour, and how much data is behind it.
export function typicalSummary(measured: Measured, now = new Date()): string {
  const base = baseline(readingsFor(measured, seasonOf(now)));
  const summer = measured.seasons?.summer;
  const worst = slowestHour(summer ?? measured);
  const slow =
    worst && worst.min > base
      ? ` The slowest typical hour${summer ? " in summer" : ""} is ${DAY_NAMES[worst.dow]} around ${hourLabel(worst.hod)} (${worst.min} min ${
          worst.dir === "out" ? "leaving the island" : "heading to the island"
        }).`
      : "";
  return `The usual crossing this time of year is ${base} minutes.${slow} ${measured.samples.toLocaleString("en-US")} readings since ${fmtDate(
    measured.firstAt,
  )}.`;
}
