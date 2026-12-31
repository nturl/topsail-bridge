import { ImageResponse } from "next/og";

export const CARD_SIZE = { width: 1200, height: 630 };

// Fetched once at build; if Google Fonts is unreachable the card falls back to
// the renderer's default sans.
async function googleFont(family: string, weight: number): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@${weight}&display=swap`,
      { signal: AbortSignal.timeout(8000) },
    ).then((r) => r.text());
    const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
    if (!url) return null;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.arrayBuffer() : null;
  } catch {
    return null;
  }
}

// The picture shown when a link is shared. Facebook keeps its copy for as long
// as the URL is the same, so nothing on it may be live: a "+6 min right now"
// would still be on the post next week. Type is sized to read in a phone feed.
export async function shareCard(headline: string, detail: string) {
  const [serif, sans] = await Promise.all([googleFont("Instrument Serif", 400), googleFont("Geist", 600)]);
  const fonts = [
    ...(sans ? [{ name: "Geist", data: sans, weight: 600 as const, style: "normal" as const }] : []),
    ...(serif ? [{ name: "Instrument Serif", data: serif, weight: 400 as const, style: "normal" as const }] : []),
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "60px 72px",
          background: "linear-gradient(165deg,#0284c7 0%,#0369a1 45%,#0c4a6e 100%)",
          color: "white",
          fontFamily: sans ? "Geist" : undefined,
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 132,
              height: 84,
              background: "#ffffff",
              borderRadius: "50%",
              border: "7px solid #0f172a",
              color: "#0f172a",
              fontSize: 44,
              fontWeight: 600,
            }}
          >
            TI
          </div>
          <div style={{ marginLeft: 26, fontSize: 60, fontFamily: serif ? "Instrument Serif" : undefined }}>
            Topsail Traffic
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontSize: 124,
              lineHeight: 1,
              fontFamily: serif ? "Instrument Serif" : undefined,
              letterSpacing: serif ? -1 : -3,
            }}
          >
            {headline}
          </div>
          <div style={{ fontSize: 46, lineHeight: 1.25, marginTop: 26, color: "#e0f2fe" }}>{detail}</div>
        </div>

        <div
          style={{
            width: "100%",
            height: 14,
            borderRadius: 999,
            background: "linear-gradient(90deg,#22c55e,#eab308,#ef4444)",
          }}
        />
      </div>
    ),
    { ...CARD_SIZE, fonts: fonts.length ? fonts : undefined },
  );
}
