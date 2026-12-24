import { NextResponse } from "next/server";
import { parseDriveNC, parseWzdx, windowLabel } from "@/lib/incidents";
import type { Beach, Incident, StormWatch, Sun, TideEvent, WeatherAlert } from "@/lib/types";

// Everything here is live, so the upstream fetches skip Next's data cache: it
// serves an expired entry once more before refreshing it, and keeps it when the
// refresh fails, which turned an outage or a quiet night into old conditions
// shown as current. The CDN header on the response absorbs the traffic instead.
//
// Richer incidents come from the keyed DriveNC event feed; if no key (or it
// fails) we fall back to the keyless WZDx work-zone feed.
const DRIVENC_KEY = process.env.DRIVENC_KEY;
const EVENTS_URL = DRIVENC_KEY ? `https://www.drivenc.gov/api/v2/get/event?key=${DRIVENC_KEY}` : null;
const WZDX = "https://www.drivenc.gov/api/wzdx";

type Weather = { tempF: number; precipIn: number; code: number; windMph: number; gustMph: number } | null;

async function driveNCIncidents(): Promise<Incident[] | null> {
  if (!EVENTS_URL) return null;
  try {
    const r = await fetch(EVENTS_URL, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const arr = await r.json();
    return Array.isArray(arr) ? parseDriveNC(arr, Date.now() / 1000) : null;
  } catch {
    return null;
  }
}

// Null (not []) on failure, so a dead feed can't pass for a clear road.
async function wzdxIncidents(): Promise<Incident[] | null> {
  try {
    const r = await fetch(WZDX, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { features?: unknown };
    return Array.isArray(j?.features) ? parseWzdx(j.features, Date.now()) : null;
  } catch {
    return null;
  }
}

// "h:mm" 24h -> compact chip clock ("3:01p").
function chipClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m).padStart(2, "0")}${h < 12 ? "a" : "p"}`;
}

// Now as "YYYY-MM-DD HH:mm" in Eastern, lexicographically comparable with the
// local timestamps NOAA returns.
function nyStamp(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .replace(", ", " ");
}

// NOAA Ocean City Beach fishing pier (8657419), ~3 mi from the bridge: the
// next high and low tide. Predictions are static, so a long revalidate is fine.
const TIDE_STATION = "8657419";

async function getTides(): Promise<TideEvent[] | null> {
  try {
    const today = nyStamp().slice(0, 10).replaceAll("-", "");
    const url = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&interval=hilo&datum=MLLW&station=${TIDE_STATION}&time_zone=lst_ldt&units=english&begin_date=${today}&range=48&format=json`;
    const r = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const rows = ((await r.json()) as { predictions?: Array<{ t: string; type: string }> }).predictions ?? [];
    const now = nyStamp();
    const events: TideEvent[] = [];
    const seen = new Set<string>();
    for (const p of rows) {
      if (p.t <= now) continue;
      const type = p.type === "H" ? "high" : "low";
      if (seen.has(type)) continue;
      seen.add(type);
      events.push({ type, clock: chipClock(p.t.slice(11)) });
      if (events.length === 2) break;
    }
    return events.length ? events : null;
  } catch {
    return null;
  }
}

async function getWeatherSun(): Promise<{ weather: Weather; sun: Sun | null }> {
  try {
    const url =
      "https://api.open-meteo.com/v1/forecast?latitude=34.43&longitude=-77.55&current=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&daily=sunrise,sunset&forecast_days=2&timezone=America%2FNew_York&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch";
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { weather: null, sun: null };
    const j = (await r.json()) as {
      current?: Record<string, number>;
      daily?: { sunrise?: string[]; sunset?: string[] };
    };
    const c = j.current;
    // Number(null) is 0: a gap in the feed must not read as a freezing day.
    const weather: Weather = c && [c.temperature_2m, c.weather_code, c.wind_speed_10m].every(Number.isFinite)
      ? {
          tempF: Math.round(c.temperature_2m),
          precipIn: c.precipitation ?? 0,
          code: c.weather_code,
          windMph: Math.round(c.wind_speed_10m),
          gustMph: Math.round(c.wind_gusts_10m ?? 0),
        }
      : null;
    const sunrise = j.daily?.sunrise?.[0];
    const sunset = j.daily?.sunset?.[0];
    const nextSunrise = j.daily?.sunrise?.[1];
    const sun: Sun | null =
      sunrise && sunset
        ? {
            sunriseClock: chipClock(sunrise.slice(11)),
            sunsetClock: chipClock(sunset.slice(11)),
            sunsetHm: sunset.slice(11),
            ...(nextSunrise ? { nextSunriseClock: chipClock(nextSunrise.slice(11)) } : {}),
          }
        : null;
    return { weather, sun };
  } catch {
    return { weather: null, sun: null };
  }
}

