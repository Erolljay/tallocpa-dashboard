import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The portal Statement page became Billing; old links (emails, bookmarks) keep working.
  redirects() {
    return [
      { source: "/portal/statement/:path*", destination: "/portal/billing/:path*", permanent: true },
      // The portal has no Payroll section (decision 19): released 2316s moved under Reports.
      { source: "/portal/payroll/2316/:clientId/:year", destination: "/portal/reports/2316/:clientId/:year", permanent: true },
      { source: "/portal/payroll/:path*", destination: "/portal/reports", permanent: true },
      // The automation service's earlier addresses: it is now Business process automation, under Advisory.
      { source: "/services/cas-implementation", destination: "/services/business-process-automation", permanent: true },
      { source: "/services/ai-and-business-automation", destination: "/services/business-process-automation", permanent: true },
    ];
  },
  // The OAuth consent page (AI employees' connectors) must never be framed by another site.
  headers() {
    return Promise.resolve([
      {
        source: "/oauth/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
      // The client portal's service worker (public/portal-sw.js): always fetch the
      // latest copy, so a fix reaches installed phones on their next visit.
      {
        source: "/portal-sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ]);
  },
  partialPrefetching: true,
  // exceljs loads with Node's own require instead of being bundled: its unzipper (0.12)
  // has an optional S3 import the bundler cannot resolve, used only for reading from S3.
  serverExternalPackages: ["exceljs"],
  // The Firm Wiki download and the connector's Firm Wiki tools (src/lib/wiki/ai-tools.ts)
  // read the firm documents from disk at request time (src/lib/wiki/docs.ts), so they
  // must ship with both functions.
  outputFileTracingIncludes: {
    "/app/settings/firm-wiki": ["./docs/AI-WORKFORCE.md", "./docs/SECOND-MEMORY.md", "./docs/DECISIONS.md", "./docs/ai-desks/**/*.md"],
    "/api/mcp/[ai]": ["./docs/AI-WORKFORCE.md", "./docs/SECOND-MEMORY.md", "./docs/DECISIONS.md", "./docs/ai-desks/**/*.md"],
    // The website's Insights posts (src/lib/site/insights/posts.ts) are Markdown files read from disk
    // (their pictures and PDFs are only checked to exist at build).
    "/insights": ["./content/insights/*.md"],
    "/insights/[slug]": ["./content/insights/*.md"],
    "/insights/tags/[tag]": ["./content/insights/*.md"],
    "/insights/card/[slug]": ["./content/insights/*.md"],
    "/sitemap.xml": ["./content/insights/*.md"],
  },
  experimental: {
    // Keep a visited page in the browser for 30 seconds, so going back to a tab you just
    // left shows it at once instead of asking the server again. Every save (a Server
    // Action that revalidates or refreshes) clears this cache, so your own changes show
    // at once; another person's change shows on a tab you revisit within 30 seconds.
    staleTimes: { dynamic: 30 },
    // Two root layouts (the website's and the app's) leave no single layout for an
    // unmatched URL's 404: src/app/global-not-found.tsx renders it with the website's document.
    globalNotFound: true,
  },
  turbopack: {
    rules: {
      "*.css": {
        // CSS modules (*.module.css) keep Next's own handling, so their class names stay scoped.
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
