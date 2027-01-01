import type { Call } from "./call";
import type { ConditionsData, Forecast, HistoryData } from "./types";
import { coordParam } from "./geo";
import { hourLabel } from "./heat";
import { DEFAULT_DEST, DEFAULT_ORIGIN } from "./places";

// How the live reading compares with the measured median for the same Eastern
// weekday and hour. `cams` asks the hero to point at the cameras.
export type Usual = { kind: "near" | "slower" | "faster"; text: string; cams: boolean };

// Resampling the log (Dec 2026), a median of 15 readings lands within a minute
// or so of the full cell 99% of the time; at 5 readings, 96%.
// Summer on its own is noisier: 15 readings land 2 min or more off about 7% of
// the time.
const MIN_SAMPLES = 15;
// Off-season, over 99% of single readings fall within 2 min of their cell's
// median, so 3 is the first gap that means something.
const BAND_MIN = 3;
// The CDN can serve a copy up to 7 minutes old and the page polls every 2.
const STALE_MS = 15 * 60_000;
// Without a `season` the medians pool every month logged, mostly off-season. June
// to September 5-17% of readings sit 3+ min over them (28% on June weekends),
// so "slower than usual" would flag an ordinary summer Saturday. March to May
// has no readings yet. October to December it is about 1% or less, and January
// and February are assumed to match. Seasonal medians compare like with like.
const POOLED_MEDIAN_RUNS_LOW = [3, 4, 5, 6, 7, 8, 9];

// The logged crossing itself. canonicalDir also accepts points a kilometer off,
// which is minutes of driving at this scale and would read as "slower".
export function isMeasuredTrip(f: Forecast): boolean {
  const trip = [f.origin, f.dest].map(coordParam).join();
  const ends = [DEFAULT_ORIGIN, DEFAULT_DEST].map(coordParam);
  return trip === ends.join() || trip === ends.reverse().join();
}

function eastern(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const date = new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
  const day = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return { month: get("month"), hod: get("hour"), dow: date.getUTCDay(), day };
}

// Null whenever the comparison wouldn't be honest or would argue with the
// verdict. HistoryData carries no direction: HomePage clears forecast and
// history together on every route or direction change and drops late responses,
// so the two always describe the same trip.
export function usualFor(
  f: Forecast | null,
  h: HistoryData | null,
  c: ConditionsData | null,
  call: Call,
  now: Date = new Date(),
): Usual | null {
  if (!f || f.now == null || call.delay == null || !h?.canonical) return null;
  if (!isMeasuredTrip(f)) return null;
  const at = new Date(f.generatedAt);
  // Written so an unreadable timestamp (NaN) also counts as stale.
  if (!(now.getTime() - at.getTime() < STALE_MS)) return null;
  // A storm, or any warning the verdict has switched to: the drive time isn't
  // the question anymore.
  if (c?.alerts?.some((a) => a.storm || a.event === call.verdict)) return null;

  const { month, dow, day, hod } = eastern(at);
  const cell = h.cells.find((x) => x.dow === dow && x.hod === hod);
  if (!cell || cell.source !== "actual" || cell.samples < MIN_SAMPLES) return null;

  const diff = f.now - cell.minutes;
  // `season` and `near` are optional extras from the API; read them if present.
  const { season } = h as { season?: unknown };
  const seasonal = season === "summer" || season === "off";
  const active = (c?.incidents ?? []).filter((i) => !i.when && (i as { near?: boolean }).near !== false);
  const severe = active.some((i) => i.severe);
  const clear = call.tone === "emerald";
  const slot = `usual ${day} at ${hourLabel(hod)}`;

  if (diff >= BAND_MIN) {
    if (!seasonal && POOLED_MEDIAN_RUNS_LOW.includes(month)) return null;
    // Just above, the hero says how much traffic is adding to a clear run. When
    // that baseline is well over the median, the two numbers would clash.
    if (diff > call.delay + 1) return null;
    if (!clear && /^good time/i.test(call.headline)) return null;
    // buildCall says a severe incident "isn't slowing this route yet" here.
    if (clear && severe) return null;
    // Not twice, when the headline already sends people to the cams; and on a
    // clear run there is nothing to go and look at.
    const cams = active.length > 0 && !clear && !/cams/i.test(call.headline);
    return { kind: "slower", text: `About ${diff} min slower than a ${slot}.`, cams };
  }
  // The headline says a crash is slowing traffic; don't add "about usual".
  if (severe && !clear) return null;
  // Some headlines call a slow road "slower than usual", meaning a clear run.
  if (/slower than usual/i.test(call.headline)) return null;
  if (diff <= -BAND_MIN) {
    const still = clear ? "" : `, but still ${call.tone === "rose" ? "heavy" : "slow"}`;
    return { kind: "faster", text: `About ${-diff} min faster than a ${slot}${still}.`, cams: false };
  }
  return { kind: "near", text: `About the same as a ${slot}.`, cams: false };
}
