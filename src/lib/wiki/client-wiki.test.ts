import { describe, expect, it } from "vitest";
import { EMPTY_BRIEF } from "@/lib/clients/brief";
import {
  buildClientWiki,
  buildClientWikiIndex,
  buildClientWikiPage,
  BOOKS_WITHHELD,
  CLIENT_WIKI_HOME,
  CLIENT_WIKI_NOTICE,
  CLIENTS_INDEX_PATH,
  clientFolders,
  clientIndexPath,
  clientWikiPagePaths,
  meetingInScope,
  type ClientWikiInput,
} from "./client-wiki";
import { fixture, meeting } from "./client-wiki.fixture";
import { linkTarget, safeName, wikilinkTargets, type WikiPage } from "./markdown";

const FOLDER = safeName("ABC Trading: Corp?");
const at = (...s: string[]) => `Clients/${FOLDER}/${s.join("/")}.md`;

/** Checks a vault: safe unique names, parseable frontmatter, every link resolving. */
function checkVault(pages: WikiPage[]) {
  const paths = pages.map((p) => p.path);
  const targets = new Set(paths.map(linkTarget));
  expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
  for (const p of paths) {
    expect(p).toMatch(/\.md$/);
    for (const seg of linkTarget(p).split("/")) expect(seg).toBe(safeName(seg));
  }
  for (const p of pages) {
    const m = /^---\n([\s\S]*?)\n---\n/.exec(p.markdown);
    expect(m, p.path).not.toBeNull();
    const fields = Object.fromEntries(
      m![1].split("\n").map((line) => {
        const i = line.indexOf(": ");
        return [line.slice(0, i), JSON.parse(line.slice(i + 2))];
      }),
    );
    expect(fields.vault).toBe("client-wiki");
    expect(fields.generated).toBe("2026-11-30");
    expect(fields.tags).toContain("client-wiki");
    expect(p.markdown).toContain(CLIENT_WIKI_NOTICE);
    for (const t of wikilinkTargets(p.markdown)) expect(targets.has(t), `${p.path} → [[${t}]]`).toBe(true);
  }
}

