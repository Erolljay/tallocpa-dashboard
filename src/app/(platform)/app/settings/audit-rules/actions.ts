"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { parseLimit, type ThresholdUnit } from "@/lib/audit/thresholds";
import { supabaseServer } from "@/lib/supabase/server";

export type AuditRulesState = { ok?: string; error?: string };

/** The Owner approves a BIR audit rule card, puts it on hold, or sends it back to draft (docs/SECOND-MEMORY.md §12.1). */
export async function setRuleApprovalAction(key: string, _: AuditRulesState, form: FormData): Promise<AuditRulesState> {
  await requireOwner();
  const approval = String(form.get("approval") ?? "");
  if (!["approved", "on_hold", "draft"].includes(approval)) return { error: "Choose approved, on hold or draft." };
  const note = String(form.get("note") ?? "").trim();
  if (note.length > 500) return { error: "The note is too long (500 characters at most)." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_audit_rule_approval", { p_key: key, p_approval: approval, p_note: note || null });
  if (error) return { error: error.message };
  revalidatePath("/app/settings/audit-rules", "layout");
  return { ok: approval === "approved" ? "Approved." : approval === "on_hold" ? "Put on hold." : "Back to draft." };
}

/** The Owner changes an audit-risk threshold: amber and red limits (blank switches a level off), when each fires, and the note. */
export async function setThresholdAction(key: string, unit: ThresholdUnit, _: AuditRulesState, form: FormData): Promise<AuditRulesState> {
  await requireOwner();
  const amber = parseLimit(form.get("amber"), unit);
  if ("error" in amber) return { error: `Amber: ${amber.error}` };
  const red = parseLimit(form.get("red"), unit);
  if ("error" in red) return { error: `Red: ${red.error}` };
  if (amber.value === null && red.value === null) return { error: "Set an amber or a red limit." };
  const notes = String(form.get("notes") ?? "").trim();
  if (notes.length > 2000) return { error: "The note is too long (2,000 characters at most)." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_audit_risk_threshold", {
    p_key: key,
    p_amber: amber.value,
    p_red: red.value,
    p_amber_inclusive: form.get("amber_inclusive") === "on",
    p_red_inclusive: form.get("red_inclusive") === "on",
    p_notes: notes,
  });
  if (error) return { error: error.message };
  revalidatePath("/app/settings/audit-rules", "layout");
  return { ok: "Saved." };
}
