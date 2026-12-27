import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toCentavos } from "@/lib/returns/money";
import { pesoFigures, type VatBy } from "./pesos";
import { isForeignSupplier } from "./suppliers";

type Fields = Record<string, string | null>;
type Ext = { fields: Fields | null; approved_fields: Fields | null };
type Row = {
  document_id: string; currency: string; net: string | number; vat: string | number; vat_by: VatBy; claim_vat: boolean; peso_paid: string | number | null; paid_on: string | null;
  documents: { status: string; extractions: Ext | Ext[] | null };
};
const num = (v: string | number | null) => toCentavos(v) ?? 0;
const extOf = (e: Ext | Ext[] | null) => (Array.isArray(e) ? e[0] : e) ?? null;

export interface ForeignServiceItem {
  documentId: string;
  /** Null until the pesos paid are entered, with rate and base. */
  paidOn: string | null;
  rate: number | null;
  base: number | null;
  /** In pesos; 0 when no one charged it or the pesos are not entered. */
  vat: number;
  supplier: string;
  tin: string | null;
  number: string | null;
  currency: string;
  /** Paid the supplier, in hundredths of the foreign currency. */
  foreign: number;
  vatBy: VatBy;
  claimed: boolean;
  posted: boolean;
}

/**
 * A client's foreign digital services paid between two days (and those with no date yet),
 * its 1600-VT by month, and the purchases in the Inbox that look foreign but have no entry.
 */
export async function listForeignServices(db: SupabaseClient, clientId: string, from: string, to: string) {
  const [services, filings, pending] = await Promise.all([
    db.from("foreign_services")
      .select("document_id, currency, net, vat, vat_by, claim_vat, peso_paid, paid_on, documents!inner(status, extractions(fields, approved_fields))")
      .eq("client_id", clientId).or(`paid_on.is.null,and(paid_on.gte.${from},paid_on.lte.${to})`).not("documents.status", "in", "(returned,withdrawn,split)")
      .order("paid_on", { ascending: false, nullsFirst: true }).limit(1000),
    db.from("filing_instances").select("id, status, due_date, period_start, amendment_no").eq("client_id", clientId).eq("form", "1600-VT").order("amendment_no"),
    db.from("documents").select("id, file_name, extractions(fields)").eq("client_id", clientId).eq("doc_type", "purchase_receipt").in("status", ["received", "under_review"]).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (services.error) throw new Error(`Could not read the foreign digital services: ${services.error.message}`);
  const rows = (services.data ?? []) as unknown as Row[];
  const items = rows.map((r): ForeignServiceItem => {
    const ext = extOf(r.documents.extractions);
    const f = ext?.approved_fields ?? ext?.fields ?? {};
    const p = pesoFigures({ currency: r.currency, net: num(r.net), vat: num(r.vat), vatBy: r.vat_by, claimVat: r.claim_vat, pesoPaid: r.peso_paid == null ? null : num(r.peso_paid), paidOn: r.paid_on });
    return {
      documentId: r.document_id, paidOn: r.paid_on?.slice(0, 10) ?? null, rate: p?.rate ?? null, base: p?.net ?? null, vat: p?.vat ?? 0,
      supplier: f.party_name || "No supplier name", tin: f.party_tin ?? null, number: f.number ?? null, currency: r.currency, foreign: num(r.net) + num(r.vat),
      vatBy: r.vat_by, claimed: r.claim_vat, posted: r.documents.status === "posted",
    };
  });
  const entered = new Set(rows.map((r) => r.document_id));
  const toEnter = ((pending.data ?? []) as unknown as { id: string; file_name: string; extractions: Ext | Ext[] | null }[]).flatMap((d) => {
    const name = extOf(d.extractions)?.fields?.party_name ?? null;
    return !entered.has(d.id) && isForeignSupplier(name) ? [{ id: d.id, name: name ?? d.file_name }] : [];
  });
  // By month (YYYY-MM); the latest amendment last, so it wins.
  const returns = new Map(((filings.data ?? []) as { id: string; status: string; due_date: string; period_start: string }[]).map((f) => [f.period_start.slice(0, 7), { id: f.id, status: f.status, due: f.due_date.slice(0, 10) }]));
  return { items, toEnter, returns };
}
