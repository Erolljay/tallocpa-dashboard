"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { runOcr } from "@/lib/ocr/run";
import { readOrQueue } from "@/lib/ocr/schedule";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getIdentity } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SPREADSHEET_TYPES, type DocType } from "./labels";

export type StartUpload = { documentId: string; path: string; token: string } | { error: string };

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];

/**
 * Step 1 of an upload: the database checks the person may add documents for the
 * client and places the document in a month; storage returns a one-time signed
 * link the browser sends the file to directly (no size limit from our server).
 */
export async function startUpload(input: {
  clientId: string;
  docType: DocType;
  month: string;
  fileName: string;
  mimeType: string;
  size: number;
  filingId?: string;
}): Promise<StartUpload> {
  await getIdentity();
  const refused = fileRefused(input.docType, input.fileName, input.mimeType, input.size);
  if (refused) return { error: refused };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("register_document", {
    p_client: input.clientId,
    p_doc_type: input.docType,
    p_month: input.month,
    p_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_size: input.size,
    p_filing: input.filingId ?? null,
  });
  if (error) return { error: error.message };
  const doc = data as { id: string; storage_path: string };
  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(doc.storage_path);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { documentId: doc.id, path: signed.path, token: signed.token };
}

/** The file checks every upload makes before the database is asked; null when the file may be sent. */
function fileRefused(docType: DocType, fileName: string, mimeType: string, size: number): string | null {
  const sheet = SPREADSHEET_TYPES.includes(mimeType);
  if (sheet && docType !== "payroll") return `${fileName}: an Excel or CSV file can only be sent as payroll. Send receipts and invoices as photos or PDFs.`;
  if (!sheet && !ALLOWED.includes(mimeType)) return `${fileName}: only photos (JPEG, PNG, HEIC), PDF files, and Excel for payroll can be uploaded.`;
  if (size > MAX_BYTES) return `${fileName} is over 20 MB.`;
  return null;
}

/**
 * Replace file, step 1 (migration 20270124000002_portal_withdraw_returned.sql): a client
 * sends a new copy of a document we returned. The database checks the contact may act and
 * the document is still returned, and registers the new file with the returned one's
 * client, kind and month. Steps 2 and 3 are the usual upload: storage, then finishUpload,
 * which withdraws the returned document and starts OCR.
 */
export async function startReplacement(input: { documentId: string; fileName: string; mimeType: string; size: number }): Promise<StartUpload> {
  await getIdentity();
  const supabase = await supabaseServer();
  const { data: old } = await supabase.from("documents").select("doc_type").eq("id", input.documentId).maybeSingle();
  if (!old) return { error: "Document not found." };
  const refused = fileRefused(old.doc_type as DocType, input.fileName, input.mimeType, input.size);
  if (refused) return { error: refused };
  const { data, error } = await supabase.rpc("register_replacement", {
    p_document: input.documentId,
    p_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_size: input.size,
  });
  if (error) return { error: error.message };
  const doc = data as { id: string; storage_path: string };
  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(doc.storage_path);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { documentId: doc.id, path: signed.path, token: signed.token };
}

/** Client: delete a returned document. It is withdrawn, not erased: staff keep it on file. */
export async function withdrawReturnedDocument(documentId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("withdraw_returned_document", { p_document: documentId });
  if (error) return { error: error.message };
  revalidatePath("/portal", "layout");
  revalidatePath("/app", "layout");
  return { ok: true };
}

/**
 * A batch-uploaded row's image, step 1 (migration 20270101000401_batch_row_images.sql):
 * the database checks the row and the file and names its path; storage returns a
 * one-time upload link. Nothing about the row changes yet.
 */
export async function startBatchImage(input: { documentId: string; fileName: string; mimeType: string; size: number }): Promise<{ path: string; token: string } | { error: string }> {
  await getIdentity();
  if (!ALLOWED.includes(input.mimeType)) return { error: `${input.fileName}: attach a photo (JPEG, PNG, HEIC) or a PDF.` };
  if (input.size > MAX_BYTES) return { error: `${input.fileName} is over 20 MB.` };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("begin_batch_image", {
    p_document: input.documentId,
    p_file_name: input.fileName,
    p_mime_type: input.mimeType,
    p_size: input.size,
  });
  if (error) return { error: error.message };
  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(data as string);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { path: signed.path, token: signed.token };
}

/**
 * Step 2: the file has arrived; the row now shows it. Evidence only: no figure, register
 * line or entry changes, so a locked month allows it. No OCR: the figures are approved.
 */
export async function finishBatchImage(input: { documentId: string; path: string; mimeType: string; size: number }): Promise<{ ok: true } | { error: string }> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("attach_batch_image", {
    p_document: input.documentId,
    p_path: input.path,
    p_mime_type: input.mimeType,
    p_size: input.size,
  });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  return { ok: true };
}

/** Step 3: after the browser has sent the file, mark the document Received. */
export async function finishUpload(documentId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("confirm_document", { p_document: documentId });
  if (error) return { error: error.message };
  // Read the document with OCR once the uploader has their answer (spec §3.5): at once,
  // or in the night's batch for a client's own upload (lib/ocr/timing.ts).
  after(() => readOrQueue(supabaseAdmin(), documentId));
  revalidatePath("/portal", "layout");
  revalidatePath("/app", "layout");
  return { ok: true };
}

export type DocActionState = {
  ok?: string;
  error?: string;
  /** Approving a sale or purchase dated in a locked month: the first open month after it ("YYYY-MM-01"). */
  lockedMonth?: { message: string; openMonth: string; canRedate: boolean };
};

/** Staff: accept for review, mark posted, or return to the client with a reason. */
export async function reviewDocumentAction(documentId: string, action: "accept" | "post" | "return", _: DocActionState, form: FormData): Promise<DocActionState> {
  const supabase = await supabaseServer();
  const reason = form.get("reason");
  const { error } = await supabase.rpc("review_document", { p_document: documentId, p_action: action, p_reason: typeof reason === "string" ? reason : null });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  revalidatePath("/portal", "layout");
  return { ok: "Saved." };
}

/** Client: reply to a returned document. */
export async function replyDocumentAction(documentId: string, _: DocActionState, form: FormData): Promise<DocActionState> {
  const supabase = await supabaseServer();
  const reply = form.get("reply");
  const { error } = await supabase.rpc("reply_document", { p_document: documentId, p_reply: typeof reply === "string" ? reply : "" });
  if (error) return { error: error.message };
  revalidatePath("/portal", "layout");
  revalidatePath("/app", "layout");
  return { ok: "Sent. We will check it again." };
}

/** Staff: read (or re-read) a document with OCR now. */
export async function runOcrAction(documentId: string): Promise<DocActionState> {
  const supabase = await supabaseServer();
  // RLS: only staff who can see the document get a row back.
  const { data } = await supabase.from("documents").select("id, client_id").eq("id", documentId).maybeSingle();
  const { data: me } = await supabase.rpc("current_identity");
  if (!data || !(me as { staff: unknown } | null)?.staff) return { error: "Document not found." };
  const r = await runOcr(supabaseAdmin(), documentId);
  revalidatePath("/app", "layout");
  if ("error" in r) return { error: r.error };
  if ("skipped" in r) return { error: r.skipped };
  return { ok: r.invoices && r.invoices > 1 ? `Read: ${r.invoices} invoices found, one line each.` : "Read." };
}
