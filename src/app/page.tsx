import { HomePage } from "@/components/HomePage";
import { loadMeasured, typicalSummary } from "@/lib/measured";
import { SITE_URL, pageMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Live Surf City bridge traffic: current drive times on and off Topsail Island, NC, traffic cams, and the best time to leave. Free, no ads.";

export const metadata = pageMetadata({
  path: "/",
  title: "Topsail Traffic | Surf City Bridge Live Traffic & Cam",
  description: DESCRIPTION,
  shareTitle: "Surf City bridge traffic, live",
  shareDescription: "Drive times on and off Topsail Island right now, traffic cams, and the best time to cross. Free.",
});

// The live numbers load in the browser; this hourly server pass puts the
// measured summary in the HTML for search engines and no-JS readers.
export const revalidate = 3600;

// WebSite is what search engines read the site's display name from, and only
// on the home page.
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "Topsail Traffic",
      alternateName: ["topsailtraffic.com"],
      url: `${SITE_URL}/`,
    },
    {
      "@type": "WebApplication",
      name: "Topsail Traffic",
      url: `${SITE_URL}/`,
      description: DESCRIPTION,
      applicationCategory: "TravelApplication",
      operatingSystem: "Any",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      about: { "@type": "Place", name: "Surf City Bridge, Topsail Island, North Carolina" },
    },
  ],
};

export default async function Page() {
  return (
    <>
      <HomePage typical={typicalSummary(await loadMeasured())} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
    </>
  );
}
