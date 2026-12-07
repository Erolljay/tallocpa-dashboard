/**
 * Pure helpers that turn database rows into a WorksheetContext (load.ts does
 * the querying). Kept free of server-only imports so they can be tested.
 */
import { normalizeAtc } from "./atc";
import { prorateVat, toCentavos } from "./money";
import type { Centavos, SourceDocument, WithholdingEntry, WorksheetResult } from "./types";
import { displayName, fullAddress, partyTinLabel, type Party } from "@/lib/parties/format";
import { partyKey } from "@/lib/parties/tin";

const SOURCE_DOC_TYPES = ["sales_invoice", "purchase_receipt", "bir_2307_received", "bir_2307_issued", "other"] as const;

export interface DocumentRow {
  id: string;
  doc_type: string;
  document_month: string;
  status: string;
  /** extractions.approved_fields (one row per document, embedded by PostgREST as an object or a one-item array). */
  extractions: { approved_fields: Record<string, string | number | null> | null } | { approved_fields: Record<string, string | number | null> | null }[] | null;
}

function approvedFields(row: DocumentRow): Record<string, string | number | null> | null {
  const e = Array.isArray(row.extractions) ? row.extractions[0] : row.extractions;
  return e?.approved_fields ?? null;
}

/**
 * A document counts on a return only once a staff member approved its figures
 * (spec §3.5): approve_document() saves extractions.approved_fields and marks
 * the document Posted. A document marked Posted without approved figures
 * (review_document 'post', e.g. a COR or a filed return) has nothing to count.
 */
export function isApproved(row: DocumentRow): boolean {
  return row.status === "posted" && approvedFields(row) != null;
}