describe("buildClientWiki", () => {
  const input = fixture();
  const pages = buildClientWiki(input);
  const byPath = new Map(pages.map((p) => [p.path, p.markdown]));

  it("builds the §5 layout for one client", () => {
    expect(pages.map((p) => p.path)).toEqual([
      clientIndexPath(FOLDER),
      at("Client Brief"),
      at("Profile"),
      at("Deadlines"),
      at("Requests"),
      at("Notes"),
      at("Audit Risk"),
      at("Timeline"),
      at("Kick-off Agenda"),
      at("Registrations"),
      at("Filings", "2026-09 1601-EQ"),
      at("Filings", "2026-09 2550Q"),
      at("Filings", "2026-09 2550Q amended 1"),
      at("Books", "2025-01"),
      at("Books", "2026-09"),
      at("Books", "2026-10"),
      at("Meetings", "2026-11-20 Kickoff"),
      at("Meetings", "2026-11-25 Store opening"),
      at("Audit Cases", "2025"),
      at("Registrations", "2025-01-05 Annual renewal"),
      at("Registrations", "2026-06-01 BIR update SEC amendment"),
      at("Registrations", "2026-11-02 New business"),
    ]);
    expect(clientWikiPagePaths(input).map((r) => r.path)).toEqual(pages.map((p) => p.path));
    expect(clientIndexPath(FOLDER)).toBe(`Clients/${FOLDER}/${FOLDER}.md`);
  });

  it("links resolve, names are safe and every page has frontmatter, back-links and the notice", () => {
    checkVault([...buildClientWikiIndex([{ name: input.client.name, code: input.client.code, status: "Active" }], input.generatedOn), ...pages]);
    for (const p of pages) {
      expect(p.markdown).toContain('client_code: "C-0001"');
      expect(p.markdown).toContain("[[Home|Home]]".replace("|Home", ""));
      if (p.path !== clientIndexPath(FOLDER)) expect(p.markdown).toContain(`[[${linkTarget(clientIndexPath(FOLDER))}|ABC Trading: Corp?]]`);
    }
  });

  it("never carries rejected, draft or court-flagged meetings", () => {
    const all = pages.map((p) => p.markdown).join("\n");
    for (const s of ["REJECTED-SECRET", "DRAFT-SECRET", "FLAGGED-SECRET", "UNFLAGGED-SECRET", "Creditors meeting", "Rejected minutes", "Draft minutes"]) expect(all).not.toContain(s);
    expect(all).toContain("Cleared by the Owner.");
    expect(meetingInScope(meeting({ status: "accepted", courtFlag: true, cleared: false }))).toBe(false);
  });

  it("books pages carry month totals and notes, never entries", () => {
    const sep = byPath.get(at("Books", "2026-09"))!;
    expect(sep).toContain("₱30,000.00");
    expect(sep).toContain("Note on the September month.");
    expect(sep).toContain("Locked");
    expect(sep).not.toContain("JV-12");
    expect(byPath.get(at("Books", "2025-01"))).toContain("No totals");
    // The entry note sits on Notes, with its label.
    expect(byPath.get(at("Notes"))).toContain("on entry JV-12");
  });

  it("puts each note on its page, pinned client notes first", () => {
    const notes = byPath.get(at("Notes"))!;
    expect(notes.indexOf("Always sends 2307s late.")).toBeLessThan(notes.indexOf("Reclassed JV-12"));
    expect(notes).not.toContain("Note on the return.");
    expect(byPath.get(at("Filings", "2026-09 2550Q"))).toContain("Note on the return.");
    expect(byPath.get(at("Requests"))).toContain("Note on the request.");
  });

  it("shows a filing's status, dates, references, proof and BIR mail", () => {
    const f = byPath.get(at("Filings", "2026-09 2550Q"))!;
    for (const s of ["Filed & paid", "REF-1", "PAY-1", "2026-10-20", "Proof of payment: proof.pdf", "UB-77", "Filing confirmation 2550Q", "moved from 2026-10-25", "₱12,500.50"]) expect(f).toContain(s);
  });

  it("lists deadlines as stored: overdue, upcoming, filed and audit", () => {
    const d = byPath.get(at("Deadlines"))!;
    const overdue = d.slice(d.indexOf("## Overdue"), d.indexOf("## Upcoming"));
    expect(overdue).toContain("1601-EQ 2026-Q3");
    expect(d.slice(d.indexOf("## Upcoming"), d.indexOf("## Recently filed"))).toContain("2027-01-31");
    expect(d).toContain("Records for the eLA");
    // An upcoming untouched return stays on Deadlines without a page of its own.
    expect(pages.some((p) => p.path.includes("2026-12 1601-EQ"))).toBe(false);
  });

  it("keeps the client's own TIN and the brief, and never turns typed text into a link", () => {
    expect(byPath.get(at("Profile"))).toContain("123-456-789-00000");
    const brief = byPath.get(at("Client Brief"))!;
    expect(brief).toContain("Clean VAT returns.");
    expect(wikilinkTargets(brief)).not.toContain("Some Page");
    expect(brief).toContain("6150 Communication");
    expect(byPath.get(at("Audit Risk"))).toContain("Price war with the mall store.");
  });

  it("leaves no Obsidian comment (%%) from typed text", () => {
    expect(byPath.get(at("Notes"))).toContain("Discount 10%\\% %\\%\\% if paid early.");
    for (const p of pages) expect(p.markdown, p.path).not.toContain("%%");
  });

  it("is deterministic, whatever order the rows come in", () => {
    const again = fixture();
    again.filings.reverse();
    again.notes.reverse();
    again.meetings.reverse();
    again.books.reverse();
    again.requests.reverse();
    again.registrations.reverse();
    for (const k of again.registrations) k.steps.reverse();
    expect(buildClientWiki(again)).toEqual(pages);
    expect(buildClientWiki(fixture())).toEqual(pages);
  });

  it("builds a single page for wiki_read", () => {
    expect(buildClientWikiPage(input, at("Timeline"))?.markdown).toBe(byPath.get(at("Timeline")));
    expect(buildClientWikiPage(input, at("Nope"))).toBeNull();
  });

  it("builds a client with nothing yet", () => {
    const empty: ClientWikiInput = {
      ...fixture(),
      engagements: [], industries: [], benchmarkLine: null, brief: { sections: EMPTY_BRIEF, version: 0, savedAt: null, savedBy: null }, coaRules: [],
      benchmarkCheck: null, benchmarkCheckError: "No books for 2025.", riskCheck: null, riskCheckError: "No books for 2025.", obligations: [], filings: [], birMail: [], books: [],
      requests: [], meetings: [], notes: [], firstContact: [], auditCases: [], kickoffScripts: [], registrations: [],
    };
    const p = buildClientWiki(empty);
    expect(p).toHaveLength(8);
    checkVault([...buildClientWikiIndex([{ name: empty.client.name, code: empty.client.code, status: "Active" }], empty.generatedOn), ...p]);
  });
});

