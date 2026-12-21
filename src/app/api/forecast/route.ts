import { NextRequest, NextResponse } from "next/server";
import { buildForecast } from "@/lib/forecast";
import { DEFAULT_ORIGIN, DEFAULT_DEST } from "@/lib/places";
import { inServiceArea, quantizePoint } from "@/lib/geo";
import type { LngLat } from "@/lib/types";

function parseLngLat(s: string | null, fallback: LngLat): LngLat {
  if (s) {
    const [lng, lat] = s.split(",").map(Number);
    if (Number.isFinite(lng) && Number.isFinite(lat)) return quantizePoint({ lng, lat });
  }
  return fallback;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const o = parseLngLat(sp.get("o"), DEFAULT_ORIGIN);
  const d = parseLngLat(sp.get("d"), DEFAULT_DEST);
  // This route fans out to 13 paid Mapbox calls; don't run it for coordinates
  // no real Topsail-bound user would send.
  if (!inServiceArea(o) || !inServiceArea(d))
    return new NextResponse(null, { status: 400, headers: { "Cache-Control": "public, s-maxage=3600" } });
  const fc = await buildForecast(o, d);
  // No live reading (Mapbox down, quota hit, no token): say so instead of letting
  // the CDN pin, and the app store, a forecast with no "now" over a good one.
  if (fc.now == null)
    return new NextResponse(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(fc, {
    headers: {
      // Without the clear-run baseline there is no verdict; don't hold that long.
      "Cache-Control": fc.freeFlow == null ? "public, s-maxage=20" : "public, s-maxage=120, stale-while-revalidate=120",
    },
  });
}
