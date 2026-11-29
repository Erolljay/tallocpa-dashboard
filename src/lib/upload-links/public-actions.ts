"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { runOcr } from "@/lib/ocr/run";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { LINK_DOC_TYPES, isLinkToken, type LinkDocType } from "./shared";

/*
 * The upload page's steps (/u/[token], migration 20270112000001). No sign-in: the link
 * is the permission. Every call checks the token in the database, as the service role;
 * the functions there place the document, cap the files an hour and accept only photos
 * and PDFs up to 20 MB. Nothing here reads or returns any of the client's data.
 */

export type StartLinkUpload = { documentId: string; path: string; token: string } | { error: string };

const NO_LINK = "This upload link no longer works. Ask Tallo CPA for the new one.";
const MONTH = /^\d{4}-\d{2}-01$/;

export async function startLinkUpload(input: {
  token: string;
  docType: LinkDocType | null;
  month: string | null;
  sender: string;
  fileName: string;
  mimeType: string;
  size: number;
}): Promise<StartLinkUpload> {
  if (!isLinkToken(input.token)) return { error: NO_LINK };
  if (input.docType && !LINK_DOC_TYPES.includes(input.docType)) return { error: "Choose what the file is, or leave it as Not sure." };
  if (input.month && !MONTH.test(input.month)) return { error: "Choose the month again." };
  const admin = supabaseAdmin();
  const { data, error } = await admin.rpc("upload_link_register", {
    p_token: input.token,
    p_doc_type: input.docType,
    p_month: input.month,
    p_file_name: String(input.fileName).slice(0, 200),
    p_mime_type: String(input.mimeType),
    p_size: Number(input.size),
    p_sender: String(input.sender ?? "").slice(0, 80),
  });
  if (error) return { error: error.message };
  const doc = data as { id: string; storage_path: string };
  const { data: signed, error: signError } = await admin.storage.from("documents").createSignedUploadUrl(doc.storage_path);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { documentId: doc.id, path: signed.path, token: signed.token };
}

export async function finishLinkUpload(input: { token: string; documentId: string }): Promise<{ ok: true } | { error: string }> {
  if (!isLinkToken(input.token)) return { error: NO_LINK };
  const admin = supabaseAdmin();
  const { error } = await admin.rpc("upload_link_confirm", { p_token: input.token, p_document: input.documentId });
  if (error) return { error: error.message };
  after(async () => {
    try {
      await runOcr(supabaseAdmin(), input.documentId);
    } catch {
      // The nightly job retries documents OCR has not read.
    }
  });
  revalidatePath("/app", "layout");
  return { ok: true };
}
