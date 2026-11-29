import { describe, expect, it } from "vitest";
import { notesTimeline, type NoteRow } from "@/lib/leads/notes";
import { anchorHref, anchorLabel, anchorParams, canEditNote, orderNotes, parseAnchor, readNoteForm, safeAppPath } from "./notes";

const ID = "8b0f5c2e-4a51-4f0e-9a3c-1d2e3f405162";
const CLIENT = "c1";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe("note anchors", () => {
  it("accepts only a known type with a well-formed id", () => {
    expect(parseAnchor({ type: "filing", id: ID, label: " 2550Q 2026-Q3 " })).toEqual({ type: "filing", id: ID, label: "2550Q 2026-Q3" });
    expect(parseAnchor({ type: "books_month", id: "2026-10" })).toEqual({ type: "books_month", id: "2026-10" });
    expect(parseAnchor({ type: "books_month", id: "2026-13" })).toBeNull();
    expect(parseAnchor({ type: "journal_entry", id: "not-a-uuid" })).toBeNull();
    expect(parseAnchor({ type: "lead", id: ID })).toBeNull();
    expect(parseAnchor(null)).toBeNull();
  });

  it("links and labels each anchor", () => {
    expect(anchorHref(CLIENT, { type: "filing", id: ID })).toBe(`/app/filings/${ID}`);
    expect(anchorHref(CLIENT, { type: "books_month", id: "2026-10" })).toBe("/app/clients/c1/books?month=2026-10");
    expect(anchorHref(CLIENT, { type: "journal_entry", id: ID })).toBe(`/app/clients/c1/books/journal/${ID}`);
    expect(anchorHref(CLIENT, { type: "request", id: ID })).toBe(`/app/requests/${ID}`);
    expect(anchorLabel({ type: "filing", id: ID, label: "2550Q 2026-Q3" })).toBe("Return 2550Q 2026-Q3");
    expect(anchorLabel({ type: "books_month", id: "2026-10" })).toBe("Books, October 2026");
    expect(anchorLabel({ type: "journal_entry", id: ID, label: "JV-12" })).toBe("Entry JV-12");
    expect(anchorLabel({ type: "request", id: ID })).toBe("A client request");
  });

  it("passes one anchor to add_client_note, a month as its first day", () => {
    expect(anchorParams(null)).toEqual({ p_filing: null, p_books_month: null, p_entry: null, p_request: null });
    expect(anchorParams({ type: "books_month", id: "2026-10" })).toEqual({ p_filing: null, p_books_month: "2026-10-01", p_entry: null, p_request: null });
    expect(anchorParams({ type: "request", id: ID }).p_request).toBe(ID);
  });
});

describe("the note form", () => {
  it("reads the text, kind and pin", () => {
    expect(readNoteForm(form({ body: "  Sends 2307s late. ", kind: "habit", pinned: "on" }))).toEqual({ body: "Sends 2307s late.", kind: "habit", pinned: true });
    expect(readNoteForm(form({ body: "x" }))).toEqual({ body: "x", kind: "general", pinned: false });
  });

  it("refuses an empty note, a long one, or an unknown kind", () => {
    expect(readNoteForm(form({ body: "  " }))).toEqual({ error: "Write the note." });
    expect(readNoteForm(form({ body: "x".repeat(4001) }))).toHaveProperty("error");
    expect(readNoteForm(form({ body: "x", kind: "gossip" }))).toEqual({ error: "Choose a kind of note." });
  });

  it("refreshes app pages only", () => {
    expect(safeAppPath("/app/filings/abc")).toBe("/app/filings/abc");
    expect(safeAppPath("https://evil.example")).toBeNull();
    expect(safeAppPath("/portal/requests")).toBeNull();
    expect(safeAppPath("/app/../portal")).toBeNull();
  });
});

describe("who edits, and the order", () => {
  it("lets the author or the Owner edit", () => {
    expect(canEditNote("u1", { userId: "u1", isOwner: false })).toBe(true);
    expect(canEditNote("u1", { userId: "u2", isOwner: false })).toBe(false);
    expect(canEditNote("u1", { userId: "u2", isOwner: true })).toBe(true);
    expect(canEditNote(null, { userId: "u2", isOwner: false })).toBe(false);
  });

  it("puts pinned notes first, then the newest", () => {
    const n = (id: string, createdAt: string, pinned = false) => ({ id, createdAt, pinned });
    expect(orderNotes([n("a", "2026-11-01"), n("b", "2026-11-03"), n("c", "2026-10-01", true)]).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("shows a written note's kind, pin and anchor in the client's timeline", () => {
    const rows: NoteRow[] = [
      { source: "note", source_id: "n1", at: "2026-11-01T02:00:00Z", author: "u1", body: "Old", details: { kind: "general", pinned: false } },
      {
        source: "note", source_id: "n2", at: "2026-10-01T02:00:00Z", author: "u1", body: "Watch the VAT threshold",
        details: { kind: "watch_out", pinned: true, edited_at: "2026-10-02T00:00:00Z", anchor: { type: "filing", id: ID, label: "2550Q 2026-Q3" } },
      },
      { source: "onboarding", source_id: "kickoff", at: "2026-11-05T02:00:00Z", author: "u2", body: null, details: { item: "kickoff" } },
    ];
    const t = notesTimeline(rows);
    expect(t.map((e) => e.key)).toEqual(["note:n2", "onboarding:kickoff", "note:n1"]);
    expect(t[0].label).toBe("Note · Watch out");
    expect(t[0].note).toEqual({ id: "n2", kind: "watch_out", pinned: true, editedAt: "2026-10-02T00:00:00Z", anchor: { type: "filing", id: ID, label: "2550Q 2026-Q3" } });
    expect(t[1].note).toBeNull();
    expect(t[2]).toMatchObject({ label: "Note", note: { kind: "general", pinned: false, anchor: null } });
  });
});
