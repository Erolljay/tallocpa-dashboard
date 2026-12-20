/**
 * The Insights posts' file format (content/insights/*.md): a small YAML-style
 * frontmatter block, then a deliberately small Markdown subset. Parsing here is pure
 * (no file system) so it can be tested; src/lib/site/insights/posts.ts reads the files.
 *
 * Markdown supported: paragraphs, "## " and "### " headings ("# " counts as "## ",
 * since the post title is the page's only h1), "- " lists, "1. " lists, "> " quotes,
 * **bold**, *italic*, `code` and [links](https://…). Links must be https or a path on
 * this site; anything else stays plain text. No raw HTML is ever rendered, and notes
 * between <!-- and --> are dropped.
 */
import { z } from "zod";

export type Inline =
  | { type: "text"; value: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: 2 | 3; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "quote"; children: Inline[] };

/** A link the site will render: https, or a path on this site (not "//host"). */
export function safeHref(href: string): boolean {
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  if (href.startsWith("#")) return true;
  return /^https:\/\/[^\s/]+\.[^\s]+$/i.test(href);
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ type: "text", value: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: "code", value: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (src.startsWith("**", i)) {
      const end = src.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ type: "strong", children: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (ch === "*" && src[i + 1] !== " ") {
      const end = src.indexOf("*", i + 1);
      if (end > i + 1 && src[end - 1] !== " ") {
        flush();
        out.push({ type: "em", children: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i));
      if (m) {
        flush();
        if (safeHref(m[2])) out.push({ type: "link", href: m[2], children: parseInline(m[1]) });
        else out.push(...parseInline(m[1]));
        i += m[0].length;
        continue;
      }
    }
    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

export function parseMarkdown(markdown: string): Block[] {
  // Notes between <!-- and --> are for whoever edits the file; they never show on the page.
  const src = markdown.replace(/<!--[\s\S]*?-->/g, "");
  const blocks: Block[] = [];
  let para: string[] = [];
  let quote: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const close = () => {
    if (para.length) blocks.push({ type: "paragraph", children: parseInline(para.join(" ")) });
    if (quote.length) blocks.push({ type: "quote", children: parseInline(quote.join(" ")) });
    if (list) blocks.push({ type: "list", ordered: list.ordered, items: list.items.map(parseInline) });
    para = [];
    quote = [];
    list = null;
  };

  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      close();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      close();
      blocks.push({ type: "heading", level: heading[1].length === 3 ? 3 : 2, children: parseInline(heading[2]) });
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        close();
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)?.[1] ?? "");
      continue;
    }
    const quoted = /^>\s?(.*)$/.exec(line);
    if (quoted) {
      if (!quote.length) close();
      quote.push(quoted[1]);
      continue;
    }
    // A plain line right after a list item continues that item.
    if (list) {
      list.items[list.items.length - 1] += ` ${line}`;
      continue;
    }
    if (quote.length) close();
    para.push(line);
  }
  close();
  return blocks;
}

type FrontValue = string | boolean | string[];

const unquote = (v: string) => {
  const t = v.trim();
  return (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t;
};

/** Splits "---\n…\n---\n" off the top of a file and reads its key: value lines. */
export function splitFrontmatter(file: string): { data: Record<string, FrontValue>; body: string } {
  const text = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!m) throw new Error("The post has no frontmatter block (--- at the top and bottom).");
  const data: Record<string, FrontValue> = {};
  let listKey: string | null = null;
  for (const raw of m[1].split("\n")) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    const item = /^\s*-\s+(.*)$/.exec(raw);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1]));
      continue;
    }
    const kv = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(raw);
    if (!kv) throw new Error(`Frontmatter line not understood: "${raw}"`);
    const [, key, value] = kv;
    const v = value.trim();
    listKey = null;
    if (!v) {
      data[key] = [];
      listKey = key;
    } else if (v.startsWith("[") && v.endsWith("]")) {
      data[key] = v
        .slice(1, -1)
        .split(",")
        .map(unquote)
        .filter(Boolean);
    } else if (v === "true" || v === "false") {
      data[key] = v === "true";
    } else {
      data[key] = unquote(v);
    }
  }
  return { data, body: text.slice(m[0].length) };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Post images live in public/insights/images/, issuance PDFs in public/insights/issuances/. */
