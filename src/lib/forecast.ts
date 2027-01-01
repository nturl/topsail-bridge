import type { Forecast, ForecastPoint, LngLat } from "./types";
import { anchorToLive } from "./anchor";
import { quantizePoint } from "./geo";

const TZ = "America/New_York";
const TOKEN = process.env.MAPBOX_TOKEN ?? "";

function nyParts(date: Date): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") p[part.type] = part.value;
  }
  return p;
}

// "YYYY-MM-DDThh:mm" in Eastern time, the format Mapbox depart_at expects
// (no timezone suffix => Mapbox assumes local to the route's start point).
export function nyDepartAt(date: Date): string {
  const p = nyParts(date);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function nyClock(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

// A guaranteed off-peak time (tomorrow 5am, local) to anchor a free-flow baseline.
function freeFlowDepartAt(): string {
  // Calendar step on the NY date at noon UTC; adding 24h can land in the past on fall-back day.
  const p = nyParts(new Date());
  const t = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + 1, 12));
  return `${t.toISOString().slice(0, 10)}T05:00`;
}

// One traffic-aware route lookup. departAt omitted => live conditions, uncached
// by default: Next's data cache hands out an expired entry once more before
// refreshing it, and keeps it when the refresh fails, so a reading from last
// night would go out stamped as live. The CDN absorbs repeat visits. Predicted (depart_at) lookups pass a longer
// revalidate so the Next data cache dedupes them: the same (route, depart_at)
// pair is fetched from Mapbox once and shared by every poll and every user.
// Never throws: a failed point is null, and buildForecast copes with gaps.
export async function routeDuration(
  o: LngLat,
  d: LngLat,
  departAt?: string,
  revalidate?: number,
  liveRevalidate = 0,
): Promise<{ minutes: number; distanceMi: number } | null> {
  if (!TOKEN) return null;
  const coords = `${o.lng},${o.lat};${d.lng},${d.lat}`;
  let url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coords}?overview=false&access_token=${TOKEN}`;
  if (departAt) url += `&depart_at=${encodeURIComponent(departAt)}`;
  try {
    const r = await fetch(url, {
      next: { revalidate: departAt && revalidate ? revalidate : liveRevalidate },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const route = j?.routes?.[0];
    if (!route) return null;
    return { minutes: route.duration / 60, distanceMi: route.distance / 1609.34 };
  } catch {
    return null;
  }
}

// Predictions barely move within half an hour; the live point carries the
// freshness. Free-flow ("tomorrow 5am") is the same answer all day.
const PREDICTED_TTL = 1800;
const FREE_FLOW_TTL = 86_400;

// Live "now" plus a predicted curve across the next few hours. The predicted
// points sit on absolute quarter-hour marks (not offsets from request time) so
// their depart_at strings — and therefore their cache keys — are stable
// across the client's 2-minute polls.
export async function buildForecast(
  from: LngLat,
  to: LngLat,
  horizonMin = 180,
  stepMin = 15,
  liveRevalidate = 0,
): Promise<Forecast> {
  // Same rounding for every caller, so they all share the cached predictions.
  const o = quantizePoint(from);
  const d = quantizePoint(to);
  const start = new Date();
  const stepMs = stepMin * 60_000;
  const firstMark = Math.ceil(start.getTime() / stepMs) * stepMs;
  const marks: Date[] = [];
  for (let i = 0; i < horizonMin / stepMin; i++) marks.push(new Date(firstMark + i * stepMs));

  // Kick off the free-flow probe and the live reading in parallel with the
  // predicted points.
  const freeFlowPromise = routeDuration(o, d, freeFlowDepartAt(), FREE_FLOW_TTL);
  const livePromise = routeDuration(o, d, undefined, undefined, liveRevalidate);

  const predicted = await Promise.all(
    marks.map(async (when) => {
      const res = await routeDuration(o, d, nyDepartAt(when), PREDICTED_TTL);
      return {
        offsetMin: Math.round((when.getTime() - start.getTime()) / 60_000),
        at: when.toISOString(),
        clock: nyClock(when),
        minutes: res?.minutes ?? null,
        distanceMi: res?.distanceMi ?? null,
      };
    }),
  );

  const [live, freeFlowRes] = await Promise.all([livePromise, freeFlowPromise]);
  const anchored = anchorToLive(live?.minutes ?? null, predicted, freeFlowRes?.minutes ?? null);
  const raw = [
    {
      offsetMin: 0,
      at: start.toISOString(),
      clock: nyClock(start),
      minutes: live ? Math.round(live.minutes) : null,
      distanceMi: live?.distanceMi ?? null,
    },
    ...predicted.map((p, i) => ({ ...p, minutes: anchored[i] == null ? null : Math.round(anchored[i]) })),
  ];

  const points: ForecastPoint[] = raw.map((p) => ({
    offsetMin: p.offsetMin,
    at: p.at,
    clock: p.clock,
    minutes: p.minutes,
  }));

  const valid = points.filter(
    (p): p is ForecastPoint & { minutes: number } => p.minutes != null,
  );
  const best = valid.length
    ? valid.reduce((a, b) => (b.minutes < a.minutes ? b : a))
    : null;
  const worst = valid.length
    ? valid.reduce((a, b) => (b.minutes > a.minutes ? b : a))
    : null;

  const freeFlow = freeFlowRes ? Math.round(freeFlowRes.minutes) : null;

  return {
    generatedAt: start.toISOString(),
    origin: o,
    dest: d,
    distanceMi: raw[0]?.distanceMi ?? null,
    now: points[0]?.minutes ?? null,
    freeFlow,
    points,
    best,
    worst,
  };
}
