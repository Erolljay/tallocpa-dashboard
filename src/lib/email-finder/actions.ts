"use server";

import { revalidatePath } from "next/cache";
import { getIdentity, requireStaff } from "@/lib/auth";
import type { StartUpload } from "@/lib/documents/actions";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Expense finder, step 1 of sending one invoice the client ticked (migration
 * 20270213000001). The rest is the usual upload: the browser puts the file in storage, then
 * finishUpload(). Only what is listed here reaches the server: never the mailbox's token,
 * the sender, the subject or anything about the files that were not sent.
 */
export async function startEmailUpload(input: { clientId: string; month: string; fileName: string; mimeType: string; size: number; emailKey: string; fileHash: string }): Promise<StartUpload> {
  await getIdentity();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("register_email_document", {
    p_client: input.clientId,
    p_month: input.month,
    p_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_size: input.size,
    p_email_key: input.emailKey,
    p_file_hash: input.fileHash,
  });
  if (error) return { error: error.message };
  const doc = data as { id: string; storage_path: string };
  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(doc.storage_path);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { documentId: doc.id, path: signed.path, token: signed.token };
}

/** Staff who manage the client: switch the expense finder on or off for it. */
export async function setEmailFinderEnabledAction(clientId: string, on: boolean): Promise<{ ok?: true; error?: string }> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("clients").update({ email_finder_enabled: on }).eq("id", clientId).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Only the Owner or staff assigned to this client can change this." };
  revalidatePath(`/app/clients/${clientId}`);
  revalidatePath("/portal", "layout");
  return { ok: true };
}
