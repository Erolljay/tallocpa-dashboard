/**
 * Notes anywhere (docs/SECOND-MEMORY.md §6; migration 20270115000001_notes_anywhere.sql):
 * a note on a client, optionally attached to one of its returns, books months, ledger
 * entries or requests, with a kind and a pin. Pure helpers for the forms, the panels
 * and the Notes timeline.
 */

export const NOTE_KINDS = ["general", "habit", "preference", "decision", "watch_out"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_KIND_LABEL: Record<NoteKind, string> = {
  general: "General",
  habit: "Habit",
  preference: "Preference",
  decision: "Decision",
  watch_out: "Watch out",
};

export const isNoteKind = (v: unknown): v is NoteKind => typeof v === "string" && (NOTE_KINDS as readonly string[]).includes(v);

/** Where a note is attached, besides its client. A books month is "YYYY-MM". */
export type NoteAnchor =
  | { type: "filing"; id: string; label?: string }
  | { type: "books_month"; id: string; label?: string }
  | { type: "journal_entry"; id: string; label?: string }
  | { type: "request"; id: string; label?: string };
export type NoteAnchorType = NoteAnchor["type"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A valid anchor, or null (from the timeline's details, or a form's hidden fields). */
export function parseAnchor(raw: unknown): NoteAnchor | null {
  if (!raw || typeof raw !== "object") return null;
  const { type, id, label } = raw as Record<string, unknown>;
  if (typeof id !== "string") return null;
  const l = typeof label === "string" && label.trim() ? { label: label.trim() } : {};
  if (type === "books_month") return YM.test(id) ? { type, id, ...l } : null;
  if (type === "filing" || type === "journal_entry" || type === "request") return UUID.test(id) ? { type, id, ...l } : null;
  return null;
}

const monthFmt = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });

/** "Return 2550Q 2026-Q3", "Books, October 2026", "Entry JV-12", "Request Bank statements". */
export function anchorLabel(a: NoteAnchor): string {
  switch (a.type) {
    case "filing":
      return a.label ? `Return ${a.label}` : "A return";
    case "books_month":
      return `Books, ${monthFmt.format(new Date(`${a.id}-01T00:00:00Z`))}`;
    case "journal_entry":
      return a.label ? `Entry ${a.label}` : "A ledger entry";
    case "request":
      return a.label ? `Request: ${a.label}` : "A client request";
  }
}

/** The page the note is attached to. */
export function anchorHref(clientId: string, a: NoteAnchor): string {
  switch (a.type) {
    case "filing":
      return `/app/filings/${a.id}`;
    case "books_month":
      return `/app/clients/${clientId}/books?month=${a.id}`;
    case "journal_entry":
      return `/app/clients/${clientId}/books/journal/${a.id}`;
    case "request":
      return `/app/requests/${a.id}`;
  }
}

/** The add_client_note arguments for an anchor (one at most; a month is its first day). */
export function anchorParams(a: NoteAnchor | null): { p_filing: string | null; p_books_month: string | null; p_entry: string | null; p_request: string | null } {
  return {
    p_filing: a?.type === "filing" ? a.id : null,
    p_books_month: a?.type === "books_month" ? `${a.id}-01` : null,
    p_entry: a?.type === "journal_entry" ? a.id : null,
    p_request: a?.type === "request" ? a.id : null,
  };
}

export const NOTE_MAX = 4000;

/** The note form: its text, kind and pin; or what to fix. */
export function readNoteForm(form: FormData): { body: string; kind: NoteKind; pinned: boolean } | { error: string } {
  const body = String(form.get("body") ?? "").trim();
  if (!body) return { error: "Write the note." };
  if (body.length > NOTE_MAX) return { error: `Keep the note under ${NOTE_MAX} characters.` };
  const raw = form.get("kind");
  const kind = raw == null || raw === "" ? "general" : raw;
  if (!isNoteKind(kind)) return { error: "Choose a kind of note." };
  return { body, kind, pinned: form.get("pinned") === "on" || form.get("pinned") === "1" };
}

/** The page to refresh after a change: an app path only. */
export function safeAppPath(p: unknown): string | null {
  return typeof p === "string" && /^\/app(\/[\w\-./]*)?$/.test(p) && !p.includes("..") ? p : null;
}

/** The author, or the Owner, may change or delete a note. */
export const canEditNote = (author: string | null, me: { userId: string; isOwner: boolean }) => me.isOwner || (author != null && author === me.userId);

export interface NoteItem {
  id: string;
  body: string;
  kind: NoteKind;
  pinned: boolean;
  createdAt: string;
  author: string | null;
  editedAt: string | null;
}

/** Pinned first, then newest first. */
export function orderNotes<T extends { pinned: boolean; createdAt: string }>(notes: T[]): T[] {
  return [...notes].sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
