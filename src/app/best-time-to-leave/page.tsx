import type { Metadata } from "next";
import Link from "next/link";
import { heatColor, heatScale, hourLabel } from "@/lib/heat";
import { PageHeader } from "@/components/PageHeader";
import { TipJar } from "@/components/TipJar";
import {
  DAY_NAMES,
  HOURS,
  baseline,
  busySpan,
  fmtDate,
  loadMeasured,
  shownSamples,
  slowestHour,
  type Busy,
  type Grid,
  type Readings,
} from "@/lib/measured";

export const metadata: Metadata = {
  title: "Best Time to Leave (and Get to) Topsail Island: Measured, Not Guessed",
  description:
    "When to cross the Surf City bridge, from live drive times measured through the day since June: the quiet windows, the Saturday changeover crunch, and the hours to avoid.",
  alternates: { canonical: "/best-time-to-leave" },
  openGraph: {
    title: "The best time to leave (and get to) Topsail Island",
    description: "Measured drive times across the Surf City bridge, by day and hour.",
    url: "/best-time-to-leave",
  },
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// measured.json is read live, hourly (see loadMeasured).
export const revalidate = 3600;

function cellsOf(grid: Grid): number[] {
  const out: number[] = [];
  for (let d = 0; d < 7; d++) for (const h of HOURS) {
    const c = grid[String(d)]?.[String(h)];
    if (c) out.push(c.min);
  }
  return out;
}

// "Easy before 10a and after 5p" for one day (or a set of days) and direction:
// the busy span is the hours more than 3 minutes over the off-peak baseline.
function crossBy(grid: Grid, days: number[], base: number): string {
  const b = busySpan(grid, days, base);
  if (!b) return "Easy all day";
  return `Easy before ${hourLabel(b.from)} and after ${hourLabel(b.to + 1)}. Peak ${b.min} min at ${hourLabel(b.hod)}`;
}

const from = (b: Busy) => hourLabel(b.from);
const until = (b: Busy) => hourLabel(b.to + 1);

const CROSS_BY_ROWS = [
  { label: "Friday", days: [5] },
  { label: "Saturday", days: [6] },
  { label: "Sunday", days: [0] },
  { label: "Thursday", days: [4] },
  { label: "Mon to Wed", days: [1, 2, 3] },
];

const CARD =
  "rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(2,6,23,0.04),0_16px_40px_-24px_rgba(2,6,23,0.25)] dark:border-white/10 dark:bg-slate-900 dark:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]";
const H2 = "font-serif text-2xl tracking-tight";
const PROSE = "mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300";

function HeatTable({ grid, title, subtitle }: { grid: Grid; title: string; subtitle: string }) {
  const { norm } = heatScale(cellsOf(grid));
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">{title}</h3>
        <span className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-separate border-spacing-0.5 text-center text-[10px] leading-none">
          <thead>
            <tr>
              <th aria-label="Day" />
              {HOURS.map((h) => (
                <th key={h} className="pb-1 font-normal text-slate-400">
                  {hourLabel(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day, d) => (
              <tr key={day}>
                <th className="pr-1.5 text-right font-normal text-slate-400">{day}</th>
                {HOURS.map((h) => {
                  const c = grid[String(d)]?.[String(h)];
                  return c ? (
                    <td
                      key={h}
                      className="rounded px-0.5 py-1.5 font-medium text-white"
                      style={{ background: heatColor(norm(c.min)) }}
                      title={`${day} ${hourLabel(h)}: ${c.min} min (${c.n} readings)`}
                    >
                      {c.min}
                    </td>
                  ) : (
                    <td key={h} className="rounded bg-slate-100 py-1.5 text-slate-300 dark:bg-slate-800" />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default async function BestTimePage() {
  const measured = await loadMeasured();
  // The advice is about summer, when it matters. Everything else in the log is
  // flat, and pooling the two would average the summer peaks away.
  const summer: Readings = measured.seasons?.summer ?? measured;
  const off = measured.seasons?.off ?? null;
  const when = measured.seasons?.summer ? "summer " : "";
  const { out, back } = summer;
  const base = baseline(summer);
  const satIn = busySpan(back, [6], base);
  const satOut = busySpan(out, [6], base);
  const sunOut = busySpan(out, [0], base);
  const weekday = slowestHour(summer, [1, 2, 3, 4, 5]);
  const offBase = off && baseline(off);
  const offWorst = off && slowestHour(off);
  const shown = shownSamples(out) + shownSamples(back);

  const FAQ = [
    {
      q: "What is the best time to cross the Surf City bridge?",
      a: `Before 9 in the morning or after 7 in the evening, any day of the week. In our measurements the benchmark drive usually runs about ${base} minutes in those windows, even on summer Saturdays.`,
    },
    {
      q: "What is the worst time to get to Topsail Island?",
      a: satIn
        ? `Saturday around ${hourLabel(satIn.hod)}. On ${when}Saturdays the drive onto the island has typically taken about ${satIn.min} minutes at that hour, against about ${base} on a clear run, and it stays slow from ${from(satIn)} to ${until(satIn)}.`
        : `No hour stands out in our measurements: the drive onto the island usually runs about ${base} minutes.`,
    },
    {
      q: "When should I leave Topsail Island on check-out day?",
      a: satOut
        ? `Leave before ${from(satOut)}. On ${when}Saturdays the drive off the island is slow at times between ${from(satOut)} and ${until(satOut)}, typically reaching about ${satOut.min} minutes around ${hourLabel(satOut.hod)}.`
        : `Any time works in our measurements: Saturday drives off the island usually run about ${base} minutes.`,
    },
    {
      q: "Does the Surf City bridge still open for boats?",
      a: "No. The old swing bridge was replaced by a fixed, 65-foot-clearance span that opened in 2018, so crossings no longer stop for boat traffic. Delays today come from volume, not bridge openings.",
    },
    {
      q: "How long does it take to get onto the island?",
      a: `Our benchmark route (Surf City to Hampstead, about five miles over the bridge) runs about ${base} minutes with no traffic.${
        satIn ? ` On ${when}Saturdays it typically reaches about ${satIn.min}.` : ""
      }`,
    },
  ];

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
      <PageHeader
        title="The best time to leave (and get to) Topsail Island"
        lede={`Not folklore, measurement. Topsail Traffic has logged live drive times across the Surf City bridge through the day since ${fmtDate(measured.firstAt)}: ${measured.samples.toLocaleString()} readings and counting. Here is what they say.`}
      />

      <section className={`${CARD} animate-fade-up`}>
        <h2 className={H2}>The short answer</h2>
        <ul className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
          <li>
            <span className="font-medium text-slate-800 dark:text-slate-100">Cross before 9am or after 7pm.</span>{" "}
            In our readings, early and late drives usually run about {base} minutes, even on summer Saturdays.
          </li>
          {satIn && (
            <li>
              <span className="font-medium text-slate-800 dark:text-slate-100">
                Arriving on a {when}Saturday? Avoid {hourLabel(satIn.hod)}.
              </span>{" "}
              Getting onto the island typically takes about {satIn.min} minutes then. It is slow from {from(satIn)} to{" "}
              {until(satIn)}, so arrive before or after that.
            </li>
          )}
          {satOut && (
            <li>
              <span className="font-medium text-slate-800 dark:text-slate-100">
                Leaving on a {when}Saturday? Go before {from(satOut)}.
              </span>{" "}
              The drive off the island typically reaches about {satOut.min} minutes around {hourLabel(satOut.hod)}, and
              slow spells last until {until(satOut)}.
            </li>
          )}
          {weekday && weekday.min > base + 3 && (
            <li>
              <span className="font-medium text-slate-800 dark:text-slate-100">
                {DAY_NAMES[weekday.dow]} {weekday.hod < 12 ? "morning" : "afternoon"} is sneaky.
              </span>{" "}
              The slowest weekday hour we have measured is {DAY_NAMES[weekday.dow]} around {hourLabel(weekday.hod)},{" "}
              {weekday.dir === "out" ? "leaving" : "heading to"} the island: about {weekday.min} minutes.
            </li>
          )}
          {offBase != null && offWorst && (
            <li>
              <span className="font-medium text-slate-800 dark:text-slate-100">Outside summer, go when you like.</span>{" "}
              From Labor Day on, the drive usually runs about {offBase} minutes, and even the slowest hour is typically{" "}
              {offWorst.min}.
            </li>
          )}
        </ul>
      </section>

      <section className="animate-fade-up pt-8" style={{ animationDelay: "60ms" }}>
        <h2 className={H2}>When to cross, day by day{when && " in summer"}</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400">
                <th className="pb-2 pr-3 font-medium">Day</th>
                <th className="pb-2 pr-3 font-medium">Leaving the island</th>
                <th className="pb-2 font-medium">Getting to the island</th>
              </tr>
            </thead>
            <tbody className="align-top text-slate-600 dark:text-slate-300">
              {CROSS_BY_ROWS.map((r) => (
                <tr key={r.label} className="border-t border-slate-200/70 dark:border-white/10">
                  <th className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-100">{r.label}</th>
                  <td className="py-2.5 pr-3">{crossBy(out, r.days, base)}</td>
                  <td className="py-2.5">{crossBy(back, r.days, base)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Slow means more than 3 minutes over the usual {base}-minute drive, from the {when}medians below. Times are the first and
          last slow hour; some hours in between can be easier.
        </p>
      </section>

      <section className="animate-fade-up py-8" style={{ animationDelay: "80ms" }}>
        <h2 className={H2}>What the data says, hour by hour</h2>
        <p className={PROSE}>
          Median minutes on our benchmark route (Surf City to Hampstead, about five miles across the bridge) from
          live {when}readings taken through the day. Greener is quicker; redder is slower.
        </p>
        <div className="mt-5 space-y-7">
          <HeatTable grid={out} title="Leaving the island" subtitle="Surf City → Hampstead" />
          <HeatTable grid={back} title="Getting to the island" subtitle="Hampstead → Surf City" />
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Medians of the {shown.toLocaleString("en-US")} readings taken in these hours, {fmtDate(summer.firstAt)} to{" "}
          {fmtDate(summer.lastAt)}. Hover a cell for its reading count. Blank cells: no reading logged yet for that hour.
        </p>
        {off && (
          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-medium text-sky-700 dark:text-sky-400">
              Show the rest of the year
            </summary>
            <div className="mt-4 space-y-7">
              <HeatTable grid={off.out} title="Leaving the island" subtitle="Outside summer" />
              <HeatTable grid={off.back} title="Getting to the island" subtitle="Outside summer" />
            </div>
          </details>
        )}
      </section>

      <section className="animate-fade-up pb-8" style={{ animationDelay: "120ms" }}>
        <h2 className={H2}>Why Saturday is different</h2>
        <p className={PROSE}>
          Many Topsail Island vacation rentals run Saturday to Saturday, with morning check-out and afternoon check-in.
          That sends one wave off the island in the morning and another onto it in the afternoon, and in between,
          summer day-trippers keep the corridor moving slowly in both directions. In our measurements, summer Saturday
          drives stay elevated through most of the day, either way. It is heavy enough that Surf City and Topsail
          Beach staff a joint traffic-management program on summer weekends. {sunOut && (
            <>
              Sunday catches the weekenders heading home, typically reaching about {sunOut.min} minutes around{" "}
              {hourLabel(sunOut.hod)}.
            </>
          )}
        </p>
        <p className={PROSE}>
          The bridge itself is no longer the bottleneck. The old Surf City swing bridge, which stopped traffic on
          the hour for boats, was replaced in 2018 by a fixed high-rise span. What is left is simple volume: a
          barrier island with two access points, and most traffic using this one. The pinch points now are the
          roundabout on the island side and the NC-210/NC-50 junction on the mainland. Curious about the old bridge?{" "}
          <Link href="/swing-bridge-history" className="text-sky-700 hover:underline dark:text-sky-400">
            Read its full history
          </Link>
          .
        </p>
        <p className={PROSE}>
          Holiday weekends are harder to predict, and we have only measured one summer of them. Check the{" "}
          <Link href="/cams" className="text-sky-700 hover:underline dark:text-sky-400">
            live cameras
          </Link>{" "}
          before you commit to a departure time.
        </p>
      </section>

      <section className={`${CARD} animate-fade-up`} style={{ animationDelay: "160ms" }}>
        <h2 className={H2}>Check the live number before you load the car</h2>
        <p className={PROSE}>
          These tables are the rhythm; the live tool is the moment. Topsail Traffic shows the crossing time right
          now, a three-hour forecast, and the best window to go. Set your own route for door-to-door times.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/"
            className="pressable inline-flex items-center rounded-full bg-sky-600 px-4 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-sky-700"
          >
            See live drive times
          </Link>
          <Link
            href="/cams"
            className="pressable inline-flex items-center rounded-full border border-sky-200 bg-white px-4 py-2 text-[13px] font-semibold text-sky-700 shadow-sm hover:border-sky-300 dark:border-sky-500/30 dark:bg-slate-900 dark:text-sky-400"
          >
            Watch the cams →
          </Link>
        </div>
      </section>

      <section className="animate-fade-up py-8" style={{ animationDelay: "200ms" }}>
        <h2 className={H2}>Questions people ask</h2>
        <dl className="mt-4 space-y-4">
          {FAQ.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-slate-800 dark:text-slate-100">{f.q}</dt>
              <dd className="mt-0.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <TipJar source="best-time" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQ.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }),
        }}
      />
    </main>
  );
}
