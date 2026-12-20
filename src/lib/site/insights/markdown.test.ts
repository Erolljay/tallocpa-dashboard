import { describe, expect, it } from "vitest";
import { formatPostDate, inlineText, parseInline, parseMarkdown, parsePost, safeHref, splitFrontmatter, tagSlug } from "./markdown";

const POST = `---
title: Plain title
date: 2027-01-05
summary: "One line: with a colon"
tags: [BIR, Payroll]
source: DMD weekly tax update
issuances:
  - RR No. 1-2027, short title
  - RMC No. 2-2027
---

Intro **bold** and *italic*.

## What changed
- one
- two
`;

describe("Insights posts", () => {
  it("reads frontmatter: plain, quoted, inline lists, block lists and booleans", () => {
    const { data, body } = splitFrontmatter(`${POST.replace("---\n\n", "draft: true\n---\n\n")}`);
    expect(data.title).toBe("Plain title");
    expect(data.summary).toBe("One line: with a colon");
    expect(data.tags).toEqual(["BIR", "Payroll"]);
    expect(data.issuances).toEqual(["RR No. 1-2027, short title", "RMC No. 2-2027"]);
    expect(data.draft).toBe(true);
    expect(body.trim().startsWith("Intro")).toBe(true);
  });

  it("parses a whole post with defaults for the optional fields", () => {
    const post = parsePost("plain-title.md", POST);
    expect(post.slug).toBe("plain-title");
    expect(post.sample).toBe(false);
    expect(post.draft).toBe(false);
    expect(post.blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "list"]);
  });

  it("refuses a bad file name, a reserved one, or missing fields", () => {
    expect(() => parsePost("Plain Title.md", POST)).toThrow(/file name/);
    expect(() => parsePost("tags.md", POST)).toThrow(/file name/);
    expect(() => parsePost("card.md", POST)).toThrow(/file name/);
    expect(() => parsePost("x.md", POST.replace("date: 2027-01-05\n", ""))).toThrow(/date/);
    expect(() => parsePost("x.md", POST.replace("tags: [BIR, Payroll]", "tags: []"))).toThrow(/tag/);
    expect(() => parsePost("x.md", "no frontmatter")).toThrow(/frontmatter/);
  });

  it("splits off the issuance's full text and checks the picture and PDF fields", () => {
    const withText = POST.replace("tags: [BIR, Payroll]", "tags: [BIR]\nimage: /insights/images/ewt.jpg\nimageAlt: A chart\nissuancePdf: /insights/issuances/rr-1-2027.pdf\nofficialUrl: https://bir.gov.ph/rr-1-2027")
      .concat("\n<!-- full text -->\n\nSECTION 1. Scope.\n");
    const post = parsePost("with-text.md", withText);
    expect(post.blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "list"]);
    expect(post.fullText.map((b) => b.type)).toEqual(["paragraph"]);
    expect(post.image).toBe("/insights/images/ewt.jpg");
    expect(post.issuancePdf).toBe("/insights/issuances/rr-1-2027.pdf");
    expect(parsePost("plain.md", POST).fullText).toEqual([]);
    const noteOnly = parsePost("note-only.md", `${POST}\n<!-- full text -->\n\n<!--\n**[Note for the editor]**\n-->\n`);
    expect(noteOnly.fullText).toEqual([]);
    expect(() => parsePost("x.md", POST.replace("tags: [BIR, Payroll]", "tags: [BIR]\nimage: /insights/images/ewt.jpg"))).toThrow(/imageAlt/);
    expect(() => parsePost("x.md", POST.replace("tags: [BIR, Payroll]", "tags: [BIR]\nimage: https://example.com/a.jpg\nimageAlt: A"))).toThrow(/image/);
    expect(() => parsePost("x.md", POST.replace("tags: [BIR, Payroll]", "tags: [BIR]\nissuancePdf: /insights/issuances/RR 1.pdf"))).toThrow(/issuancePdf/);
  });

  it("parses inline marks and keeps only safe links", () => {
    expect(parseInline("a **b** *c* `d`")).toEqual([
      { type: "text", value: "a " },
      { type: "strong", children: [{ type: "text", value: "b" }] },
      { type: "text", value: " " },
      { type: "em", children: [{ type: "text", value: "c" }] },
      { type: "text", value: " " },
      { type: "code", value: "d" },
    ]);
    expect(parseInline("[ok](https://bir.gov.ph/x)")[0]).toMatchObject({ type: "link", href: "https://bir.gov.ph/x" });
    expect(parseInline("[home](/contact)")[0]).toMatchObject({ type: "link", href: "/contact" });
    expect(parseInline("[bad](javascript:alert(1))").some((n) => n.type === "link")).toBe(false);
    expect(safeHref("http://example.com")).toBe(false);
    expect(safeHref("//evil.example")).toBe(false);
  });

  it("parses headings, ordered lists, quotes and list continuation lines", () => {
    const blocks = parseMarkdown("# Top\n### Sub\n1. first\n   carries on\n2. second\n\n> quoted\n> more\n\nText");
    expect(blocks.map((b) => b.type)).toEqual(["heading", "heading", "list", "quote", "paragraph"]);
    expect(blocks[0]).toMatchObject({ level: 2 });
    expect(blocks[1]).toMatchObject({ level: 3 });
    const list = blocks[2];
    expect(list.type === "list" && list.ordered && inlineText(list.items[0])).toBe("first carries on");
    const quote = blocks[3];
    expect(quote.type === "quote" && inlineText(quote.children)).toBe("quoted more");
  });

  it("makes tag addresses and readable dates", () => {
    expect(tagSlug("Firm news")).toBe("firm-news");
    expect(tagSlug("Pag-IBIG")).toBe("pag-ibig");
    expect(formatPostDate("2026-12-20")).toBe("December 20, 2026");
  });
});