const text = (v: string | number | null | undefined): string | null => {
  if (v == null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};
const amount = (v: string | number | null | undefined): Centavos => toCentavos(v ?? null) ?? 0;

/** The per-category split columns (net of VAT) a register line or Books row may carry. */
export interface CategorySplitColumns {
  vatable_capital?: string | number | null;
  vatable_goods?: string | number | null;
  vatable_services?: string | number | null;
}

/** The split columns → SourceDocument fields; nothing when none is there (an older document keeps its slpCategory). */
export function categorySplit(r: CategorySplitColumns): Pick<SourceDocument, "vatableCapital" | "vatableGoods" | "vatableServices"> {
  const [cap, goods, svc] = [r.vatable_capital, r.vatable_goods, r.vatable_services].map((v) => toCentavos(v ?? null));
  if (cap == null && goods == null && svc == null) return {};
  return { vatableCapital: cap ?? 0, vatableGoods: goods ?? 0, vatableServices: svc ?? 0 };
}

/** A purchase's VATable amount (net of VAT) and VAT per SLP column. */
export interface CategoryAmounts {
  capital: Centavos;
  goods: Centavos;
  services: Centavos;
  vatCapital: Centavos;
  vatGoods: Centavos;
  vatServices: Centavos;
}

/**
 * Where a purchase's VATable amount `vatable` (and its VAT `vat`) goes on the SLP and in
 * 44A/44B: the document's split when it has one that adds up to `vatable`, else all of
 * it in its SLP category (other goods when none, or zero-rated / exempt), as before.
 * A split that does not add up (e.g. a Books row that is already one category of its
 * invoice, carrying the whole invoice's split) is not used: the row's category is.
 * VAT is shared with prorateVat.
 */
export function purchaseCategoryAmounts(d: Pick<SourceDocument, "slpCategory" | "vatableCapital" | "vatableGoods" | "vatableServices">, vatable: Centavos, vat: Centavos): CategoryAmounts {
  const split = [d.vatableCapital ?? 0, d.vatableGoods ?? 0, d.vatableServices ?? 0];
  // The database accepts a split up to a centavo off `vatable` (register_lines_vatable_split_check);
  // that centavo goes to the last non-zero category, as the Books posting does.
  const off = vatable - (split[0] + split[1] + split[2]);
  const last = split.findLastIndex((x) => x !== 0);
  const hasSplit = (d.vatableCapital != null || d.vatableGoods != null || d.vatableServices != null) && Math.abs(off) <= 1 && last >= 0;
  if (hasSplit) split[last] += off;
  const parts = hasSplit ? split : [0, 0, 0];
  if (!hasSplit) parts[d.slpCategory === "capital_goods" ? 0 : d.slpCategory === "services" ? 2 : 1] = vatable;
  const [vc, vg, vs] = prorateVat(vat, parts);
  return { capital: parts[0], goods: parts[1], services: parts[2], vatCapital: vc, vatGoods: vg, vatServices: vs };
}

/**
 * A per-document withholding list → its entries, or undefined when there is none: the
 * approved field `withholding_lines` (a JSON string), the register's `withholdings` or a
 * Books row's `withholdings` (arrays), each entry {atc, amount, base?} in pesos as numbers
 * or numeric strings. Entries without an ATC or an amount are dropped; so is the whole
 * list when nothing is left.
 */
export function parseWithholdings(v: unknown): WithholdingEntry[] | undefined {
  let raw = v;
  if (typeof v === "string") {
    try {
      raw = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(raw)) return undefined;
  const out: WithholdingEntry[] = [];
  for (const r of raw) {
    if (r == null || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    const atc = normalizeAtc(typeof row.atc === "string" ? row.atc : null);
    const num = (x: unknown) => (typeof x === "string" || typeof x === "number" ? toCentavos(x) : null);
    const amt = num(row.amount);
    if (!atc || amt == null || amt === 0) continue;
    const base = num(row.base);
    out.push(base != null && base > 0 ? { atc, amount: amt, base } : { atc, amount: amt });
  }
  return out.length ? out : undefined;
}

/**
 * A document's withholding, one entry per ATC: its `withholdings` when it has them, else
 * the single ATC and amount (one entry, even with no ATC or nothing withheld, so the
 * returns can say so as before).
 */
export function withholdingEntries(d: Pick<SourceDocument, "atc" | "withholding" | "withholdings">): { atc: string | null; amount: Centavos; base?: Centavos }[] {
  return d.withholdings?.length ? d.withholdings : [{ atc: d.atc, amount: d.withholding }];
}

/** `withholdings` on a SourceDocument, only when there are some (else the key stays absent). */
const withWithholdings = (v: unknown): Pick<SourceDocument, "withholdings"> => {
  const w = parseWithholdings(v);
  return w ? { withholdings: w } : {};
};

/** An approved document row → SourceDocument (amounts in centavos), or null if it is not one a return reads. */
export function toSourceDocument(row: DocumentRow): SourceDocument | null {
  if (!isApproved(row)) return null;
  if (!(SOURCE_DOC_TYPES as readonly string[]).includes(row.doc_type)) return null;
  const f = approvedFields(row) ?? {};
  return {
    id: row.id,
    docType: row.doc_type as SourceDocument["docType"],
    month: row.document_month.slice(0, 10),
    date: text(f.date),
    number: text(f.number),
    partyName: text(f.party_name),
    partyTin: text(f.party_tin),
    partyAddress: text(f.party_address),
    vatable: amount(f.vatable),
    vatExempt: amount(f.vat_exempt),
    zeroRated: amount(f.zero_rated),
    vat: amount(f.vat),
    total: amount(f.total),
    atc: normalizeAtc(text(f.atc)),
    withholding: amount(f.withholding),
    ...withWithholdings(f.withholding_lines),
    ...categorySplit(f),
  };
}

/** A register line as the worksheet loader reads it (migration 20261125000001_register.sql). */
export interface RegisterSourceRow {
  document_id: string;
  kind: "sale" | "purchase" | "cwt_received" | "ewt_issued";
  month: string;
  line_date: string | null;
  reference: string | null;
  party_name: string | null;
  party_tin: string | null;
  party_address: string | null;
  vatable: string | number;
  vat_exempt: string | number;
  zero_rated: string | number;
  vat: string | number;
  total: string | number;
  atc: string | null;
  withholding: string | number;
  slp_category: SourceDocument["slpCategory"];
  /** Net of VAT per SLP category (Part 2), null on older lines; absent before the migration. */
  vatable_capital?: string | number | null;
  vatable_goods?: string | number | null;
  vatable_services?: string | number | null;
  /** Several withholding ATCs: [{atc, amount, base?}] (register_lines.withholdings); null or absent with one. */
  withholdings?: unknown;
}

const DOC_TYPE_OF_KIND = { sale: "sales_invoice", purchase: "purchase_receipt", cwt_received: "bir_2307_received", ewt_issued: "bir_2307_issued" } as const;

/**
 * A register line → SourceDocument (one register, slice 2): the same figures
 * toSourceDocument reads from the approved document, since the database writes
 * the line from those fields, plus the line's SLP category.
 */
export function fromRegisterLine(r: RegisterSourceRow): SourceDocument {
  return {
    id: r.document_id,
    docType: DOC_TYPE_OF_KIND[r.kind],
    month: String(r.month).slice(0, 10),
    date: r.line_date ? String(r.line_date).slice(0, 10) : null,
    number: text(r.reference),
    partyName: text(r.party_name),
    partyTin: text(r.party_tin),
    partyAddress: text(r.party_address),
    vatable: amount(r.vatable),
    vatExempt: amount(r.vat_exempt),
    zeroRated: amount(r.zero_rated),
    vat: amount(r.vat),
    total: amount(r.total),
    atc: normalizeAtc(text(r.atc)),
    withholding: amount(r.withholding),
    ...withWithholdings(r.withholdings),
    slpCategory: r.slp_category ?? null,
    ...categorySplit(r),
  };
}

/** A row of the database function books_return_sources (migration 20261127000001): one invoice and kind of source, by tax code. */
export interface BooksSourceRow {
  invoice_id: string;
  source: "sales_invoice" | "purchase_receipt" | "bir_2307_received" | "bir_2307_issued";
  month: string;
  issue_date: string | null;
  reference: string | null;
  party_id: string | null;
  party_name: string | null;
  party_tin: string | null;
  slp_category: SourceDocument["slpCategory"];
  vatable: string | number;
  /** Net of VAT per SLP category (Part 2), from the invoice's IVAT12-CG / -OG / -S lines; may be absent or null. */
  vatable_capital?: string | number | null;
  vatable_goods?: string | number | null;
  vatable_services?: string | number | null;
  vat_exempt: string | number;
  zero_rated: string | number;
  non_vat: string | number;
  vat: string | number;
  total: string | number;
  atc: string | null;
  tax_code: string | null;
  withholding: string | number;
  /** Several withholding ATCs on the invoice: [{atc, amount, base?}]; null or absent with one. */
  withholdings?: unknown;
  uncoded: string | number;
  cwt_supported: boolean | null;
  cwt_followed_up_at: string | null;
  document_id: string | null;
}

/**
 * A Books row → SourceDocument: the Sales or Purchase Invoice's figures by tax code, or its
 * withholding (CWT, VAT withheld or EWT) as the 2307 it stands for. The id is the invoice's.
 */
export function fromBooksRow(r: BooksSourceRow): SourceDocument {
  const doc: SourceDocument = {
    id: r.invoice_id,
    docType: r.source,
    month: String(r.month).slice(0, 10),
    date: r.issue_date ? String(r.issue_date).slice(0, 10) : null,
    number: text(r.reference),
    partyName: text(r.party_name),
    partyTin: text(r.party_tin),
    partyAddress: null,
    vatable: amount(r.vatable),
    vatExempt: amount(r.vat_exempt),
    zeroRated: amount(r.zero_rated),
    vat: amount(r.vat),
    total: amount(r.total),
    atc: normalizeAtc(text(r.atc)),
    withholding: amount(r.withholding),
    ...withWithholdings(r.withholdings),
    slpCategory: r.slp_category ?? null,
    ...categorySplit(r),
    fromBooks: true,
    nonVat: amount(r.non_vat),
    uncoded: amount(r.uncoded),
    taxCode: r.tax_code,
  };
  if (r.source === "bir_2307_received") {
    doc.cwtSupported = r.cwt_supported === true;
    doc.cwtFollowedUpAt = r.cwt_followed_up_at;
  }
  return doc;
}

/** "2026-02-14" → "2026-02-01". */
export const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Is the month (first day) inside [periodStart, periodEnd]? */
export function monthInPeriod(month: string, periodStart: string, periodEnd: string): boolean {
  const m = monthOf(month);
  return m >= monthOf(periodStart) && m <= monthOf(periodEnd);
}

/** First days of the months from periodStart to periodEnd. */
export function monthsInPeriod(periodStart: string, periodEnd: string): string[] {
  const out: string[] = [];
  let y = Number(periodStart.slice(0, 4));
  let m = Number(periodStart.slice(5, 7));
  const end = monthOf(periodEnd);
  for (;;) {
    const iso = `${y}-${String(m).padStart(2, "0")}-01`;
    if (iso > end) break;
    out.push(iso);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * First day of the taxable year that contains `date`, for a year ending in
 * `fyeMonth` (12 = calendar year). Same rule as private.taxable_year() in
 * the documents migration. Withholding forms use the calendar year (fyeMonth 12).
 */
export function taxableYearStart(date: string, fyeMonth: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const startMonth = (fyeMonth % 12) + 1;
  const startYear = m >= startMonth ? y : y - 1;
  return `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
}

/**
 * Key for one earlier worksheet in `WorksheetContext.priorFigures`:
 * "<form>@<YYYY-MM of the period start>", e.g. "0619-E@2026-01", "1701Q@2026-04".
 * The bare form code ("0619-E") holds the latest earlier worksheet of that form.
 */
export const priorKey = (form: string, periodStart: string) => `${form}@${periodStart.slice(0, 7)}`;

/** The figure key holding the return's tax due (TAX_DUE_FIGURE), saved with the worksheet; the database bills it. */
export const TAX_DUE_FIGURE = "__tax_due";

/**
 * The tax due on the return, from its worksheet (Owner, 26 November 2026: no longer typed by
 * hand): the TOTAL AMOUNT PAYABLE line (the one line with emphasis "payable"), never below
 * zero (an overpayment is nothing to collect). Information returns (1604-C, 1604-E) have no
 * such line: nothing is due.
 */
export function taxDueOf(result: Pick<WorksheetResult, "sections">): Centavos {
  const line = result.sections.flatMap((s) => s.lines).find((l) => l.emphasis === "payable");
  return Math.max(0, line?.amount ?? 0);
}

/** Every line with an amount, line key → centavos: what later worksheets read as priorFigures; plus the tax due. */
export function flattenFigures(result: Pick<WorksheetResult, "sections">): Record<string, Centavos> {
  const out: Record<string, Centavos> = {};
  for (const s of result.sections) for (const l of s.lines) if (l.amount != null) out[l.key] = l.amount;
  out[TAX_DUE_FIGURE] = taxDueOf(result);
  return out;
}

export interface PriorWorksheetRow {
  form: string;
  periodStart: string;
  figures: Record<string, Centavos>;
}

/** priorFigures from earlier worksheets (any order): one entry per worksheet, plus the latest per form. */
export function buildPriorFigures(rows: PriorWorksheetRow[]): Record<string, Record<string, Centavos>> {
  const out: Record<string, Record<string, Centavos>> = {};
  const sorted = [...rows].sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  for (const r of sorted) {
    out[priorKey(r.form, r.periodStart)] = r.figures;
    out[r.form] = r.figures;
  }
  return out;
}

/**
 * Uses the firm-wide parties directory for documents whose TIN is on file, so
 * BIR attachments carry the registered name, address and branch code rather
 * than what OCR read off the document.
 */
export function withDirectoryParty(doc: SourceDocument, directory: Map<string, Party>): SourceDocument {
  const key = partyKey(doc.partyTin);
  const p = key ? directory.get(key) : undefined;
  if (!p) return doc;
  return {
    ...doc,
    partyName: displayName(p) || doc.partyName,
    partyAddress: fullAddress(p) || doc.partyAddress,
    partyZip: p.zip_code,
    partyTin: partyTinLabel(p),
    party: {
      kind: p.kind,
      registeredName: p.registered_name,
      lastName: p.last_name,
      firstName: p.first_name,
      middleName: p.middle_name,
      verified: Boolean(p.verified_at),
    },
  };
}
