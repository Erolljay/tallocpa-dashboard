/**
 * Corrections of posted transactions (migration 20270204000002): whether a
 * transaction's month is open (Edit / Delete) or closed (a reversal the client's
 * reviewer approves), the waiting request, and the transaction's history.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type PendingReversal = {
  id: string;
  reversal_date: string;
  reason: string;
  requested_by: string | null;
  requested_at: string;
  can_decide: boolean;
};

export type Correction = { closed: boolean; request: PendingReversal | null };

export type HistoryKind = "entry" | "invoice" | "settlement";

export type HistoryEvent = {
  at: string;
  actor: string;
  event: string;
  detail: string | null;
  amountBefore: number | null;
  amountAfter: number | null;
};

export type ReversalToDecide = {
  id: string;
  clientId: string;
  clientName: string;
  entryId: string;
  entryDate: string;
  memo: string;
  amount: number;
  reversalDate: string;
  reason: string;
  requestedBy: string | null;
  requestedAt: string;
};

const num = (v: unknown): number | null => (v == null ? null : Number(v));

/** How a posted entry is corrected now; open when it cannot be read. */
export async function loadCorrection(db: SupabaseClient, entryId: string | null): Promise<Correction> {
  if (!entryId) return { closed: false, request: null };
  const { data } = await db.rpc("entry_correction", { p_entry: entryId });
  const c = (data ?? {}) as { closed?: boolean; request?: PendingReversal | null };
  return { closed: Boolean(c.closed), request: c.request ?? null };
}

/** A transaction's history, oldest first. */
export async function loadHistory(db: SupabaseClient, kind: HistoryKind, id: string): Promise<HistoryEvent[]> {
  const { data, error } = await db.rpc("transaction_history", { p_kind: kind, p_id: id });
  if (error || !data) return [];
  return (data as { at: string; actor: string; event: string; detail: string | null; amount_before: unknown; amount_after: unknown }[]).map((r) => ({
    at: r.at,
    actor: r.actor,
    event: r.event,
    detail: r.detail,
    amountBefore: num(r.amount_before),
    amountAfter: num(r.amount_after),
  }));
}

/** Reversal requests waiting for the signed-in reviewer (every client's for the Owner), optionally of one client. */
export async function loadReversalsToDecide(db: SupabaseClient, clientId?: string): Promise<ReversalToDecide[]> {
  const { data } = await db.rpc("entry_reversals_to_decide");
  return ((data ?? []) as Record<string, unknown>[])
    .filter((r) => !clientId || r.client_id === clientId)
    .map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      clientName: String(r.client_name),
      entryId: String(r.entry_id),
      entryDate: String(r.entry_date),
      memo: String(r.memo),
      amount: Number(r.amount),
      reversalDate: String(r.reversal_date),
      reason: String(r.reason),
      requestedBy: (r.requested_by as string | null) ?? null,
      requestedAt: String(r.requested_at),
    }));
}

/** One line of history in words: "Edited by Ana: Wrong amount (₱1,000.00 → ₱800.00)". */
export function historyLine(e: HistoryEvent, money: (pesos: number) => string): string {
  const amounts =
    e.amountBefore != null && e.amountAfter != null && e.amountBefore !== e.amountAfter
      ? ` (${money(e.amountBefore)} → ${money(e.amountAfter)})`
      : e.event === "Posted" && e.amountAfter != null
        ? ` (${money(e.amountAfter)})`
        : "";
  return `${e.event} by ${e.actor}${e.detail ? `: ${e.detail}` : ""}${amounts}`;
}
