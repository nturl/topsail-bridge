"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { HistoryData, Place } from "@/lib/types";
import {
  CUSHIONS,
  DAY_COUNT,
  DEFAULT_BY,
  DEFAULT_CUSHION,
  type Estimate,
  type Plan,
  easternDay,
  easternInstant,
  easternWall,
  readQuery,
  solveArrival,
  timeSlots,
  writeQuery,
} from "@/lib/arrive";
import { type CalendarEvent, buildIcs, googleCalendarUrl } from "@/lib/calendar";
import { dayContext } from "@/lib/context";
import { coordParam } from "@/lib/geo";
import { DEFAULT_DEST, DEFAULT_ORIGIN } from "@/lib/places";
import { type SavedRoute, islandEnd, loadSavedRoute } from "@/lib/saved-route";
import { sharePage } from "@/lib/share";
import { track } from "@/lib/track";

type Dir = "out" | "back";
const flip = (d: Dir): Dir => (d === "out" ? "back" : "out");
// The direction that heads onto the island, given how the route was saved.
const intoOf = (r: SavedRoute | null): Dir => (r && islandEnd(r) === "dest" ? "out" : "back");

const SITE = "https://topsailtraffic.com";
const ALARM_MIN = 30;

const CARD =
  "rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(2,6,23,0.04),0_16px_40px_-24px_rgba(2,6,23,0.25)] dark:border-white/10 dark:bg-slate-900 dark:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]";
const LABEL = "text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500 dark:text-slate-400";
const PILL_BTN =
  "pressable inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-200 bg-white min-h-11 px-4 py-2 text-[13px] font-semibold text-sky-700 shadow-sm transition-colors hover:border-sky-300 dark:border-sky-500/30 dark:bg-slate-900 dark:text-sky-400 dark:hover:border-sky-500/50";
const PRIMARY_BTN =
  "pressable inline-flex shrink-0 items-center rounded-full bg-sky-700 min-h-11 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-sky-800";
const INLINE_LINK = "font-medium text-sky-700 underline underline-offset-2 dark:text-sky-400";

// The measured crossing. The mainland end is the Harris Teeter in Hampstead;
// "Hampstead" is how the rest of the site names it.
const CANONICAL: SavedRoute = { origin: DEFAULT_ORIGIN, dest: { ...DEFAULT_DEST, label: "Hampstead" } };

// --- Eastern formatting, whatever the visitor's own timezone ---

const eastern = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...o, timeZone: "America/New_York" });
const CLOCK = eastern({ hour: "numeric", minute: "2-digit" });
const LONG_DAY = eastern({ weekday: "long", month: "long", day: "numeric" });
const WEEKDAY = eastern({ weekday: "long" });
const SHORT_WEEKDAY = eastern({ weekday: "short" });
const DAY_NUM = eastern({ day: "numeric" });
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// By early afternoon "today by 4 PM" stops being a plan, so open on tomorrow.
const openingDay = (now: number) => easternDay(now, easternWall(now).h < 13 ? 0 : 1);

// Noon UTC is morning in Eastern on the same date, on either side of DST.
const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);

function hourName(h: number): string {
  return `${h % 12 === 0 ? 12 : h % 12} ${h % 24 < 12 ? "AM" : "PM"}`;
}

