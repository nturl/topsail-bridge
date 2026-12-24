// Distills data/log.ndjson (the cron's live readings on the canonical
// Surf City <-> Hampstead route) into src/data/measured.json: median minutes
// per day-of-week x hour, both directions, plus sample metadata. The top level
// pools every reading; `seasons` holds the same grids for summer and for the
// rest of the year, which is what the site shows. Dependency-free.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { seasonOf } from "../src/lib/season.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lines = readFileSync(join(root, "data", "log.ndjson"), "utf8").split("\n");

// Normal route length each way. A reading more than a mile off is a detour
// (say, the bridge is closed and the route runs over another one), not a crossing.
const EXPECTED_MI = { out: 4.8, back: 5.1 };
let detours = 0;

const readings = [];
for (const line of lines) {
  const t = line.trim();
  if (!t) continue;
  let rec;
  try {
    rec = JSON.parse(t);
  } catch {
    continue;
  }
  const dir = rec.dir === "back" ? "back" : "out";
  if (typeof rec.dow !== "number" || typeof rec.hod !== "number" || typeof rec.min !== "number") continue;
  const at = new Date(rec.at);
  if (Number.isNaN(at.getTime())) continue;
  if (typeof rec.mi === "number" && Math.abs(rec.mi - EXPECTED_MI[dir]) > 1) {
    detours++;
    continue;
  }
  readings.push({ dir, dow: rec.dow, hod: rec.hod, min: rec.min, at: rec.at, season: seasonOf(at) });
}

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function summarize(rows) {
  const grids = { out: {}, back: {} };
  const cells = { out: {}, back: {} };
  let firstAt = null;
  let lastAt = null;
  for (const r of rows) {
    ((cells[r.dir][r.dow] ??= {})[r.hod] ??= []).push(r.min);
    if (!firstAt || r.at < firstAt) firstAt = r.at;
    if (!lastAt || r.at > lastAt) lastAt = r.at;
  }
  for (const dir of ["out", "back"]) {
    for (let dow = 0; dow < 7; dow++) {
      grids[dir][dow] = Object.fromEntries(
        Object.entries(cells[dir][dow] ?? {}).map(([hod, vals]) => [hod, { min: median(vals), n: vals.length }]),
      );
    }
  }
  return { samples: rows.length, firstAt, lastAt, ...grids };
}

const { samples: n, firstAt, lastAt, out, back } = summarize(readings);
const seasons = {};
for (const s of ["summer", "off"]) {
  const rows = readings.filter((r) => r.season === s);
  if (rows.length) seasons[s] = summarize(rows);
}

const data = {
  generatedAt: new Date().toISOString(),
  samples: n,
  firstAt,
  lastAt,
  route: "Surf City <-> Harris Teeter (Hampstead), across the Surf City bridge",
  out,
  back,
  seasons,
};

const outPath = join(root, "src", "data", "measured.json");
// Keep the previous generatedAt when nothing else changed, so a deduped poll
// does not produce a commit that differs only by timestamp.
if (existsSync(outPath)) {
  try {
    const prev = JSON.parse(readFileSync(outPath, "utf8"));
    if (JSON.stringify({ ...prev, generatedAt: data.generatedAt }) === JSON.stringify(data)) {
      data.generatedAt = prev.generatedAt;
    }
  } catch {
    /* unreadable previous file: write a fresh one */
  }
}
mkdirSync(join(root, "src", "data"), { recursive: true });
writeFileSync(outPath, JSON.stringify(data, null, 2));
console.log(`wrote src/data/measured.json (${n} readings, ${firstAt} .. ${lastAt}; ${detours} detour(s) left out)`);
