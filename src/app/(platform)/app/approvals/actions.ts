"use server";

import { revalidatePath } from "next/cache";
import { requireOwner, requireStaff } from "@/lib/auth";
import { readTicks } from "@/lib/approvals/approvals";
import { datFiles } from "@/lib/esubmission/dat";
import { supabaseServer } from "@/lib/supabase/server";

export type ApprovalState = { ok?: string; error?: string; /** What stayed on the list, by row id. */ left?: { id: string; why: string }[] };

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function refresh() {
  revalidatePath("/app", "layout");
  revalidatePath("/portal", "layout");
}

/**
 * The final approval of the ticked returns of a pod. The database runs every check of the
 * final approval on each one and leaves out the exceptions (approve_returns_together).
 */
export async function approveReturnsAction(_: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireOwner();
  const picked = readTicks(form.getAll("row").map(String));
  if (picked.length === 0) return { error: "Tick the returns to approve." };
  const supabase = await supabaseServer();
  // The DAT attachments of each return, as at the single approval (decision 15). One that
  // cannot be worked out, or whose worksheet has problems, is left for the Owner to open.
  const items: { id: string; tax_due: number | null; dat_files: string[] }[] = [];
  const left: { id: string; why: string }[] = [];
  for (let i = 0; i < picked.length; i += 8) {
    await Promise.all(
      picked.slice(i, i + 8).map(async (p) => {
        try {
          const dat = await datFiles(p.id, supabase);
          if (dat.problem) left.push({ id: p.id, why: dat.problem });
          else items.push({ id: p.id, tax_due: p.amount, dat_files: dat.files.map((f) => f.fileName) });
        } catch {
          left.push({ id: p.id, why: "Its BIR attachments could not be worked out: open it" });
        }
      }),
    );
  }
  let approved = 0;
  if (items.length) {
    const { data, error } = await supabase.rpc("approve_returns_together", { p_items: items });
    if (error) return { error: error.message };
    const r = data as { approved: number; left: { id: string; why: string }[] };
    approved = r.approved;
    left.push(...r.left);
  }
  refresh();
  return { ok: approved ? `${plural(approved, "return")} approved.` : undefined, left };
}

/** Checks the ticked bills of a pod, or one opened bill (`together` false), and sends them to the clients. */
export async function checkBillsAction(together: boolean, _: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireOwner();
  const picked = readTicks(form.getAll("row").map(String));
  if (picked.length === 0) return { error: "Tick the bills to approve." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("check_bills", { p_items: picked.map((p) => ({ id: p.id, total: p.amount })), p_together: together });
  if (error) return { error: error.message };
  const r = data as { sent: number; left: { id: string; why: string }[] };
  refresh();
  return { ok: r.sent ? `${plural(r.sent, "bill")} approved and sent.` : undefined, left: r.left };
}

/** Sends a held bill back to the pod with what to fix; the client still sees nothing. */
export async function returnBillAction(soaId: string, _: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireOwner();
  const note = text(form.get("note"));
  if (!note) return { error: "Say what to fix on the bill." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("return_bill", { p_soa: soaId, p_note: note });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Sent back to the pod." };
}

/** Saves what the Owner opens before approving the rest together. */
export async function saveRulesAction(kind: "returns" | "bills", _: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireOwner();
  const over = text(form.get("over")).replace(/,/g, "");
  if (over && !/^\d+(\.\d{1,2})?$/.test(over)) return { error: "Enter an amount of zero or more, or leave it blank." };
  const on = (k: string) => form.get(k) === "on";
  const rules =
    kind === "returns"
      ? { over, key_clients: on("key_clients"), firm_advances: on("firm_advances"), sent_back: on("sent_back"), past_due: on("past_due") }
      : { over, key_clients: on("key_clients"), typed_items: on("typed_items"), first_bill: on("first_bill") };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_approval_rules", { p_kind: kind, p_rules: rules });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

export async function setKeyClientAction(clientId: string | null, key: boolean, _: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireOwner();
  const id = clientId ?? text(form.get("client_id"));
  if (!id) return { error: "Choose the client." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_key_client", { p_client: id, p_key: key });
  if (error) return { error: error.message };
  refresh();
  return {};
}

/** The client's reviewer (or the Owner) tells the Owner that a client is not following the system. */
export async function flagClientAction(clientId: string, _: ApprovalState, form: FormData): Promise<ApprovalState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("flag_client", { p_client: clientId, p_note: text(form.get("note")) });
  if (error) return { error: error.message };
  refresh();
  return { ok: "The Owner sees it on this client's returns and bills." };
}

export async function clearFlagAction(clientId: string): Promise<ApprovalState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("clear_client_flag", { p_client: clientId });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Cleared." };
}
