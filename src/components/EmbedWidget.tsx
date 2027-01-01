"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ConditionsData, Forecast } from "@/lib/types";
import { buildCall, type Call } from "@/lib/call";
import { EMBED_DIRS, EMBED_THEMES, WIDGET_SITE, parseEmbedOptions, type EmbedDir } from "@/lib/embed";
import { coordParam } from "@/lib/geo";
import { DEFAULT_DEST, DEFAULT_ORIGIN } from "@/lib/places";
import styles from "./EmbedWidget.module.css";

type Dir = "out" | "back";
type Reading = { forecast: Forecast | null; receivedAt: number; failed: boolean };

const LABEL: Record<Dir, string> = { out: "Off the island", back: "To the island" };

// The home page polls its shared route every 2 minutes. A widget sits on pages
// people opened for something else, so it asks less often, and only while seen.
const POLL_MS = 300_000;
// After a first failure, or on coming back into view. Later failures wait the full
// poll: errors aren't shared by the CDN, so each retry reaches the server.
const RETRY_MS = 120_000;
const TICK_MS = 30_000;
const TIMEOUT_MS = 15_000;

// Counted from when a reading arrived, on the visitor's own clock, so a device
// set wrong can't call live data old or old data live. The API's copy is at most
// about 7 minutes old by then. Past an hour the number says nothing about the road.
const STALE_MS = 15 * 60_000;
const EXPIRED_MS = 60 * 60_000;

// Applies the options before first paint; React applies the same values once
// it hydrates. Unknown values are left alone, so the defaults stand.
const BOOT = `(function(r){try{var q=new URLSearchParams(location.search),o=${JSON.stringify({
  dir: EMBED_DIRS,
  theme: EMBED_THEMES,
})};for(var k in o)if(o[k].indexOf(q.get(k))>=0)r.setAttribute("data-"+k,q.get(k))}catch(e){}})(document.currentScript.parentElement)`;

function dirsFor(dir: EmbedDir): Dir[] {
  return dir === "both" ? ["out", "back"] : [dir];
}

type Answer<T> = { data: T; receivedAt: number };

async function getJson<T>(url: string): Promise<Answer<T> | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) return null;
    // On our own site (the /widget preview) the service worker may answer with
    // a saved copy, stamped with when it was saved.
    const receivedAt = Number(r.headers.get("x-sw-cached-at")) || Date.now();
    return { data: (await r.json()) as T, receivedAt };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Same URLs as the home page's default route, so both share one CDN entry.
function getForecast(dir: Dir): Promise<Answer<Forecast> | null> {
  const [from, to] = dir === "out" ? [DEFAULT_ORIGIN, DEFAULT_DEST] : [DEFAULT_DEST, DEFAULT_ORIGIN];
  return getJson<Forecast>(`/api/forecast?o=${coordParam(from)}&d=${coordParam(to)}`);
}

const easternTime = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/New_York",
});

// The alert that outranks the drive time, if one is active. A tornado warning
// counts even when the API doesn't mark it as a storm.
const TORNADO = /tornado warning/i;
function officialAlert(c: ConditionsData | null) {
  return c?.alerts?.find((a) => TORNADO.test(a.event)) ?? c?.alerts?.find((a) => a.storm);
}

// The API can say its weather service calls failed. An empty list then means
// unknown, so keep the last known alerts rather than take a warning down.
type Conditions = ConditionsData & { hazardsDown?: boolean };
function mergeConditions(prev: Conditions | null, next: Conditions): Conditions {
  return next.hazardsDown && !next.alerts?.length && prev ? { ...next, alerts: prev.alerts } : next;
}

const noSubscribe = () => () => {};

type View =
  | { state: "loading" | "none" }
  | { state: "stale"; minutes: number; asOf: string }
  | { state: "live"; minutes: number; asOf: string; call: Call | null };

function viewOf(r: Reading, conditions: Conditions | null, conditionsSettled: boolean, now: number): View {
  const f = r.forecast;
  if (!f && !r.failed) return { state: "loading" };
  const at = f ? Date.parse(f.generatedAt) : NaN;
  const age = now - r.receivedAt;
  if (f?.now == null || !Number.isFinite(at) || age > EXPIRED_MS) return { state: "none" };
  const asOf = easternTime.format(at);
  if (age > STALE_MS) return { state: "stale", minutes: f.now, asOf };
  // Hold the verdict until the alerts answer, so a storm never flashes "Clear".
  return { state: "live", minutes: f.now, asOf, call: conditionsSettled ? buildCall(f, conditions) : null };
}

