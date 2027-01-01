import type { Metadata } from "next";
import Link from "next/link";
import { HolidayDays, HolidayTables } from "@/components/HolidayDay";
import { PageHeader } from "@/components/PageHeader";
import { TipJar } from "@/components/TipJar";
import { fmtDate } from "@/lib/measured";
import {
  BASELINE_WEEKS,
  DIRS,
  DIR_WORDS,
  LOGGED,
  LOGGING_BEGAN,
  SLOW_MIN,
  coverage,
  easternDate,
  easyPhrase,
  fmtDay,
  fmtRange,
  holidayName,
  lastLogged,
  ordinaryPhrase,
  slowestMin,
  slowestPhrase,
  span,
  upcomingHolidays,
  weekday,
  worstDay,
  worstDir,
  type Holiday,
  type LoggedHoliday,
} from "@/lib/holidays";

export const metadata: Metadata = {
  title: "Topsail Island Holiday Traffic: July 4th, Labor Day and What's Next",
  description:
    "How bad the Surf City bridge gets on holidays, from logged drive times: the slowest readings on July 4th week, Labor Day and Thanksgiving, when it stayed easy, and the next holiday dates.",
  alternates: { canonical: "/holidays" },
  openGraph: {
    title: "Holiday traffic on the Surf City bridge",
    description: "What we logged on July 4th week, Labor Day and Thanksgiving, day by day, and when the next holiday is.",
    url: "/holidays",
  },
};

// Hourly, so "next holiday" follows the Eastern calendar without a deploy.
export const revalidate = 3600;

const CARD =
  "rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(2,6,23,0.04),0_16px_40px_-24px_rgba(2,6,23,0.25)] dark:border-white/10 dark:bg-slate-900 dark:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]";
const LABEL = "text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400";
const H2 = "font-serif text-2xl tracking-tight";
const PROSE = "mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300";
const STRONG = "font-medium text-slate-800 dark:text-slate-100";
const LINK = "text-sky-700 hover:underline dark:text-sky-400";

const FULL_DATE: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric", year: "numeric" };
const began = fmtDate(LOGGING_BEGAN);
const yearOf = (h: { day: string }) => h.day.slice(0, 4);
const title = (h: LoggedHoliday) => `${holidayName(h.key)} ${yearOf(h)}`;

function thinPhrase(h: LoggedHoliday): string {
  const c = coverage(h);
  const readings = `${span(c.from, c.to)} readings a day each way`;
  return c.thin
    ? `Thin data: only ${readings}, with daytime gaps of up to about ${Math.round(c.gap / 60)} hours. The real peaks may have been slower and gone unlogged.`
    : `${readings}, never more than ${c.gap} minutes apart between 8am and 8pm.`;
}

// Fixed-date holidays move through the week, which moves the busy days too.
function weekdayShift(next: Holiday, last: LoggedHoliday): string | null {
  const was = weekday(last.day);
  const is = weekday(next.day);
  if (was === is) return null;
  return `${next.name} was a ${was} in ${yearOf(last)} and is a ${is} in ${yearOf(next)}, so the slow days may not line up.`;
}

function noDataPhrase(h: Holiday): string {
  return h.key === "memorial-day"
    ? `We have no Memorial Day readings. Logging began ${began}, after that year's holiday, so we can't say how slow it gets.`
    : `We have no ${h.name} readings to show yet. Logging began ${began}.`;
}

