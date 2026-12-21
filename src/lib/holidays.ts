import data from "@/data/holidays.json";
import {
  easternYMD,
  firstMondayOfSeptember,
  fourthThursdayOfNovember,
  lastMondayOfMay,
} from "@/lib/context";

// Holiday dates plus what the log showed on past ones. The readings come from
// scripts/summarize-holidays.mjs, which uses the same keys and day windows.

export type Dir = "back" | "out";

export type DirDay = {
  n: number;
  slowest: { min: number; at: number }; // at = minutes after midnight, Eastern
  longestDaytimeGap: number; // minutes between readings, 8am to 8pm
  usual: Record<string, number>; // hour -> ordinary minutes, same weekday
  usualSlowest: { from: number; to: number; days: number } | null;
  hourly: Record<string, { min: number; n: number }>;
  readings: [number, number][];
};
export type LoggedDay = { date: string; ordinaryDates: string[]; back: DirDay; out: DirDay };
export type LoggedHoliday = { key: string; day: string; start: string; end: string; days: LoggedDay[] };

export const DIRS: Dir[] = ["back", "out"];
export const DIR_WORDS: Record<Dir, string> = { back: "heading to the island", out: "leaving the island" };

// Most recent first.
export const LOGGED = [...(data.holidays as unknown as LoggedHoliday[])].sort((a, b) => b.start.localeCompare(a.start));
export const LOGGING_BEGAN = data.loggingBegan;
export const BASELINE_WEEKS = data.baselineWeeks;

export const lastLogged = (key: string) => LOGGED.find((h) => h.key === key) ?? null;

// ---- calendar ----
export type Holiday = { key: string; name: string; day: string; start: string; end: string };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

const NAMES: Record<string, string> = {
  "new-year": "New Year's",
  "memorial-day": "Memorial Day",
  "july-4th": "July 4th",
  "labor-day": "Labor Day",
  thanksgiving: "Thanksgiving",
  christmas: "Christmas",
};
export const holidayName = (key: string) => NAMES[key] ?? key;

function holidaysOf(y: number): Holiday[] {
  const around = (key: string, day: string, before: number, after: number): Holiday => ({
    key,
    name: holidayName(key),
    day,
    start: addDays(day, -before),
    end: addDays(day, after),
  });
  return [
    around("new-year", iso(y, 1, 1), 1, 0),
    around("memorial-day", iso(y, 5, lastMondayOfMay(y)), 3, 0),
    around("july-4th", iso(y, 7, 4), 3, 3),
    around("labor-day", iso(y, 9, firstMondayOfSeptember(y)), 3, 0),
    around("thanksgiving", iso(y, 11, fourthThursdayOfNovember(y)), 1, 3),
    around("christmas", iso(y, 12, 25), 1, 1),
  ];
}

export function easternDate(now: Date): string {
  const { y, m, d } = easternYMD(now);
  return iso(y, m, d);
}

// The next time each holiday comes round, soonest first. One that is under way
// counts as next until its last day is over.
export function upcomingHolidays(now: Date): Holiday[] {
  const today = easternDate(now);
  const { y } = easternYMD(now);
  const seen = new Set<string>();
  return [...holidaysOf(y), ...holidaysOf(y + 1)]
    .filter((h) => h.end >= today)
    .sort((a, b) => a.day.localeCompare(b.day))
    .filter((h) => !seen.has(h.key) && !!seen.add(h.key));
}

// ---- reading the log ----

// Half again the usual 10 minutes or so: the point where a crossing feels slow.
export const SLOW_MIN = 15;
// A daytime hole this long could hide a peak. Same cutoff the charts use to stop
// joining dots, and under the 2 hours between off-season readings.
export const LONG_GAP = 100;

export function worstDay(h: LoggedHoliday, dir: Dir): LoggedDay {
  return h.days.reduce((w, d) => (d[dir].slowest.min > w[dir].slowest.min ? d : w));
}
export function worstDir(h: LoggedHoliday): Dir {
  return worstDay(h, "back").back.slowest.min >= worstDay(h, "out").out.slowest.min ? "back" : "out";
}
export function slowestMin(h: LoggedHoliday): number {
  const dir = worstDir(h);
  return worstDay(h, dir)[dir].slowest.min;
}

