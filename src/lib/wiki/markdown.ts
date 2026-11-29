/**
 * Markdown helpers for the Obsidian vaults (docs/SECOND-MEMORY.md §4): YAML
 * frontmatter, safe file names and [[wikilinks]]. Pure: no I/O.
 */

/** One generated vault page. `path` is relative to the vault root and ends in ".md". */
export interface WikiPage {
  path: string;
  markdown: string;
}

export type FrontmatterValue = string | number | boolean | null | readonly string[];

/**
 * YAML frontmatter. Every value is written as JSON (a string in double quotes, a
 * number, true/false, null or a flow list), which is always valid YAML, so a title
 * with a colon or a quote cannot break it.
 */
export function frontmatter(fields: Record<string, FrontmatterValue | undefined>): string {
  const lines = Object.entries(fields)
    .filter((e): e is [string, FrontmatterValue] => e[1] !== undefined)
    .map(([k, v]) => {
      if (!/^[a-z][a-z0-9_]*$/.test(k)) throw new Error(`Bad frontmatter key: ${k}`);
      return `${k}: ${JSON.stringify(v)}`;
    });
  return `---\n${lines.join("\n")}\n---\n`;
}

/** Characters Obsidian, Windows, macOS or a wikilink cannot carry in a file name (control characters are dropped too). */
const UNSAFE = /[\\/:*?"<>|#^[\]{}]/g;

/**
 * A file or folder name that is safe on every OS and inside a [[wikilink]]:
 * unsafe characters dropped, spaces collapsed, no leading dot or trailing dot/space,
 * at most 100 characters, never empty.
 */
export function safeName(raw: string): string {
  const s = Array.from(raw.normalize("NFC"), (c) => (c.charCodeAt(0) < 32 ? " " : c))
    .join("")
    .replace(UNSAFE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "")
    .slice(0, 100)
    .trim();
  if (s === "") return "Untitled";
  // Names Windows reserves for devices.
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s;
}

/** A page path from folder and title segments: `pagePath("Deadlines", "1601-C")` → "Deadlines/1601-C.md". */
export function pagePath(...segments: string[]): string {
  return `${segments.map(safeName).join("/")}.md`;
}

/** The link target of a page: its path without ".md" (full paths, so README.md in two folders never collide). */
export const linkTarget = (path: string) => path.replace(/\.md$/, "");

/** `[[Folder/Page|Label]]`, or `[[Folder/Page]]` when the label is the page name. */
export function wikilink(path: string, label?: string): string {
  const target = linkTarget(path);
  const clean = label?.replace(/[[\]|`]/g, "").trim();
  const base = target.split("/").pop();
  return clean && clean !== base ? `[[${target}|${clean}]]` : `[[${target}]]`;
}

/**
 * Every [[wikilink]] target in a page (heading and alias parts removed). Inside a
 * table the alias bar is escaped (`[[Page\|Label]]`), as Obsidian expects there.
 * Links inside code are not links, so they are skipped.
 */
export function wikilinkTargets(markdown: string): string[] {
  // Code is not linked: fenced blocks and inline code are left out.
  const prose = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "").replace(/`[^`\n]*`/g, "");
  return [...prose.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map((m) => m[1].replace(/\\$/, "").trim());
}

/** A Markdown table cell: pipes escaped, line breaks flattened. */
export const cell = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "—" : String(v).replace(/\|/g, "\\|").replace(/\r?\n/g, " "));

/** A Markdown table. */
export function table(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return [`| ${headers.map(cell).join(" | ")} |`, `|${headers.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
}

/** TIN-shaped numbers (000-000-000, with or without the branch code). */
export const TIN_PATTERN = /\b\d{3}-\d{3}-\d{3}(?:-\d{3,5})?\b/g;

/**
 * Masks anything shaped like a TIN. The Firm Wiki holds no client data; this is a
 * last guard for an example in a firm document (e.g. a sample email in a desk SOP).
 */
export const redactTins = (markdown: string) => markdown.replace(TIN_PATTERN, "XXX-XXX-XXX");

/**
 * Splits a Markdown file's own frontmatter (a SKILL.md header) from its body. The
 * header is kept as YAML text, not parsed: it is shown in a code block on the page.
 */
export function splitFrontmatter(markdown: string): { header: string | null; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  return m ? { header: m[1], body: markdown.slice(m[0].length) } : { header: null, body: markdown };
}
