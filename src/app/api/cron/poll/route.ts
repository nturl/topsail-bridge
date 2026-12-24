import { NextRequest, NextResponse } from "next/server";
import { cadenceFor } from "@/lib/season.mjs";

// Vercel Cron hits this every 30 minutes and asks GitHub to run poll.yml, because
// GitHub's own schedule trigger is throttled to a few runs a day. Safe by
// construction: no-op without GITHUB_DISPATCH_TOKEN, and it skips when the
// newest reading is younger than the season's gap (src/lib/season.mjs), so
// hammering the URL dispatches nothing. A slot that fails is retried by the next hit.
export const dynamic = "force-dynamic";

const REPO = "nturl/topsail-bridge";
const MEASURED_URL = `https://raw.githubusercontent.com/${REPO}/main/src/data/measured.json`;
const DISPATCH_URL = `https://api.github.com/repos/${REPO}/actions/workflows/poll.yml/dispatches`;
const HEADERS = { "Cache-Control": "no-store, max-age=0" };

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS });
}

export async function GET(req: NextRequest) {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return reply({ status: "not configured" }, 503);

  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return reply({ status: "unauthorized" }, 401);
  }

  // On its own: an unreadable freshness file must not cancel the poll.
  // poll.mjs checks the gap again against the log itself.
  try {
    const m = await fetch(MEASURED_URL, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (m.ok) {
      const body = (await m.json().catch(() => null)) as { lastAt?: string } | null;
      const lastAt = Date.parse(body?.lastAt ?? "");
      if (Number.isFinite(lastAt) && Date.now() - lastAt < cadenceFor().gapMin * 60_000) {
        return reply({ status: "skipped", reason: "fresh", lastAt: new Date(lastAt).toISOString() });
      }
    }
  } catch {
    /* fall through to dispatch */
  }

  try {
    const d = await fetch(DISPATCH_URL, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "topsail-bridge-cron",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    if (d.status !== 204) return reply({ status: "dispatch failed", code: d.status }, 502);
    return reply({ status: "dispatched" });
  } catch {
    return reply({ status: "error" }, 502);
  }
}
