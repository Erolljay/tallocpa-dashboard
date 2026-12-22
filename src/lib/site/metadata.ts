import type { Metadata } from "next";
import { BRAND_NAME, siteUrl } from "./config";

/**
 * Per-page metadata for the website: title (60 characters at most), meta description
 * (155 at most), canonical on SITE_URL with an en-PH hreflang self-reference, Open
 * Graph and Twitter card. The link-preview image is src/app/opengraph-image.tsx.
 */
export function pageMetadata({
  title,
  description,
  path,
  article,
  noindex = false,
  image: ogImage,
}: {
  title: string;
  description: string;
  path: string;
  /** An Insights post: its link preview is an article, with its date and topics. */
  article?: { publishedTime: string; tags: string[] };
  /** Keep the page out of search engines (sample and draft posts). */
  noindex?: boolean;
  /** The link preview's picture (1200 x 630), a path on the site; the firm's own card when not given. */
  image?: { path: string; alt: string };
}): Metadata {
  const url = siteUrl(path);
  const image = ogImage
    ? { url: siteUrl(ogImage.path), width: 1200, height: 630, alt: ogImage.alt }
    : { url: siteUrl("/opengraph-image"), width: 1200, height: 630, alt: `${BRAND_NAME}: Clear Numbers. Clean Compliance.` };
  const shared = { locale: "en_PH", siteName: BRAND_NAME, title, description, url, images: [image] };
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url, languages: { "en-PH": url, "x-default": url } },
    openGraph: article ? { ...shared, type: "article", publishedTime: article.publishedTime, tags: article.tags } : { ...shared, type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * The site's pages, their primary search phrase and when their content last changed
 * (for the sitemap's lastmod; update the date when you change a page's copy).
 */
export const SITE_PAGES: { path: string; keyword: string; updated: string; priority: number }[] = [
  { path: "/", keyword: "CPA Iloilo City", updated: "2026-12-19", priority: 1 },
  { path: "/services", keyword: "accounting and tax services Philippines", updated: "2026-11-26", priority: 0.9 },
  { path: "/how-we-work", keyword: "how bookkeeping and BIR compliance work", updated: "2026-11-26", priority: 0.9 },
  { path: "/ai", keyword: "AI-native accounting firm Philippines", updated: "2026-12-19", priority: 0.9 },
  { path: "/bir-filing-calendar", keyword: "BIR filing calendar, tax deadlines", updated: "2026-12-22", priority: 0.9 },
  { path: "/resources", keyword: "BIR and payroll resources Philippines", updated: "2026-12-22", priority: 0.8 },
  { path: "/resources/bir-tax-calendar-2027", keyword: "BIR tax calendar 2027", updated: "2026-12-22", priority: 0.9 },
  { path: "/resources/sss-contribution-table", keyword: "SSS contribution table", updated: "2026-12-22", priority: 0.8 },
  { path: "/resources/withholding-tax-table", keyword: "BIR withholding tax table", updated: "2026-12-22", priority: 0.8 },
  { path: "/client-portal", keyword: "accounting client portal Philippines", updated: "2026-12-19", priority: 0.9 },
  { path: "/about", keyword: "Iloilo CPA", updated: "2026-12-19", priority: 0.6 },
  { path: "/faq", keyword: "BIR deadlines and onboarding questions", updated: "2026-12-19", priority: 0.7 },
  { path: "/insights", keyword: "BIR tax updates Philippines", updated: "2026-12-20", priority: 0.7 },
  { path: "/contact", keyword: "Accountant in Iloilo City", updated: "2026-11-26", priority: 0.7 },
  { path: "/privacy", keyword: "privacy notice", updated: "2026-12-19", priority: 0.2 },
];
export const SERVICES_UPDATED = "2026-12-22";