function WhatWeSaw({ h }: { h: LoggedHoliday }) {
  if (slowestMin(h) < SLOW_MIN) {
    const total = h.days.reduce((n, d) => n + d.back.n + d.out.n, 0);
    return (
      <p className={PROSE}>
        <span className={STRONG}>{coverage(h).thin ? "Nothing slow in the readings we have." : "It barely moved."}</span> Across {total} readings, both ways, the slowest was{" "}
        {slowestPhrase(h, worstDir(h))}, {DIR_WORDS[worstDir(h)]}. {ordinaryPhrase(h, worstDir(h))}
      </p>
    );
  }
  // Skipped when the lead bullet is already about the day itself.
  const theDay = worstDay(h, worstDir(h)).date === h.day ? null : h.days.find((d) => d.date === h.day);
  // A few scattered readings can't show that a stretch of the day was easy.
  const easy = coverage(h).thin ? [] : DIRS.map((dir) => easyPhrase(h, dir)).filter((p) => p !== null);
  return (
    <ul className="mt-2 space-y-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
      {[...DIRS]
        .sort((a) => (a === worstDir(h) ? -1 : 1))
        .map((dir) => (
          <li key={dir}>
            <span className={STRONG}>Slowest {DIR_WORDS[dir]}:</span> {slowestPhrase(h, dir)}. {ordinaryPhrase(h, dir)}
          </li>
        ))}
      {theDay && (
        <li>
          <span className={STRONG}>On the day itself</span> ({fmtDay(h.day)}), the slowest was {theDay.back.slowest.min}{" "}
          minutes heading to the island and {theDay.out.slowest.min} leaving.
          {theDay.back.usualSlowest && theDay.out.usualSlowest && (
            <>
              {" "}
              Ordinary {weekday(h.day)}s topped out at {span(theDay.back.usualSlowest.from, theDay.back.usualSlowest.to)}{" "}
              heading in and {span(theDay.out.usualSlowest.from, theDay.out.usualSlowest.to)} leaving.
            </>
          )}
        </li>
      )}
      {easy.length > 0 && (
        <li>
          <span className={STRONG}>When it stayed easy.</span> On all {h.days.length} days, no reading reached {SLOW_MIN}{" "}
          minutes {easy.join(", or ")}.
        </li>
      )}
    </ul>
  );
}

// Text version of one holiday for the FAQ.
function faqAnswer(h: LoggedHoliday): string {
  const [first, second] = worstDir(h) === "back" ? (["back", "out"] as const) : (["out", "back"] as const);
  return `In ${yearOf(h)}, the slowest reading ${DIR_WORDS[first]} was ${slowestPhrase(h, first)}. ${ordinaryPhrase(h, first)} The slowest ${DIR_WORDS[second]} was ${slowestPhrase(h, second)}.${coverage(h).thin ? ` ${thinPhrase(h)}` : ""}`;
}

