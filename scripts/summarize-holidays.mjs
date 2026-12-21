// Pulls each holiday already in data/log.ndjson out into src/data/holidays.json
// for the /holidays page. measured.json only keeps all-season medians, which
// hide holiday peaks. Dependency-free: `node scripts/summarize-holidays.mjs`.
//
// Not part of the cron. Run it by hand once a holiday is over; it rebuilds the
// whole file from the log, and with no new holiday or baseline days the output
// is byte-for-byte the same. A holiday still under way is left out.
//
// The baseline ("ordinary") for one holiday date is the same weekday and
// direction in the 3 weeks before and the 3 weeks after, skipping any date
// that belongs to a holiday period itself. Each ordinary day counts once per
// hour (the median of its readings within an hour either side), and the hour's
// baseline is the median across those days, so a heavily logged August does not
// outvote a thin September. Hours with fewer than 3 ordinary days get none.
//
// Juneteenth weekend is left out of the baseline but not reported: Saturday and
// Sunday looked like the June and July weekends around them, and Friday ran only
// a few minutes over. Columbus Day weekend is not reported either: nothing
// passed 14 minutes.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEEKS = 3;
const MIN_BASELINE_DAYS = 3;
const DAY_FROM = 8 * 60; // the daytime stretch where peaks happen, for the gap check
const DAY_TO = 20 * 60;

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// ---- calendar (dates are plain YYYY-MM-DD strings; math in UTC) ----
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const addDays = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
const dowOf = (date) => new Date(date).getUTCDay();
// First date on or after y-m-d that falls on the given weekday.
const onOrAfter = (y, m, d, dow) => addDays(iso(y, m, d), (dow - dowOf(iso(y, m, d)) + 7) % 7);

// Same keys and windows as src/lib/holidays.ts, which works out upcoming dates.
function periodsOf(y) {
  const around = (key, day, before, after) => ({ key, day, start: addDays(day, -before), end: addDays(day, after) });
  return [
    around("memorial-day", onOrAfter(y, 5, 25, 1), 3, 0),
    around("juneteenth", iso(y, 6, 19), 0, 2),
    around("july-4th", iso(y, 7, 4), 3, 3),
    around("labor-day", onOrAfter(y, 9, 1, 1), 3, 0),
    around("thanksgiving", onOrAfter(y, 11, 22, 4), 1, 3),
    around("christmas", iso(y, 12, 25), 1, 1),
    around("new-year", iso(y + 1, 1, 1), 1, 0),
  ];
}
const NOT_REPORTED = new Set(["juneteenth"]);

