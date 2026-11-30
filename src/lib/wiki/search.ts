/**
 * Searching and addressing wiki pages for the connector's wiki tools (src/lib/wiki/ai-tools.ts,
 * docs/SECOND-MEMORY.md build step 12). Pure: no I/O.
 */
import { splitFrontmatter, type WikiPage } from "./markdown";

/** Results per search: 10 unless asked, never more than 25. */
export const SEARCH_LIMIT = { default: 10, max: 25 } as const;
/** Characters of context in a snippet. */
const SNIPPET = 200;

export interface PageMeta {
  title: string;
  type: string;
}

/** The title and type from a page's frontmatter (written by frontmatter(): every value JSON). */
export function pageMeta(page: WikiPage): PageMeta {
  const { header } = splitFrontmatter(page.markdown);
  const field = (k: string) => {
    const line = header?.split("\n").find((l) => l.startsWith(`${k}: `));
    if (!line) return null;
    try {
      const v = JSON.parse(line.slice(k.length + 2));
      return typeof v === "string" ? v : null;
    } catch {
      return null;
    }
  };
  return { title: field("title") ?? page.path.split("/").pop()!.replace(/\.md$/, ""), type: field("type") ?? "page" };
}

/**
 * A page path as asked by an AI employee, made canonical: "Clients/Acme/Profile" →
 * "Clients/Acme/Profile.md". Null when it cannot be a page of the wiki (empty, too long,
 * "..", a backslash, a control character or an absolute path).
 */
export function normalizeWikiPath(raw: string): string | null {
  let p = raw.trim().replace(/^\.\//, "");
  if (p.startsWith("[[") && p.endsWith("]]")) p = p.slice(2, -2).split("|")[0];
  if (!p || p.length > 400 || p.startsWith("/") || p.includes("\\") || /[\u0000-\u001f]/.test(p)) return null;
  const segments = p.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  return p.toLowerCase().endsWith(".md") ? p : `${p}.md`;
}

/** The page at a path: the exact path, else the one path that matches ignoring case. */
export function findPage<T extends { path: string }>(pages: readonly T[], path: string): T | null {
  const exact = pages.find((p) => p.path === path);
  if (exact) return exact;
  const loose = pages.filter((p) => p.path.toLowerCase() === path.toLowerCase());
  return loose.length === 1 ? loose[0] : null;
}

/** The client folder a client-wiki path is in: "Clients/<folder>/…" → folder; null for anything else. */
export function clientFolderOf(path: string): string | null {
  const m = /^Clients\/([^/]+)\/.+\.md$/i.exec(path);
  return m ? m[1] : null;
}

export interface SearchDoc {
  path: string;
  title: string;
  type: string;
  /** The text searched besides the title; empty to search the title only. */
  body: string;
}

export interface SearchHit {
  path: string;
  title: string;
  type: string;
  snippet: string;
}

const words = (q: string) => [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))];

/** Page text without frontmatter, for searching and snippets. */
export const pageBody = (markdown: string) => splitFrontmatter(markdown).body;

/**
 * Pages that contain every word of the query (title or text, ignoring case), best first:
 * the whole query in the title, then each word in the title, then the whole query in the
 * text and how often the words occur. Ties go by path.
 */
export function searchWiki(docs: readonly SearchDoc[], query: string, limit: number = SEARCH_LIMIT.default): SearchHit[] {
  const q = query.trim().toLowerCase();
  const ws = words(q);
  if (!ws.length) return [];
  const hits: (SearchHit & { score: number })[] = [];
  for (const d of docs) {
    const title = d.title.toLowerCase();
    const body = d.body.toLowerCase();
    if (!ws.every((w) => title.includes(w) || body.includes(w))) continue;
    let score = 0;
    if (title.includes(q)) score += 100;
    score += ws.filter((w) => title.includes(w)).length * 20;
    if (ws.length > 1 && body.includes(q)) score += 10;
    for (const w of ws) score += Math.min(count(body, w), 10);
    hits.push({ path: d.path, title: d.title, type: d.type, snippet: snippet(d.body, q, ws) || d.title, score });
  }
  return hits
    .sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, Math.max(1, Math.min(limit, SEARCH_LIMIT.max)))
    .map((h) => ({ path: h.path, title: h.title, type: h.type, snippet: h.snippet }));
}

function count(hay: string, needle: string): number {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** About SNIPPET characters of text around the first place the query (or else its first word found) occurs, on one line. */
export function snippet(body: string, query: string, ws: readonly string[] = words(query)): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  let at = lower.indexOf(query.trim().toLowerCase());
  let len = query.trim().length;
  if (at === -1) {
    const w = ws.find((x) => lower.includes(x));
    if (!w) return "";
    at = lower.indexOf(w);
    len = w.length;
  }
  const start = Math.max(0, at - Math.floor((SNIPPET - len) / 2));
  const end = Math.min(flat.length, start + SNIPPET);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Philippine mobile numbers as people type them: 09171234567, +63 917 123 4567, 0917-123-4567. */
const MOBILE = /(?:\+?63|\b0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g;

/** Text without email addresses or mobile numbers (the AI employee's copy of first-contact notes). */
export const scrubContact = (s: string) => s.replace(EMAIL, "[email withheld]").replace(MOBILE, "[mobile withheld]");
