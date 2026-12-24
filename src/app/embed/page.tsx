import type { Metadata } from "next";
import { EmbedWidget } from "@/components/EmbedWidget";

// Built for an iframe on someone else's site (see /widget), so it stays out of
// search. Static on purpose: options are read in the browser, and every host
// page shares one CDN copy instead of running a function per view.
export const metadata: Metadata = {
  title: "Surf City bridge live drive times | Topsail Traffic",
  description: "Live drive times across the Surf City bridge, from topsailtraffic.com.",
  alternates: { canonical: "/embed" },
  robots: { index: false, follow: true },
};

export default function EmbedPage() {
  return <EmbedWidget />;
}
