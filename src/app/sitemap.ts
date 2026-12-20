import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site/config";
import { SERVICES } from "@/lib/site/content";
import { tagSlug } from "@/lib/site/insights/markdown";
import { getPosts } from "@/lib/site/insights/posts";
import { SERVICES_UPDATED, SITE_PAGES } from "@/lib/site/metadata";

/**
 * The public website's pages (tallocpa.com), with when each last changed. The app's pages
 * are not listed, and neither are sample or draft Insights posts (nor topics holding only those).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = (await getPosts()).filter((p) => !p.sample && !p.draft);
  const tags = new Map<string, string>();
  for (const p of posts) {
    for (const t of p.tags) {
      const slug = tagSlug(t);
      const seen = tags.get(slug);
      if (slug && (!seen || seen < p.date)) tags.set(slug, p.date);
    }
  }
  return [
    ...SITE_PAGES.map((p) => ({ url: siteUrl(p.path), lastModified: p.updated, changeFrequency: "monthly" as const, priority: p.priority })),
    ...SERVICES.map((s) => ({ url: siteUrl(`/services/${s.slug}`), lastModified: SERVICES_UPDATED, changeFrequency: "monthly" as const, priority: 0.8 })),
    ...posts.map((p) => ({ url: siteUrl(`/insights/${p.slug}`), lastModified: p.date, changeFrequency: "yearly" as const, priority: 0.6 })),
    ...[...tags].map(([slug, date]) => ({ url: siteUrl(`/insights/tags/${slug}`), lastModified: date, changeFrequency: "weekly" as const, priority: 0.4 })),
  ];
}
