"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { meetingRuleError, type MeetingRule, type Nth, type Weekday } from "@/lib/sec/deadlines";
import { refreshSecDeadlines } from "@/lib/sec/refresh";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type SecState = { ok?: string; error?: string };

const int = (v: FormDataEntryValue | null) => (v == null || String(v).trim() === "" ? null : Number(v));
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** After a save the database accepted (so the caller may change this client): store its dates again. */
async function refreshClient(clientId: string): Promise<string | null> {
  try {
    await refreshSecDeadlines(supabaseAdmin(), { clientId });
    return null;
  } catch (e) {
    return `Saved, but the due dates were not recomputed (${(e as Error).message}); tonight's run will.`;
  }
}

/**
 * The client's SEC registration number and by-laws annual meeting (Owner decision Q100).
 * The Owner or staff assigned to the client; the database checks, and refuses sole proprietors.
 */
export async function setSecProfileAction(clientId: string, _: SecState, form: FormData): Promise<SecState> {
  await requireStaff();
  const kind = String(form.get("meeting_kind") ?? "");
  let rule: MeetingRule | null = null;
  if (kind === "fixed") rule = { kind, month: int(form.get("meeting_month")) ?? 0, day: int(form.get("meeting_day")) ?? 0 };
  else if (kind === "rule") rule = { kind, month: int(form.get("meeting_month")) ?? 0, nth: (int(form.get("meeting_nth")) ?? 0) as Nth, weekday: (int(form.get("meeting_weekday")) ?? 0) as Weekday };
  const invalid = rule ? meetingRuleError(rule) : null;
  if (invalid) return { error: invalid };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_client_sec_profile", {
    p_client: clientId,
    p_sec_registration_no: String(form.get("sec_registration_no") ?? ""),
    p_meeting_kind: rule?.kind ?? null,
    p_month: rule?.month ?? null,
    p_day: rule?.kind === "fixed" ? rule.day : null,
    p_nth: rule?.kind === "rule" ? rule.nth : null,
    p_weekday: rule?.kind === "rule" ? rule.weekday : null,
    p_bylaws_reference: String(form.get("bylaws_reference") ?? ""),
  });
  if (error) return { error: error.message };
  const warn = await refreshClient(clientId);
  revalidatePath(`/app/clients/${clientId}`);
  return warn ? { error: warn } : { ok: "Saved. The GIS and AFS due dates are updated." };
}

/** Records the year's actual annual meeting, that it was not held, or clears the record. */
export async function recordMeetingAction(clientId: string, _: SecState, form: FormData): Promise<SecState> {
  await requireStaff();
  const year = int(form.get("year"));
  const outcome = String(form.get("outcome") ?? "");
  const date = String(form.get("actual_meeting_on") ?? "");
  if (!year || !Number.isInteger(year)) return { error: "Choose the year." };
  if (outcome === "held" && !ISO.test(date)) return { error: "Enter the date the meeting was held." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("record_annual_meeting", {
    p_client: clientId,
    p_year: year,
    p_held: outcome === "held" ? true : outcome === "not_held" ? false : null,
    p_actual_on: outcome === "held" ? date : null,
    p_note: String(form.get("note") ?? ""),
  });
  if (error) return { error: error.message };
  const warn = await refreshClient(clientId);
  revalidatePath(`/app/clients/${clientId}`);
  return warn ? { error: warn } : { ok: outcome === "" ? "Cleared: the by-laws date applies." : "Recorded. The GIS due date is updated." };
}
