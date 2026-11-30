import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCard } from "./cards";
import { parseBlocks, parseInline } from "./markdown";

describe("parseBlocks", () => {
  it("reads headings, paragraphs, lists, tables, quotes and rules", () => {
    const md = [
      "# Title",
      "",
      "A paragraph",
      "on two lines.",
      "",
      "- one",
      "  carried on",
      "  - nested",
      "- two",
      "",
      "1. first",
      "2. second",
      "",
      "| A | B |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "> quoted",
      "> more",
      "",
      "---",
    ].join("\n");
    expect(parseBlocks(md)).toEqual([
      { kind: "heading", level: 1, text: "Title" },
      { kind: "paragraph", text: "A paragraph on two lines." },
      { kind: "list", ordered: false, items: [{ text: "one carried on", children: [{ text: "nested", children: [] }] }, { text: "two", children: [] }] },
      { kind: "list", ordered: true, items: [{ text: "first", children: [] }, { text: "second", children: [] }] },
      { kind: "table", head: ["A", "B"], rows: [["1", "2"]] },
      { kind: "quote", text: "quoted\nmore" },
      { kind: "rule" },
    ]);
  });

  it("reads every card in docs/bir-audit-rules without losing text", () => {
    const dir = path.resolve(import.meta.dirname, "../../../docs/bir-audit-rules");
    for (const f of readdirSync(dir).filter((n) => n !== "README.md")) {
      const { body } = parseCard(readFileSync(path.join(dir, f), "utf8"));
      const blocks = parseBlocks(body);
      expect(blocks[0], f).toMatchObject({ kind: "heading", level: 1 });
      const words = (s: string) => s.replace(/^\s*\d+\.\s/gm, "").replace(/[|>#*`\-\s]+/g, "");
      const kept = blocks
        .map((b) => (b.kind === "list" ? b.items.flatMap((x) => [x.text, ...x.children.map((c) => c.text)]).join("") : b.kind === "table" ? [...b.head, ...b.rows.flat()].join("") : "text" in b ? b.text : ""))
        .join("");
      expect(words(kept), f).toBe(words(body));
    }
  });
});

describe("parseInline", () => {
  it("reads bold, italic, code and links", () => {
    expect(parseInline("a **b `c`** *d* `e` [f](https://x.test/p) g")).toEqual([
      { kind: "text", text: "a " },
      { kind: "strong", children: [{ kind: "text", text: "b " }, { kind: "code", text: "c" }] },
      { kind: "text", text: " " },
      { kind: "em", children: [{ kind: "text", text: "d" }] },
      { kind: "text", text: " " },
      { kind: "code", text: "e" },
      { kind: "text", text: " " },
      { kind: "link", href: "https://x.test/p", children: [{ kind: "text", text: "f" }] },
      { kind: "text", text: " g" },
    ]);
  });

  it("links bare http(s) addresses and drops trailing punctuation", () => {
    expect(parseInline("See https://bir.test/a%20b.pdf.")).toEqual([
      { kind: "text", text: "See " },
      { kind: "link", href: "https://bir.test/a%20b.pdf", children: [{ kind: "text", text: "https://bir.test/a%20b.pdf" }] },
      { kind: "text", text: "." },
    ]);
  });

  it("never makes a link of anything but http(s), and keeps HTML as text", () => {
    expect(parseInline("[x](javascript:alert(1))")).toEqual([{ kind: "text", text: "x" }, { kind: "text", text: ")" }]);
    expect(parseInline("<script>alert(1)</script>")).toEqual([{ kind: "text", text: "<script>alert(1)</script>" }]);
  });
});
