import { NotesTimeline } from "@/components/leads/notes-timeline";
import { AddNoteForm, NoteControls } from "@/components/notes/note-forms";
import { Card } from "@/components/ui";
import { notesTimeline, type NoteRow } from "@/lib/leads/notes";
import { canEditNote } from "@/lib/notes/notes";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * The client's Notes (rework decision 21; docs/SECOND-MEMORY.md §6): the website inquiry
 * answers, the discovery-call notes, every onboarding answer and note, and notes staff
 * write here or on the client's returns, books months, entries and requests, in one
 * timeline labelled by source (view client_notes_timeline). Pinned notes come first; a
 * note's author, or the Owner, edits or deletes it. Internal: never in the portal.
 */
export async function NotesCard({ clientId, canWrite, me }: { clientId: string; canWrite: boolean; me: { userId: string; isOwner: boolean } }) {
  const supabase = await supabaseServer();
  const [{ data: rows }, { data: staff }] = await Promise.all([
    supabase.from("client_notes_timeline").select("source, source_id, at, author, body, details").eq("client_id", clientId),
    supabase.from("staff_profiles").select("user_id, full_name"),
  ]);
  const nameOf = new Map((staff ?? []).map((s) => [s.user_id as string, s.full_name as string]));
  const path = `/app/clients/${clientId}`;
  return (
    <Card title="Notes" className="xl:col-span-2">
      <NotesTimeline
        entries={notesTimeline((rows ?? []) as NoteRow[])}
        nameOf={nameOf}
        clientId={clientId}
        empty="No notes yet. A client from the website brings its inquiry and discovery-call notes here."
        controls={(e) =>
          e.note && e.body && canEditNote(e.author, me) ? (
            <NoteControls noteId={e.note.id} clientId={clientId} path={path} body={e.body} kind={e.note.kind} pinned={e.note.pinned} />
          ) : null
        }
      />
      {canWrite && <AddNoteForm clientId={clientId} anchor={null} path={path} className="mt-4 border-t border-separator-border pt-4" />}
    </Card>
  );
}
