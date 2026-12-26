import type { MetadataRoute } from "next";

/*
 * The staff app as an installable app (Add to Home Screen), so staff can get phone alerts.
 * Served outside /app for the same reason as the portal's manifest
 * (../portal.webmanifest/route.ts): browsers fetch it without cookies. The staff layout
 * links it. Its id keeps it apart from the client portal's app on the same phone.
 */
const manifest: MetadataRoute.Manifest = {
  id: "/app",
  name: "TalloCPA OS",
  short_name: "TalloCPA OS",
  description: "Tallo CPA's own app: clients, books, returns and tasks.",
  start_url: "/app",
  scope: "/",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#041a63",
  categories: ["business", "finance", "productivity"],
  icons: [
    { src: "/app-icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/app-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/app-icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export function GET() {
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" },
  });
}
