"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { briefFromForm, parseAuditFields } from "@/lib/clients/brief";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";

export type BriefState = { ok?: string; error?: string; fieldErrors?: Record<string, string>; version?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The client's industries, benchmark line and audit history (docs/SECOND-MEMORY.md §10.1,
 * §11.3, §12.2). The Owner or staff assigned to the client; the database checks.
 */
export async function setClassificationAction(clientId: string, _: BriefState, form: FormData): Promise<BriefState> {
  await requireStaff();
  const industries = form.getAll("industries").map(String).filter((v) => UUID.test(v));
  const line = String(form.get("benchmark_line_id") ?? "");
  const audit = parseAuditFields(form.get("audit_history"), form.get("last_audited_year"), Number(manilaToday().slice(0, 4)));
  if ("error" in audit) return { error: audit.error, fieldErrors: { [audit.field]: audit.error } };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_client_classification", {
    p_client: clientId,
    p_industries: industries,
    p_benchmark_line: UUID.test(line) ? line : null,
    p_audit_history: audit.history,
    p_last_audited_year: audit.year,
  });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  return { ok: "Saved." };
}

/**
 * Saves the brief's sections as its next version. The form's `version` is the one the
 * person was editing, so a save over someone else's newer save is refused rather than lost.
 */
export async function saveBriefAction(clientId: string, _: BriefState, form: FormData): Promise<BriefState> {
  await requireStaff();
  const version = Number(form.get("version"));
  if (!Number.isInteger(version) || version < 0) return { error: "Reload the page and try again." };
  const parsed = briefFromForm(form);
  if ("error" in parsed) return { error: parsed.error };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("save_client_brief", { p_client: clientId, p_sections: parsed.sections, p_expected_version: version });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  const saved = Number(data);
  return { ok: saved === version ? "No changes to save." : `Saved as version ${saved}.`, version: saved };
}

/**
 * The explanation and the documents to prepare for an amber or red signal of the Audit
 * Risk Check (docs/SECOND-MEMORY.md §12.2). The Owner or staff assigned to the client; a
 * change needs accepting again. The database checks.
 */
export async function saveExplanationAction(clientId: string, year: number, signal: string, _: BriefState, form: FormData): Promise<BriefState> {
  await requireStaff();
  const explanation = String(form.get("explanation") ?? "").trim();
  const documents = String(form.get("documents") ?? "").trim();
  if (!explanation) return { error: "Write the explanation.", fieldErrors: { explanation: "Write the explanation." } };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_audit_risk_explanation", { p_client: clientId, p_year: year, p_signal: signal, p_explanation: explanation, p_documents: documents });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  return { ok: "Saved. The Owner or the client's reviewer accepts it." };
}

/**
 * The Owner or staff assigned to the client accept the AI draft of the brief: it is saved
 * as the next version (the history keeps the one before). The database checks.
 */
export async function acceptBriefDraftAction(clientId: string): Promise<BriefState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("accept_client_brief_draft", { p_client: clientId });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  return { ok: `Accepted as version ${Number(data)}.`, version: Number(data) };
}

/** The Owner or staff assigned to the client reject the AI draft of the brief, with the reason. */
export async function rejectBriefDraftAction(clientId: string, _: BriefState, form: FormData): Promise<BriefState> {
  await requireStaff();
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason) return { error: "Say why.", fieldErrors: { reason: "Say why." } };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("reject_client_brief_draft", { p_client: clientId, p_reason: reason });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  return { ok: "Rejected." };
}

/** The Owner, or the client's reviewer, accepts an explanation. */
export async function acceptExplanationAction(clientId: string, id: string): Promise<BriefState> {
  await requireStaff();
  if (!UUID.test(id)) return { error: "Unknown explanation." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("accept_audit_risk_explanation", { p_id: id });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/brief`);
  return { ok: "Accepted." };
}
