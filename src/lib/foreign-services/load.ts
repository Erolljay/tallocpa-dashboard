import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toCentavos, toDecimalString } from "@/lib/returns/money";
import type { ForeignInput } from "./actions";
import { startFrom, type VatBy } from "./pesos";

export interface ForeignServiceRow {
  document_id: string;
  currency: string;
  net: string | number;
  vat: string | number;
  vat_by: VatBy;
  claim_vat: boolean;
  peso_paid: string | number | null;
  paid_on: string | null;
  updated_at: string;
}

/** A document's foreign side, or null. A read that fails never blocks the review. */
export async function loadForeignService(db: SupabaseClient, documentId: string): Promise<ForeignServiceRow | null> {
  const { data } = await db.from("foreign_services").select("document_id, currency, net, vat, vat_by, claim_vat, peso_paid, paid_on, updated_at").eq("document_id", documentId).maybeSingle();
  return (data as ForeignServiceRow | null) ?? null;
}

const text = (v: string | number | null | undefined) => {
  const c = toCentavos(v);
  return c ? toDecimalString(c) : "";
};
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** What the panel shows: what was saved, else the figures read; Missing receipts passes on the pesos it found (?pesos, ?paid). */
export function foreignInput(row: ForeignServiceRow | null, fields: { vatable?: string | null; vat?: string | null; total?: string | null }, sp: Record<string, string | string[] | undefined>): ForeignInput {
  const pesos = text(one(sp.pesos));
  const paid = /^\d{4}-\d{2}-\d{2}$/.test(one(sp.paid)) ? one(sp.paid) : "";
  if (row) return { currency: row.currency, net: text(row.net), vat: text(row.vat), vatBy: row.vat_by, claimVat: row.claim_vat, pesoPaid: text(row.peso_paid) || pesos, paidOn: row.paid_on ?? paid };
  const s = startFrom(fields, (v) => toCentavos(v));
  return { currency: "USD", net: s.net ? toDecimalString(s.net) : "", vat: s.vat ? toDecimalString(s.vat) : "", vatBy: s.vatBy, claimVat: false, pesoPaid: pesos, paidOn: paid };
}
