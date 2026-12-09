"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getIdentity, requireOwner } from "@/lib/auth";
import { removeStoredFiles, type StoredFile } from "@/lib/owner-delete";
import type { SignOffAction } from "@/lib/filings/sign-off";
import { isBirPayment } from "@/lib/filings/bir-payment";
import { showMonth } from "@/lib/documents/labels";
import { datFiles } from "@/lib/esubmission/dat";
import { moduleForForm } from "@/lib/returns/registry";
import { TAX_DUE_FIGURE, taxDueOf } from "@/lib/returns/source";
import type { WorksheetResult } from "@/lib/returns/types";
import { supabaseServer } from "@/lib/supabase/server";
import { loadPeriodFile } from "@/lib/workpapers/load";
import { BOOKS_GO_LIVE } from "@/lib/ledger/types";
import { REFS_FOR_FORM, reviewGaps } from "@/lib/workpapers/review";
import { blockingTies, monthsOf, TIES_FOR_FORM } from "@/lib/workpapers/tieouts";

export type SignOffState = { ok?: string; error?: string };

/**
 * The tax due from the return's saved worksheet, in pesos; "missing" when the form has a
 * worksheet that has not been saved yet; null when the app has no worksheet for the form.
 */
async function worksheetTaxDue(supabase: Awaited<ReturnType<typeof supabaseServer>>, filingId: string): Promise<number | "missing" | null> {
  const [{ data: f }, { data: w }] = await Promise.all([
    supabase.from("filing_instances").select("form").eq("id", filingId).maybeSingle(),
    supabase.from("return_worksheets").select("figures, result").eq("filing_instance_id", filingId).maybeSingle(),
  ]);
  if (!f || !moduleForForm(f.form as string)) return null;
  if (!w?.result) return "missing";
  const figures = (w.figures ?? {}) as Record<string, number>;
  return (figures[TAX_DUE_FIGURE] ?? taxDueOf(w.result as WorksheetResult)) / 100;
}

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const amount = z.coerce.number("Enter the tax due (0 if none).").min(0, "Enter zero or more.").multipleOf(0.01, "Use at most two decimals.");

/** Fields each step sends to advance_filing(), from the step's form. */
function stepData(action: SignOffAction, form: FormData): { data: Record<string, unknown> } | { error: string } {
  switch (action) {
    case "prepare": {
      // Forms with a worksheet: the tax due is taken from it in advanceFilingAction.
      if (form.get("tax_due_from_worksheet") === "1") return { data: {} };
      const r = amount.safeParse(text(form.get("tax_due")) || undefined);
      return r.success ? { data: { tax_due: r.data } } : { error: r.error.issues[0].message };
    }
    case "owner_approve":
      // The payment check itself is worked out by the database from Collections.
      return { data: {} };
    case "file":
      // Filed & paid (decision 14): the filing and the payment in one step.
      return {
        data: {
          filing_reference: text(form.get("filing_reference")),
          filed_on: text(form.get("filed_on")) || null,
          payment_reference: text(form.get("payment_reference")),
          paid_on: text(form.get("paid_on")) || null,
        },
      };
    default:
      return { data: {} };
  }
}

/** One step of the sign-off chain (spec §3.8). The database decides who may take it. */
export async function advanceFilingAction(filingId: string, action: SignOffAction, _: SignOffState, form: FormData): Promise<SignOffState> {
  await getIdentity();
  const parsed = stepData(action, form);
  if ("error" in parsed) return { error: parsed.error };
  const supabase = await supabaseServer();
  if (action === "prepare") {
    const blocked = await tieOutsBlocking(supabase, filingId);
    if (blocked) return { error: blocked };
    // The tax due comes from the saved worksheet (Owner, 26 November 2026); the database
    // takes it from there too. Typed only for forms the app has no worksheet for.
    const fromWorksheet = await worksheetTaxDue(supabase, filingId);
    if (fromWorksheet === "missing") return { error: "Compute and save the worksheet first: the tax due comes from it." };
    if (fromWorksheet != null) parsed.data.tax_due = fromWorksheet;
  }
  if (action === "review") {
    const held = await reviewHolding(supabase, filingId);
    if (held) return { error: held };
  }
  if (action === "owner_approve") {
    // eSubmission (decision 15): whether the return has DAT attachments, from its worksheet.
    const dat = await datFiles(filingId, supabase).catch(() => null);
    if (dat) parsed.data.dat_files = dat.files.map((f) => f.fileName);
  }
  const { error } = await supabase.rpc("advance_filing", {
    p_filing: filingId,
    p_action: action,
    p_note: text(form.get("note")) || null,
    p_data: parsed.data,
  });
  if (error) return { error: error.message };
  revalidatePath(`/app/filings/${filingId}`);
  revalidatePath("/app/deadlines");
  revalidatePath("/app");
  revalidatePath("/portal");
  revalidatePath("/app/collections");
  return { ok: "Saved." };
}

