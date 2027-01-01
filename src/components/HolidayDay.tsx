import { DIRS, LONG_GAP, clock, coverage, fmtDay, span, type DirDay, type LoggedDay, type LoggedHoliday } from "@/lib/holidays";

// One holiday, one row per day, a small chart each way. Every reading is a dot;
// a line joins readings only when they are close together, so a hole in the
// data looks like a hole. The gray shape is an ordinary same weekday. All
// charts share one scale, so a flat holiday looks flat next to a slow one.
const FROM = 5 * 60; // 5am
const TO = 24 * 60;
const LO = 5;
const HI = 30;
const W = 1000;
const H = 100;

const TICKS = [
  { at: 6 * 60, label: "6a" },
  { at: 12 * 60, label: "noon" },
  { at: 18 * 60, label: "6p" },
];
const GRID = [10, 20];

const x = (at: number) => ((at - FROM) / (TO - FROM)) * W;
const y = (min: number) => H - ((Math.min(min, HI) - LO) / (HI - LO)) * H;
const SHORT_DIR = { back: "To the island", out: "Leaving" };

function Panel({ day, dir }: { day: LoggedDay; dir: "back" | "out" }) {
  const s: DirDay = day[dir];
  const pts = s.readings.filter(([at]) => at >= FROM);
  const line = pts.map(([at, min], i) => `${i > 0 && at - pts[i - 1][0] <= LONG_GAP ? "L" : "M"}${x(at).toFixed(0)} ${y(min).toFixed(1)}`).join("");
  const dots = pts.map(([at, min]) => `M${x(at).toFixed(0)} ${y(min).toFixed(1)}h0`).join("");
  const usual = Object.entries(s.usual)
    .map(([h, min]) => [Number(h), min])
    .filter(([h]) => h * 60 >= FROM)
    .map(([h, min]) => `M${x(h * 60).toFixed(0)} ${H}V${y(min).toFixed(1)}H${(x((h + 1) * 60) + 1).toFixed(0)}V${H}Z`)
    .join("");
  const peak = s.slowest.at < FROM ? "" : `M${x(s.slowest.at).toFixed(0)} ${y(s.slowest.min).toFixed(1)}h0`;
  const usualThen = s.usual[Math.floor(s.slowest.at / 60)];
  const stroke = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" } as const;

  return (
    <div className="min-w-0">
      <p className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">{SHORT_DIR[dir]}</p>
      <p className="mb-1 text-[13px] leading-snug text-slate-600 dark:text-slate-300">
        <span className="font-semibold text-slate-900 dark:text-slate-50">{s.slowest.min} min</span> at {clock(s.slowest.at)}
        {usualThen != null && (
          <span className="block text-xs text-slate-500 dark:text-slate-400">usually about {usualThen}</span>
        )}
      </p>
      <div className="relative h-16">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-visible"
          role="img"
          aria-label={`${fmtDay(day.date)}, ${SHORT_DIR[dir].toLowerCase()}: ${s.n} readings, slowest ${s.slowest.min} minutes at ${clock(s.slowest.at)}`}
        >
          <path d={usual} className="fill-slate-200 dark:fill-slate-700/70" />
          <path
            d={`${GRID.map((g) => `M0 ${y(g)}H${W}`).join("")}M0 ${H}H${W}`}
            {...stroke}
            className="stroke-slate-300/80 dark:stroke-white/15"
            strokeWidth={1}
          />
          <path d={line} {...stroke} className="stroke-sky-600 dark:stroke-sky-500" strokeWidth={2} />
          <path d={dots} {...stroke} className="stroke-sky-600 dark:stroke-sky-500" strokeWidth={4} />
          <path d={peak} {...stroke} className="stroke-white dark:stroke-slate-900" strokeWidth={13} />
          <path d={peak} {...stroke} className="stroke-sky-600 dark:stroke-sky-500" strokeWidth={9} />
        </svg>
        {GRID.map((g) => (
          <span
            key={g}
            aria-hidden
            className="absolute -left-1 -translate-x-full -translate-y-1/2 text-[10px] leading-none text-slate-500 dark:text-slate-400"
            style={{ top: `${y(g)}%` }}
          >
            {g}
          </span>
        ))}
      </div>
      <div aria-hidden className="relative mt-1 h-3 text-[10px] leading-none text-slate-500 dark:text-slate-400">
        {TICKS.map((t) => (
          <span key={t.label} className="absolute -translate-x-1/2" style={{ left: `${x(t.at) / 10}%` }}>
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HolidayDays({ holiday }: { holiday: LoggedHoliday }) {
  return (
    <ol className="mt-3 divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-white/10 dark:border-white/10">
      {holiday.days.map((d) => (
        <li key={d.date} className="py-3">
          <h4 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-medium text-slate-800 dark:text-slate-100">
            {fmtDay(d.date)}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              {span(Math.min(d.back.n, d.out.n), Math.max(d.back.n, d.out.n))} readings each way
            </span>
          </h4>
          <div className="grid grid-cols-2 gap-x-7 pl-4">
            {DIRS.map((dir) => (
              <Panel key={dir} day={d} dir={dir} />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

// The same numbers as text: hourly medians per day, for anyone who can't or
// would rather not read the charts.
export function HolidayTables({ holiday }: { holiday: LoggedHoliday }) {
  const hours = Array.from({ length: 19 }, (_, i) => i + 5);
  const hourName = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
  return (
    <details className="group mt-1 border-t border-slate-200/70 dark:border-white/10">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-sky-700 dark:text-sky-400">
        <span aria-hidden className="mr-1.5 transition-transform group-open:rotate-90">›</span>
        Hour-by-hour numbers
      </summary>
      <div className="grid gap-6 pb-2 md:grid-cols-2">
        {DIRS.map((dir) => (
          <table key={dir} className="w-full table-fixed text-center text-xs tabular-nums text-slate-600 dark:text-slate-300">
            <caption className="pb-2 text-left font-medium text-slate-800 dark:text-slate-100">
              {SHORT_DIR[dir]}, median minutes
            </caption>
            <thead>
              <tr>
                <th scope="col" className="w-9 pb-1 text-left font-normal">
                  <span className="sr-only">Hour</span>
                </th>
                {holiday.days.map((d) => (
                  <th key={d.date} scope="col" className="pb-1 font-medium">
                    {fmtDay(d.date, { weekday: "short" })}
                    <span className="block font-normal">{fmtDay(d.date, { month: "numeric", day: "numeric" })}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hours.map((h) => (
                <tr key={h} className="border-t border-slate-100 dark:border-white/5">
                  <th scope="row" className="py-1 text-left font-normal text-slate-500 dark:text-slate-400">
                    {hourName(h)}
                  </th>
                  {holiday.days.map((d) => (
                    <td key={d.date} className="py-1">
                      {d[dir].hourly[h]?.min ?? <span className="sr-only">no reading</span>}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-slate-300 dark:border-white/20">
                <th scope="row" className="py-1 text-left font-normal text-slate-500 dark:text-slate-400">
                  Max
                </th>
                {holiday.days.map((d) => (
                  <td key={d.date} className="py-1 font-semibold text-slate-900 dark:text-slate-50">
                    {d[dir].slowest.min}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        ))}
      </div>
      <p className="pb-2 text-xs text-slate-500 dark:text-slate-400">
        Blank hours have no reading. {coverage(holiday).to <= 24 && "Most hours here rest on one reading. "}Max is the slowest single reading of the day.
      </p>
    </details>
  );
}
