"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { CLIENT_DOC_TYPES, type DocType } from "@/lib/documents/labels";
import { runOcr } from "@/lib/ocr/run";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type UploadLinkState = { path?: string; error?: string };

/** Staff (Owner or assigned): the client's upload link, made on first ask; `renew` stops the old one. */
export async function uploadLinkAction(clientId: string, renew: boolean): Promise<UploadLinkState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("upload_link", { p_client: clientId, p_renew: renew });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}`, "layout");
  return { path: `/u/${data as string}` };
}

/** Staff (Owner or assigned): turn the client's upload link off. */
export async function uploadLinkOffAction(clientId: string): Promise<{ ok?: true; error?: string }> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("upload_link_off", { p_client: clientId });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}`, "layout");
  return { ok: true };
}

/** Staff (Owner or assigned): correct the kind of a document not yet approved, then read it again. */
export async function setDocumentTypeAction(documentId: string, docType: string): Promise<{ ok?: string; error?: string }> {
  await requireStaff();
  if (!(CLIENT_DOC_TYPES as string[]).includes(docType) || docType === "payroll") return { error: "Choose the kind of document." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("set_document_type", { p_document: documentId, p_doc_type: docType as DocType });
  if (error) return { error: error.message };
  // The reading depends on the kind: read it again once the answer is back.
  after(async () => {
    try {
      await runOcr(supabaseAdmin(), (data as { id: string }).id);
    } catch {
      // The nightly job retries documents OCR has not read.
    }
  });
  revalidatePath("/app", "layout");
  return { ok: "Kind changed. Reading it again." };
}
