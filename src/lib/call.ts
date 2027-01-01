import type { ConditionsData, Forecast } from "./types";
import { dayContext } from "./context";

export type Tone = "emerald" | "amber" | "rose" | "slate";
export type Call = {
  verdict: string;
  tone: Tone;
  headline: string;
  notes: string[];
  // Minutes over a clear run right now, the clear-run baseline itself, and
  // how many minutes over it counts as heavy on this route.
  // All null when the clear-run baseline is missing.
  delay: number | null;
  base: number | null;
  heavyAt: number | null;
};

// Judge congestion against a clear run (the off-peak baseline), not against the
// best of the next three hours: on a jammed Saturday every point in the window
// is slow, and "no slower than later" is not "Clear". Without the baseline there
// is nothing to grade against, so everything is null and the time stands alone.
function grade(f: Forecast | null) {
  const base = f?.freeFlow ?? null;
  if (f?.now == null || base == null) return { base: null, delay: null, heavyAt: null, slow: false, heavy: false };
  const delay = Math.max(0, f.now - base);
  // Thresholds scale with the route: +4 min matters on a 9-minute bridge run,
  // not on a 2-hour drive from Raleigh.
  const heavyAt = Math.max(9, Math.round(base * 0.6));
  return { base, delay, heavyAt, slow: delay >= Math.max(4, Math.round(base * 0.25)), heavy: delay >= heavyAt };
}

// Synthesizes the forecast + live conditions + day context into a single
// authoritative recommendation, instead of scattering them across the page.
export function buildCall(f: Forecast | null, c: ConditionsData | null): Call {
  // Official warnings outrank the drive time, and stand even without one.
  // Nobody should be reading a drive time as advice under a tornado warning.
  const alerts = c?.alerts ?? [];
  const warning = alerts.find((a) => /tornado warning/i.test(a.event)) ?? alerts.find((a) => a.storm);
  if (warning) {
    const g = grade(f);
    return {
      verdict: warning.event,
      tone: "rose",
      headline: /tornado warning/i.test(warning.event)
        ? `${warning.event} for the Topsail area. Take shelter now and wait to drive.`
        : `${warning.event} for the Topsail area. Follow official orders before you drive.`,
      notes: [],
      delay: g.delay,
      base: g.base,
      heavyAt: g.heavyAt,
    };
  }

  if (!f || f.now == null || f.best?.minutes == null) {
    return {
      verdict: "—",
      tone: "slate",
      headline: "Checking the bridge…",
      notes: [],
      delay: null,
      base: null,
      heavyAt: null,
    };
  }

  const { base, delay, heavyAt, slow, heavy } = grade(f);
  const tone: Tone = delay == null ? "slate" : heavy ? "rose" : slow ? "amber" : "emerald";
  const verdict = delay == null ? "Live time" : heavy ? `Heavy · +${delay} min` : slow ? `Slow · +${delay} min` : "Clear";

  const inc = c?.incidents ?? [];
  const activeInc = inc.filter((i) => !i.when);
  // A wreck in Sneads Ferry belongs in the list but isn't what slows the bridge.
  const severeNow = activeInc.some((i) => i.severe && i.near !== false);
  const save = f.now - f.best.minutes;
  const worthWaiting = Math.max(4, Math.round(f.now * 0.1));
  // The first time that gets nearly all of the saving: a fading jam is always
  // quickest at the very end of the window, and nobody needs to wait that long.
  const target = f.points.find((p) => p.offsetMin > 0 && p.minutes != null && p.minutes <= f.best!.minutes! + 1) ?? f.best;
  const targetSave = f.now - (target.minutes ?? f.now);
  const worst = f.worst?.minutes != null ? f.worst : null;
  const swing = worst ? worst.minutes! - f.best.minutes : 0;
  const slowerLater = worst && worst.offsetMin > 0 && worst.minutes! - f.now >= 4 ? worst : null;
  // Say something about later only when most of later is actually known.
  const later = f.points.filter((p) => p.offsetMin > 0);
  const knowsLater = later.length > 0 && later.filter((p) => p.minutes != null).length >= later.length * 0.6;

  let headline: string;
  // The later points follow typical traffic; they don't know about a crash that
  // is slowing the live reading, so don't promise it will clear.
  if (severeNow && slow) {
    headline = "A crash or closure near Topsail is slowing traffic now. Check the cams before you go.";
  } else if (f.best.offsetMin > 0 && save >= worthWaiting && (slow || delay == null) && !severeNow) {
    headline = `Hold off. Leaving at ${target.clock} saves about ${targetSave} min.`;
  } else if (slow && slowerLater) {
    headline = `Slow now, and slower around ${slowerLater.clock} (${slowerLater.minutes} min). Go now or wait it out.`;
  } else if (heavy) {
    headline = knowsLater
      ? "Backed up, and it won't ease much in the next few hours. Go when you're ready."
      : "Backed up right now. Check the cams before you go.";
  } else if (slowerLater) {
    headline = `Go now. It gets slower around ${slowerLater.clock} (${slowerLater.minutes} min).`;
  } else if (slow) {
    headline = knowsLater
      ? "Slower than usual, and it won't ease much in the next few hours."
      : "Slower than usual right now.";
  } else if (delay != null && f.best.offsetMin > 0 && save >= worthWaiting && !severeNow) {
    headline = `Fine to go now. Leaving at ${target.clock} would save about ${targetSave} min.`;
  } else if (delay == null) {
    headline = "This is the live time. We can't compare it with a clear run right now.";
  } else if (!knowsLater) {
    headline = "Good time to go.";
  } else if (swing < 3) {
    headline = "Good time to go. Steady for the next few hours.";
  } else {
    headline = "Good time to go. It won't get much quicker in the next few hours.";
  }

  const notes: string[] = [];
  const ctx = dayContext();
  if (ctx?.turnover) notes.push(ctx.note);
  if (c?.weather && c.weather.precipIn >= 0.02) notes.push("Rain on the island. Allow extra time.");
  // Sourced to a 2020 Surf City statement, so it's framed as what the town has said.
  if (c?.weather && c.weather.windMph >= 35)
    notes.push("Surf City has said it may close the bridge to cars in sustained winds of 45 mph. Check town notices.");

  if (severeNow && !slow) notes.push("NCDOT reports a crash or closure near Topsail; it isn't slowing this route yet.");
  if (activeInc.length > 0) {
    const roads = [...new Set(activeInc.flatMap((i) => i.roads))].slice(0, 3).join(", ");
    notes.push(
      `${activeInc.length} NCDOT alert${activeInc.length > 1 ? "s" : ""} near Topsail${roads ? ` (${roads})` : ""}.`,
    );
  }
  const upcoming = inc.length - activeInc.length;
  if (upcoming > 0) notes.push(`${upcoming} upcoming road event${upcoming > 1 ? "s" : ""} in the next two days.`);

  if (worst && swing >= 4 && !slowerLater) {
    notes.push(`The next few hours run ${f.best.minutes} to ${worst.minutes} min; heaviest near ${worst.clock}.`);
  }

  return { verdict, tone, headline, notes, delay, base, heavyAt };
}