export type Coverage = { from: number; to: number; gap: number; thin: boolean };
export function coverage(h: LoggedHoliday): Coverage {
  const all = h.days.flatMap((d) => [d.back, d.out]);
  const gap = Math.max(...all.map((d) => d.longestDaytimeGap));
  return {
    from: Math.min(...all.map((d) => d.n)),
    to: Math.max(...all.map((d) => d.n)),
    gap,
    thin: gap > LONG_GAP,
  };
}

// The hours at each end of the day when nothing we logged was slow, on any day
// of the holiday, backed by at least a couple of readings a day. Counts start at 5am: nobody asks about 3am.
const DAY_STARTS = 5 * 60;
export type EasyHours = { before: { hour: number; n: number } | null; after: { hour: number; n: number } | null };
export function easyHours(h: LoggedHoliday, dir: Dir): EasyHours {
  const all = h.days.flatMap((d) => d[dir].readings).filter(([at]) => at >= DAY_STARTS);
  const slow = all.filter(([, min]) => min >= SLOW_MIN).map(([at]) => at);
  if (!slow.length) return { before: null, after: null };
  const first = Math.floor(Math.min(...slow) / 60);
  const last = Math.floor(Math.max(...slow) / 60) + 1;
  const enough = h.days.length * 2;
  const before = all.filter(([at]) => at < first * 60).length;
  const after = all.filter(([at]) => at >= last * 60).length;
  return {
    before: before >= enough ? { hour: first, n: before } : null,
    after: after >= enough ? { hour: last, n: after } : null,
  };
}

// ---- wording ----
// Plain dates carry no timezone; formatting them in UTC keeps the day right.
export function fmtDay(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) {
  return new Date(date).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
export const weekday = (date: string) => fmtDay(date, { weekday: "long" });

export function fmtRange(start: string, end: string): string {
  const s = fmtDay(start, { month: "short", day: "numeric" });
  const e = fmtDay(end, start.slice(0, 7) === end.slice(0, 7) ? { day: "numeric" } : { month: "short", day: "numeric" });
  return `${s} to ${e}`;
}

export function clock(at: number): string {
  const h = Math.floor(at / 60);
  return `${h % 12 || 12}:${String(at % 60).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}
export const hourWord = (h: number) => (h === 24 ? "midnight" : `${h % 12 || 12}${h < 12 ? "am" : "pm"}`);
export const span = (from: number, to: number) => (from === to ? `${from}` : `${from} to ${to}`);

// "28 minutes at 10:17am on Friday, July 3"
export function slowestPhrase(h: LoggedHoliday, dir: Dir): string {
  const d = worstDay(h, dir);
  return `${d[dir].slowest.min} minutes at ${clock(d[dir].slowest.at)} on ${fmtDay(d.date)}`;
}

// What that weekday normally looks like, for scale.
export function ordinaryPhrase(h: LoggedHoliday, dir: Dir): string {
  const d = worstDay(h, dir);
  const day = weekday(d.date);
  const usual = d[dir].usual[Math.floor(d[dir].slowest.at / 60)];
  const parts: string[] = [];
  if (usual != null) parts.push(`An ordinary ${day} around then ran about ${usual}`);
  const top = d[dir].usualSlowest;
  if (top) parts.push(`${parts.length ? "the" : "The"} slowest readings on ordinary ${day}s were ${span(top.from, top.to)}`);
  return parts.length ? `${parts.join(", and ")}.` : "";
}

// Follows "no reading reached 15 minutes". Null when no part of the day was clear.
export function easyPhrase(h: LoggedHoliday, dir: Dir): string | null {
  if (h.days.every((d) => d[dir].slowest.min < SLOW_MIN)) return `${DIR_WORDS[dir]} at any hour`;
  const { before, after } = easyHours(h, dir);
  const parts = [
    before && `before ${hourWord(before.hour)} (${before.n} readings)`,
    after && `after ${hourWord(after.hour)} (${after.n} readings)`,
  ].filter(Boolean);
  return parts.length ? `${DIR_WORDS[dir]} ${parts.join(" or ")}` : null;
}
