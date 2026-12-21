import type { MetadataRoute } from "next";
import { loadMeasured } from "@/lib/measured";
import { SITE_URL } from "@/lib/seo";

// Search engines only use lastModified while it stays truthful, so the two
// pages built from the readings carry the newest reading's time and the others
// a date to change by hand when their text changes.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastReading = new Date((await loadMeasured()).lastAt);
  return [
    { url: SITE_URL, lastModified: lastReading },
    { url: `${SITE_URL}/cams`, lastModified: new Date("2026-12-21") },
    { url: `${SITE_URL}/best-time-to-leave`, lastModified: lastReading },
    { url: `${SITE_URL}/swing-bridge-history`, lastModified: new Date("2026-12-21") },
  ];
}
