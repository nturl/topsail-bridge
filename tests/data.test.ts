import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorToLive } from "@/lib/anchor";
import { buildCall } from "@/lib/call";
import { isActiveNow, parseDriveNC, parseWzdx } from "@/lib/incidents";
import { busySpan, parseMeasured, slowestHour, type Grid } from "@/lib/measured";
import { cadenceFor, seasonOf } from "@/lib/season.mjs";
import type { ConditionsData, Forecast } from "@/lib/types";

const at = (s: string) => new Date(s);

test("summer runs from the Friday before Memorial Day through Labor Day, Eastern", () => {
  assert.equal(seasonOf(at("2026-05-21T23:00:00-04:00")), "off");
  assert.equal(seasonOf(at("2026-05-22T00:00:00-04:00")), "summer");
  assert.equal(seasonOf(at("2026-09-07T23:59:00-04:00")), "summer");
  assert.equal(seasonOf(at("2026-09-08T00:01:00-04:00")), "off");
  // 2027: Memorial Day is May 31, Labor Day September 6.
  assert.equal(seasonOf(at("2027-05-28T12:00:00-04:00")), "summer");
  assert.equal(seasonOf(at("2027-05-27T12:00:00-04:00")), "off");
  assert.equal(seasonOf(at("2027-09-07T12:00:00-04:00")), "off");
});

test("polling speeds up on March 1 and slows down on December 1 by itself", () => {
  assert.ok(cadenceFor(at("2027-02-28T23:00:00-05:00")).gapMin > cadenceFor(at("2027-03-01T00:30:00-05:00")).gapMin);
  assert.ok(cadenceFor(at("2027-12-01T00:30:00-05:00")).gapMin > cadenceFor(at("2027-11-30T23:00:00-05:00")).gapMin);
});

test("the winter gap reaches every hour of the week on a 30-minute cron", () => {
  const { gapMin } = cadenceFor(at("2027-01-01T12:00:00Z"));
  const seen = new Set<number>();
  let last = -Infinity;
  for (let t = 0; t < 12 * 7 * 24 * 60; t += 30) {
    if (t - last < gapMin) continue;
    last = t;
    seen.add(Math.floor(t / 60) % 168);
  }
  assert.equal(seen.size, 168);
});

// ---- forecast ----
const marks = (minutes: (number | null)[]) => minutes.map((m, i) => ({ offsetMin: 10 + i * 15, minutes: m }));

test("a live jam carries into the predictions and fades", () => {
  const got = anchorToLive(20, marks(Array(12).fill(12)), 10) as number[];
  assert.ok(got[0] > 18 && got[0] < 20, `soon: ${got[0]}`);
  assert.ok(got[11] > 12 && got[11] < 14, `three hours out: ${got[11]}`);
  for (let i = 1; i < got.length; i++) assert.ok(got[i] < got[i - 1]);
});

test("predictions stand when live agrees, or when there is nothing to compare", () => {
  const p = marks([12, 13, 14]);
  assert.deepEqual(anchorToLive(13, p, 10), [12, 13, 14]);
  assert.deepEqual(anchorToLive(null, p, 10), [12, 13, 14]);
  assert.deepEqual(anchorToLive(25, marks([null, 13]), 10), [null, 13]);
});

test("a quick live reading never predicts better than a clear run", () => {
  for (const m of anchorToLive(8, marks([14, 11, 10, 9]), 10) as number[]) assert.ok(m >= 9);
});

function forecast(now: number | null, freeFlow: number | null, later: (number | null)[]): Forecast {
  const points = [now, ...later].map((minutes, i) => ({ offsetMin: i * 15, at: "", clock: `t${i}`, minutes }));
  const valid = points.filter((p) => p.minutes != null);
  const pick = (f: (a: number, b: number) => boolean) =>
    valid.length ? valid.reduce((a, b) => (f(b.minutes!, a.minutes!) ? b : a)) : null;
  return {
    generatedAt: "",
    origin: { lng: 0, lat: 0 },
    dest: { lng: 0, lat: 0 },
    distanceMi: 5,
    now,
    freeFlow,
    points,
    best: pick((b, a) => b < a),
    worst: pick((b, a) => b > a),
  };
}

test("no baseline means no grade, not Clear", () => {
  const c = buildCall(forecast(30, null, [30, 29, 28]), null);
  assert.equal(c.tone, "slate");
  assert.doesNotMatch(c.verdict + c.headline, /Clear$|Good time/);
});

