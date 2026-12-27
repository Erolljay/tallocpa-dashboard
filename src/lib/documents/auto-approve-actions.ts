"use server";

import { revalidatePath } from "next/cache";
import { requireOwner, requireStaff } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import type { AutoApprovalMode } from "./auto-approve";
import { runAutoApproval } from "./auto-approve-run";

export type AutoApprovalState = { ok?: string; error?: string };

const refresh = () => {
  revalidatePath("/app", "layout");
  revalidatePath("/portal", "layout");
};

/** The Owner's switch: off, watch or live (docs/AUTO-APPROVAL.md). */
export async function setAutoApprovalModeAction(mode: AutoApprovalMode): Promise<AutoApprovalState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_auto_approval_mode", { p_mode: mode });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

/** The Owner runs the rule now on the waiting documents it has not looked at yet, up to 50 at a time. */
export async function runAutoApprovalAction(): Promise<AutoApprovalState> {
  await requireOwner();
  try {
    const r = await runAutoApproval(supabaseAdmin(), 50);
    refresh();
    if (r.looked + r.failed === 0) return { ok: "Nothing new to look at." };
    const booked = r.booked ? ` ${r.booked} booked.` : "";
    return { ok: `Looked at ${r.looked}: ${r.passed} passed, ${r.looked - r.passed} for staff.${booked}${r.failed ? ` ${r.failed} could not be checked.` : ""}` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Staff checked an automatically booked document against its image: it is right. */
export async function confirmAutoApprovalAction(documentId: string): Promise<AutoApprovalState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("confirm_auto_approval", { p_document: documentId });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Marked as right." };
}

/** Staff say why they changed the clerk's account or VAT category; it reads this on the supplier's next document. */
export async function explainClerkCorrectionAction(documentId: string, _: AutoApprovalState, form: FormData): Promise<AutoApprovalState> {
  await requireStaff();
  const why = String(form.get("why") ?? "").trim();
  if (!why) return { error: "Say why it changed." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("explain_clerk_correction", { p_document: documentId, p_why: why.slice(0, 500) });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

/** Undo: the document goes back to the Inbox, its entries voided, for a person to review. */
export async function takeBackAutoApprovalAction(documentId: string, _: AutoApprovalState, form: FormData): Promise<AutoApprovalState> {
  await requireStaff();
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason) return { error: "Say what is wrong with it." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("take_back_auto_approval", { p_document: documentId, p_reason: reason.slice(0, 500) });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Taken back. It waits in the Inbox." };
}
