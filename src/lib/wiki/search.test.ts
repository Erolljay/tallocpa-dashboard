import { describe, expect, it } from "vitest";
import { frontmatter } from "./markdown";
import { clientFolderOf, findPage, normalizeWikiPath, pageMeta, scrubContact, SEARCH_LIMIT, searchWiki, snippet, type SearchDoc } from "./search";

const doc = (path: string, title: string, body: string, type = "page"): SearchDoc => ({ path, title, type, body });

describe("wiki paths", () => {
  it("adds .md, keeps folders, and reads a [[wikilink]]", () => {
    expect(normalizeWikiPath("Clients/Acme/Profile")).toBe("Clients/Acme/Profile.md");
    expect(normalizeWikiPath(" ./AI/House rules.md ")).toBe("AI/House rules.md");
    expect(normalizeWikiPath("[[Clients/Acme/Notes|Notes]]")).toBe("Clients/Acme/Notes.md");
  });

  it("refuses anything that cannot be a page of the vault", () => {
    for (const bad of ["", "   ", "../.env", "Clients/../secret", "/etc/passwd", "Clients//Acme", "a\\b", "Clients/Acme/\u0000x", "x".repeat(401)]) expect(normalizeWikiPath(bad), bad).toBeNull();
  });

  it("finds a page exactly, or by the one path that matches ignoring case", () => {
    const pages = [{ path: "Clients/Acme/Notes.md" }, { path: "A/x.md" }, { path: "A/X.md" }];
    expect(findPage(pages, "clients/acme/notes.md")).toEqual({ path: "Clients/Acme/Notes.md" });
    expect(findPage(pages, "A/X.md")).toEqual({ path: "A/X.md" });
    expect(findPage(pages, "a/x.md")).toBeNull();
    expect(findPage(pages, "Nope.md")).toBeNull();
  });

  it("tells the client folder of a client page", () => {
    expect(clientFolderOf("Clients/Acme Corp/Books/2026-01.md")).toBe("Acme Corp");
    expect(clientFolderOf("Clients/Clients.md")).toBeNull();
    expect(clientFolderOf("Home.md")).toBeNull();
  });
});

describe("page meta", () => {
  it("reads the title and type from the frontmatter", () => {
    const md = `${frontmatter({ title: 'A "quoted": title', type: "client-brief" })}\n# Body`;
    expect(pageMeta({ path: "Clients/A/Client Brief.md", markdown: md })).toEqual({ title: 'A "quoted": title', type: "client-brief" });
    expect(pageMeta({ path: "Docs/x.md", markdown: "# No header" })).toEqual({ title: "x", type: "page" });
  });
});

describe("searchWiki", () => {
  const docs = [
    doc("Clients/A/Notes.md", "Notes", "Prefers Viber. Sends receipts late every month."),
    doc("Clients/A/Client Brief.md", "Client Brief", "Wants clean books. Prefers Viber for quick questions."),
    doc("AI/House rules.md", "House rules", "1. You prepare; people decide. Viber is not mentioned here."),
    doc("Clients/A/Books/2026-01.md", "Books, January 2026", ""),
  ];

  it("ranks title matches first, then by how often the words occur, then by path", () => {
    expect(searchWiki(docs, "house rules").map((h) => h.path)).toEqual(["AI/House rules.md"]);
    expect(searchWiki(docs, "VIBER").map((h) => h.path)).toEqual(["AI/House rules.md", "Clients/A/Client Brief.md", "Clients/A/Notes.md"]);
    expect(searchWiki(docs, "notes").map((h) => h.path)[0]).toBe("Clients/A/Notes.md");
  });

  it("needs every word, and finds a title-only page by its title", () => {
    expect(searchWiki(docs, "viber late").map((h) => h.path)).toEqual(["Clients/A/Notes.md"]);
    expect(searchWiki(docs, "books january").map((h) => h.path)).toEqual(["Clients/A/Books/2026-01.md"]);
    expect(searchWiki(docs, "nothing here at all")).toEqual([]);
    expect(searchWiki(docs, "   ")).toEqual([]);
  });

  it("caps the results", () => {
    const many = Array.from({ length: 40 }, (_, i) => doc(`P/${String(i).padStart(2, "0")}.md`, `Page ${i}`, "tax"));
    expect(searchWiki(many, "tax")).toHaveLength(SEARCH_LIMIT.default);
    expect(searchWiki(many, "tax", 100)).toHaveLength(SEARCH_LIMIT.max);
    expect(searchWiki(many, "tax", 3).map((h) => h.path)).toEqual(["P/00.md", "P/01.md", "P/02.md"]);
  });
});

describe("snippet", () => {
  it("shows the text around the match on one line, with ellipses when cut", () => {
    const body = `${"x ".repeat(200)}Prefers\nViber for questions. ${"y ".repeat(200)}`;
    const s = snippet(body, "prefers viber");
    expect(s).toMatch(/^….*Prefers Viber for questions.*…$/);
    expect(s.length).toBeLessThanOrEqual(202);
    expect(snippet("Short text.", "short")).toBe("Short text.");
    expect(snippet("Only the second word: late.", "viber late")).toBe("Only the second word: late.");
    expect(snippet("Nothing.", "absent")).toBe("");
  });
});

describe("scrubContact", () => {
  it("leaves out email addresses and Philippine mobile numbers", () => {
    expect(scrubContact("Call 09171234567, +63 917 123 4567 or 0917-123-4567; mail ana.cruz@example.com.")).toBe(
      "Call [mobile withheld], [mobile withheld] or [mobile withheld]; mail [email withheld].",
    );
    expect(scrubContact("TIN 123-456-789-000, 12 employees")).toBe("TIN 123-456-789-000, 12 employees");
  });
});
