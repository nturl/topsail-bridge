// Options and copy-paste code for the embeddable widget, shared by /embed
// (which reads them) and /widget (which writes them).

export const EMBED_DIRS = ["both", "out", "back"] as const;
export const EMBED_THEMES = ["auto", "light", "dark"] as const;
export type EmbedDir = (typeof EMBED_DIRS)[number];
export type EmbedTheme = (typeof EMBED_THEMES)[number];
export type EmbedOptions = { dir: EmbedDir; theme: EmbedTheme };

// The first entry of each list is the default; anything unknown falls back to it.
function oneOf<T extends string>(list: readonly T[], value: string | null): T {
  return list.find((v) => v === value) ?? list[0];
}

export function parseEmbedOptions(search: string): EmbedOptions {
  const q = new URLSearchParams(search);
  return { dir: oneOf(EMBED_DIRS, q.get("dir")), theme: oneOf(EMBED_THEMES, q.get("theme")) };
}

export function embedPath({ dir, theme }: EmbedOptions): string {
  const q = new URLSearchParams();
  if (dir !== EMBED_DIRS[0]) q.set("dir", dir);
  if (theme !== EMBED_THEMES[0]) q.set("theme", theme);
  const s = q.toString();
  return s ? `/embed?${s}` : "/embed";
}

// Always the real site, whatever host /widget is being viewed on.
export const WIDGET_SITE = "https://topsailtraffic.com";

export const EMBED_SIZES = ["compact", "standard", "wide"] as const;
export type EmbedSize = (typeof EMBED_SIZES)[number];

const MAX_WIDTH: Record<EmbedSize, number> = { compact: 280, standard: 360, wide: 640 };

// Every size gets the height a 260px-wide frame needs in its longest state (a
// storm alert, or the longest headline): even a wide one is narrow on a phone.
export function embedBox(size: EmbedSize, dir: EmbedDir): { maxWidth: number; height: number } {
  return { maxWidth: MAX_WIDTH[size], height: dir === "both" ? 344 : 294 };
}

// A hairline that reads on light and dark pages; without it a light widget has
// no edge on a white one.
export const EMBED_BORDER = "1px solid rgba(100,116,139,.35)";

export const EMBED_TITLE = "Live Surf City bridge drive times from Topsail Traffic";

export function embedSnippet(options: EmbedOptions, size: EmbedSize): string {
  const { maxWidth, height } = embedBox(size, options.dir);
  const src = `${WIDGET_SITE}${embedPath(options)}`.replaceAll("&", "&amp;");
  return `<iframe src="${src}" title="${EMBED_TITLE}" width="100%" height="${height}" loading="lazy" style="border:${EMBED_BORDER};border-radius:16px;box-sizing:border-box;max-width:${maxWidth}px"></iframe>
<p>Live bridge times by <a href="${WIDGET_SITE}">Topsail Traffic</a></p>`;
}

export const LINK_SNIPPET = `<a href="${WIDGET_SITE}">Check live Surf City bridge traffic and cams before you drive</a>`;
