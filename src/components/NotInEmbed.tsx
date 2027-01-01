"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

// Hides the root layout's site-wide extras on /embed, which runs inside other
// companies' pages. Besides the footer and tab bar, that covers:
// - the service worker: framed cross-site it would install a separate copy per
//   host site and precache the whole home page there for a widget;
// - analytics: a view of someone's rental page is not a visit to this site.
export function NotInEmbed({ children }: { children: ReactNode }) {
  return usePathname().toLowerCase() === "/embed" ? null : children;
}
