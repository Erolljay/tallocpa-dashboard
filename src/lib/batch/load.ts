import "server-only";
/**
 * What the batch checks need from the database (B1): the chart, the books start,
 * months locked by a filed return, VAT registration, and the documents already
 * approved for the client. Runs as the signed-in staff member (RLS).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { allRows } from "@/lib/supabase/all-rows";
import { manilaToday } from "@/lib/filings/run";
import { dupKey, type BatchAccount, type BatchContext, type BatchKind } from "./register";
import type { TemplateInput } from "./xlsx";

const monthsBetween = (from: string, to: string) => {
  const out: string[] = [];
  const d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  while (d.toISOString().slice(0, 10) <= to && out.length < 240) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
};

export async function loadAccounts(db: SupabaseClient, clientId: string): Promise<BatchAccount[]> {
  const { data } = await db.from("ledger_accounts").select("id, code, name, type, control").eq("client_id", clientId).eq("active", true).order("code");
  return (data ?? []) as BatchAccount[];
}

/** Null when the client has no chart of accounts yet. */
export async function loadBatchContext(db: SupabaseClient, clientId: string, kind: BatchKind): Promise<BatchContext | null> {
  const docType = kind === "sales" ? "sales_invoice" : "purchase_receipt";
  const [{ data: books }, accounts, { data: filed }, { data: vat }, { data: approved }, { data: machines }] = await Promise.all([
    db.from("client_books").select("books_start").eq("client_id", clientId).maybeSingle(),
    loadAccounts(db, clientId),
    db.from("filing_instances").select("period_start, period_end").eq("client_id", clientId).in("status", ["filed", "paid", "proof_uploaded"]),
    db.from("obligations").select("start_date, end_date").eq("client_id", clientId).eq("form", "2550Q"),
    allRows((a, b) =>
      db.from("extractions").select("approved_fields, documents!inner(client_id, doc_type, status)").eq("documents.client_id", clientId).eq("documents.doc_type", docType).eq("documents.status", "posted").not("approved_fields", "is", null).order("document_id").range(a, b),
    ),
    db.from("client_pos_machines").select("min").eq("client_id", clientId).eq("active", true),
  ]);
  if (!books) return null;
  const lockedMonths = new Set((filed ?? []).flatMap((f) => monthsBetween(String(f.period_start), String(f.period_end))));
  const periods = (vat ?? []) as { start_date: string; end_date: string | null }[];
  const existing = new Set(
    (approved ?? []).map((a) => dupKey(kind, (a.approved_fields ?? {}) as { number?: string | null; party_tin?: string | null })).filter((k): k is string => Boolean(k)),
  );
  return {
    kind,
    accounts,
    today: manilaToday(),
    booksStart: String(books.books_start).slice(0, 10),
    lockedMonths,
    vatRegistered: (date) => periods.some((p) => String(p.start_date) <= date && (!p.end_date || String(p.end_date) >= date)),
    existing,
    // Optional for staff too (Owner, 9 December 2026): the reviewer chooses it before posting.
    accountOptional: true,
    posMachines: (machines ?? []).map((m) => String(m.min)),
  };
}

interface UploadContext {
  books_start: string | null;
  accounts: BatchAccount[];
  locked: { start: string; end: string }[];
  vat: { start: string; end: string | null }[];
  existing: { number: string; party_tin: string }[];
  machines: string[];
}

/**
 * A client's own upload in the portal (contacts cannot read the ledger): the checks run
 * against public.batch_upload_context, for the invoice numbers in the file. The account
 * title is optional; the Batch Reviewer and staff choose it. Null when the books are
 * not set up yet.
 */
export async function loadPortalBatchContext(db: SupabaseClient, clientId: string, kind: BatchKind, numbers: string[]): Promise<BatchContext | null> {
  const { data, error } = await db.rpc("batch_upload_context", { p_client: clientId, p_kind: kind, p_numbers: numbers.map((number) => ({ number })) });
  if (error) throw new Error(`Could not check the file: ${error.message}`);
  const c = data as UploadContext;
  if (!c.books_start) return null;
  return {
    kind,
    accounts: c.accounts,
    today: manilaToday(),
    booksStart: String(c.books_start).slice(0, 10),
    lockedMonths: new Set(c.locked.flatMap((f) => monthsBetween(String(f.start), String(f.end)))),
    vatRegistered: (date) => c.vat.some((p) => String(p.start) <= date && (!p.end || String(p.end) >= date)),
    existing: new Set(c.existing.map((e) => dupKey(kind, { number: e.number, party_tin: e.party_tin || null })).filter((k): k is string => Boolean(k))),
    accountOptional: true,
    posMachines: c.machines ?? [],
  };
}

interface TemplateParties {
  tin: string;
  branch_code: string;
  kind: "individual" | "non_individual";
  registered_name: string | null;
  last_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  registered_address: string | null;
  zip_code: string | null;
}

/**
 * What the template download needs, for staff and for a client's contact alike: the chart,
 * the VAT layout (VAT-registered today), the POS column (any active machine) and the
 * client's customers or suppliers for the Parties sheet. Null when the client is not found.
 */
export async function loadTemplateInput(db: SupabaseClient, clientId: string, kind: BatchKind, clientName: string): Promise<TemplateInput | null> {
  const [ctx, parties] = await Promise.all([
    db.rpc("batch_upload_context", { p_client: clientId, p_kind: kind }),
    db.rpc("batch_template_parties", { p_client: clientId, p_kind: kind }),
  ]);
  if (ctx.error || parties.error) return null;
  const c = ctx.data as UploadContext;
  const today = manilaToday();
  return {
    kind,
    clientName,
    accounts: c.accounts,
    layout: {
      vat: c.vat.some((p) => String(p.start) <= today && (!p.end || String(p.end) >= today)),
      pos: kind === "sales" && (c.machines ?? []).length > 0,
    },
    parties: ((parties.data ?? []) as TemplateParties[]).map((p) => ({
      tin: `${p.tin}-${p.branch_code}`,
      kind: p.kind,
      registeredName: p.registered_name,
      lastName: p.last_name,
      firstName: p.first_name,
      middleName: p.middle_name,
      address: [p.registered_address, p.zip_code].filter(Boolean).join(" ") || null,
    })),
  };
}