describe("registration cases", () => {
  const input = fixture();
  const pages = buildClientWiki(input);
  const byPath = new Map(pages.map((p) => [p.path, p.markdown]));
  const open = byPath.get(at("Registrations", "2026-11-02 New business"))!;
  /** The routing slip's rows, cells split (escaped pipes kept inside their cell). */
  const slipRows = (md: string) =>
    md
      .slice(md.indexOf("## Routing slip"), md.indexOf("Total government fees"))
      .split("\n")
      .filter((l) => /^\| \d+ \|/.test(l))
      .map((l) => l.slice(2, -2).split(/ (?<!\\)\| /));

  it("shows the case: kind, status, opened and closed with who, target, days open, waiting on, notes", () => {
    for (const s of ["| Case | New business |", "| Status | Open |", "| Opened | 2026-11-02 09:00 by Owner |", "| Target date | 2026-11-28 (passed) |", "| Days open | 28 (as of 2026-11-30) |", "| Steps done | 2 of 4", "| Waiting on | The client |", "Rush: the client signs a lease on 1 December.", "| Details | City / municipality: Iloilo City |"]) {
      expect(open).toContain(s);
    }
    expect(open).toContain("| Now at | BIR: COR (Form 2303) |");
    expect(open).toContain("| Status there | Waiting on agency for 10 days |");
    const renewal = byPath.get(at("Registrations", "2025-01-05 Annual renewal"))!;
    for (const s of ["| Status | Completed |", "| Completed | 2025-01-20 16:00 by Ana Preparer |", "| Days open | 10 |", "| Waiting on | Nobody |", "| Now at | Completed |", "No notes on the case."]) expect(renewal).toContain(s);
    const cancelled = byPath.get(at("Registrations", "2026-06-01 BIR update SEC amendment"))!;
    for (const s of ["| Cancelled | 2026-06-03 10:00 by Owner |", "| Opened | 2026-06-01 10:00 |", "**Cancelled because:** The client stayed at the old address.", "| Details | Effective 2026-06-01 |", "| Details | Changes: Change of address (same city / RDO) |"]) expect(cancelled).toContain(s);
  });

  it("lays out the routing slip with the app's own dates and days, in the normal/amber/red wording", () => {
    const rows = slipRows(open);
    expect(rows.map((r) => r.slice(0, 7))).toEqual([
      ["1", "SEC registration", "SEC", "Done", "2026-11-02", "2026-11-05", "3 (normal)"],
      ["2", "Barangay clearance", "Barangay", "Not needed", "—", "—", "—"],
      ["3", "Mayor's permit", "City Hall", "Done", "2026-11-05", "2026-11-15", "10 (amber: follow up)"],
      ["4", "COR (Form 2303) (here now)", "BIR", "Waiting on agency", "2026-11-15", "—", "15 (red: late)"],
      ["5", "SSS employer number", "SSS", "Waiting on client", "—", "—", "—"],
    ]);
    // Reference no., fee, notes and when the status changed (Manila time).
    expect(rows[0].slice(7)).toEqual(["SEC reg. no. CS2026-1111", "₱2,000.00", "Name verified first.", "2026-11-05 14:30"]);
    expect(rows[2].slice(7, 9)).toEqual(["Permit no. MP-77", "₱1,500.50"]);
    expect(rows[3][9]).toBe("Filed at RDO 074; \\| pipe in a note.");
    expect(rows[3][10]).toBe("2026-11-20 10:15");
    expect(open).toContain("Total government fees: ₱3,500.50.");
    expect(open).toContain("| Days at this step | 15 (red: late) |");
    // Proof files by name only.
    expect(open).toContain("- SEC registration: SEC certificate.pdf, Articles.pdf");
    expect(open).toContain("File names only");
  });

  it("indexes the cases, open first, and links them from the client index and the Timeline", () => {
    const index = byPath.get(at("Registrations"))!;
    const openPart = index.slice(index.indexOf("## Open"), index.indexOf("## Closed"));
    expect(openPart).toContain("New business");
    expect(openPart).toContain("| BIR: COR (Form 2303) | 15 (red: late) | 28 | 2 of 4 | The client | 2026-11-28 |");
    const closedPart = index.slice(index.indexOf("## Closed"));
    expect(closedPart.indexOf("BIR update")).toBeLessThan(closedPart.indexOf("Annual renewal 2025"));
    expect(closedPart).toContain("| Cancelled | 2026-06-01 | 2026-06-03 |");
    const client = byPath.get(clientIndexPath(FOLDER))!;
    expect(client).toContain(`- [[${linkTarget(at("Registrations"))}]]`);
    const cases = client.slice(client.indexOf("## Registration cases"));
    expect(cases.indexOf("New business")).toBeLessThan(cases.indexOf("Annual renewal 2025"));
    const timeline = byPath.get(at("Timeline"))!;
    for (const s of ["| 2026-11-02 | Registration opened: [[", "|New business]] by Owner |", "| 2025-01-20 | Registration completed: [[", "|Annual renewal 2025]] by Ana Preparer |", "| 2026-06-03 | Registration cancelled: [["]) expect(timeline).toContain(s);
    // Every link resolves (checkVault above), and the case pages point back to the index.
    expect(wikilinkTargets(open)).toContain(linkTarget(at("Registrations")));
    checkVault([...buildClientWikiIndex([{ name: input.client.name, code: input.client.code, status: "Active" }], input.generatedOn), ...pages]);
  });

  it("gives the page types and titles, and no Registrations pages without cases", () => {
    const refs = clientWikiPagePaths(input);
    expect(refs.filter((r) => r.type === "registrations").map((r) => r.title)).toEqual(["Registrations"]);
    expect(refs.filter((r) => r.type === "registration-case").map((r) => r.title)).toEqual(["Annual renewal 2025 (opened 2025-01-05)", "BIR update / SEC amendment (opened 2026-06-01)", "New business (opened 2026-11-02)"]);
    expect(buildClientWikiPage(input, at("Registrations", "2026-11-02 New business"))?.markdown).toBe(open);
    const none = buildClientWiki({ ...fixture(), registrations: [] });
    expect(none.filter((p) => p.path.includes("Registrations"))).toEqual([]);
    const all = none.map((p) => p.markdown).join("\n");
    for (const s of ["/Registrations", "## Registration cases", "Registration opened"]) expect(all).not.toContain(s);
  });
});

