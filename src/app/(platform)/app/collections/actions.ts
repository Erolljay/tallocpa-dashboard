"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireBilling, requireOwner } from "@/lib/auth";
import { contributionDescription, isContribution, type Contribution } from "@/lib/collections/collections";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";

export type MoneyState = { ok?: string; error?: string };

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const peso = z.coerce.number("Enter an amount.").positive("Enter an amount above zero.").multipleOf(0.01, "Use at most two decimals.");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date.");

function refresh(clientId?: string) {
  revalidatePath("/app/collections");
  revalidatePath("/app");
  if (clientId) revalidatePath(`/app/collections/${clientId}`);
  revalidatePath("/app/collections/statements/[id]", "page");
  revalidatePath("/portal/billing", "layout");
  revalidatePath("/app/approvals", "layout");
}

/**
 * Runs billing (decision 16c: nothing runs by itself): one client, by the Owner or by
 * staff with Billing Edit assigned to it (20270130000001), or every client in Ready to
 * bill, by the Owner only. The date defaults to today in Manila.
 */
export async function runBillingAction(clientId: string | null, _: MoneyState, form: FormData): Promise<MoneyState> {
  const me = clientId ? await requireBilling("edit") : await requireOwner();
  const d = date.safeParse(text(form.get("billing_date")) || manilaToday());
  if (!d.success) return { error: d.error.issues[0].message };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("run_billing", { p_billing_date: d.data, p_client: clientId });
  if (error) return { error: error.message };
  refresh(clientId ?? undefined);
  const n = Number(data ?? 0);
  // The Owner's bill for one client goes out at once; any other waits for the Owner's check (20270209000001).
  const waits = !me.staff || me.staff.role !== "owner";
  if (clientId) return { ok: !n ? "Nothing ready to bill." : waits ? "The bill is made. It waits for the Owner's check before the client sees it." : "This month's statement was issued or updated." };
  return { ok: n === 0 ? "Nothing ready to bill." : `${n} bill${n === 1 ? "" : "s"} made. They wait for your check in Approvals before the clients see them.` };
}

const depositSchema = z.object({
  received_on: date,
  amount: peso,
  method: z.enum(["transfer", "check", "ewallet", "cash"], "Choose how the client paid."),
  payment_account_id: z.string().uuid().nullable(),
  deposited_by: z.string().uuid().nullable(),
});

export async function recordDepositAction(clientId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const parsed = depositSchema.safeParse({
    received_on: text(form.get("received_on")),
    amount: text(form.get("amount")) || undefined,
    method: text(form.get("method")),
    payment_account_id: text(form.get("payment_account_id")) || null,
    deposited_by: text(form.get("deposited_by")) || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("record_deposit", {
    p_client: clientId,
    p_received_on: v.received_on,
    p_amount: v.amount,
    p_payment_account: v.payment_account_id,
    p_reference: text(form.get("reference")),
    p_bir_invoice_number: text(form.get("bir_invoice_number")),
    p_note: text(form.get("note")),
    p_due_ids: form.getAll("due_ids").map(String),
    p_method: v.method,
    p_deposited_by: v.method === "cash" ? v.deposited_by : null,
  });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Payment recorded." };
}

/** A fee or charge: the Owner, or staff with Billing Edit for a client assigned to them (the database checks the client). */
export async function addChargeAction(clientId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireBilling("edit");
  const kind = text(form.get("kind")) === "contribution" ? "contribution" : "other";
  const amount = peso.safeParse(text(form.get("amount")) || undefined);
  if (!amount.success) return { error: amount.error.issues[0].message };
  const due = date.safeParse(text(form.get("due_on")));
  if (!due.success) return { error: "Enter the due date." };
  let description = text(form.get("description"));
  let contribution: Contribution | null = null;
  if (kind === "contribution") {
    const agency = text(form.get("agency"));
    const month = text(form.get("month"));
    if (!isContribution(agency) || !/^\d{4}-\d{2}$/.test(month)) return { error: "Choose the agency and the month." };
    contribution = agency;
    description = contributionDescription(agency, month);
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("add_client_charge", {
    p_client: clientId, p_kind: kind, p_description: description, p_amount: amount.data, p_due_on: due.data, p_contribution: contribution,
  });
  if (error) return { error: error.message };
  refresh(clientId);
  if (text(form.get("then")) !== "bill") return { ok: "Added. It goes on the next statement." };

  // "Add and bill now": an ad hoc job done today is billed at once, on today's statement,
  // then whoever billed lands on it to copy the link for the client.
  const today = manilaToday();
  const billed = await supabase.rpc("run_billing", { p_billing_date: today, p_client: clientId });
  if (billed.error) return { error: `Added, but billing did not run: ${billed.error.message}` };
  // The month's statement (one per client per month); the latest, for months billed before monthly statements.
  const { data: soa } = await supabase.from("soas").select("id").eq("client_id", clientId).eq("billing_month", `${today.slice(0, 7)}-01`).order("billing_date", { ascending: false }).limit(1).maybeSingle();
  if (!soa) return { error: "Added, but no statement was issued. Use Bill this client now." };
  redirect(`/app/collections/statements/${soa.id}`);
}

export async function voidDepositAction(clientId: string, depositId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("void_deposit", { p_deposit: depositId, p_reason: text(form.get("reason")) });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Payment voided." };
}

/** Opens one client's portal until a date though a bill is past due (portal payment lock, 20270210000001). */
export async function openPortalLockAction(clientId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const until = date.safeParse(text(form.get("until")));
  if (!until.success) return { error: until.error.issues[0].message };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("open_portal_lock", { p_client: clientId, p_until: until.data, p_reason: text(form.get("reason")) });
  if (error) return { error: error.message };
  refresh(clientId);
  revalidatePath("/portal", "layout");
  return { ok: "Opened." };
}

/** Ends the exception: the lock applies again while a bill is past due. */
export async function closePortalLockAction(clientId: string): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("close_portal_lock", { p_client: clientId });
  if (error) return { error: error.message };
  refresh(clientId);
  revalidatePath("/portal", "layout");
  return { ok: "The lock applies again." };
}

export async function waiveDueAction(clientId: string, dueId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("waive_due", { p_due: dueId, p_reason: text(form.get("reason")) });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Waived." };
}

/** Approves a late-submission surcharge waiting for the Owner: it goes in Ready to bill. */
export async function approveLateSurchargeAction(clientId: string, surchargeId: string): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("approve_late_surcharge", { p_id: surchargeId });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Approved. It goes on the next statement." };
}

/** Waives a late-submission surcharge waiting for the Owner, with a reason. */
export async function waiveLateSurchargeAction(clientId: string, surchargeId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("waive_late_surcharge", { p_id: surchargeId, p_reason: text(form.get("reason")) });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Waived." };
}

export async function applyCreditAction(clientId: string): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("apply_client_credit", { p_client: clientId });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: Number(data) > 0 ? "Credit applied to open items." : "No credit or nothing open to apply it to." };
}