export const IMAGE_PATH = /^\/insights\/images\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|jpeg|png|webp)$/;
export const PDF_PATH = /^\/insights\/issuances\/[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/;
const https = (field: string) => z.string().refine((u) => /^https:\/\/[^\s/]+\.[^\s]+$/.test(u), `${field} must be a full https:// link`);

export const frontmatterSchema = z
  .object({
    title: z.string().min(1).max(120),
    date: z.string().regex(DATE, "date must be YYYY-MM-DD"),
    summary: z.string().min(1).max(300),
    tags: z.array(z.string().min(1)).min(1, "give the post at least one tag"),
    /** Who the update came from, e.g. "DMD weekly tax update". */
    source: z.string().min(1).optional(),
    /** Optional https link to the source. */
    sourceUrl: https("sourceUrl").optional(),
    /** The issuances the post rests on, e.g. "RR No. 1-2027, …". */
    issuances: z.array(z.string().min(1)).default([]),
    /** The post's picture (1200 x 630), e.g. /insights/images/new-ewt-rates.jpg. Without one, the branded card is used. */
    image: z.string().regex(IMAGE_PATH, "image must be /insights/images/<lowercase-name>.jpg (or .png, .webp)").optional(),
    /** What the picture shows, for screen readers. Required with an image. */
    imageAlt: z.string().min(1).optional(),
    /** The issuance itself as a PDF, e.g. /insights/issuances/rr-1-2027.pdf: shown below the post with a download link. */
    issuancePdf: z.string().regex(PDF_PATH, "issuancePdf must be /insights/issuances/<lowercase-name>.pdf").optional(),
    /** The issuance on the agency's own website (BIR, SEC, …). */
    officialUrl: https("officialUrl").optional(),
    /** The heading over the issuance's full text (the part of the body after <!-- full text -->). */
    fullTextTitle: z.string().min(1).optional(),
    /** A placeholder post: labelled on the page, kept out of search engines and the sitemap. */
    sample: z.boolean().default(false),
    /** Not ready: shown on preview deployments and locally, never on tallocpa.com. */
    draft: z.boolean().default(false),
  })
  .refine((d) => !d.image || Boolean(d.imageAlt), { message: "give imageAlt, a short description of the picture", path: ["imageAlt"] });

export type PostMeta = z.infer<typeof frontmatterSchema>;

/** blocks: Jay's post; fullText: the issuance's own text, when the post carries it. */
export type Post = PostMeta & { slug: string; blocks: Block[]; fullText: Block[] };

/** The line that starts the issuance's full text inside a post's body. */
const FULL_TEXT = /^[ \t]*<!--\s*full text\s*-->[ \t]*$/im;

/** File names become web addresses: lowercase words joined by hyphens. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Paths under /insights that a post may not take. */
const RESERVED = new Set(["tags", "card", "images", "issuances"]);

export function parsePost(fileName: string, file: string): Post {
  const slug = fileName.replace(/\.md$/, "");
  if (!SLUG.test(slug) || RESERVED.has(slug)) {
    throw new Error(`Post file name "${fileName}" must be lowercase words joined by hyphens (and not "tags", "card", "images" or "issuances").`);
  }
  const { data, body } = splitFrontmatter(file);
  const parsed = frontmatterSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`Post "${fileName}": ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  const split = FULL_TEXT.exec(body);
  const own = split ? body.slice(0, split.index) : body;
  const fullText = split ? parseMarkdown(body.slice(split.index + split[0].length)) : [];
  return { ...parsed.data, slug, blocks: parseMarkdown(own), fullText };
}

/** A tag's web address part: "Payroll" → "payroll", "Firm news" → "firm-news". */
export function tagSlug(tag: string): string {
  return tag
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Plain text of some inline content (for search snippets and structured data). */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => (n.type === "text" || n.type === "code" ? n.value : inlineText(n.children))).join("");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-20" → "December 20, 2026" (the date as written; no time zone shift). */
export function formatPostDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTHS[m - 1] ?? ""} ${d}, ${y}`;
}
