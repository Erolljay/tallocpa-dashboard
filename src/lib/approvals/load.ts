import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseRules, type BillRow, type ReturnRow } from "./approvals";

const n = (v: unknown) => (v == null ? null : Number(v));

/** Returns at the final approval, every pod. Owner only (the database refuses anyone else). */
export async function loadReturns(db: SupabaseClient): Promise<{ rows: ReturnRow[]; error: string | null }> {
  const { data, error } = await db.rpc("returns_for_owner");
  return { rows: ((data ?? []) as ReturnRow[]).map((r) => ({ ...r, tax_due: n(r.tax_due) })), error: error?.message ?? null };
}

/** Bills waiting for the Owner's check, and those sent back. Owner only. */
export async function loadBills(db: SupabaseClient): Promise<{ rows: BillRow[]; error: string | null }> {
  const { data, error } = await db.rpc("bills_for_owner");
  return {
    rows: ((data ?? []) as BillRow[]).map((r) => ({
      ...r,
      total: Number(r.total),
      already_sent: Number(r.already_sent),
      last_month: n(r.last_month),
      lines: r.lines.map((l) => ({ ...l, amount: Number(l.amount), sent_amount: n(l.sent_amount) })),
    })),
    error: error?.message ?? null,
  };
}

/** The Owner's choices, the key clients and every current client to pick one from. */
export async function loadChoices(db: SupabaseClient) {
  const [{ data: rules }, { data: keys }, { data: clients }] = await Promise.all([
    db.from("owner_approval_rules").select("*").maybeSingle(),
    db.from("owner_key_clients").select("client_id"),
    db.from("clients").select("id, name").in("status", ["onboarding", "active"]).order("name"),
  ]);
  const key = new Set((keys ?? []).map((k) => k.client_id as string));
  const all = (clients ?? []) as { id: string; name: string }[];
  return { ...parseRules(rules), keyClients: all.filter((c) => key.has(c.id)), otherClients: all.filter((c) => !key.has(c.id)) };
}