function slotName(t: number): string {
  const h = Math.floor(t / 60);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(t % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function duration(min: number): string {
  if (min < 60) return `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} hr ${min % 60} min` : `${min / 60} hr`;
}

function sourceLine(e: Estimate): { tag: string; text: string } {
  if (e.borrowedFrom) {
    const hours = e.borrowedFrom.map(hourName);
    return {
      tag: "Estimated",
      text: `Our hourly pattern does not cover leaving around ${hourName(e.hod)}, so this uses ${
        hours.length > 1 ? `the slower of the nearest hours it does (${hours.join(" and ")})` : `the nearest hour it does (${hours[0]})`
      }.`,
    };
  }
  const when = `${WEEKDAYS[e.dow]} from ${hourName(e.hod)} to ${hourName(e.hod + 1)}`;
  return e.source === "actual"
    ? {
        tag: "Measured",
        text: e.samples === 1 ? `One logged reading, ${when}.` : `The middle of ${e.samples} logged readings, ${when}.`,
      }
    : { tag: "Predicted", text: `From a traffic model's typical week, ${when}. Not a logged reading.` };
}

function savingLine(p: Extract<Plan, { kind: "leave" }>): string | null {
  if (p.better) {
    const { hours, leaveAt, saves } = p.better;
    return `Leave ${hours === 1 ? "an hour" : "two hours"} earlier, at ${CLOCK.format(leaveAt)}, and the drive is usually about ${saves} min shorter.`;
  }
  if (!p.earlier.length) return null;
  const span = p.earlier.length === 2 ? "an hour or two" : p.earlier[0].hours === 1 ? "an hour" : "two hours";
  const most = Math.max(...p.earlier.map((e) => e.saves));
  return most > 0
    ? `Leaving ${span} earlier would only save about ${most} min.`
    : `Leaving ${span} earlier would not make the drive any shorter.`;
}

export function ArrivePlannerSkeleton() {
  return (
    <div className={CARD}>
      <div className="flex h-80 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-500 motion-safe:animate-pulse dark:bg-slate-800 dark:text-slate-400">
        Loading the planner…
      </div>
      <noscript>
        <p className="mt-3 text-sm">The planner needs JavaScript.</p>
      </noscript>
    </div>
  );
}

export function ArrivePlanner() {
  const params = useSearchParams();
  // Null until mounted: the clock and the saved route only exist in the browser.
  const [now, setNow] = useState<number | null>(null);
  // Fixed on arrival, so the answer doesn't jump a day while someone reads it.
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedRoute | null>(null);
  const [lastDir, setLastDir] = useState<Dir | null>(null);
  const [useCrossing, setUseCrossing] = useState(false);
  const [history, setHistory] = useState<{ key: string; data: HistoryData | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [shareLabel, setShareLabel] = useState("Share this plan");

  useEffect(() => {
    setSaved(loadSavedRoute());
    setOpenDay(openingDay(Date.now()));
    try {
      const d = localStorage.getItem("bw.dir.v1");
      if (d === "out" || d === "back") setLastDir(d);
    } catch {
      /* ignore */
    }
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 30_000);
    // Phones freeze timers in the background; catch up on return.
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const mine = saved != null && !useCrossing;
  const route = mine ? saved : CANONICAL;
  const island = mine ? islandEnd(route) : "origin";
  const intoIsland = intoOf(route);

  // The URL holds the choices; anything missing or unusable falls back here.
  const query = useMemo(() => (now == null ? null : readQuery(params, now)), [params, now]);
  const dir: Dir = query?.to
    ? query.to === "island"
      ? intoIsland
      : flip(intoIsland)
    : (query?.dir ?? lastDir ?? intoIsland);
  const from = dir === "out" ? route.origin : route.dest;
  const to = dir === "out" ? route.dest : route.origin;

  const key = `o=${coordParam(from)}&d=${coordParam(to)}`;
  const mounted = now != null;
  useEffect(() => {
    if (!mounted) return;
    let stale = false;
    fetch(`/api/history?${key}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("history"))))
      .then((j: HistoryData) => {
        if (!Array.isArray(j?.cells)) throw new Error("history");
        if (!stale) setHistory({ key, data: j });
      })
      .catch(() => {
        if (!stale) setHistory({ key, data: null });
      });
    return () => {
      stale = true;
    };
  }, [mounted, key, attempt]);

  const today = now == null ? null : easternDay(now);
  const days = useMemo(() => {
    if (!today) return [];
    return Array.from({ length: DAY_COUNT }, (_, i) => {
      const day = easternDay(noon(today), i);
      return { day, ctx: dayContext(new Date(noon(day))) };
    });
  }, [today]);

  if (now == null || query == null || today == null) return <ArrivePlannerSkeleton />;

  const day = query.day ?? (days.some((d) => d.day === openDay) ? openDay! : openingDay(now));
  const slots = timeSlots(day);
  const wanted = query.by ?? DEFAULT_BY;
  const by = slots.includes(wanted) ? wanted : wanted + 60; // the hour DST skips
  const cushion = query.cushion ?? DEFAULT_CUSHION;
  const targetAt = easternInstant(day, by)!;
  const ctx = days.find((d) => d.day === day)?.ctx ?? null;

  const link = (next: Partial<{ dir: Dir; day: string; by: number; cushion: number }> = {}) => {
    const p = { dir, day, by, cushion, ...next };
    return `/plan?${writeQuery({ ...p, to: p.dir === intoIsland ? "island" : "mainland" })}`;
  };
  const choose = (next?: Parameters<typeof link>[0]) => window.history.replaceState(null, "", link(next));

  // The live page always shows the saved route, and names directions by its order.
  const liveDir = dir === intoIsland ? intoOf(saved) : flip(intoOf(saved));
  const liveHref = `/?dir=${liveDir}`;
  const loaded = history?.key === key ? history : null;
  const plan = loaded?.data ? solveArrival({ cells: loaded.data.cells, targetAt, cushion, now }) : null;

  const dirName = (d: Dir) =>
    island ? (d === intoIsland ? "To the island" : "Off the island") : d === "out" ? "Leaving" : "Returning";

  const switchRoute = (crossing: boolean) => {
    choose(); // pins the way over the bridge before the route's order changes
    setUseCrossing(crossing);
  };

  const share = async () => {
    track("plan_share", { dir });
    const when = `${slotName(by)} ${LONG_DAY.format(noon(day))}`;
    // A personal route stays on this device: no place names, and no time that
    // the other person's own route would contradict.
    const text =
      !mine && plan?.kind === "leave"
        ? `To be in ${to.label} by ${when}, leave ${from.label} by ${CLOCK.format(plan.leaveAt)} (usual traffic).`
        : `When to leave to be there by ${when}.`;
    const result = await sharePage({ text, url: `${SITE}${link()}` });
    if (result === "copied") {
      setShareLabel("Copied");
      setTimeout(() => setShareLabel("Share this plan"), 2000);
    }
  };

  return (
    <div className="space-y-5">
      <section className={CARD} aria-label="When to leave">
        <RouteName mine={mine} from={from} to={to} />
        <div aria-live="polite">
          {!loaded ? (
            <div className="flex h-32 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-500 motion-safe:animate-pulse dark:bg-slate-800 dark:text-slate-400">
              Working it out…
            </div>
          ) : !plan || plan.kind === "no-data" ? (
            <>
              <p className="text-lg font-semibold">
                {loaded.data ? "We don't have usual drive times for this trip yet." : "Couldn't load drive times right now."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={PRIMARY_BTN}
                  onClick={() => {
                    setHistory(null);
                    setAttempt((n) => n + 1);
                  }}
                >
                  Try again
                </button>
                {mine && (
                  <button type="button" className={PILL_BTN} onClick={() => switchRoute(true)}>
                    Use the bridge crossing instead
                  </button>
                )}
              </div>
            </>
          ) : plan.kind === "target-passed" ? (
            <p className="text-lg font-semibold">{slotName(by)} today has already passed. Pick a later time or another day.</p>
          ) : plan.kind === "too-late" ? (
            <TooLate plan={plan} targetAt={targetAt} by={by} cushion={cushion} liveHref={liveHref} />
          ) : (
            <Answer plan={plan} day={day} by={by} cushion={cushion} from={from} to={to} />
          )}
        </div>
        {query.bad && (
          <p role="status" className="mt-3 text-xs font-medium text-amber-800 dark:text-amber-300">
            Part of that link is out of date or could not be read. Check the choices below.
          </p>
        )}
      </section>

      <section className={CARD} aria-label="Your trip">
        <div role="group" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-full bg-slate-100 p-1 dark:bg-slate-800">
          {[intoIsland, flip(intoIsland)].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={dir === d}
              onClick={() => choose({ dir: d })}
              className={`pressable min-h-11 rounded-full px-3 text-sm font-medium transition-colors ${
                dir === d
                  ? "bg-sky-700 text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              }`}
            >
              {dirName(d)}
            </button>
          ))}
        </div>

        <h2 className={`${LABEL} mt-4 mb-2`}>Day</h2>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Pick a day">
          {days.map((d, i) => {
            const on = d.day === day;
            const at = noon(d.day);
            return (
              <button
                key={d.day}
                type="button"
                aria-pressed={on}
                aria-label={`${i === 0 ? "Today, " : ""}${LONG_DAY.format(at)}${d.ctx?.turnover ? ", busy changeover day" : ""}`}
                onClick={() => choose({ day: d.day })}
                className={`pressable relative flex min-h-12 flex-col items-center justify-center rounded-xl py-1.5 text-xs transition-colors ${
                  on
                    ? "bg-sky-700 text-white shadow-sm"
                    : i === 0
                      ? "bg-sky-50 text-sky-800 ring-1 ring-sky-300 ring-inset dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-700"
                      : "bg-slate-100 text-slate-600 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                <span className="font-medium">{i === 0 ? "Today" : SHORT_WEEKDAY.format(at)}</span>
                <span className={on ? "text-sky-100" : "text-slate-500 dark:text-slate-400"}>{DAY_NUM.format(at)}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="plan-by" className={`${LABEL} mb-2 block`}>
              Be there by (Eastern time)
            </label>
            <select
              id="plan-by"
              value={by}
              onChange={(e) => choose({ by: Number(e.target.value) })}
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base font-medium text-slate-900 dark:border-white/10 dark:bg-slate-800 dark:text-white"
            >
              {slots.map((t) => (
                <option key={t} value={t}>
                  {slotName(t)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <h2 className={`${LABEL} mb-2`} id="plan-cushion">
              Cushion
            </h2>
            <div role="group" aria-labelledby="plan-cushion" className="grid grid-cols-4 gap-1">
              {CUSHIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={cushion === c}
                  onClick={() => choose({ cushion: c })}
                  className={`pressable min-h-11 rounded-xl text-sm font-medium transition-colors ${
                    cushion === c
                      ? "bg-sky-700 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {c === 0 ? "None" : `${c} min`}
                </button>
              ))}
            </div>
          </div>
        </div>
        <RouteNote mine={mine} hasSaved={saved != null} dir={dir} onUseSaved={() => switchRoute(false)} />
      </section>

      {plan?.kind === "leave" && (
        <section className={CARD} aria-label="About this answer">
          <Details plan={plan} />
          <CalendarButtons
            plan={plan}
            now={now}
            day={day}
            by={by}
            cushion={cushion}
            dir={dir}
            url={`${SITE}${liveHref}`}
            from={from}
            to={to}
          >
            <button type="button" onClick={share} className={PILL_BTN}>
              {shareLabel}
            </button>
          </CalendarButtons>
          <p className="mt-4 border-t border-slate-200/70 pt-4 text-sm leading-relaxed text-slate-600 dark:border-white/10 dark:text-slate-300">
            This is the usual pattern, not a promise.{" "}
            <Link href={liveHref} className={INLINE_LINK}>
              Check the live number
            </Link>{" "}
            before you leave.
          </p>
          {ctx && (
            <p
              className={`mt-2 text-sm leading-relaxed ${
                ctx.turnover ? "font-medium text-amber-800 dark:text-amber-300" : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {ctx.note}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

// Which route the answer is for.
function RouteName({ mine, from, to }: { mine: boolean; from: Place; to: Place }) {
  return (
    <div className="mb-4">
      <h2 className={LABEL}>{mine ? "Your saved route" : "The bridge crossing only"}</h2>
      <p className="mt-1 text-lg font-semibold break-words">
        {from.label} <span aria-label="to">→</span> {to.label}
      </p>
    </div>
  );
}

// What that route leaves out, and how to change it.
function RouteNote({
  mine,
  hasSaved,
  dir,
  onUseSaved,
}: {
  mine: boolean;
  hasSaved: boolean;
  dir: Dir;
  onUseSaved: () => void;
}) {
  return (
    <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
      {mine ? (
        <>
          Covers the whole drive between these two places.{" "}
          <Link href="/" className={INLINE_LINK}>
            Change it on the home page
          </Link>
          .
        </>
      ) : (
        <>
          {dir === "back"
            ? "Coming from further away? This is when to be leaving Hampstead, not when to leave home."
            : "Going further? This only gets you to Hampstead, not the rest of the way."}{" "}
          {hasSaved ? (
            <button type="button" onClick={onUseSaved} className={INLINE_LINK}>
              Go back to your saved route
            </button>
          ) : (
            <>
              <Link href="/" className={INLINE_LINK}>
                Set your own route
              </Link>{" "}
              on the home page to plan the whole drive.
            </>
          )}
        </>
      )}
    </p>
  );
}

function Answer({
  plan,
  day,
  by,
  cushion,
  from,
  to,
}: {
  plan: Extract<Plan, { kind: "leave" }>;
  day: string;
  by: number;
  cushion: number;
  from: Place;
  to: Place;
}) {
  const leaveDay = easternDay(plan.leaveAt);
  return (
    <>
      <p className="text-[2.1rem] leading-none font-bold tracking-tight tabular-nums md:text-6xl">
        Leave by <span className="whitespace-nowrap">{CLOCK.format(plan.leaveAt)}</span>
      </p>
      <p className="mt-2 text-[15px] font-medium break-words text-slate-700 dark:text-slate-200">
        {LONG_DAY.format(plan.leaveAt)}
        {leaveDay !== day && " (the day before)"}, from {from.label}
      </p>
      <p className="mt-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
        About <span className="font-semibold text-slate-900 dark:text-white">{duration(plan.drive.minutes)} of driving</span>
        {cushion > 0 ? (
          <>
            {" "}
            plus your <span className="font-semibold text-slate-900 dark:text-white">{cushion} min cushion</span>
          </>
        ) : (
          " and no cushion"
        )}
        , to be in {to.label} by {slotName(by)}
        {leaveDay !== day && ` ${WEEKDAY.format(noon(day))}`}.
      </p>
    </>
  );
}

function Details({ plan }: { plan: Extract<Plan, { kind: "leave" }> }) {
  const source = sourceLine(plan.drive);
  const saving = savingLine(plan);
  return (
    <>
      {saving && (
        <p className={`mb-3 text-[15px] leading-relaxed ${plan.better ? "font-medium text-emerald-800 dark:text-emerald-300" : "text-slate-600 dark:text-slate-300"}`}>
          {saving}
        </p>
      )}
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        <span className="font-semibold text-slate-700 dark:text-slate-200">{source.tag}.</span> {source.text}
      </p>
    </>
  );
}

function TooLate({
  plan,
  targetAt,
  by,
  cushion,
  liveHref,
}: {
  plan: Extract<Plan, { kind: "too-late" }>;
  targetAt: number;
  by: number;
  cushion: number;
  liveHref: string;
}) {
  const late = plan.ifNow ? Math.ceil((plan.ifNow.arriveAt - targetAt) / 60_000) : null;
  // The leave-by time is rounded down to 5 minutes, so there can be a little slack.
  const keepsCushion = plan.ifNow != null && plan.ifNow.arriveAt + cushion * 60_000 <= targetAt;
  return (
    <>
      <p className="text-lg leading-snug font-semibold">
        The usual leave-by time, {CLOCK.format(plan.leaveAt)}, has already passed.
      </p>
      {plan.ifNow && late != null && (
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
          Leave now and you would usually get there around {CLOCK.format(plan.ifNow.arriveAt)},{" "}
          {late > 0 ? `${duration(late)} after ${slotName(by)}` : `still in time for ${slotName(by)}${keepsCushion ? "" : ", but without your full cushion"}`}.
        </p>
      )}
      <Link href={liveHref} className={`${PRIMARY_BTN} mt-4`}>
        See the live drive time
      </Link>
    </>
  );
}

function CalendarButtons({
  plan,
  now,
  day,
  by,
  cushion,
  dir,
  url,
  from,
  to,
  children,
}: {
  plan: Extract<Plan, { kind: "leave" }>;
  now: number;
  day: string;
  by: number;
  cushion: number;
  dir: Dir;
  url: string;
  from: Place;
  to: Place;
  children: React.ReactNode;
}) {
  // Too close for a half-hour warning: remind at the leave time instead.
  const alarm = plan.leaveAt - now > ALARM_MIN * 60_000 ? ALARM_MIN : 0;
  const event: CalendarEvent = {
    uid: `leave-${plan.leaveAt}-${dir}-by-${day}-${by}@topsailtraffic.com`,
    title: `Leave for ${to.label} (be there by ${slotName(by)})`,
    details: [
      `Check the live drive time before you leave: ${url}`,
      "",
      `Leave ${from.label} by ${CLOCK.format(plan.leaveAt)} Eastern. Usually about ${duration(plan.drive.minutes)} of driving${
        cushion > 0 ? `, plus a ${cushion} min cushion` : ""
      }.`,
      "This is the usual pattern for that day and hour, not a promise.",
    ].join("\n"),
    url,
    start: plan.leaveAt,
    end: plan.arriveAt,
    alarmMinutesBefore: alarm,
  };

  const download = () => {
    track("plan_calendar", { kind: "ics", dir });
    const href = URL.createObjectURL(new Blob([buildIcs(event, Date.now())], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = href;
    a.download = `topsail-leave-by-${easternDay(plan.leaveAt)}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Safari reads the blob after the click returns.
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  };

  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={download} className={PRIMARY_BTN}>
          Add to calendar
        </button>
        <a
          href={googleCalendarUrl(event)}
          target="_blank"
          rel="noreferrer"
          onClick={() => track("plan_calendar", { kind: "google", dir })}
          className={PILL_BTN}
        >
          Google Calendar
        </a>
        {children}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Add to calendar saves an event with a reminder {alarm ? `${alarm} minutes before` : "at the time to leave"}. Google
        Calendar uses your own default reminder.
      </p>
    </>
  );
}
