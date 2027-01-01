import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { LinkSnippet, WidgetBuilder } from "@/components/WidgetBuilder";

const DESCRIPTION =
  "Put live Surf City bridge drive times on your own website. A free widget for Topsail Island rental companies and local businesses, no sign-up.";

export const metadata: Metadata = {
  title: "Free Surf City Bridge Traffic Widget for Your Website | Topsail Traffic",
  description: DESCRIPTION,
  alternates: { canonical: "/widget" },
  openGraph: {
    title: "Live bridge times for your website",
    description: DESCRIPTION,
    url: "/widget",
  },
};

const CARD =
  "rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(2,6,23,0.04),0_16px_40px_-24px_rgba(2,6,23,0.25)] dark:border-white/10 dark:bg-slate-900 dark:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]";
const H2 = "font-serif text-2xl tracking-tight";
const PROSE = "mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300";
const A = "font-medium text-sky-700 hover:underline dark:text-sky-400";

const FACTS = [
  {
    q: "What does the number mean?",
    a: "It is the current drive time between Surf City, by the bridge, and the Harris Teeter in Hampstead, using live traffic data from Mapbox. It covers the whole drive, not only the bridge span.",
  },
  {
    q: "What do Clear, Slow and Heavy mean?",
    a: "They compare the current time with a clear run on the same road. It is the same call the Topsail Traffic home page makes. If a hurricane, tropical storm or surge alert is active, the alert takes over.",
  },
  {
    q: "What does it cost?",
    a: "Nothing. There is no account, no key and no sign-up.",
  },
  {
    q: "What does it add to my page?",
    a: "One frame that loads when a visitor scrolls near it, and a one-line link to this site under it. The frame shows no ads, sets no cookies and does not run our site analytics. While it is in view it refreshes about every five minutes.",
  },
  {
    q: "What if the live time is not available?",
    a: "The widget says so. It marks an old reading as out of date instead of passing it off as current, and it keeps the link to the full site.",
  },
];

export default function WidgetPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
      <PageHeader
        title="Live bridge times for your website"
        lede="For Topsail Island rental companies and local businesses: show guests how the Surf City bridge is moving, right on your own site. Free, no sign-up."
      />

      <section className={`${CARD} animate-fade-up`} aria-label="Build your widget">
        <WidgetBuilder />
      </section>

      <section className="animate-fade-up py-8" style={{ animationDelay: "80ms" }}>
        <h2 className={H2}>How to add it</h2>
        <ol className={`${PROSE} list-decimal space-y-1.5 pl-5`}>
          <li>Pick the options you want and copy the code.</li>
          <li>
            Paste it where your website takes custom HTML, such as a Custom HTML block in WordPress. An area guide,
            directions or check-in page is a good spot.
          </li>
          <li>Publish the page and open it. The widget keeps itself up to date from there.</li>
        </ol>
      </section>

      <section className={`${CARD} animate-fade-up`} style={{ animationDelay: "120ms" }}>
        <h2 className={H2}>Just want a link?</h2>
        <p className={`${PROSE} mb-4`}>
          Some website builders, and nearly all email programs, will not show a frame. A plain link works everywhere,
          including check-in emails.
        </p>
        <LinkSnippet />
      </section>

      <section className="animate-fade-up py-8" style={{ animationDelay: "160ms" }}>
        <h2 className={H2}>Good to know</h2>
        <dl className="mt-4 space-y-4">
          {FACTS.map((f) => (
            <div key={f.q}>
              <dt className="font-medium text-slate-800 dark:text-slate-100">{f.q}</dt>
              <dd className="mt-0.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{f.a}</dd>
            </div>
          ))}
        </dl>
        <p className={PROSE}>
          Guests can plan ahead too: the{" "}
          <Link href="/best-time-to-leave" className={A}>
            best times to cross
          </Link>{" "}
          come from logged readings of this same drive.
        </p>
      </section>
    </main>
  );
}
