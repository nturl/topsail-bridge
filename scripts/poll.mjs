// Cron logger: records one live traffic-aware reading in each direction
// (leaving the island and coming back) and appends them to data/log.ndjson.
// Dependency-free (Node 20+ global fetch) so the GitHub Action needs no install.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cadenceFor } from "../src/lib/season.mjs";

const TOKEN = process.env.MAPBOX_TOKEN;
if (!TOKEN) {
  console.error("Missing MAPBOX_TOKEN");
  process.exit(1);
}

// Canonical route. Keep in sync with src/lib/places.ts (DEFAULT_ORIGIN/DEST).
const O = { lng: -77.545585, lat: 34.427278 }; // Surf City (canonical default)
const D = { lng: -77.605212, lat: 34.450868 }; // Harris Teeter, Hampstead
const TZ = "America/New_York";

async function measure(coords) {
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coords}?overview=false&access_token=${TOKEN}`;
  // One slow or refused request shouldn't cost the reading: three tries, and a
  // failure in one direction never discards the other. Log the reason without
  // the URL, which carries the token.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (r.ok) {
        const route = (await r.json())?.routes?.[0];
        if (route?.duration > 0 && route?.distance > 0)
          return { min: Math.round(route.duration / 60), mi: Math.round((route.distance / 1609.34) * 10) / 10 };
        console.error(`attempt ${attempt}: no usable route in the response`);
      } else {
        console.error(`attempt ${attempt}: Mapbox answered ${r.status}`);
        if (r.status === 401 || r.status === 403) return null; // a bad token won't fix itself
      }
    } catch (e) {
      console.error(`attempt ${attempt}: ${e?.name ?? "request failed"}`);
    }
    if (attempt < 3) await new Promise((done) => setTimeout(done, attempt * 3000));
  }
  return null;
}

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
mkdirSync(dataDir, { recursive: true });
const logPath = join(dataDir, "log.ndjson");

// Runs come from the Vercel cron dispatch plus a GitHub schedule backup; when
// several land close together, keep one reading per interval so the medians
// aren't weighted toward whenever runs bunch up. The gap comes from season.mjs.
const now = new Date();
const MIN_GAP_MS = cadenceFor(now).gapMin * 60_000;
if (existsSync(logPath)) {
  const last = readFileSync(logPath, "utf8").trimEnd().split("\n").pop();
  try {
    const at = Date.parse(JSON.parse(last).at);
    if (now.getTime() - at < MIN_GAP_MS) {
      console.log(`last reading ${Math.round((now.getTime() - at) / 60_000)} min ago; skipping`);
      process.exit(0);
    }
  } catch {
    /* unreadable last line: poll anyway */
  }
}

const [out, back] = await Promise.all([
  measure(`${O.lng},${O.lat};${D.lng},${D.lat}`),
  measure(`${D.lng},${D.lat};${O.lng},${O.lat}`),
]);
if (!out && !back) {
  console.error("No routes returned");
  process.exit(1);
}

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
}).formatToParts(now);
const weekday = parts.find((p) => p.type === "weekday").value;
const hod = Number(parts.find((p) => p.type === "hour").value);
const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[weekday];

for (const [dir, m] of [["out", out], ["back", back]]) {
  if (!m) continue;
  const rec = { at: now.toISOString(), dir, dow, hod, min: m.min, mi: m.mi };
  appendFileSync(logPath, JSON.stringify(rec) + "\n");
  console.log("logged", JSON.stringify(rec));
}
// Keep the good half, but let the workflow fail after it commits, so a
// direction that has stopped answering gets noticed.
if ((!out || !back) && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "partial=true\n");
