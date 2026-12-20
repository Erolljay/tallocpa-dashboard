/**
 * Insights posts ("The Bit and Credit"), one Markdown file each in content/insights/.
 * Read from disk and cached; every post page is prerendered at build, and next.config.ts
 * traces the folder into the /insights functions. With no posts yet, the list and topic
 * pages show an empty state. A post that does not parse fails the
 * build, so a mistake shows on the pull request rather than on tallocpa.com.
 */
import "server-only";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { parsePost, tagSlug, type Post } from "./markdown";

export const INSIGHTS_DIR = "content/insights";

/** Drafts show on preview deployments and locally, never on the live site. */
const showDrafts = () => process.env.VERCEL_ENV !== "production";

/** Every published post, newest first. */
export async function getPosts(): Promise<Post[]> {
  "use cache";
  cacheLife("max");
  const dir = path.join(process.cwd(), INSIGHTS_DIR);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const files = names.filter((n) => n.endsWith(".md") && n !== "README.md" && !n.startsWith("_"));
  const posts = await Promise.all(
    files.map(async (n) => {
      const post = parsePost(n, await readFile(path.join(dir, n), "utf8"));
      // A picture or PDF named in a post must be in public/, or the build stops here.
      for (const file of [post.image, post.issuancePdf]) {
        if (!file) continue;
        try {
          await access(path.join(process.cwd(), "public", file));
        } catch {
          throw new Error(`Post "${n}" names ${file}, but public${file} is not in the repository.`);
        }
      }
      return post;
    }),
  );
  return posts
    .filter((p) => !p.draft || showDrafts())
    .sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : b.date.localeCompare(a.date)));
}

export async function getPost(slug: string): Promise<Post | null> {
  return (await getPosts()).find((p) => p.slug === slug) ?? null;
}

export type TagSummary = { slug: string; label: string; count: number };

/** The tags in use, most used first; a tag's label is its spelling in the newest post. */
export async function getTags(): Promise<TagSummary[]> {
  const tags = new Map<string, TagSummary>();
  for (const post of await getPosts()) {
    for (const label of post.tags) {
      const slug = tagSlug(label);
      if (!slug) continue;
      const t = tags.get(slug);
      if (t) t.count += 1;
      else tags.set(slug, { slug, label, count: 1 });
    }
  }
  return [...tags.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export async function getPostsByTag(slug: string): Promise<{ tag: TagSummary; posts: Post[] } | null> {
  const tag = (await getTags()).find((t) => t.slug === slug);
  if (!tag) return null;
  const posts = (await getPosts()).filter((p) => p.tags.some((t) => tagSlug(t) === slug));
  return { tag, posts };
}
