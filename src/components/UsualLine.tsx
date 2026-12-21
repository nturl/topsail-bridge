"use client";

import Link from "next/link";
import type { ConditionsData, Forecast, HistoryData } from "@/lib/types";
import { buildCall } from "@/lib/call";
import { track } from "@/lib/track";
import { isMeasuredTrip, usualFor } from "@/lib/usual";

// The hero's "than usual" line. `quiet` is set while the reading on screen
// isn't live (offline, or too old to act on).
export function UsualLine({
  forecast,
  conditions,
  history,
  quiet,
}: {
  forecast: Forecast | null;
  conditions: ConditionsData | null;
  history: HistoryData | null;
  quiet: boolean;
}) {
  if (forecast?.now == null || !isMeasuredTrip(forecast)) return null;
  const call = buildCall(forecast, conditions);
  const usual = quiet ? null : usualFor(forecast, history, conditions, call);
  return (
    // The line's height is held while history loads, so its arrival doesn't
    // push the headline down.
    <p
      className={`mt-1 min-h-4 text-xs ${
        usual?.kind === "slower" && call.tone !== "emerald"
          ? "font-medium text-amber-700 dark:text-amber-300"
          : "text-slate-500 dark:text-slate-400"
      }`}
    >
      {usual?.text}
      {usual?.cams && (
        <>
          {" "}
          <Link
            href="/cams"
            onClick={() => track("usual_cams")}
            className="-my-3.5 inline-block py-3.5 underline underline-offset-2"
          >
            Check the cams
          </Link>
        </>
      )}
    </p>
  );
}