// --- NWS / NHC ---------------------------------------------------------------
// api.weather.gov asks every client to identify itself.
const NWS_HEADERS = { "User-Agent": "topsailtraffic.com", Accept: "application/geo+json" };

// Coastal Pender (Surf City, Topsail Beach) and Coastal Onslow (North Topsail).
const NWS_ZONES = "NCZ106,NCZ199";
const STORM_EVENT = /hurricane|tropical storm|storm surge|extreme wind|evacuation/i;

type AlertProps = Record<string, string | null> & { affectedZones?: string[] };
async function fetchAlerts(query: string): Promise<{ properties: AlertProps }[]> {
  const r = await fetch(`https://api.weather.gov/alerts/active?${query}`, {
    headers: NWS_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  const j = r.ok ? ((await r.json()) as { features?: { properties: AlertProps }[] }) : null;
  if (!Array.isArray(j?.features)) throw new Error("alerts");
  return j.features;
}

function startsLater(p: AlertProps, now: number): boolean {
  return Date.parse(p.onset ?? p.effective ?? "") / 1000 > now;
}

async function getAlerts(): Promise<WeatherAlert[] | null> {
  try {
    // Watches and advisories go out by forecast zone; tornado, severe
    // thunderstorm and flash flood warnings go out by county and polygon, which
    // only the point query at the bridge catches without all of inland Pender.
    const features = (await Promise.all([fetchAlerts(`zone=${NWS_ZONES}`), fetchAlerts("point=34.4273,-77.5456")])).flat();
    const now = Date.now() / 1000;
    const byEvent = new Map<string, WeatherAlert>();
    // When both offices issue the same alert, keep Surf City's own zone.
    const surfCityFirst = [...features].sort(
      (a, b) =>
        // Of two alerts with one name, keep the one already in effect.
        Number(startsLater(a.properties, now)) - Number(startsLater(b.properties, now)) ||
        Number(!!b.properties.affectedZones?.some((z) => z.endsWith("NCZ106"))) -
        Number(!!a.properties.affectedZones?.some((z) => z.endsWith("NCZ106"))),
    );
    for (const f of surfCityFirst) {
      const p = f.properties;
      const event = p.event ?? "";
      // Both zones usually carry the same alert from two NWS offices.
      if (!event || byEvent.has(event) || p.status !== "Actual") continue;
      const start = Date.parse(p.onset ?? p.effective ?? "") / 1000;
      // `expires` is when this message lapses, not when the hazard ends, so it
      // can retire an alert but never be shown as "until".
      const end = Date.parse(p.ends ?? "") / 1000;
      if (Date.parse(p.ends ?? p.expires ?? "") / 1000 < now) continue;
      const window =
        Number.isFinite(start) && start > now
          ? windowLabel(start, Number.isFinite(end) ? end : undefined)
          : Number.isFinite(end)
            ? `until ${windowLabel(end)}`
            : "in effect";
      byEvent.set(event, {
        id: String(p.id ?? event),
        event,
        severity: p.severity ?? "Unknown",
        window,
        storm: STORM_EVENT.test(event),
        warning: /warning|emergency/i.test(event),
      });
    }
    // Tornado warnings, then storm-level, then warnings, then watches and advisories.
    const tornado = (a: WeatherAlert) => /tornado warning/i.test(a.event);
    return [...byEvent.values()].sort(
      (a, b) => Number(tornado(b)) - Number(tornado(a)) || Number(b.storm) - Number(a.storm) || Number(b.warning) - Number(a.warning),
    );
  } catch {
    return null;
  }
}

type RipRisk = Beach["rip"];
function ripOf(s: string | undefined): RipRisk | null {
  const m = s?.match(/\b(Low|Moderate|High)\b/i);
  if (!m) return null;
  return (m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) as RipRisk;
}

function periodName(raw: string): string {
  const name = raw.trim().toLowerCase();
  if (name === "rest of today" || name === "today") return "Today";
  return name.replace(/\b\w/g, (c) => c.toUpperCase());
}

// NWS Wilmington's Surf Zone Forecast is plain text. The Coastal Pender block
// runs from "NCZ106-" to "$$"; each period starts on a ".NAME..." line.
async function getBeach(): Promise<Beach | null> {
  try {
    const r = await fetch("https://api.weather.gov/products/types/SRF/locations/ILM/latest", {
      headers: NWS_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { issuanceTime?: string; productText?: string };
    // Only today's issue: the periods are relative to the day it was written,
    // and the forecast stops being issued after beach season.
    const issued = j.issuanceTime ? new Date(j.issuanceTime) : null;
    const dayKey = (d: Date) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", dateStyle: "short" }).format(d);
    if (!issued || dayKey(issued) !== dayKey(new Date())) return null;

    const text = j.productText ?? "";
    const start = text.indexOf("NCZ106-");
    if (start < 0) return null;
    const end = text.indexOf("$$", start);
    const block = text.slice(start, end < 0 ? undefined : end);
    const periods = block
      .split(/^\./m)
      .slice(1)
      .map((chunk) => {
        const i = chunk.indexOf("...");
        return { name: chunk.slice(0, i), body: chunk.slice(i + 3) };
      })
      .filter((p) => p.name && p.name.trim() !== "EXTENDED");
    const [first, second] = periods;
    if (!first) return null;
    const rip = ripOf(first.body.match(/Rip Current Risk\*?\.*\s*(\w+)/i)?.[1]);
    if (!rip) return null;
    const line = (label: string) =>
      first.body.match(new RegExp(`${label}\\.*\\s*([^\\n]+?)\\.\\s*$`, "im"))?.[1]?.trim() ?? null;
    const nextRip = second
      ? ripOf(second.body.match(/Rip Current Risk\*?\.*\s*(\w+)/i)?.[1] ?? second.body.match(/(\w+) rip current risk/i)?.[1])
      : null;
    return {
      rip,
      surf: line("Surf Height"),
      water: line("Water Temperature")?.replace(/^in the\s+/i, "") ?? null,
      next: second && nextRip ? { label: periodName(second.name), rip: nextRip } : null,
    };
  } catch {
    return null;
  }
}

const NHC_KIND: Record<string, string> = {
  HU: "Hurricane",
  TS: "Tropical Storm",
  TD: "Tropical Depression",
  STS: "Subtropical Storm",
  SD: "Subtropical Depression",
  PTC: "Potential Tropical Cyclone",
};

function milesFromBridge(lat: number, lng: number): number {
  const R = 3958.8;
  const rad = Math.PI / 180;
  const [lat1, lng1] = [34.43 * rad, -77.55 * rad];
  const dLat = lat * rad - lat1;
  const dLng = lng * rad - lng1;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Atlantic storms within ~600 miles: early enough to matter, far enough out
// that a Gulf storm heading for Texas doesn't put a banner on the island.
async function getStorms(): Promise<StormWatch[] | null> {
  try {
    const r = await fetch("https://www.nhc.noaa.gov/CurrentStorms.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as {
      activeStorms?: {
        id: string;
        name: string;
        classification: string;
        latitudeNumeric: number;
        longitudeNumeric: number;
        publicAdvisory?: { url?: string };
      }[];
    };
    return (j.activeStorms ?? [])
      .filter((s) => s.id.startsWith("al"))
      .map((s) => ({
        name: s.name,
        kind: NHC_KIND[s.classification] ?? "Storm",
        miles: Math.round(milesFromBridge(s.latitudeNumeric, s.longitudeNumeric)),
        url: s.publicAdvisory?.url ?? "https://www.nhc.noaa.gov/",
      }))
      .filter((s) => s.miles <= 600)
      .sort((a, b) => a.miles - b.miles);
  } catch {
    return null;
  }
}

export async function GET() {
  // Without a key the work-zone feed is the only source, so don't queue it.
  const [dnc, wz, ws, tides, alerts, beach, storms] = await Promise.all([
    driveNCIncidents(),
    EVENTS_URL ? null : wzdxIncidents(),
    getWeatherSun(),
    getTides(),
    getAlerts(),
    getBeach(),
    getStorms(),
  ]);
  const all = dnc ?? (EVENTS_URL ? await wzdxIncidents() : wz);
  const incidents = (all ?? []).slice(0, 8);
  const omitted = Math.max(0, (all?.length ?? 0) - incidents.length);
  // Both incident feeds down: tell the UI, and don't hold the gap for long.
  const incidentsDown = all == null;
  // A failed NWS/NHC call must not be cached as "no warnings" for minutes.
  const hazardsDown = alerts == null || storms == null;
  return NextResponse.json(
    {
      incidents,
      omitted,
      weather: ws.weather,
      sun: ws.sun,
      tides,
      alerts: alerts ?? [],
      beach,
      storms: storms ?? [],
      incidentsDown,
      workZonesOnly: dnc == null,
      hazardsDown,
      source: dnc ? "drivenc" : "wzdx",
    },
    {
      headers: {
        // A closure alert shouldn't sit behind a 15-minute-old cache entry.
        "Cache-Control": incidentsDown || hazardsDown
          ? "public, s-maxage=60"
          : "public, s-maxage=180, stale-while-revalidate=120",
      },
    },
  );
}
