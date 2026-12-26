/**
 * The Owner's approvals by pod (migrations 20270209000001 and 20270209000002), as the
 * screens see them. A pod is the client's reviewer. The database decides what is an
 * exception and refuses it when approving together; this only sorts and words it. Pure.
 */

export type ReturnReason = "flagged" | "key_client" | "tax_over" | "firm_advances" | "sent_back" | "past_due";
export type BillReason = "flagged" | "changed" | "key_client" | "bill_over" | "typed_items" | "first_bill";

export const RETURN_REASON: Record<ReturnReason, string> = {
  flagged: "Not following the system",
  key_client: "Key client",
  tax_over: "Tax over your amount",
  firm_advances: "We advance the tax",
  sent_back: "Was sent back before",
  past_due: "Past its BIR deadline",
};

export const BILL_REASON: Record<BillReason, string> = {
  flagged: "Not following the system",
  changed: "Changed after it was sent",
  key_client: "Key client",
  bill_over: "Bill over your amount",
  typed_items: "Has a fee typed by hand",
  first_bill: "First bill",
};

export interface ReturnRow {
  filing_id: string;
  client_id: string;
  client_code: string;
  client_name: string;
  form: string;
  period_label: string;
  due_date: string;
  tax_due: number | null;
  pod_user: string | null;
  pod_name: string | null;
  prepared_by: string | null;
  reviewed_by: string | null;
  payment_status: "paid" | "partial" | "unpaid" | "not_applicable";
  payment_route: string;
  tax_billed: boolean;
  /** The statement holding this return's tax while it waits for the Owner's check. */
  bill_held: string | null;
  flag_note: string | null;
  can_approve: boolean;
  reasons: ReturnReason[];
}

export interface BillLine {
  id: string;
  kind: "retainer" | "tax" | "contribution" | "other";
  description: string;
  amount: number;
  due_on: string;
  filing_id: string | null;
  /** What the client was shown before the item changed. */
  sent_amount: number | null;
  by: string | null;
}

export interface BillRow {
  soa_id: string;
  reference: string;
  billing_month: string;
  due_on: string;
  client_id: string;
  client_code: string;
  client_name: string;
  pod_user: string | null;
  pod_name: string | null;
  billed_by: string | null;
  billed_at: string;
  total: number;
  already_sent: number;
  last_month: number | null;
  lines: BillLine[];
  tax_deadline: string | null;
  flag_note: string | null;
  returned_at: string | null;
  returned_note: string | null;
  reasons: BillReason[];
}

/** What the Owner opens before approving. `saved` false = not chosen yet, so nothing is approved together. */
export interface ReturnRules { saved: boolean; over: number | null; key_clients: boolean; firm_advances: boolean; sent_back: boolean; past_due: boolean }
export interface BillRules { saved: boolean; over: number | null; key_clients: boolean; typed_items: boolean; first_bill: boolean }

interface RulesRow {
  returns_saved_at: string | null; open_tax_over: string | number | null; open_key_clients: boolean; open_firm_advances: boolean; open_sent_back: boolean; open_past_due: boolean;
  bills_saved_at: string | null; bill_over: string | number | null; bill_key_clients: boolean; bill_typed_items: boolean; bill_first: boolean;
}

const num = (v: string | number | null | undefined) => (v == null ? null : Number(v));

export function parseRules(r: RulesRow | null): { returns: ReturnRules; bills: BillRules } {
  return {
    returns: { saved: Boolean(r?.returns_saved_at), over: num(r?.open_tax_over), key_clients: r?.open_key_clients ?? false, firm_advances: r?.open_firm_advances ?? false, sent_back: r?.open_sent_back ?? false, past_due: r?.open_past_due ?? false },
    bills: { saved: Boolean(r?.bills_saved_at), over: num(r?.bill_over), key_clients: r?.bill_key_clients ?? false, typed_items: r?.bill_typed_items ?? false, first_bill: r?.bill_first ?? false },
  };
}

export interface Pod<T> { key: string; name: string; rows: T[] }

/** Rows by pod: named pods in alphabetical order, the Owner's own last but one, clients with no reviewer last. */
export function byPod<T extends { pod_user: string | null; pod_name: string | null }>(rows: readonly T[], ownerId: string): Pod<T>[] {
  const pods = new Map<string, Pod<T>>();
  for (const r of rows) {
    const key = r.pod_user ?? "none";
    const name = !r.pod_user ? "No reviewer yet" : r.pod_user === ownerId ? "Clients you review" : `${r.pod_name ?? "Reviewer"}'s pod`;
    const pod = pods.get(key) ?? { key, name, rows: [] };
    pod.rows.push(r);
    pods.set(key, pod);
  }
  const rank = (p: Pod<T>) => (p.key === "none" ? 2 : p.key === ownerId ? 1 : 0);
  return [...pods.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** A pod's returns: the exceptions to open, the ones to approve together, and those held by the payment check. */
export function splitReturns(rows: readonly ReturnRow[]) {
  return {
    waiting: rows.filter((r) => !r.can_approve),
    open: rows.filter((r) => r.can_approve && r.reasons.length > 0),
    together: rows.filter((r) => r.can_approve && r.reasons.length === 0),
  };
}

export function splitBills(rows: readonly BillRow[]) {
  return {
    returned: rows.filter((r) => r.returned_at !== null),
    open: rows.filter((r) => r.returned_at === null && r.reasons.length > 0),
    together: rows.filter((r) => r.returned_at === null && r.reasons.length === 0),
  };
}

/** Why a return cannot be approved yet: the client's payment, and what stands in its way. */
export function paymentHold(r: Pick<ReturnRow, "payment_status" | "tax_billed" | "bill_held">): string {
  if (r.bill_held) return "Its bill waits for your check";
  if (!r.tax_billed) return "Its tax is not billed yet";
  return r.payment_status === "partial" ? "The client paid part of it" : "The client has not paid yet";
}

export const sumOf = (rows: readonly { total?: number; tax_due?: number | null }[]) =>
  rows.reduce((s, r) => s + Math.round(Number(r.total ?? r.tax_due ?? 0) * 100), 0) / 100;

/** The value of a ticked row: the id and the amount on the Owner's screen, so a change since then is noticed. */
export const tick = (id: string, amount: number | null) => `${id}|${amount ?? ""}`;
export function readTicks(values: readonly string[]): { id: string; amount: number | null }[] {
  return values.flatMap((v) => {
    const [id, amount] = v.split("|");
    if (!/^[0-9a-f-]{36}$/i.test(id) || amount === undefined) return [];
    return [{ id, amount: amount === "" ? null : Number(amount) }];
  });
}
