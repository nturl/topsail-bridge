import type { Metadata } from "next";
import qrcode from "qrcode-generator";
import { GuestCard } from "@/components/GuestCard";
import { PageHeader } from "@/components/PageHeader";
import { DAY_NAMES, HOURS, fmtDate, loadMeasured, type Grid } from "@/lib/measured";
import { summerReadings, usualMinutes } from "@/lib/guest-card";

export const metadata: Metadata = {
  title: "Printable Fridge Card for Topsail Island Rentals | Topsail Traffic",
  description:
    "Free one-page card for vacation rental hosts: when guests should leave on check-out day, from measured Surf City bridge drive times, with a QR code to the live number.",
  alternates: { canonical: "/guest-card" },
  openGraph: {
    title: "A fridge card for check-out day",
    description: "Print one page, put it on the fridge, and guests know when to cross the Surf City bridge.",
    url: "/guest-card",
  },
};

// measured.json is read live, hourly (see loadMeasured).
export const revalidate = 3600;

const LIVE_URL = "https://topsailtraffic.com/?dir=out";

// One SVG path for the whole code, built on the server so the encoder never
// ships to the browser. Vector, so it prints sharp at any size.
function qrPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  return { path, size };
}

const byDay = (grid: Grid) =>
  DAY_NAMES.map((_, d) => HOURS.map((h) => ({ h, min: usualMinutes(grid, d, h) })));

export default async function GuestCardPage() {
  const measured = await loadMeasured();
  // The card is mostly on the fridge in summer, and the pooled medians hide the
  // summer peaks. Use the summer grids once measured.json has them.
  const summer = summerReadings(measured, HOURS);
  const { out, back, samples, firstAt, lastAt } = summer ?? measured;
  const count = samples.toLocaleString("en-US");
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-8 md:py-12">
      <div className="gc-screen">
        <PageHeader
          title="A fridge card for check-out day"
          lede="For vacation rental hosts. Print one page, put it on the fridge or in the welcome binder, and guests know when to leave and where to check the bridge."
        />
      </div>
      <GuestCard
        out={byDay(out)}
        back={byDay(back)}
        dayNames={DAY_NAMES}
        summer={!!summer}
        basis={
          summer
            ? `Based on ${count} summer readings, ${fmtDate(firstAt)} to ${fmtDate(lastAt)}.`
            : `Based on ${count} readings through ${fmtDate(lastAt)}.`
        }
        qr={qrPath(LIVE_URL)}
      />
    </main>
  );
}
