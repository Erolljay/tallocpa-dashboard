import type { MetadataRoute } from "next";

/*
 * The client portal as an installable app (Add to Home Screen). Served at
 * /portal.webmanifest, outside /portal on purpose: browsers fetch a manifest
 * without cookies, and everything under /portal sends a signed-out visitor to
 * the sign-in page (src/proxy.ts). The portal layout links it; the staff app
 * and the website do not.
 *
 * Scope is the whole host so signing in (/login) and the sign-in links stay
 * inside the installed app instead of opening a browser tab.
 */
const manifest: MetadataRoute.Manifest = {
  id: "/portal",
  name: "Tallo CPA Client Portal",
  short_name: "Tallo CPA",
  description: "Your returns, requests, documents and billing from Tallo CPA.",
  start_url: "/portal",
  scope: "/",
  display: "standalone",
  orientation: "portrait",
  background_color: "#ffffff",
  theme_color: "#041a63",
  categories: ["business", "finance", "productivity"],
  icons: [
    { src: "/app-icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/app-icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/app-icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
  shortcuts: [
    { name: "Upload documents", url: "/portal/upload", icons: [{ src: "/app-icons/icon-192.png", sizes: "192x192" }] },
    { name: "Requests", url: "/portal/requests", icons: [{ src: "/app-icons/icon-192.png", sizes: "192x192" }] },
    { name: "Billing", url: "/portal/billing", icons: [{ src: "/app-icons/icon-192.png", sizes: "192x192" }] },
  ],
};

export function GET() {
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" },
  });
}
