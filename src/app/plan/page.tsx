import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrivePlanner, ArrivePlannerSkeleton } from "@/components/ArrivePlanner";
import { PageHeader } from "@/components/PageHeader";
import { TipJar } from "@/components/TipJar";

export const metadata: Metadata = {
  title: "When to Leave for Topsail Island: Plan by Arrival Time",
  description:
    "Pick when you need to be there and get a leave-by time for the Surf City bridge, from the usual drive times by day and hour, with a calendar reminder.",
  alternates: { canonical: "/plan" },
  openGraph: {
    title: "When should I leave for Topsail Island?",
    description: "Pick when you need to be there. Get a leave-by time and a calendar reminder.",
    url: "/plan",
  },
};

const H2 = "font-serif text-2xl tracking-tight";
const PROSE = "mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300";
const INLINE_LINK = "font-medium text-sky-700 underline underline-offset-2 dark:text-sky-400";

export default function PlanPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
      <PageHeader title="Be there by" lede="Pick when you need to be there. We work back to when to leave." />

      {/* The planner reads its choices from the URL, so it renders in the browser. */}
      <Suspense fallback={<ArrivePlannerSkeleton />}>
        <ArrivePlanner />
      </Suspense>

      <section className="py-8">
        <h2 className={H2}>Where the number comes from</h2>
        <p className={PROSE}>
          We log the drive between Surf City and Hampstead through the day and keep the middle reading for each hour of
          the week. Some of those readings can be from another time of year. Hours without enough logged readings, and
          any route you set yourself, use a predicted typical week instead. The answer says which one it used.
        </p>
        <p className={PROSE}>
          Either way it is the usual pattern for that day and hour. It does not know about a crash, a storm or a
          holiday crowd, so look at the{" "}
          <Link href="/" className={INLINE_LINK}>
            live drive time
          </Link>{" "}
          and the{" "}
          <Link href="/cams" className={INLINE_LINK}>
            traffic cams
          </Link>{" "}
          before you go.
        </p>
      </section>

      <TipJar source="plan" />
    </main>
  );
}