// ---- readings by Eastern date and direction: [minute of day, drive minutes] ----
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const byDate = new Map();
let firstAt = null;
for (const line of readFileSync(join(root, "data", "log.ndjson"), "utf8").split("\n")) {
  let rec;
  try {
    rec = JSON.parse(line);
  } catch {
    continue;
  }
  if ((rec.dir !== "out" && rec.dir !== "back") || typeof rec.min !== "number" || Number.isNaN(Date.parse(rec.at))) continue;
  const p = Object.fromEntries(fmt.formatToParts(new Date(rec.at)).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  if (!byDate.has(date)) byDate.set(date, { out: [], back: [] });
  byDate.get(date)[rec.dir].push([Number(p.hour) * 60 + Number(p.minute), rec.min]);
  if (!firstAt || rec.at < firstAt) firstAt = rec.at;
}
for (const d of byDate.values()) for (const dir of ["out", "back"]) d[dir].sort((a, b) => a[0] - b[0]);
const dates = [...byDate.keys()].sort();
if (!dates.length) throw new Error("no readings in data/log.ndjson");
const lastDate = dates[dates.length - 1];

// ---- summaries ----
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const slowestOf = (readings) => readings.reduce((best, r) => (r[1] > best[1] ? r : best));

function longestDaytimeGap(readings) {
  const at = [DAY_FROM, ...readings.map((r) => r[0]).filter((m) => m > DAY_FROM && m < DAY_TO), DAY_TO];
  return Math.max(...at.slice(1).map((m, i) => m - at[i]));
}

function summarizeDirection(date, dir, ordinaryDates) {
  const readings = byDate.get(date)?.[dir] ?? [];
  if (!readings.length) return null;
  const ordinary = ordinaryDates.map((d) => byDate.get(d)?.[dir] ?? []).filter((r) => r.length);

  const hourly = {};
  const usual = {};
  for (let h = 0; h < 24; h++) {
    const here = readings.filter((r) => Math.floor(r[0] / 60) === h).map((r) => r[1]);
    if (here.length) hourly[h] = { min: Math.round(median(here)), n: here.length };
    const perDay = ordinary
      .map((day) => day.filter((r) => Math.abs(Math.floor(r[0] / 60) - h) <= 1).map((r) => r[1]))
      .filter((v) => v.length)
      .map(median);
    if (perDay.length >= MIN_BASELINE_DAYS) usual[h] = Math.round(median(perDay));
  }
  // Slowest single reading on each ordinary day, for a like-for-like look at the
  // peak. Days logged less than half as often as this one would understate it.
  const peaks = ordinary.filter((r) => r.length * 2 >= readings.length).map((r) => slowestOf(r)[1]);
  const [at, min] = slowestOf(readings);
  return {
    n: readings.length,
    slowest: { min, at },
    longestDaytimeGap: longestDaytimeGap(readings),
    usual,
    usualSlowest: peaks.length >= MIN_BASELINE_DAYS ? { from: Math.min(...peaks), to: Math.max(...peaks), days: peaks.length } : null,
    hourly,
    readings,
  };
}

const years = [];
for (let y = Number(dates[0].slice(0, 4)) - 1; y <= Number(lastDate.slice(0, 4)); y++) years.push(y);
const allPeriods = years.flatMap(periodsOf);
const isHoliday = (date) => allPeriods.some((p) => date >= p.start && date <= p.end);

const holidays = [];
for (const p of allPeriods) {
  // Only whole periods: logging had started, and the last day is over.
  if (NOT_REPORTED.has(p.key) || p.start < dates[0] || p.end >= lastDate) continue;
  const days = [];
  for (let date = p.start; date <= p.end; date = addDays(date, 1)) {
    const ordinaryDates = [];
    for (let w = -WEEKS; w <= WEEKS; w++) {
      const d = addDays(date, w * 7);
      if (w !== 0 && byDate.has(d) && !isHoliday(d)) ordinaryDates.push(d);
    }
    const back = summarizeDirection(date, "back", ordinaryDates);
    const out = summarizeDirection(date, "out", ordinaryDates);
    if (back && out) days.push({ date, ordinaryDates, back, out });
  }
  if (days.length) holidays.push({ ...p, days });
}

// No timestamp or running totals in here: they would change on every run.
const data = { loggingBegan: firstAt, baselineWeeks: WEEKS, holidays };
// One reading per line would be thousands of lines; keep small arrays and objects inline.
const text = JSON.stringify(data, null, 1)
  .replace(/\[\s+(\d+),\s+(\d+)\s+\]/g, "[$1,$2]")
  .replace(/\{\s+("min": \d+),\s+("(?:n|at)": \d+)\s+\}/g, "{ $1, $2 }")
  .replace(/\],\s+\[/g, "],[");
writeFileSync(join(root, "src", "data", "holidays.json"), text + "\n");
for (const h of holidays) {
  console.log(`${h.key} ${h.start}..${h.end}`);
  for (const d of h.days)
    for (const dir of ["back", "out"]) {
      const s = d[dir];
      const hm = `${Math.floor(s.slowest.at / 60)}:${String(s.slowest.at % 60).padStart(2, "0")}`;
      console.log(
        `  ${d.date} ${dir.padEnd(4)} n=${s.n} slowest ${s.slowest.min} at ${hm}, usual ${s.usual[Math.floor(s.slowest.at / 60)] ?? "?"}, ordinary slowest ${s.usualSlowest ? `${s.usualSlowest.from}-${s.usualSlowest.to} (${s.usualSlowest.days} days)` : "?"}, longest gap ${s.longestDaytimeGap} min`,
      );
    }
}
