import { RiPushpin2Fill } from "@remixicon/react";
import { Card } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { canEditNote, NOTE_KIND_LABEL, orderNotes, type NoteAnchor, type NoteItem, type NoteKind } from "@/lib/notes/notes";
import { supabaseServer } from "@/lib/supabase/server";
import { AddNoteForm, NoteControls } from "./note-forms";

const when = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

const COLUMN: Record<NoteAnchor["type"], string> = {
  filing: "filing_instance_id",
  books_month: "books_month",
  journal_entry: "journal_entry_id",
  request: "request_id",
};

/** One note: kind, pin, who and when, the text; Edit and Delete for its author or the Owner. */
export function NoteListItem({ note, clientId, path, nameOf, me }: { note: NoteItem; clientId: string; path: string; nameOf: Map<string, string>; me: { userId: string; isOwner: boolean } }) {
  const by = note.author ? nameOf.get(note.author) : undefined;
  return (
    <li className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption-1-regular text-text-tertiary">
        {note.pinned && (
          <span className="inline-flex items-center gap-1 text-caption-1-semibold text-text-secondary">
            <RiPushpin2Fill aria-hidden className="size-3.5 text-foreground-icon-secondary" />
            Pinned
          </span>
        )}
        {note.kind !== "general" && <span className="rounded-full bg-background-tertiary-default px-2 text-caption-1-medium text-text-secondary">{NOTE_KIND_LABEL[note.kind]}</span>}
        <span>
          <time dateTime={note.createdAt}>{when.format(new Date(note.createdAt))}</time>
          {by ? ` · ${by}` : ""}
          {note.editedAt ? " · edited" : ""}
        </span>
      </p>
      <p className="whitespace-pre-line break-words text-body-regular text-text-primary">{note.body}</p>
      {canEditNote(note.author, me) && <NoteControls noteId={note.id} clientId={clientId} path={path} body={note.body} kind={note.kind} pinned={note.pinned} />}
    </li>
  );
}

/**
 * Notes attached to one return, books month, ledger entry or client request
 * (docs/SECOND-MEMORY.md §6): listed here, pinned first, and added here. Internal:
 * shown only in the staff app. They also join the client's Notes timeline.
 * `path` is the page to refresh after a change.
 */
export async function NotesPanel({ clientId, anchor, path, title = "Notes", className }: { clientId: string; anchor: NoteAnchor; path: string; title?: string; className?: string }) {
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const value = anchor.type === "books_month" ? `${anchor.id}-01` : anchor.id;
  const [{ data: rows }, { data: staff }, { data: onClient }] = await Promise.all([
    supabase
      .from("client_notes")
      .select("id, body, kind, pinned, created_at, created_by, updated_at")
      .eq("client_id", clientId)
      .eq(COLUMN[anchor.type], value)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("staff_profiles").select("user_id, full_name"),
    supabase.from("staff_assignments").select("user_id").eq("client_id", clientId).eq("user_id", me.userId),
  ]);
  const isOwner = me.staff.role === "owner";
  const canWrite = isOwner || (onClient ?? []).length > 0;
  const nameOf = new Map((staff ?? []).map((s) => [s.user_id as string, s.full_name as string]));
  const notes = orderNotes(
    (rows ?? []).map((r) => ({
      id: r.id as string,
      body: r.body as string,
      kind: r.kind as NoteKind,
      pinned: Boolean(r.pinned),
      createdAt: r.created_at as string,
      author: r.created_by as string | null,
      editedAt: (r.updated_at as string | null) ?? null,
    })),
  );
  if (!canWrite && notes.length === 0) return null;
  return (
    <Card title={title} className={className}>
      {notes.length === 0 ? (
        <p className="text-body-regular text-text-secondary">No notes here yet. A note is internal: the client never sees it.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-separator-border">
          {notes.map((n) => (
            <NoteListItem key={n.id} note={n} clientId={clientId} path={path} nameOf={nameOf} me={{ userId: me.userId, isOwner }} />
          ))}
        </ul>
      )}
      {canWrite && <AddNoteForm clientId={clientId} anchor={anchor} path={path} className="mt-4 border-t border-separator-border pt-4" />}
    </Card>
  );
}
