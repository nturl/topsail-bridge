import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Page not found | Topsail Traffic" };

const LINKS = [
  { href: "/", label: "Live drive times" },
  { href: "/cams", label: "Traffic cams" },
  { href: "/best-time-to-leave", label: "Best time to leave" },
];

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
      <PageHeader title="That page isn't here" lede="The link may be old or mistyped. The bridge is still live:" />
      <ul className="flex flex-wrap gap-3">
        {LINKS.map((l, i) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className={`pressable inline-flex min-h-11 items-center rounded-full px-4 py-2 text-[13px] font-semibold shadow-sm ${
                i === 0
                  ? "bg-sky-700 text-white hover:bg-sky-800"
                  : "border border-sky-200 bg-white text-sky-700 hover:border-sky-300 dark:border-sky-500/30 dark:bg-slate-900 dark:text-sky-400"
              }`}
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
