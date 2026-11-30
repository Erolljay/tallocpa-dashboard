"use server";
/**
 * Audit cases (docs/SECOND-MEMORY.md §12.3; migration 20270116000003). Each action runs as
 * the signed-in person; the database checks who may (the Owner or staff assigned to the
 * client). Due dates are computed here by src/lib/audit/case-deadlines.ts from the date
 * received, only from rule cards the Owner approved; the database refuses any other
 * computed date. AI employees have no part here.
 */
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireStaff } from "@/lib/auth";
import { AUTHORITY_KINDS, computeEventDue, EVENT_KINDS, holidaysFor, type AuthorityKind, type EventKind } from "@/lib/audit/case-deadlines";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";

export type AuditCaseState = { ok?: string; error?: string; warning?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: FormDataEntryValue | null): string | null => {
  const s = String(v ?? "").trim();
  return ISO.test(s) ? s : null;
};

/** What the due-date engine needs for a client: its non-working days and the approved rule cards. */
async function dueContext(supabase: SupabaseClient, clientId: string) {
  const [{ data: client }, { data: holidays }, { data: rules }] = await Promise.all([
    supabase.from("clients").select("rdo_code").eq("id", clientId).maybeSingle(),
    supabase.from("holidays").select("date, kind, rdo_codes"),
    supabase.from("audit_rules").select("key").eq("approval", "approved"),
  ]);
  return {
    holidays: holidaysFor((holidays ?? []) as { date: string; kind: string; rdo_codes: string[] | null }[], (client?.rdo_code as string | null) ?? null),
    approved: new Set(((rules ?? []) as { key: string }[]).map((r) => r.key)),
  };
}

/** The due date for an event: computed when an approved rule covers it, else the one typed from the notice. */
async function dueFor(supabase: SupabaseClient, clientId: string, kind: EventKind, authorityKind: AuthorityKind, receivedOn: string | null, typed: string | null) {
  const ctx = await dueContext(supabase, clientId);
  const r = computeEventDue({ kind, authorityKind, receivedOn }, ctx.holidays, ctx.approved);
  return r.manual
    ? { p_due_on: typed, p_due_basis: typed ? "From the notice (entered by staff)." : "", p_due_rule_key: null, p_manual_due: true }
    : { p_due_on: r.dueOn, p_due_basis: r.dueBasis, p_due_rule_key: r.ruleKey, p_manual_due: false };
}

function done(clientId: string) {
  revalidatePath(`/app/clients/${clientId}/audit`);
  revalidatePath("/app/audit");
}

export async function openAuditCaseAction(clientId: string, mailId: string | null, _: AuditCaseState, form: FormData): Promise<AuditCaseState> {
  await requireStaff();
  const kind = String(form.get("authority_kind") ?? "") as AuthorityKind;
  if (!AUTHORITY_KINDS.includes(kind)) return { error: "Choose the authority: eLA, TVN or Mission Order." };
  const year = Number(form.get("taxable_year"));
  if (!Number.isInteger(year) || year < 2000 || year > Number(manilaToday().slice(0, 4)) + 1) return { error: "Choose the taxable year the authority covers." };
  const received = date(form.get("received_on"));
  if (!received) return { error: "Enter the date the authority was received." };
  const supabase = await supabaseServer();
  const due = await dueFor(supabase, clientId, "authority", kind, received, date(form.get("due_on")));
  const { data, error } = await supabase.rpc("open_audit_case", {
    p_client: clientId,
    p_taxable_year: year,
    p_authority_kind: kind,
    p_authority_no: String(form.get("authority_no") ?? "").slice(0, 100),
    p_issued_on: date(form.get("issued_on")),
    p_received_on: received,
    p_taxes_covered: form.getAll("taxes_covered").map(String).slice(0, 12),
    p_periods: String(form.get("periods") ?? "").slice(0, 500),
    p_notes: String(form.get("notes") ?? "").slice(0, 10000),
    ...due,
    p_bir_mail: mailId && UUID.test(mailId) ? mailId : null,
  });
  if (error) return { error: error.message };
  done(clientId);
  const r = data as { case_id: string; warning: string | null };
  return { ok: due.p_manual_due ? "Case opened." : `Case opened. Records due ${due.p_due_on}.`, warning: r.warning ?? undefined };
}

export async function addAuditEventAction(clientId: string, caseId: string, authorityKind: AuthorityKind, mailId: string | null, _: AuditCaseState, form: FormData): Promise<AuditCaseState> {
  await requireStaff();
  if (!UUID.test(caseId)) return { error: "Unknown case." };
  const kind = String(form.get("kind") ?? "") as EventKind;
  if (!EVENT_KINDS.includes(kind)) return { error: "Choose the kind of notice." };
  const received = date(form.get("received_on"));
  const supabase = await supabaseServer();
  const due = await dueFor(supabase, clientId, kind, authorityKind, received, date(form.get("due_on")));
  const { error } = await supabase.rpc("add_audit_case_event", {
    p_case: caseId,
    p_kind: kind,
    p_received_on: received,
    ...due,
    p_notes: String(form.get("notes") ?? "").slice(0, 10000),
    p_bir_mail: mailId && UUID.test(mailId) ? mailId : null,
  });
  if (error) return { error: error.message };
  done(clientId);
  return { ok: due.p_manual_due ? (due.p_due_on ? `Added. Due ${due.p_due_on}, from the notice.` : "Added, with no due date.") : `Added. Due ${due.p_due_on}.` };
}

export async function setAuditEventDoneAction(clientId: string, eventId: string, answered: boolean, _: AuditCaseState, form: FormData): Promise<AuditCaseState> {
  await requireStaff();
  if (!UUID.test(eventId)) return { error: "Unknown notice." };
  const on = answered ? (date(form.get("done_on")) ?? manilaToday()) : null;
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_audit_case_event_done", { p_event: eventId, p_done_on: on });
  if (error) return { error: error.message };
  done(clientId);
  return { ok: answered ? "Marked answered." : "Marked not answered." };
}

export async function setAuditCaseStatusAction(clientId: string, caseId: string, status: "open" | "closed", _: AuditCaseState, form: FormData): Promise<AuditCaseState> {
  await requireStaff();
  if (!UUID.test(caseId)) return { error: "Unknown case." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_audit_case_status", { p_case: caseId, p_status: status, p_notes: String(form.get("notes") ?? "").slice(0, 10000) || null });
  if (error) return { error: error.message };
  done(clientId);
  return { ok: status === "closed" ? "Case closed." : "Case reopened." };
}
