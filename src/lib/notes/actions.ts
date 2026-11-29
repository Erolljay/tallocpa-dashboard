"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { anchorParams, parseAnchor, readNoteForm, safeAppPath, type NoteAnchor } from "./notes";

export type NoteState = { ok?: string; error?: string };

function refresh(clientId: string, path: string | null) {
  revalidatePath(`/app/clients/${clientId}`);
  if (path) revalidatePath(path);
}

/**
 * A note written by staff on the client, or on one of its returns, books months,
 * entries or requests (add_client_note checks access and that the anchor is the
 * client's). It joins the client's Notes timeline.
 */
export async function addNoteAction(clientId: string, anchor: NoteAnchor | null, path: string | null, _: NoteState, form: FormData): Promise<NoteState> {
  await requireStaff();
  const input = readNoteForm(form);
  if ("error" in input) return input;
  const a = anchor ? parseAnchor(anchor) : null;
  if (anchor && !a) return { error: "This page cannot take a note." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("add_client_note", {
    p_client: clientId,
    p_body: input.body,
    p_kind: input.kind,
    p_pinned: input.pinned,
    ...anchorParams(a),
  });
  if (error) return { error: error.message };
  refresh(clientId, safeAppPath(path));
  return { ok: "Note added." };
}

/** The author, or the Owner, changes a note's text, kind or pin. */
export async function updateNoteAction(noteId: string, clientId: string, path: string | null, _: NoteState, form: FormData): Promise<NoteState> {
  await requireStaff();
  const input = readNoteForm(form);
  if ("error" in input) return input;
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("update_client_note", { p_note: noteId, p_body: input.body, p_kind: input.kind, p_pinned: input.pinned });
  if (error) return { error: error.message };
  refresh(clientId, safeAppPath(path));
  return { ok: "Note saved." };
}

/** The author, or the Owner, deletes a note. */
export async function deleteNoteAction(noteId: string, clientId: string, path: string | null): Promise<NoteState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("delete_client_note", { p_note: noteId });
  if (error) return { error: error.message };
  refresh(clientId, safeAppPath(path));
  return { ok: "Note deleted." };
}
