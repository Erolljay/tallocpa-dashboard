import { describe, expect, it } from "vitest";
import { cell, frontmatter, pagePath, redactTins, safeName, splitFrontmatter, wikilink, wikilinkTargets } from "./markdown";

describe("frontmatter", () => {
  it("writes every value as JSON, valid YAML whatever the text", () => {
    const fm = frontmatter({ title: 'Fee schedule: "2027" #1', generated: "2026-11-29", year: 2027, draft: false, tags: ["firm-wiki", "fees"], skipped: undefined });
    expect(fm).toBe('---\ntitle: "Fee schedule: \\"2027\\" #1"\ngenerated: "2026-11-29"\nyear: 2027\ndraft: false\ntags: ["firm-wiki","fees"]\n---\n');
  });
  it("refuses keys YAML would need quoting for", () => {
    expect(() => frontmatter({ "bad key": "x" })).toThrow(/Bad frontmatter key/);
  });
});

describe("safeName", () => {
  it("drops characters file systems and wikilinks cannot carry", () => {
    expect(safeName('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).toBe("a b c d e f g h i j k l m n");
    expect(safeName("Non-stock, non-profit (incl. schools)")).toBe("Non-stock, non-profit (incl. schools)");
    expect(safeName("  ..hidden. ")).toBe("hidden");
    expect(safeName("tab\there")).toBe("tab here");
    expect(safeName("")).toBe("Untitled");
    expect(safeName("CON")).toBe("CON_");
    expect(safeName("x".repeat(300))).toHaveLength(100);
  });
  it("builds page paths from safe segments", () => {
    expect(pagePath("Deadlines", "1601-C")).toBe("Deadlines/1601-C.md");
    expect(pagePath("A/B", "c")).toBe("A B/c.md");
  });
});

describe("wikilink", () => {
  it("links by full path and adds a label only when it differs", () => {
    expect(wikilink("Deadlines/1601-C.md")).toBe("[[Deadlines/1601-C]]");
    expect(wikilink("Deadlines/1601-C.md", "1601-C")).toBe("[[Deadlines/1601-C]]");
    expect(wikilink("Docs/ai-desks/taskman/README.md", "`Taskman` [desk]")).toBe("[[Docs/ai-desks/taskman/README|Taskman desk]]");
    expect(wikilinkTargets("See [[A/B|x]], [[C#Head]], [[D]] and | [[E\\|in a table]] |")).toEqual(["A/B", "C", "D", "E"]);
    expect(wikilinkTargets("```\nMarkdown with [[links]]\n```\nand `[[code]]` but [[Real]]")).toEqual(["Real"]);
  });
});

describe("helpers", () => {
  it("escapes table cells", () => {
    expect(cell("a|b\nc")).toBe("a\\|b c");
    expect(cell(null)).toBe("—");
  });
  it("masks TIN-shaped numbers", () => {
    expect(redactTins("TIN 123-456-789-00000 and 123-456-789.")).toBe("TIN XXX-XXX-XXX and XXX-XXX-XXX.");
    expect(redactTins("2026-11-29, 1601-C")).toBe("2026-11-29, 1601-C");
  });
  it("splits a file's own frontmatter", () => {
    expect(splitFrontmatter("---\nname: x\n---\n# T\n")).toEqual({ header: "name: x", body: "# T\n" });
    expect(splitFrontmatter("# T\n")).toEqual({ header: null, body: "# T\n" });
  });
});
