/**
 * A small Markdown reader for the BIR Audit Rules cards (headings, paragraphs, lists one
 * level deep, tables, quotes, rules, and bold / italic / code / links inline). It
 * returns plain data that a React component renders as elements, so a card's text can
 * never inject HTML: raw HTML in the source stays literal text, and only http(s) links
 * become links.
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: Inline[] }
  | { kind: "em"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] };

export interface ListItem {
  text: string;
  children: ListItem[];
}

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: ListItem[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "quote"; text: string }
  | { kind: "code"; text: string }
  | { kind: "rule" };

const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/;
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isTableSep = (line: string | undefined) => !!line && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

/** Splits Markdown into blocks. */
export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }

    if (line.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) body.push(lines[i++]);
      i++;
      out.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ kind: "heading", level: Math.min(h[1].length, 4) as 1 | 2 | 3 | 4, text: h[2].trim() });
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push({ kind: "rule" }); i++; continue; }
    if (line.trim().startsWith("|") && isTableSep(lines[i + 1])) {
      const head = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      out.push({ kind: "table", head, rows });
      continue;
    }
    if (line.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) body.push(lines[i++].replace(/^>\s?/, ""));
      out.push({ kind: "quote", text: body.join("\n").trim() });
      continue;
    }
    const first = ITEM.exec(line);
    if (first && first[1].length === 0) {
      const ordered = first[2] !== undefined;
      const items: ListItem[] = [];
      let last: ListItem | null = null;
      while (i < lines.length) {
        const l = lines[i];
        if (l.trim() === "") {
          // A blank line ends the list unless another item of the same list follows.
          const next = ITEM.exec(lines[i + 1] ?? "");
          if (next && next[1].length === 0 && (next[2] !== undefined) === ordered) { i++; continue; }
          break;
        }
        const m = ITEM.exec(l);
        if (m && m[1].length === 0) {
          if ((m[2] !== undefined) !== ordered) break;
          last = { text: m[3], children: [] };
          items.push(last);
        } else if (m && m[1].length >= 2 && items.length) {
          last = { text: m[3], children: [] };
          items[items.length - 1].children.push(last);
        } else if (/^\s+\S/.test(l) && last) {
          last.text += ` ${l.trim()}`;
        } else break;
        i++;
      }
      out.push({ kind: "list", ordered, items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !/^(#{1,6}\s|>|```)/.test(lines[i]) && !(ITEM.exec(lines[i])?.[1] === "") && !(lines[i].trim().startsWith("|") && isTableSep(lines[i + 1]))) {
      para.push(lines[i++].trim());
    }
    if (para.length === 0) { para.push(line.trim()); i++; }
    out.push({ kind: "paragraph", text: para.join(" ") });
  }
  return out;
}

const SAFE_HREF = /^https?:\/\/[^\s<>"']+$/i;

/** Splits a line of text into inline pieces. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => { if (buf) { out.push({ kind: "text", text: buf }); buf = ""; } };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^`([^`]+)`/.exec(rest))) {
      flush(); out.push({ kind: "code", text: m[1] }); i += m[0].length; continue;
    }
    if ((m = /^\*\*(.+?)\*\*/.exec(rest))) {
      flush(); out.push({ kind: "strong", children: parseInline(m[1]) }); i += m[0].length; continue;
    }
    if ((m = /^\*([^*\s][^*]*?)\*/.exec(rest))) {
      flush(); out.push({ kind: "em", children: parseInline(m[1]) }); i += m[0].length; continue;
    }
    if ((m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest))) {
      flush();
      if (SAFE_HREF.test(m[2])) out.push({ kind: "link", href: m[2], children: parseInline(m[1]) });
      else out.push(...parseInline(m[1]));
      i += m[0].length;
      continue;
    }
    if ((m = /^https?:\/\/[^\s<>"')]+/.exec(rest)) && (i === 0 || /[\s(]/.test(text[i - 1]))) {
      flush();
      const href = m[0].replace(/[.,;:]+$/, "");
      out.push({ kind: "link", href, children: [{ kind: "text", text: href }] });
      i += href.length;
      continue;
    }
    buf += text[i++];
  }
  flush();
  return out;
}