export default function HolidaysPage() {
  const now = new Date();
  const today = easternDate(now);
  const upcoming = upcomingHolidays(now);
  const next = upcoming[0];
  const last = lastLogged(next.key);
  const shift = last && weekdayShift(next, last);
  const july = lastLogged("july-4th");
  const labor = lastLogged("labor-day");
  const thanksgiving = lastLogged("thanksgiving");
  const winter = next.key === "christmas" || next.key === "new-year";
  const lastCold = LOGGED.find((h) => ["thanksgiving", "christmas", "new-year"].includes(h.key));

  // Slowest first: that is what people came to see.
  const sections = [...LOGGED].sort((a, b) => slowestMin(b) - slowestMin(a));

  const FAQ = [
    july && { q: "How bad is Surf City bridge traffic on July 4th?", a: faqAnswer(july) },
    labor && { q: "How bad is Labor Day traffic leaving Topsail Island?", a: faqAnswer(labor) },
    thanksgiving && { q: "Is there traffic on Topsail Island at Thanksgiving?", a: faqAnswer(thanksgiving) },
    ...upcoming
      .filter((h) => !lastLogged(h.key) && h.key !== "new-year")
      .map((h) => ({ q: `How bad is ${h.name} traffic on the Surf City bridge?`, a: noDataPhrase(h) })),
  ].filter((f) => !!f);

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
      <PageHeader
        title="Holiday traffic on the Surf City bridge"
        lede={`How slow it got on the holidays we have logged since ${began}, and when the next one is. Drive times are between Surf City and Hampstead, about five miles across the bridge.`}
      />

      <section className={`${CARD} animate-fade-up`}>
        <p className={LABEL}>{today >= next.start ? "Under way" : "Next holiday"}</p>
        <h2 className="mt-1 font-serif text-3xl tracking-tight">{next.name}</h2>
        <p className="mt-0.5 text-[15px] font-medium text-slate-700 dark:text-slate-200">{fmtDay(next.day, FULL_DATE)}</p>
        {last ? (
          <>
            <h3 className={`${LABEL} mt-4`}>What we logged in {yearOf(last)}</h3>
            <WhatWeSaw h={last} />
            <p className={PROSE}>{thinPhrase(last)}</p>
            <p className={PROSE}>{shift ? `${shift} ` : ""}One year is one year, not a forecast.</p>
          </>
        ) : (
          <>
            <p className={PROSE}>{noDataPhrase(next)}</p>
            {winter && lastCold && (
              <p className={PROSE}>
                The latest cold-weather holiday in our log is {title(lastCold)}, when the slowest reading was{" "}
                {slowestMin(lastCold)} minutes. That is not a {next.name} forecast.
              </p>
            )}
          </>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href="/"
            className="pressable inline-flex min-h-11 items-center rounded-full bg-sky-700 px-4 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-sky-800"
          >
            See live drive times
          </Link>
          <Link
            href="/best-time-to-leave"
            className="pressable inline-flex min-h-11 items-center rounded-full border border-sky-200 bg-white px-4 py-2 text-[13px] font-semibold text-sky-700 shadow-sm hover:border-sky-300 dark:border-sky-500/30 dark:bg-slate-900 dark:text-sky-400"
          >
            Best times on an ordinary week
          </Link>
        </div>
      </section>

      <section className="animate-fade-up pt-8" style={{ animationDelay: "60ms" }}>
        <h2 className={H2}>What we have logged</h2>
        <p className={PROSE}>
          Each dot is one reading, and the big dot is the slowest of the day: a single reading, not the typical
          crossing. The gray shape is an ordinary week: the same weekday around the same hour, up to{" "}
          {BASELINE_WEEKS} weeks before and after, blank where we had too little to go on. Dots far apart are not joined, because nothing was logged
          between them.
        </p>
        <div aria-hidden className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="relative inline-block h-0.5 w-5 bg-sky-600 dark:bg-sky-500">
              <span className="absolute -top-[3px] left-1.5 h-2 w-2 rounded-full bg-sky-600 dark:bg-sky-500" />
            </span>
            Holiday readings, minutes
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-5 rounded-sm bg-slate-300 dark:bg-slate-700" />
            Ordinary same weekday
          </span>
        </div>
      </section>

      {sections.map((h) => (
        <section key={h.start} id={`${h.key}-${yearOf(h)}`} className={`${CARD} mt-5 scroll-mt-4`}>
          <p className={LABEL}>{fmtRange(h.start, h.end)}, {yearOf(h)}</p>
          <h3 className={`${H2} mt-1`}>{title(h)}</h3>
          <WhatWeSaw h={h} />
          <p className={`mt-3 text-sm leading-relaxed ${coverage(h).thin ? "rounded-xl bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200" : "text-slate-500 dark:text-slate-400"}`}>
            {thinPhrase(h)}
          </p>
          {slowestMin(h) >= SLOW_MIN ? (
            <HolidayDays holiday={h} />
          ) : (
            // Nothing to spot in flat charts, so keep them folded away.
            <details className="group mt-3 border-t border-slate-200/70 dark:border-white/10">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-sky-700 dark:text-sky-400">
                <span aria-hidden className="mr-1.5 transition-transform group-open:rotate-90">›</span>
                Day-by-day charts
              </summary>
              <HolidayDays holiday={h} />
            </details>
          )}
          <HolidayTables holiday={h} />
        </section>
      ))}

      <section className="pt-8">
        <h2 className={H2}>Holiday dates for the next year</h2>
        <ul className="mt-3 divide-y divide-slate-200/70 border-y border-slate-200/70 dark:divide-white/10 dark:border-white/10">
          {upcoming.map((h) => {
            const past = lastLogged(h.key);
            return (
              <li key={h.key} className="grid gap-x-4 py-3 text-[15px] sm:grid-cols-[1fr_1fr]">
                <span>
                  <span className={STRONG}>{h.name}</span>
                  <span className="block text-sm text-slate-600 dark:text-slate-300">{fmtDay(h.day, FULL_DATE)}</span>
                </span>
                <span className="text-sm text-slate-600 sm:self-center dark:text-slate-300">
                  {past ? (
                    <a href={`#${past.key}-${yearOf(past)}`} className={`${LINK} inline-flex min-h-11 items-center`}>
                      {yearOf(past)}: slowest reading {slowestMin(past)} min
                    </a>
                  ) : (
                    "No readings yet"
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <p className={PROSE}>
          This is one season of data. A holiday that was mild once can be slow the next time. Check the{" "}
          <Link href="/cams" className={LINK}>
            traffic cams
          </Link>{" "}
          before you go.
        </p>
      </section>

      <section className="py-8">
        <h2 className={H2}>Questions people ask</h2>
        <dl className="mt-4 space-y-4">
          {FAQ.map((f) => (
            <div key={f.q}>
              <dt className={STRONG}>{f.q}</dt>
              <dd className="mt-0.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <TipJar source="holidays" />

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
