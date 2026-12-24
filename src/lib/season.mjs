// Calendar rules shared by the app and the dependency-free scripts, so the
// poller, the freshness check, the medians and the pages can never disagree
// about what season it is. All dates are Eastern calendar dates.

/** @typedef {"summer" | "off"} Season */

/** @param {Date} date */
function easternYMD(date) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .split("-")
    .map(Number);
  return { y, m, d };
}

/** @param {number} y @param {number} m @param {number} d */
const serial = (y, m, d) => Date.UTC(y, m - 1, d) / 86_400_000;
/** @param {number} y @param {number} m @param {number} d */
const dowOf = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/**
 * Summer is the Friday before Memorial Day through Labor Day. Drive times
 * outside it are flat, so pooling the two hides the summer peaks.
 * @param {Date} [date]
 * @returns {Season}
 */
export function seasonOf(date = new Date()) {
  const { y, m, d } = easternYMD(date);
  const memorial = 31 - ((dowOf(y, 5, 31) + 6) % 7); // last Monday of May
  const labor = 1 + ((8 - dowOf(y, 9, 1)) % 7); // first Monday of September
  const day = serial(y, m, d);
  return day >= serial(y, 5, memorial) - 3 && day <= serial(y, 9, labor) ? "summer" : "off";
}

// How often to log a reading. This is the only place to change it: the cron
// route, poll.mjs and the freshness check all read it, and the switch between
// the two happens by date. The Vercel cron asks every 30 minutes and is turned
// away until gapMin has passed, so a missed slot is retried 30 minutes later.
//
// The winter gap is 140, not 110: a reading every 2.5 hours drifts through
// every hour of the day, while one every 2 hours only ever sees half of them.
// Each reading costs two Mapbox requests and, if the repository is private, a
// billed GitHub Actions minute (standard runners are free on public ones).
const BUSY = { gapMin: 25, maxAgeHours: 6, minPollsPerDay: 28 }; // about 48 a day
const QUIET = { gapMin: 140, maxAgeHours: 8, minPollsPerDay: 6 }; // about 9 or 10 a day

/** March through November is busy; December through February is quiet. @param {Date} [date] */
export function cadenceFor(date = new Date()) {
  const { m } = easternYMD(date);
  return m >= 3 && m <= 11 ? BUSY : QUIET;
}
