"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { COA_MATCH_KINDS, type CoaMatchKind } from "@/lib/ledger/coa-rules";
import { supabaseServer } from "@/lib/supabase/server";

export type RuleState = { ok?: string; error?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refresh = (clientId: string) => {
  revalidatePath(`/app/clients/${clientId}/books/accounts`);
  revalidatePath(`/app/clients/${clientId}/brief`);
};

/**
 * Adds a chart-of-accounts mapping rule (docs/SECOND-MEMORY.md §9), active at once. The
 * Owner or the client's preparer or reviewer; the database checks, and that the account
 * is one of the client's own.
 */
export async function addRuleAction(clientId: string, _: RuleState, form: FormData): Promise<RuleState> {
  await requireStaff();
  const kind = String(form.get("match_kind") ?? "") as CoaMatchKind;
  const value = String(form.get("match_value") ?? "").trim();
  const account = String(form.get("account_id") ?? "");
  const note = String(form.get("note") ?? "").trim();
  const priority = Number(form.get("priority") || 100);
  const source = form.get("source") === "meeting" ? "meeting" : "preparer";
  const fieldErrors: Record<string, string> = {};
  if (!(kind in COA_MATCH_KINDS)) fieldErrors.match_kind = "Choose what the rule matches.";
  if (!value) fieldErrors.match_value = "Enter what the rule matches.";
  if (!UUID.test(account)) fieldErrors.account_id = "Choose the account.";
  if (!Number.isInteger(priority) || priority < 1 || priority > 999) fieldErrors.priority = "1 (first) to 999.";
  if (Object.keys(fieldErrors).length) return { error: "Check the rule.", fieldErrors };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("add_coa_rule", {
    p_client: clientId,
    p_kind: kind,
    p_value: value,
    p_account: account,
    p_note: note,
    p_priority: priority,
    p_source: source,
    p_meeting: null,
  });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Rule added. It now guides the account suggestions." };
}

/** Accept, reject or retire a rule. The Owner or the client's preparer or reviewer; the database checks. */
export async function decideRuleAction(clientId: string, id: string, decision: "accept" | "reject" | "retire", _: RuleState, form: FormData): Promise<RuleState> {
  await requireStaff();
  if (!UUID.test(id)) return { error: "Unknown rule." };
  const reason = String(form.get("reason") ?? "").trim() || null;
  const supabase = await supabaseServer();
  const { error } =
    decision === "accept"
      ? await supabase.rpc("accept_coa_rule", { p_id: id })
      : await supabase.rpc(decision === "reject" ? "reject_coa_rule" : "retire_coa_rule", { p_id: id, p_reason: reason });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: decision === "accept" ? "Accepted." : decision === "reject" ? "Rejected." : "Retired." };
}
