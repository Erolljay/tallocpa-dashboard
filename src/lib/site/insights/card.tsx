import { ImageResponse } from "next/og";

/*
 * The Bit and Credit's branded picture (1200 x 630): the link preview of every Insights
 * page, and the header of a post that has no picture of its own. Brand navy with the dot
 * grid of the site's navy band, a blue edge, the firm's mark, the section's name and the
 * post's title. ImageResponse cannot read CSS tokens, so the inks are the brand ramp's
 * values from src/styles/theme.css (accent-950, -900, -500, -300, -200) and the Mark's own.
 * content/insights/README.md gives the same rules for pictures made by hand.
 */
export const CARD_SIZE = { width: 1200, height: 630 };

const NAVY = "#020f3d";
const NAVY_2 = "#041a63";
const BLUE = "#0053fb";
const SKY = "#1195f7";
const SKY_LIGHT = "#8fc6ff";
const PALE = "#c0d4ff";
const WHITE = "#ffffff";

export const INSIGHTS_CARD_NAME = "The Bit and Credit";
export const INSIGHTS_CARD_TAGLINE = "Where debit meets digital and credit finds its code.";

/** Montserrat, as in the site header; without the network the default face is used. */
async function montserrat(weight: 600 | 700, text: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=Montserrat:wght@${weight}&text=${encodeURIComponent(text)}`, {
      signal: AbortSignal.timeout(4000),
    }).then((r) => (r.ok ? r.text() : ""));
    const src = css.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/)?.[1];
    if (!src) return null;
    const res = await fetch(src, { signal: AbortSignal.timeout(4000) });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** Long titles step down in size so they stay within three lines. */
function titleSize(title: string): number {
  if (title.length <= 36) return 76;
  if (title.length <= 60) return 64;
  if (title.length <= 90) return 54;
  return 46;
}

export async function insightsCard({ title, kicker }: { title: string; kicker: string }): Promise<ImageResponse> {
  const wordmark = "Tallo CPA";
  const footer = "tallocpa.com/insights";
  const [bold, semi] = await Promise.all([
    montserrat(700, `${wordmark}${title}`),
    montserrat(600, `${INSIGHTS_CARD_NAME}${kicker.toUpperCase()}${footer}${INSIGHTS_CARD_TAGLINE}`),
  ]);
  const fonts = [
    ...(bold ? [{ name: "Montserrat", data: bold, weight: 700 as const, style: "normal" as const }] : []),
    ...(semi ? [{ name: "Montserrat", data: semi, weight: 600 as const, style: "normal" as const }] : []),
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          backgroundColor: NAVY,
          backgroundImage: `linear-gradient(155deg, ${NAVY} 0%, ${NAVY_2} 62%, #0a2c9c 100%)`,
          fontFamily: fonts.length ? "Montserrat" : undefined,
        }}
      >
        {/* The dot grid of the site's navy band. */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            display: "flex",
            opacity: 0.22,
            backgroundImage: `radial-gradient(circle at 11px 11px, ${PALE} 1.4px, transparent 0%)`,
            backgroundSize: "22px 22px",
          }}
        />
        {/* The blue edge. */}
        <div style={{ position: "absolute", top: 0, left: 0, width: 14, height: "100%", display: "flex", backgroundImage: `linear-gradient(180deg, ${SKY} 0%, ${BLUE} 100%)` }} />

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", padding: "64px 72px 60px 86px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <svg width="58" height="57" viewBox="0 0 1453 1430" style={{ borderRadius: 10 }}>
                <rect x="0" y="0" width="708" height="1430" fill={NAVY_2} />
                <rect x="775" y="0" width="678" height="1430" fill={NAVY_2} />
                <rect x="325" y="324" width="822" height="277" fill={WHITE} />
                <rect x="589" y="600" width="296" height="553" fill={WHITE} />
                <rect x="325" y="867" width="264" height="286" fill={BLUE} />
                <rect x="885" y="601" width="262" height="282" fill={SKY} />
                <rect x="885" y="883" width="262" height="270" fill={SKY_LIGHT} />
              </svg>
              <div style={{ fontSize: 34, fontWeight: 700, color: WHITE, letterSpacing: -0.5 }}>{wordmark}</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", border: `2px solid ${SKY}`, borderRadius: 999, padding: "10px 24px", fontSize: 26, fontWeight: 600, color: PALE }}>
              {INSIGHTS_CARD_NAME}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 1000 }}>
            <div style={{ display: "flex", fontSize: 24, fontWeight: 600, color: SKY_LIGHT, letterSpacing: 3, textTransform: "uppercase" }}>{kicker}</div>
            <div style={{ display: "flex", fontSize: titleSize(title), fontWeight: 700, color: WHITE, lineHeight: 1.08, letterSpacing: -1.5 }}>{title}</div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `1px solid rgba(192, 212, 255, 0.28)`, paddingTop: 24 }}>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: PALE }}>{INSIGHTS_CARD_TAGLINE}</div>
            <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: WHITE }}>{footer}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...CARD_SIZE,
      fonts: fonts.length ? fonts : undefined,
      // A title can change after a post goes up, so link previews refresh within a day.
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
    },
  );
}