/** Records that one contribution item (SSS, PhilHealth, Pag-IBIG or a loan payment) was remitted: its money is no longer held. */
export async function markRemittedAction(clientId: string, dueId: string, _: MoneyState, form: FormData): Promise<MoneyState> {
  await requireOwner();
  const d = date.safeParse(text(form.get("remitted_on")));
  if (!d.success) return { error: "Enter the date it was remitted." };
  const reference = text(form.get("reference"));
  if (reference.length > 100) return { error: "Keep the reference under 100 characters." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("mark_contribution_remitted", { p_due: dueId, p_remitted_on: d.data, p_reference: reference });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Marked remitted." };
}

export async function clearRemittedAction(clientId: string, dueId: string): Promise<MoneyState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("clear_contribution_remitted", { p_due: dueId });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Remittance undone; the money is held again." };
}

export type ShareLinkState = { error?: string; path?: string };

/**
 * The statement's share link (migration 20270105000001): the client sees it and how to pay without signing in. `renew` stops the old link.
 * The Owner, or staff with Billing View or Edit for the statement's client (20270130000002): they send it to the client.
 */
export async function statementLinkAction(soaId: string, renew: boolean): Promise<ShareLinkState> {
  await requireBilling("view");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("soa_share_token", { p_soa: soaId, p_renew: renew });
  if (error) return { error: error.message };
  return { path: `/pay/${data as string}` };
}

/** New Bill from the Collections page: the same as a client's Add a Fee or Charge, with the client picked in the form. */
export async function newBillAction(state: MoneyState, form: FormData): Promise<MoneyState> {
  const clientId = text(form.get("client_id"));
  if (!z.uuid().safeParse(clientId).success) return { error: "Choose the client." };
  return addChargeAction(clientId, state, form);
}

/** Takes a fee or charge typed by hand off a bill still waiting for the Owner's check (migration 20270209000001). */
export async function removeHeldChargeAction(dueId: string, clientId: string): Promise<MoneyState> {
  await requireBilling("edit");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("remove_held_charge", { p_due: dueId });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Taken off the bill." };
}

/** The pod fixed a bill the Owner sent back: it waits for the check again. */
export async function resubmitBillAction(soaId: string, clientId: string): Promise<MoneyState> {
  await requireBilling("edit");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("resubmit_bill", { p_soa: soaId });
  if (error) return { error: error.message };
  refresh(clientId);
  return { ok: "Sent for the Owner's check." };
}
