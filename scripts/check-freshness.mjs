// Dead-man check for the poller (data-freshness.yml): exits 1, so GitHub emails
// the owner, when either direction's newest reading is too old or too few
// landed in the last 24 hours. The count catches the Vercel dispatch dying:
// GitHub's own throttled schedule still lands a few runs a day, which keeps the
// newest reading fresh. Limits come from src/lib/season.mjs. Dependency-free.
import { readFileSync } from "node:fs";
import { cadenceFor } from "../src/lib/season.mjs";

const DAY = 86_400_000;
const now = Date.now();
const today = cadenceFor(new Date(now));
// On the day the cadence changes, the last 24 hours belong to the old one too.
const minPolls = Math.min(today.minPollsPerDay, cadenceFor(new Date(now - DAY)).minPollsPerDay);

const seen = { out: [], back: [] };
for (const line of readFileSync(new URL("../data/log.ndjson", import.meta.url), "utf8").trimEnd().split("\n").slice(-400)) {
  try {
    const r = JSON.parse(line);
    if (r.min > 0) seen[r.dir]?.push(Date.parse(r.at));
  } catch {
    /* a bad line is not a reading */
  }
}

let failed = false;
for (const [dir, label] of [["out", "leaving"], ["back", "arriving"]]) {
  const age = (now - Math.max(0, ...seen[dir])) / 3_600_000;
  const polls = seen[dir].filter((t) => now - t < DAY).length;
  console.log(`${label}: newest reading ${age.toFixed(1)} h old, ${polls} in the last 24 h (at least ${minPolls} expected)`);
  if (age > today.maxAgeHours) {
    console.log(`::error::No ${label} reading for ${Math.floor(age)} hours. Polling has stalled.`);
    failed = true;
  }
  if (polls < minPolls) {
    console.log(`::error::Only ${polls} ${label} readings in 24 hours. The Vercel cron dispatch (/api/cron/poll, GITHUB_DISPATCH_TOKEN) has probably stopped.`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