test("a jam that is about to get worse says so", () => {
  const c = buildCall(forecast(20, 10, [25, 35, 45, 40]), null);
  assert.match(c.headline, /45 min/);
  assert.doesNotMatch(c.headline, /when you're ready/);
});

test("the pill and the headline agree", () => {
  assert.doesNotMatch(buildCall(forecast(160, 130, [150, 130]), null).headline, /Hold off/);
  assert.doesNotMatch(buildCall(forecast(18, 10, [18, 17, 17]), null).headline, /Good time/);
  assert.doesNotMatch(buildCall(forecast(12, 10, [null, null, null]), null).headline, /next few hours/);
  assert.match(buildCall(forecast(19, 10, [14, 12, 11]), null).headline, /Hold off.*t2 saves about 7/);
});

test("official warnings lead, even with no drive time", () => {
  const alert = (event: string, storm: boolean) => ({ id: event, event, severity: "", window: "", storm, warning: true });
  const c = { incidents: [], weather: null, alerts: [alert("Hurricane Warning", true), alert("Tornado Warning", false)] };
  assert.match(buildCall(null, c as ConditionsData).headline, /Tornado Warning.*shelter/);
  assert.match(buildCall(null, { ...c, alerts: c.alerts.slice(0, 1) } as ConditionsData).headline, /official orders/);
});

// ---- incidents ----
const sec = (s: string) => Date.parse(s) / 1000;

test("overnight work belongs to the night it started", () => {
  const friday = [{ DaysOfWeek: ["Friday"], Times: [{ StartTime: "20:00:00-04:00:00", EndTime: "06:00:00-04:00:00" }] }];
  assert.equal(isActiveNow(friday, sec("2026-07-11T02:00:00-04:00")), true); // Saturday 2 AM
  assert.equal(isActiveNow(friday, sec("2026-07-10T02:00:00-04:00")), false); // Friday 2 AM
  assert.equal(isActiveNow(friday, sec("2026-07-10T21:00:00-04:00")), true);
});

test("a schedule entered in summer keeps Eastern clock time in winter", () => {
  const s = [{ StartDate: "7/1/2026 12:00:00 AM-04:00:00", Times: [{ StartTime: "21:00:00-04:00:00", EndTime: "05:00:00-04:00:00" }] }];
  assert.equal(isActiveNow(s, sec("2026-12-15T20:30:00-05:00")), false);
  assert.equal(isActiveNow(s, sec("2026-12-16T04:30:00-05:00")), true);
});

test("work zones: closures are severe, future ones are labeled, crossing lines count", () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const zone = (id: string, geometry: object, props: object = {}) => ({
    id,
    geometry,
    properties: { core_details: { description: id, road_names: ["NC-50"] }, ...props },
  });
  const got = parseWzdx(
    [
      zone("later", { type: "Point", coordinates: [-77.55, 34.43] }, { start_date: "2026-12-23T00:00:00Z" }),
      zone("closed", { type: "MultiPoint", coordinates: [[-77.55, 34.43]] }, { vehicle_impact: "all-lanes-closed" }),
      zone("crossing", { type: "LineString", coordinates: [[-77.3, 34.5], [-77.9, 34.4]] }),
      zone("raleigh", { type: "Point", coordinates: [-78.6, 35.8] }),
      zone("over", { type: "Point", coordinates: [-77.55, 34.43] }, { end_date: "2026-12-20T00:00:00Z" }),
    ],
    now,
  );
  assert.deepEqual(got.map((i) => i.id).sort(), ["closed", "crossing", "later"]);
  assert.equal(got[0].id, "closed");
  assert.equal(got[0].severe, true);
  assert.ok(got.find((i) => i.id === "later")!.when);
});

test("a crash on an approach road is listed but doesn't explain the bridge", () => {
  const crash = (ID: string, Latitude: number, Longitude: number) => ({ ID, Latitude, Longitude, EventType: "accidentsAndIncidents", Description: ID });
  const got = parseDriveNC([crash("holly ridge", 34.4954, -77.555), crash("bridge", 34.4285, -77.5463)], sec("2026-12-21T12:00:00Z"));
  assert.deepEqual(got.map((i) => [i.id, i.severe, i.near]), [["bridge", true, true], ["holly ridge", true, false]]);
});

// ---- measured ----
const grid = (cells: Record<number, [number, number]>): Grid => ({
  "6": Object.fromEntries(Object.entries(cells).map(([h, [min, n]]) => [h, { min, n }])),
});

test("a broken measured.json is refused, a broken season is dropped", () => {
  const ok = { samples: 5, firstAt: "2026-06-07T00:00:00Z", lastAt: "2026-12-21T00:00:00Z", out: grid({ 8: [9, 5] }), back: grid({ 8: [10, 5] }) };
  assert.equal(parseMeasured({}), null);
  assert.equal(parseMeasured({ ...ok, back: undefined }), null);
  assert.equal(parseMeasured({ ...ok, out: { "6": { "8": 13 } } }), null);
  assert.deepEqual(Object.keys(parseMeasured({ ...ok, seasons: { summer: ok, off: {} } })!.seasons!), ["summer"]);
  assert.ok(parseMeasured(ok)); // files from before the split still load
});

test("thin hours don't become advice, and ties go to the longer slow stretch", () => {
  const g = grid({ 8: [10, 9], 9: [30, 2], 11: [15, 9], 12: [10, 9], 15: [14, 9], 16: [15, 9], 17: [14, 9] });
  assert.deepEqual(busySpan(g, [6], 10), { from: 11, to: 17, min: 15, hod: 11 });
  assert.equal(slowestHour({ samples: 1, firstAt: "", lastAt: "", out: g, back: {} })!.hod, 16);
});
