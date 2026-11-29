"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { addNoteAction, deleteNoteAction, updateNoteAction, type NoteState } from "@/lib/notes/actions";
import { NOTE_KIND_LABEL, NOTE_KINDS, NOTE_MAX, type NoteAnchor, type NoteKind } from "@/lib/notes/notes";
import { cx } from "@/utils/cx";

/** Text, kind and pin: the fields of a note, shared by Add and Edit. */
function NoteFields({ body, kind, pinned, error }: { body?: string; kind?: NoteKind; pinned?: boolean; error?: string }) {
  const id = useId();
  return (
    <>
      <Field label="Note" htmlFor={`${id}-body`} error={error}>
        <Textarea id={`${id}-body`} name="body" rows={3} maxLength={NOTE_MAX} defaultValue={body} required />
      </Field>
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-44">
          <Field label="Kind" htmlFor={`${id}-kind`}>
            <Select id={`${id}-kind`} name="kind" defaultValue={kind ?? "general"}>
              {NOTE_KINDS.map((k) => (
                <option key={k} value={k}>{NOTE_KIND_LABEL[k]}</option>
              ))}
            </Select>
          </Field>
        </div>
        <label htmlFor={`${id}-pin`} className="flex items-center gap-2 pb-2 text-body-regular text-text-primary">
          <input id={`${id}-pin`} type="checkbox" name="pinned" defaultChecked={pinned} className="size-4 shrink-0 accent-accent-600" />
          Pin to the top
        </label>
      </div>
    </>
  );
}

/** Add a note on the client, or on the return, books month, entry or request the page shows. */
export function AddNoteForm({ clientId, anchor, path, className }: { clientId: string; anchor: NoteAnchor | null; path: string; className?: string }) {
  const [state, action, pending] = useActionState(addNoteAction.bind(null, clientId, anchor, path), {} as NoteState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className={cx("flex flex-col gap-3", className)}>
      <NoteFields error={state.error} />
      <div>
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Saving…" : "Add the note"}</Button>
      </div>
    </form>
  );
}

/** Edit and Delete for the note's author or the Owner. */
export function NoteControls({ noteId, clientId, path, body, kind, pinned }: { noteId: string; clientId: string; path: string; body: string; kind: NoteKind; pinned: boolean }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, save, saving] = useActionState(async (prev: NoteState, form: FormData) => {
    const r = await updateNoteAction(noteId, clientId, path, prev, form);
    if (r.ok) setEditing(false);
    return r;
  }, {} as NoteState);
  const [removed, remove, removing] = useActionState(async () => deleteNoteAction(noteId, clientId, path), {} as NoteState);

  const link = "rounded-md text-caption-1-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring";
  if (editing) {
    return (
      <form action={save} className="mt-3 flex flex-col gap-3 rounded-xl border border-border-button-default p-3">
        <NoteFields body={body} kind={kind} pinned={pinned} error={saved.error} />
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" size="sm" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => setEditing(true)} className={cx(link, "text-button-ghost-foreground")}>Edit</button>
      {confirming ? (
        <form action={remove} className="flex items-center gap-3">
          <span className="text-caption-1-regular text-text-secondary">Delete this note?</span>
          <button type="submit" disabled={removing} className={cx(link, "text-text-error-primary")}>{removing ? "Deleting…" : "Delete"}</button>
          <button type="button" onClick={() => setConfirming(false)} className={cx(link, "text-text-secondary")}>Keep it</button>
        </form>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={cx(link, "text-text-error-primary")}>Delete</button>
      )}
      {removed.error && <span role="alert" className="text-caption-1-regular text-text-error-primary">{removed.error}</span>}
    </div>
  );
}