// Deliberately free of localStorage and cookies: browsers block or partition
// both inside a third-party frame.
export function EmbedWidget() {
  const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const { dir, theme } = parseEmbedOptions(search);
  const [readings, setReadings] = useState<Record<Dir, Reading>>({
    out: { forecast: null, receivedAt: 0, failed: false },
    back: { forecast: null, receivedAt: 0, failed: false },
  });
  const [conditions, setConditions] = useState<Conditions | null>(null);
  const [conditionsSettled, setConditionsSettled] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    // Read here, not from render: the first render doesn't know the options yet.
    const dirs = dirsFor(parseEmbedOptions(window.location.search).dir);
    let disposed = false;
    let busy = false;
    let onScreen = true;
    let failures = 0;
    let last = -Infinity;

    const load = async () => {
      if (busy) return;
      busy = true;
      last = Date.now();
      const jobs = dirs.map(async (d) => {
        const got = await getForecast(d);
        if (disposed) return true;
        setNow(Date.now());
        // A failed refresh keeps the last reading; its own age retires it.
        setReadings((prev) => ({
          ...prev,
          [d]: got ? { forecast: got.data, receivedAt: got.receivedAt, failed: false } : { ...prev[d], failed: true },
        }));
        return !!got;
      });
      const alerts = getJson<Conditions>("/api/conditions").then((c) => {
        if (disposed) return;
        if (c) setConditions((prev) => mergeConditions(prev, c.data));
        setConditionsSettled(true);
      });
      const ok = await Promise.all(jobs);
      await alerts;
      failures = ok.includes(false) ? failures + 1 : 0;
      busy = false;
    };
    const loadIfDue = (maxAge: number) => {
      if (document.visibilityState !== "visible" || !onScreen) return;
      if (Date.now() - last >= maxAge) load();
    };
    const onReturn = () => {
      setNow(Date.now());
      loadIfDue(RETRY_MS);
    };
    const onOnline = () => loadIfDue(0);

    loadIfDue(0);
    const id = setInterval(() => {
      setNow(Date.now());
      loadIfDue(failures === 1 ? RETRY_MS : POLL_MS);
    }, TICK_MS);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onOnline);
    // Inside a frame this measures against the host page's own viewport, so a
    // widget scrolled out of sight stops asking.
    const io =
      "IntersectionObserver" in window
        ? new IntersectionObserver((entries) => {
            const was = onScreen;
            onScreen = entries[entries.length - 1].isIntersecting;
            if (onScreen && !was) onReturn();
          })
        : null;
    io?.observe(document.documentElement);
    return () => {
      disposed = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onOnline);
      io?.disconnect();
    };
  }, []);

  const views = dirsFor(dir).map((d) => ({ dir: d, view: viewOf(readings[d], conditions, conditionsSettled, now) }));
  const liveCall = views.flatMap(({ view }) => (view.state === "live" && view.call ? [view.call] : []))[0];
  const storm = officialAlert(conditions);
  const message = storm
    ? `${storm.event} for the Topsail area. ${TORNADO.test(storm.event) ? "Take shelter now and wait to drive." : "Follow official orders before you drive."}`
    : views.length === 1
      ? liveCall?.headline
      : undefined;
  const alertsUnknown = conditionsSettled && (!conditions || conditions.hazardsDown);
  const link = `${WIDGET_SITE}/?${dir === "both" ? "" : `dir=${dir}&`}utm_source=widget`;

  return (
    <main className={styles.root} data-theme={theme} data-dir={dir} data-storm={!!storm} suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: BOOT }} />
      <h1 className={styles.title}>Surf City bridge</h1>
      <div className={styles.body}>
        <div className={styles.rows}>
          {views.map(({ dir: d, view }) => (
            <Row key={d} dir={d} view={view} />
          ))}
        </div>
        {message && <p className={storm ? styles.storm : styles.message}>{message}</p>}
      </div>
      <noscript>
        <p className={styles.message}>Live times need JavaScript. You can still open the full site below.</p>
      </noscript>
      <p className={styles.note}>
        {alertsUnknown ? "Weather alerts can't be checked right now." : "Drive time between Surf City and Hampstead."}
      </p>
      <a className={styles.link} href={link} target="_blank" rel="noopener">
        <span>
          Cams and best times at <b>topsailtraffic.com</b>
        </span>
      </a>
    </main>
  );
}

function Row({ dir, view }: { dir: Dir; view: View }) {
  const hasTime = view.state === "live" || view.state === "stale";
  const pill =
    view.state === "live"
      ? (view.call?.verdict ?? "Checking…")
      : view.state === "stale"
        ? "Out of date"
        : view.state === "none"
          ? "No live time"
          : "Checking…";
  const detail =
    view.state === "live"
      ? `As of ${view.asOf} ET`
      : view.state === "stale"
        ? `Last reading ${view.asOf} ET`
        : view.state === "none"
          ? "We'll keep trying"
          : "Getting the live time";
  return (
    <section className={styles.row} data-row={dir} data-state={view.state}>
      <h2 className={styles.label}>{LABEL[dir]}</h2>
      <p className={styles.time}>
        <span className={styles.minutes}>{hasTime ? view.minutes : "–"}</span>
        {hasTime && <span className={styles.unit}> min</span>}
      </p>
      <p className={styles.pill} data-tone={(view.state === "live" && view.call?.tone) || "slate"}>
        {pill}
      </p>
      <p className={styles.detail}>{detail}</p>
    </section>
  );
}