describe("buildClientWikiIndex and clientFolders", () => {
  it("adds the code when two clients share a name, and links each folder", () => {
    const clients = [
      { id: "a", name: "Cruz Store", code: "C-0002" },
      { id: "b", name: "cruz store", code: "C-0003" },
      { id: "c", name: "Delta Corp", code: "C-0004" },
    ];
    const folders = clientFolders(clients);
    expect(folders.get("a")).toBe("Cruz Store (C-0002)");
    expect(folders.get("b")).toBe("cruz store (C-0003)");
    expect(folders.get("c")).toBe("Delta Corp");
    const index = buildClientWikiIndex(clients.map((c) => ({ ...c, status: "Active", folder: folders.get(c.id) })), "2026-11-30");
    expect(index.map((p) => p.path)).toEqual([CLIENT_WIKI_HOME, CLIENTS_INDEX_PATH]);
    const list = index[1].markdown;
    expect(wikilinkTargets(list)).toEqual(["Clients/Cruz Store (C-0002)/Cruz Store (C-0002)", "Clients/cruz store (C-0003)/cruz store (C-0003)", "Clients/Delta Corp/Delta Corp", "Home"]);
    expect(index[0].markdown).toContain("For the Owner only");
  });
});

describe("buildClientWiki for a reader without books access (booksWithheld, step 12)", () => {
  const input: ClientWikiInput = { ...fixture(), books: [], benchmarkCheck: null, benchmarkCheckError: null, riskCheck: null, riskCheckError: null, booksWithheld: true };
  const pages = buildClientWiki(input);
  const byPath = new Map(pages.map((p) => [p.path, p.markdown]));

  it("has no Books pages, no benchmark check and no Audit Risk Check, and its links still resolve", () => {
    expect(pages.filter((p) => p.path.includes("/Books/"))).toEqual([]);
    expect(clientWikiPagePaths(input).filter((r) => r.type === "books-month")).toEqual([]);
    expect(byPath.get(at("Client Brief"))).not.toContain("## Benchmark check");
    expect(byPath.get(at("Audit Risk"))).toContain(BOOKS_WITHHELD);
    expect(byPath.get(clientIndexPath(FOLDER))).toContain(BOOKS_WITHHELD);
    checkVault([...buildClientWikiIndex([{ name: input.client.name, code: input.client.code, status: "Active" }], input.generatedOn), ...pages]);
  });

  it("keeps the notes written on a books month, on the Notes page", () => {
    const notes = byPath.get(at("Notes"))!;
    expect(notes).toContain("Note on the September month.");
    expect(notes).toContain("on the books for 2026-09");
    expect(byPath.get(at("Timeline"))).not.toContain("/Books/");
  });

  it("leaves the Owner's copy unchanged", () => {
    const owner = buildClientWiki(fixture());
    expect(owner.some((p) => p.path.includes("/Books/"))).toBe(true);
    expect(owner.find((p) => p.path === at("Client Brief"))!.markdown).toContain("## Benchmark check");
  });

  it("lists the SEC GIS and AFS due dates on Deadlines, and nothing without them (Q100)", () => {
    const base = fixture();
    expect(buildClientWikiPage(base, at("Deadlines"))!.markdown).not.toContain("## SEC annual filings");
    const input = {
      ...base,
      secDeadlines: [
        { year: 2026, kind: "afs" as const, label: "SEC – AFS", dueOn: "2026-05-11", basis: "Last digit 1 of the 2026 schedule", flag: null, filed: false, filedOn: null, filedReference: null },
        { year: 2026, kind: "gis" as const, label: "SEC – GIS", dueOn: "2026-05-15", basis: "30 days after the 15 April meeting", flag: "Meeting not held — confirm with client", filed: true, filedOn: "2026-05-10", filedReference: "EF-123" },
      ],
    };
    const md = buildClientWikiPage(input, at("Deadlines"))!.markdown;
    expect(md).toContain("## SEC annual filings");
    expect(md).toContain("| 2026-05-15 | SEC – GIS | 2026 | Filed 2026-05-10 · EF-123 | 30 days after the 15 April meeting — Meeting not held — confirm with client |");
    expect(md).toMatch(/\| 2026-05-11 \| SEC – AFS \| 2026 \| (Overdue|Open) \|/);
  });
});