/**
 * The Owner chooses who pays the BIR for this return (migration 20270129000001): the
 * client pays us, we advance the tax, or the client pays the BIR directly.
 */
export async function setBirPaymentAction(filingId: string, _: SignOffState, form: FormData): Promise<SignOffState> {
  await requireOwner();
  const route = text(form.get("bir_payment"));
  if (!isBirPayment(route)) return { error: "Choose who pays the BIR for this return." };
  const reason = text(form.get("reason"));
  if (reason.length > 500) return { error: "Keep the reason under 500 characters." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_filing_bir_payment", { p_filing: filingId, p_route: route, p_reason: reason || null });
  if (error) return { error: error.message };
  revalidatePath(`/app/filings/${filingId}`);
  revalidatePath("/app/collections", "layout");
  revalidatePath("/app/review");
  return { ok: "Saved." };
}

/** Starts an amended return of a filed one (spec §4.3) and opens it. */
export async function amendFilingAction(filingId: string, _: SignOffState, form: FormData): Promise<SignOffState> {
  await getIdentity();
  const reason = text(form.get("reason"));
  if (!reason) return { error: "Give the reason for the amended return." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("amend_filing", { p_filing: filingId, p_reason: reason });
  if (error) return { error: error.message };
  revalidatePath("/app", "layout");
  redirect(`/app/filings/${data as string}`);
}

/**
 * The Owner deletes a return not yet filed, created by mistake (migration
 * 20270121000001). The filing run does not create that period again.
 */
export async function deleteFilingAction(filingId: string, clientId: string, reason: string): Promise<{ error?: string }> {
  await requireOwner();
  if (!reason) return { error: "Give the reason for deleting the return." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("delete_filing", { p_filing: filingId, p_reason: reason });
  if (error) return { error: error.message };
  await removeStoredFiles(data as StoredFile[]);
  revalidatePath("/app", "layout");
  redirect(`/app/clients/${clientId}/returns`);
}

/**
 * W1, recommendation 3: a return cannot be marked prepared while a tie-out it needs
 * (src/lib/workpapers/tieouts.ts) differs by more than ₱1 without a written
 * explanation, in any month it covers. Returns what to do, or null.
 */
async function tieOutsBlocking(supabase: Awaited<ReturnType<typeof supabaseServer>>, filingId: string): Promise<string | null> {
  const { data: f } = await supabase.from("filing_instances").select("client_id, form, period_start, period_end").eq("id", filingId).maybeSingle();
  if (!f || !(TIES_FOR_FORM[f.form] ?? []).length) return null;
  const open: string[] = [];
  // Workpapers start with the client's books (any cut-off), and never before the January 2027 cycle.
  const from = await workpapersFrom(supabase, f.client_id);
  for (const m of monthsOf(f.period_start, f.period_end).filter((x) => x >= from)) {
    const file = await loadPeriodFile(supabase, f.client_id, m);
    for (const t of blockingTies(file.ties, f.form)) open.push(`${t.id} (${showMonth(m)})`);
  }
  return open.length
    ? `Explain ${open.join(", ")} in the client's Workpapers (0-2 tie-outs) before marking this return prepared: the difference is over ₱1.`
    : null;
}

/**
 * W2, decision 8: a return cannot be marked reviewed until the workpapers it draws on
 * are reviewer-signed, with no open review note, in every month it covers.
 */
async function reviewHolding(supabase: Awaited<ReturnType<typeof supabaseServer>>, filingId: string): Promise<string | null> {
  const { data: f } = await supabase.from("filing_instances").select("client_id, form, period_start, period_end").eq("id", filingId).maybeSingle();
  if (!f || !(REFS_FOR_FORM[f.form] ?? []).length) return null;
  const gaps: string[] = [];
  // Workpapers start with the client's books (any cut-off), and never before the January 2027 cycle.
  const from = await workpapersFrom(supabase, f.client_id);
  for (const m of monthsOf(f.period_start, f.period_end).filter((x) => x >= from)) {
    const file = await loadPeriodFile(supabase, f.client_id, m);
    const open = file.notes.filter((n) => !n.clearedAt).map((n) => n.ref);
    for (const g of reviewGaps(f.form, file.activity, file.signoffs, open)) gaps.push(`${showMonth(m)}: ${g}`);
  }
  return gaps.length ? `Before marking this return reviewed, sign its workpapers in the client's Workpapers: ${gaps.join("; ")}.` : null;
}

/** The first month held by the workpaper gates: the client's books start, not before the go-live cycle. */
async function workpapersFrom(supabase: Awaited<ReturnType<typeof supabaseServer>>, clientId: string): Promise<string> {
  const { data } = await supabase.from("client_books").select("books_start").eq("client_id", clientId).maybeSingle();
  const start = data?.books_start ? `${String(data.books_start).slice(0, 7)}-01` : null;
  return start && start > BOOKS_GO_LIVE ? start : BOOKS_GO_LIVE;
}
