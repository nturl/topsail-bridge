import type { Metadata } from "next";

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://topsailtraffic.com";

// Next replaces openGraph and twitter whole when a page sets them, so a page
// that sets only a title loses the site name and keeps the home page's twitter
// text. Build the full set in one place. The preview picture comes from the
// opengraph-image file next to each page; without one, a page has no picture.
export function pageMetadata({
  path,
  title,
  description,
  shareTitle,
  shareDescription,
}: {
  path: string;
  title: string;
  description: string;
  shareTitle: string;
  shareDescription: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: shareTitle,
      description: shareDescription,
      url: path,
      siteName: "Topsail Traffic",
      type: "website",
      locale: "en_US",
    },
    twitter: { card: "summary_large_image", title: shareTitle, description: shareDescription },
  };
}
