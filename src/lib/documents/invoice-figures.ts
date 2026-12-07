/**
 * The invoice-style Figures of a sale or purchase on the review form (Owner's
 * decision, December 2026): the lines in the order the invoice footer reads them,
 * VAT worked out from the VAT-inclusive lines, the tax code fixed by the line, and
 * account-title rows that split a portion across accounts. Pure: the review form,
 * the approve action and the tests share it. Amounts are centavos.
 *
 * Stored fields (extractions.approved_fields) stay as before: `vatable` is NET of VAT
 * and the stored `total` is AFTER the SC/PWD discount (as the register, the SLS and
 * private.document_tax_suggestion read it), so vatable + vat_exempt + zero_rated =
 * total − vat + discount. The form shows the invoice's total before the discount.
 *
 * A VAT purchase also stores its VATable amount per SLP category, net of VAT
 * (vatable_capital / vatable_goods / vatable_services; Part 2): `vatable` is their sum,
 * `vat` the document's VAT, and `slp_category` the one category when only one has an
 * amount (else null). VAT per category is not stored: `prorateVat` shares it out.
 *
 *   Sales (VAT-registered)      VATable sales (incl.) → OVAT12, exempt → VES, zero → ZRS
 *   Purchases (VAT-registered)  capital goods / other goods / services (incl.) →
 *                               IVAT12-CG / -OG / -S (any of them on one receipt), exempt → VEP, zero → ZRP
 *   Non-VAT client              one gross line → NVS / NVP
 *   No invoice / no TIN         purchase: one amount → NR or ND; sale: no tax line at all,
 *                               everything to account rows "Not for BIR (Books only)" (BO)
 */
import type { AllocationPortion, DocumentAllocation, DocumentCodes, DocumentPortion, WithholdingRow } from "@/lib/books/actions";
import { parseWithholdingLines } from "@/lib/ocr/fields";
import { formatAmount, prorateVat, toCentavos } from "@/lib/returns/money";

export type InvoiceSide = "sales" | "purchase";
export const PURCHASE_CATEGORIES = ["capital_goods", "other_goods", "services"] as const;
export type PurchaseCategory = (typeof PURCHASE_CATEGORIES)[number];
/** A VAT-inclusive line: the one VATable sales line, or a purchase category. */
export type VatableLine = "sales" | PurchaseCategory;
/** How a purchase without an invoice is kept: deductible but not reported, or not deductible. */
export type NoTinTreatment = "NR" | "ND";
export type FigureMode = "vat" | "non_vat" | "no_tin";

export const PURCHASE_CATEGORY_LABELS: Record<PurchaseCategory, string> = {
  capital_goods: "Purchases – capital goods",
  other_goods: "Purchases – other goods",
  services: "Purchases – services",
};
export const NO_TIN_LABELS: Record<NoTinTreatment, string> = {
  NR: "No invoice – not reported (deductible)",
  ND: "Non-deductible expense",
};
export const BOOKS_ONLY_LABEL = "Not for BIR (Books only)";
/** Each purchase category's portion of the document, stored field (net of VAT) and tax code. */
export const CATEGORY_PORTION = { capital_goods: "vatable_capital", other_goods: "vatable_goods", services: "vatable_services" } as const satisfies Record<PurchaseCategory, DocumentPortion>;
export type CategoryPortion = (typeof CATEGORY_PORTION)[PurchaseCategory];
export const CATEGORY_CODE: Record<PurchaseCategory, string> = { capital_goods: "IVAT12-CG", other_goods: "IVAT12-OG", services: "IVAT12-S" };
export const BOOKS_ONLY_MISSING = "The Not for BIR (Books only) tax code BO is not set up yet: a database migration is pending. Ask the Owner before approving this receipt.";

/** What staff typed (or OCR read) in the Figures; null is blank. */
export interface FigureInputs {
  side: InvoiceSide;
  vatRegistered: boolean;
  noTin: boolean;
  /** VAT inclusive. A sale uses `sales`; a purchase the three categories. */
  vatable: Partial<Record<VatableLine, number | null>>;
  exempt: number | null;
  zero: number | null;
  /** VAT typed over the computed 12%; null takes the computed amount. */
  vatOverride: number | null;
  /** The one amount of a non-VAT client or of a document without an invoice. */
  gross: number | null;
  discount: number | null;
  /** Income tax withheld: the sum of the withholding rows (one per ATC). */
  withholding: number | null;
  vatWithheld: number | null;
  otherDeduction: number | null;
  noTinTreatment: NoTinTreatment;
}

export function blankInputs(side: InvoiceSide, vatRegistered: boolean): FigureInputs {
  return { side, vatRegistered, noTin: false, vatable: {}, exempt: null, zero: null, vatOverride: null, gross: null, discount: null, withholding: null, vatWithheld: null, otherDeduction: null, noTinTreatment: "NR" };
}

export function figureMode(i: Pick<FigureInputs, "noTin" | "vatRegistered">): FigureMode {
  return i.noTin ? "no_tin" : i.vatRegistered ? "vat" : "non_vat";
}

/** The VAT-inclusive lines of this side, in invoice order. */
export function vatableLines(side: InvoiceSide): VatableLine[] {
  return side === "sales" ? ["sales"] : [...PURCHASE_CATEGORIES];
}

/** 12% VAT inside a VAT-inclusive amount (÷ 1.12 × 0.12), rounded half away from zero to the centavo. */
export function vatFromInclusive(c: number): number {
  const num = Math.abs(c) * 12;
  const q = Math.floor(num / 112);
  const out = (num - q * 112) * 2 >= 112 ? q + 1 : q;
  return c < 0 ? -out : out;
}

const n = (v: number | null | undefined) => v ?? 0;

export interface FigureTotals {
  mode: FigureMode;
  /** The VAT-inclusive lines added up. */
  vatableIncl: number;
  /** 12% of them. */
  computedVat: number;
  /** The VAT used (typed or computed). */
  vat: number;
  /** VATable net of VAT (the stored `vatable`). */
  vatableNet: number;
  exempt: number;
  zero: number;
  /** Sales / purchases net of VAT. */
  netOfVat: number;
  /** The invoice total reported to the BIR (VAT inclusive, before deductions). */
  total: number;
  /** A sale without an invoice: the amount that goes to the Books only. */
  booksOnly: number;
  /** Discount, withholding, VAT withheld and other deductions. */
  deductions: number;
  /** Net receipt (sale) or net payment (purchase). */
  net: number;
  /** Purchase categories with an amount. */
  categories: PurchaseCategory[];
  /** A VAT purchase: each category with an amount, VAT inclusive, its share of the VAT and net of VAT. */
  byCategory: CategoryAmount[];
}

export interface CategoryAmount {
  category: PurchaseCategory;
  /** VAT inclusive, as typed. */
  incl: number;
  /** Its share of the document's VAT (prorateVat over the net amounts). */
  vat: number;
  /** Net of VAT: what is stored in its field. */
  net: number;
}

/**
 * Each category's net amount from VAT-inclusive amounts and the document's VAT: the
 * VAT shared with prorateVat in proportion to the inclusive amounts (the same
 * proportions as the net amounts, up to rounding), taken off each.
 *
 * Read back, the edit form shows each category as net + prorateVat(vat, nets). That
 * gives the typed amounts again in most cases, but net + share skips about one value
 * in nine (the share grows by 0.12 a peso), so a category can come back a centavo or
 * two off, its neighbour the other way: the total, the VAT and the stored fields never
 * change (approving again stores the same figures).
 */
export function splitInclusive(vat: number, incl: number[]): { vat: number[]; net: number[] } {
  const shares = prorateVat(vat, incl);
  return { vat: shares, net: incl.map((x, j) => x - shares[j]) };
}

export function computeFigures(i: FigureInputs): FigureTotals {
  const mode = figureMode(i);
  const categories = i.side === "purchase" ? PURCHASE_CATEGORIES.filter((c) => n(i.vatable[c]) !== 0) : [];
  const vatOn = mode === "vat";
  const vatableIncl = vatOn ? vatableLines(i.side).reduce((a, k) => a + n(i.vatable[k]), 0) : 0;
  const computedVat = vatFromInclusive(vatableIncl);
  const vat = vatOn ? (i.vatOverride ?? computedVat) : 0;
  const exempt = vatOn ? n(i.exempt) : 0;
  const zero = vatOn ? n(i.zero) : 0;
  const vatableNet = vatableIncl - vat;
  const gross = n(i.gross);
  const total = mode === "vat" ? vatableIncl + exempt + zero : mode === "non_vat" ? gross : i.side === "purchase" ? gross : 0;
  const booksOnly = mode === "no_tin" && i.side === "sales" ? gross : 0;
  const deductions = (i.side === "sales" ? n(i.discount) + n(i.vatWithheld) : 0) + n(i.withholding) + n(i.otherDeduction);
  const netOfVat = mode === "vat" ? vatableNet + exempt + zero : total;
  let byCategory: CategoryAmount[] = [];
  if (vatOn && i.side === "purchase" && categories.length) {
    const incl = categories.map((k) => n(i.vatable[k]));
    const parts = splitInclusive(vat, incl);
    byCategory = categories.map((category, j) => ({ category, incl: incl[j], vat: parts.vat[j], net: parts.net[j] }));
  }
  return { mode, vatableIncl, computedVat, vat, vatableNet, exempt, zero, netOfVat, total, booksOnly, deductions, net: total + booksOnly - deductions, categories, byCategory };
}

/** The figures as stored on the document ("1000.00", null when blank). */
export interface StoredFigures {
  vatable: string | null;
  vat: string | null;
  vat_exempt: string | null;
  zero_rated: string | null;
  total: string | null;
  slp_category: string | null;
  /** A VAT purchase's VATable amount per SLP category, net of VAT (null on anything else). */
  vatable_capital: string | null;
  vatable_goods: string | null;
  vatable_services: string | null;
}

const money = (c: number) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, "0")}`;
const moneyOrNull = (c: number) => (c === 0 ? null : money(c));

/** The SC/PWD discount the stored total is net of (sales only). */
const discountOf = (i: Pick<FigureInputs, "side" | "discount">) => (i.side === "sales" ? n(i.discount) : 0);

export function toStoredFields(i: FigureInputs): StoredFigures {
  const t = computeFigures(i);
  // Stored after the SC/PWD discount (the database's convention); a receipt that is not a sale has none.
  const total = t.total === 0 ? 0 : t.total - discountOf(i);
  const split = { vatable_capital: null, vatable_goods: null, vatable_services: null } as Pick<StoredFigures, CategoryPortion>;
  if (t.mode !== "vat") {
    return { vatable: null, vat: null, vat_exempt: null, zero_rated: null, total: moneyOrNull(total), slp_category: null, ...split };
  }
  for (const k of t.byCategory) split[CATEGORY_PORTION[k.category]] = money(k.net);
  // Goods and services on one receipt: no single SLP category (the split fields say it).
  const slp = i.side === "purchase" ? (t.categories.length > 1 ? null : (t.categories[0] ?? (t.zero !== 0 ? "zero_rated" : t.exempt !== 0 ? "exempt" : null))) : null;
  return {
    ...split,
    vatable: t.vatableIncl === 0 ? null : money(t.vatableNet),
    vat: t.vatableIncl === 0 && t.vat === 0 ? null : money(t.vat),
    vat_exempt: moneyOrNull(t.exempt),
    zero_rated: moneyOrNull(t.zero),
    total: moneyOrNull(total),
    slp_category: slp,
  };
}

type FieldsLike = Partial<Record<string, string | null | undefined>>;
const c = (v: string | null | undefined) => toCentavos(v ?? null);

/** The invoice's total before the SC/PWD discount, from stored (or OCR) fields: total + discount. */
export function invoiceTotalFromStored(f: FieldsLike, side: InvoiceSide): number | null {
  const total = c(f.total);
  return total == null ? null : total + (side === "sales" ? n(c(f.discount)) : 0);
}

/**
 * Prefill from stored (or OCR) fields: VATable inclusive = vatable + vat, in the
 * purchase's category; a total is taken back to before the discount. A purchase
 * stored per category: each category's net plus its prorated share of the VAT.
 */
export function fromStoredFields(f: FieldsLike, side: InvoiceSide, vatRegistered: boolean): FigureInputs {
  const i = blankInputs(side, vatRegistered);
  i.noTin = f.no_tin === "1";
  const vatable = c(f.vatable);
  const vat = c(f.vat);
  const exempt = c(f.vat_exempt);
  const zero = c(f.zero_rated);
  const total = invoiceTotalFromStored(f, side);
  i.discount = c(f.discount);
  i.withholding = c(f.withholding);
  i.vatWithheld = c(f.vat_withheld);
  i.otherDeduction = c(f.other_deduction);
  if (i.noTin || !vatRegistered) {
    i.gross = total ?? (vatable != null || vat != null || exempt != null || zero != null ? n(vatable) + n(vat) + n(exempt) + n(zero) : null);
    return i;
  }
  const nets = PURCHASE_CATEGORIES.map((k) => c(f[CATEGORY_PORTION[k]]));
  if (side === "purchase" && nets.some((x) => x != null)) {
    const shares = prorateVat(n(vat), nets.map(n));
    PURCHASE_CATEGORIES.forEach((k, j) => {
      if (n(nets[j]) !== 0) i.vatable[k] = n(nets[j]) + shares[j];
    });
    i.exempt = exempt;
    i.zero = zero;
    const incl = nets.reduce<number>((a, x) => a + n(x), 0) + n(vat);
    if (vat != null && vat !== vatFromInclusive(incl)) i.vatOverride = vat;
    return i;
  }
  const line: VatableLine = side === "sales" ? "sales" : (PURCHASE_CATEGORIES as readonly string[]).includes(f.slp_category ?? "") ? (f.slp_category as PurchaseCategory) : "other_goods";
  let incl = vatable != null ? vatable + n(vat) : null;
  // Only a total read, with VAT on it: the whole of it is VATable.
  if (incl == null && exempt == null && zero == null && total != null && n(vat) !== 0) incl = total;
  // VAT read without a VATable amount: VATable is what the total leaves after the other parts.
  else if (incl == null && n(vat) !== 0 && total != null) incl = total - n(exempt) - n(zero);
  if (incl != null && incl !== 0) i.vatable[line] = incl;
  i.exempt = exempt;
  i.zero = zero;
  if (vat != null && vat !== vatFromInclusive(n(incl))) i.vatOverride = vat;
  return i;
}

/** A portion of this document's amounts (net of VAT) that account rows can go to. */
export interface Portion {
  portion: AllocationPortion;
  label: string;
  /** Net of VAT. */
  amount: number;
}

/** The document's non-zero portions, in invoice order. */
export function documentPortions(i: FigureInputs): Portion[] {
  const t = computeFigures(i);
  const sale = i.side === "sales";
  if (t.mode === "no_tin") return sale ? [] : t.total !== 0 ? [{ portion: "total", label: NO_TIN_LABELS[i.noTinTreatment], amount: t.total }] : [];
  if (t.mode === "non_vat") return t.total !== 0 ? [{ portion: "total", label: sale ? "Gross sales" : "Gross purchases", amount: t.total }] : [];
  const out: Portion[] = [];
  if (sale && t.vatableIncl !== 0) out.push({ portion: "vatable", label: "VATable sales", amount: t.vatableNet });
  for (const k of t.byCategory) out.push({ portion: CATEGORY_PORTION[k.category], label: PURCHASE_CATEGORY_LABELS[k.category], amount: k.net });
  if (t.exempt !== 0) out.push({ portion: "vat_exempt", label: sale ? "VAT-exempt sales" : "VAT-exempt purchases", amount: t.exempt });
  if (t.zero !== 0) out.push({ portion: "zero_rated", label: sale ? "Zero-rated sales" : "Zero-rated purchases", amount: t.zero });
  return out;
}

/** The tax lines an account row can go on: the document's portions, then Books only. */
export function taxLineOptions(i: FigureInputs): { portion: AllocationPortion; label: string }[] {
  return [...documentPortions(i).map(({ portion, label }) => ({ portion, label })), { portion: "books_only" as const, label: BOOKS_ONLY_LABEL }];
}

/** The tax code each portion takes, fixed by the line (codes as in `tax_codes.code`). */
export function portionCodes(i: FigureInputs): { portion: DocumentPortion; code: string }[] {
  const t = computeFigures(i);
  const sale = i.side === "sales";
  // A receipt that is not a sale has no tax line: only its Books-only account rows.
  if (t.mode === "no_tin") return sale ? [] : [{ portion: "total", code: i.noTinTreatment }];
  if (t.mode === "non_vat") return [{ portion: "total", code: sale ? "NVS" : "NVP" }];
  const ex = sale ? "VES" : "VEP";
  const zr = sale ? "ZRS" : "ZRP";
  const out: { portion: DocumentPortion; code: string }[] = [];
  if (sale && t.vatableIncl !== 0) out.push({ portion: "vatable", code: "OVAT12" });
  for (const k of t.byCategory) out.push({ portion: CATEGORY_PORTION[k.category], code: CATEGORY_CODE[k.category] });
  if (t.exempt !== 0) out.push({ portion: "vat_exempt", code: ex });
  if (t.zero !== 0) out.push({ portion: "zero_rated", code: zr });
  return out;
}

/** Every portion an account row can name, but Books only. */
const DOCUMENT_PORTIONS = ["vatable", "vatable_capital", "vatable_goods", "vatable_services", "vat_exempt", "zero_rated", "total"] as const satisfies readonly DocumentPortion[];
const PORTION_TEXT: Record<DocumentPortion, string> = {
  vatable: "VATable",
  vatable_capital: "capital goods",
  vatable_goods: "other goods",
  vatable_services: "services",
  vat_exempt: "VAT-exempt",
  zero_rated: "zero-rated",
  total: "whole amount",
};

/** One account-title row of the form. */
export interface AllocationRow {
  accountId: string | null;
  portion: AllocationPortion;
  /** Net of VAT. */
  amount: number | null;
}

/** The starting rows: the usual account on each portion at its full amount (a sale without an invoice: all of it to Books only). */
export function defaultRows(i: FigureInputs, accountId: string | null): AllocationRow[] {
  const t = computeFigures(i);
  if (t.mode === "no_tin" && i.side === "sales") return [{ accountId, portion: "books_only", amount: t.booksOnly || null }];
  const rows = documentPortions(i).map((p) => ({ accountId, portion: p.portion, amount: p.amount }));
  return rows.length ? rows : [{ accountId, portion: i.side === "purchase" && t.mode === "vat" ? CATEGORY_PORTION.other_goods : "vatable", amount: null }];
}

/** The rows to send: an account and a positive amount each. */
export function toAllocations(rows: AllocationRow[]): DocumentAllocation[] {
  return rows.filter((r) => r.accountId && r.amount != null && r.amount > 0).map((r) => ({ account_id: r.accountId as string, portion: r.portion, amount: money(r.amount as number) }));
}

export interface TieRow {
  portion: AllocationPortion;
  label: string;
  /** What the document has on this line (null for Books only, except a sale without an invoice). */
  expected: number | null;
  allocated: number;
  ties: boolean;
}

/** Each tax line's account rows against the document's amount. */
export function allocationTies(i: FigureInputs, rows: AllocationRow[]): TieRow[] {
  const t = computeFigures(i);
  const sum = (p: AllocationPortion) => rows.filter((r) => r.portion === p).reduce((a, r) => a + n(r.amount), 0);
  const out: TieRow[] = documentPortions(i).map((p) => {
    const allocated = sum(p.portion);
    return { portion: p.portion, label: p.label, expected: p.amount, allocated, ties: allocated === p.amount };
  });
  const known = new Set<AllocationPortion>(out.map((r) => r.portion));
  for (const p of DOCUMENT_PORTIONS) {
    if (!known.has(p) && rows.some((r) => r.portion === p)) out.push({ portion: p, label: `Not on this document (${PORTION_TEXT[p]})`, expected: 0, allocated: sum(p), ties: sum(p) === 0 });
  }
  const books = sum("books_only");
  if (t.mode === "no_tin" && i.side === "sales") out.push({ portion: "books_only", label: BOOKS_ONLY_LABEL, expected: t.booksOnly, allocated: books, ties: books === t.booksOnly });
  else if (rows.some((r) => r.portion === "books_only")) out.push({ portion: "books_only", label: BOOKS_ONLY_LABEL, expected: null, allocated: books, ties: true });
  return out;
}

const peso = (c: number) => `₱${formatAmount(c)}`;

/**
 * Amber warnings when the figures do not tie: never blocking (Owner's decision).
 * `readTotal` is the total OCR read (or was approved), to compare with the lines.
 */
export function figureWarnings(i: FigureInputs, opts: { readTotal?: number | null; rows?: AllocationRow[] | null } = {}): string[] {
  const t = computeFigures(i);
  const out: string[] = [];
  const read = opts.readTotal;
  if (read != null && t.mode !== "no_tin" && Math.abs(read - t.total) > 1) {
    out.push(`The lines add up to ${peso(t.total)}, but the invoice total reads ${peso(read)}.`);
  }
  if (t.mode === "vat" && i.vatOverride != null && Math.abs(i.vatOverride - t.computedVat) > 100) {
    out.push(`The VAT entered (${peso(i.vatOverride)}) is not 12% of the VATable lines (${peso(t.computedVat)}).`);
  }
  if (t.net < 0) out.push(`The deductions are more than the total: the net ${i.side === "sales" ? "receipt" : "payment"} is ${peso(t.net)}.`);
  if (t.mode === "no_tin" && i.side === "sales" && t.booksOnly === 0) out.push("Enter the amount received: it goes to the account titles, not to the BIR.");
  if (opts.rows) {
    if (opts.rows.some((r) => !r.accountId && n(r.amount) !== 0)) out.push("Choose an account title on every row with an amount.");
    for (const r of allocationTies(i, opts.rows)) {
      if (!r.ties && r.expected != null) out.push(`${r.label}: the account titles add up to ${peso(r.allocated)}, not ${peso(r.expected)}.${r.allocated < r.expected ? " The rest stays on the first account title." : ""}`);
    }
  }
  return out;
}

/**
 * The Books codes for this document: each portion's fixed code (looked up by
 * `tax_codes.code`), the withholding and VAT-withheld codes chosen, and the account
 * rows. `missing` lists codes not found in `tax_codes`, BO too when a row is Books
 * only (from `rows`, or `booksOnly` when the rows come separately).
 */
export function buildBooksCodes(
  i: FigureInputs,
  lookup: (code: string) => string | null,
  opts: { withholdingCodeId: string | null; vatWithholdingCodeId: string | null; rows?: AllocationRow[] | null; booksOnly?: boolean; withholdings?: WithholdingEntry[] | null },
): { codes: DocumentCodes; missing: string[] } {
  const missing: string[] = [];
  const booksOnly = opts.booksOnly ?? Boolean(opts.rows?.some((r) => r.portion === "books_only" && n(r.amount) > 0));
  if (booksOnly && !lookup("BO")) missing.push("BO");
  const lines = portionCodes(i).map(({ portion, code }) => {
    const id = lookup(code);
    if (!id && !missing.includes(code)) missing.push(code);
    return { portion, tax_code_id: id };
  });
  const codes: DocumentCodes = { lines, withholding_code_id: opts.withholdingCodeId };
  // Several ATCs: one row each (codes.withholdings); the first row's code stays the invoice's code.
  const several = booksWithholdings(opts.withholdings);
  if (several.length) {
    codes.withholdings = several;
    codes.withholding_code_id = several[0].tax_code_id;
  }
  if (i.side === "sales") codes.vat_withholding_code_id = opts.vatWithholdingCodeId;
  if (opts.rows) codes.allocations = toAllocations(opts.rows);
  return { codes, missing };
}

/** Which account-row portion an existing invoice line's tax code stands for (edit mode). */
export function portionOfCode(code: { code: string; kind: string } | null | undefined): AllocationPortion | null {
  if (!code) return null;
  if (code.code === "BO" || code.kind === "books_only") return "books_only";
  if (code.kind === "input_vat_capital") return CATEGORY_PORTION.capital_goods;
  if (code.kind === "input_vat_goods") return CATEGORY_PORTION.other_goods;
  if (code.kind === "input_vat_services") return CATEGORY_PORTION.services;
  if (code.kind === "output_vat" || code.kind.startsWith("input_vat")) return "vatable";
  if (code.kind === "vat_exempt_sales" || code.kind === "vat_exempt_purchases") return "vat_exempt";
  if (code.kind === "zero_rated_sales" || code.kind === "zero_rated_purchases") return "zero_rated";
  if (["non_vat_sales", "non_vat_purchases", "not_reported_purchases", "non_deductible"].includes(code.kind)) return "total";
  return null;
}

// ---------------------------------------------------------------------------
// Withholding tax by ATC (Owner, 7 December 2026): a sale's CWT or a purchase's EWT may
// carry several ATCs (a government payor withholding WC158 on goods and WC160 on
// services). The first row is the single line of before; the Figures take their sum.
// ---------------------------------------------------------------------------

/** One "Less: Withholding tax" row: its withholding code (Books clients) or ATC, and the amount withheld. */
export interface WithholdingEntry {
  codeId: string | null;
  atc: string | null;
  amount: number | null;
}

/** The rows' amounts added up; null when every row is blank. */
export function withholdingTotal(rows: Pick<WithholdingEntry, "amount">[]): number | null {
  return rows.some((r) => r.amount != null) ? rows.reduce((a, r) => a + n(r.amount), 0) : null;
}

const atcText = (v: string | null | undefined) => {
  const s = (v ?? "").toUpperCase().replace(/[\s-]/g, "");
  return s === "" ? null : s;
};

/** The withholding rows stored on a document: `withholding_lines` when it reads, else the single ATC and amount. */
export function storedWithholdings(f: FieldsLike): { atc: string | null; amount: number | null }[] {
  const lines = parseWithholdingLines(f.withholding_lines ?? null);
  if (lines && lines.length) return lines.map((l) => ({ atc: l.atc, amount: toCentavos(l.amount) }));
  return [{ atc: atcText(f.atc), amount: c(f.withholding) }];
}

/**
 * What is wrong with the rows (empty when nothing). One row behaves as the single line of
 * before (its ATC is checked with the other required fields); two or more each need an
 * amount above zero and a code (`books`) or ATC, each ATC once.
 */
export function withholdingIssues(rows: WithholdingEntry[], books: boolean): string[] {
  const out: string[] = [];
  if (rows.some((r) => r.amount != null && r.amount < 0)) out.push("Withholding tax: an amount is below zero.");
  if (rows.length < 2) return out;
  rows.forEach((r, j) => {
    const what = `Withholding tax, row ${j + 1}`;
    const atc = atcText(r.atc);
    if (books ? !r.codeId : !atc) out.push(`${what}: choose its ATC.`);
    else if (!books && !/^[A-Z]{2}\d{3}$/.test(atc as string)) out.push(`${what}: ${atc} is not an ATC (two letters and three digits, e.g. WC158).`);
    if (r.amount == null || r.amount <= 0) out.push(`${what}: enter the tax withheld.`);
  });
  const keys = rows.map((r) => (books ? r.codeId : atcText(r.atc))).filter((k): k is string => Boolean(k));
  const twice = keys.find((k, j) => keys.indexOf(k) !== j);
  if (twice) out.push(`Withholding tax: the same ATC${books ? "" : ` ${twice}`} is on two rows. Put its amounts on one row.`);
  return out;
}

/** The `withholding_lines` field: the rows as JSON when there are two or more, else null (the single ATC and amount say it). */
export function withholdingLinesField(rows: Pick<WithholdingEntry, "atc" | "amount">[]): string | null {
  const kept = rows.filter((r) => atcText(r.atc) && n(r.amount) > 0);
  if (rows.length < 2 || kept.length < 2) return null;
  return JSON.stringify(kept.map((r) => ({ atc: atcText(r.atc), amount: money(r.amount as number) })));
}

/** The Books' `withholdings` (DocumentCodes / InvoiceInput): every row with a code and an amount, when there are two or more rows. */
export function booksWithholdings(rows: WithholdingEntry[] | null | undefined): WithholdingRow[] {
  if (!rows || rows.length < 2) return [];
  const kept = rows.filter((r) => r.codeId && n(r.amount) > 0);
  return kept.length < 2 ? [] : kept.map((r) => ({ tax_code_id: r.codeId as string, amount: money(r.amount as number) }));
}

/**
 * The rows sent by the form (FIG.withholdings: [{code_id, atc, amount}], amounts as typed).
 * Never trusted: amounts parsed again, codes checked for shape (the action checks they exist).
 */
export function parseWithholdingEntries(raw: string | null): { rows: WithholdingEntry[] } | { error: string } {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? "");
  } catch {
    return { error: "The withholding tax rows could not be read." };
  }
  if (!Array.isArray(list)) return { error: "The withholding tax rows could not be read." };
  if (list.length > 20) return { error: "Too many withholding tax rows: 20 at most." };
  const rows: WithholdingEntry[] = [];
  for (const [j, r] of list.entries()) {
    const row = (r ?? {}) as Record<string, unknown>;
    const codeId = typeof row.code_id === "string" && row.code_id.trim() !== "" ? row.code_id.trim().toLowerCase() : null;
    if (codeId && !UUID.test(codeId)) return { error: `Withholding tax, row ${j + 1}: unknown withholding code.` };
    const typed = typeof row.amount === "string" || typeof row.amount === "number" ? String(row.amount).trim() : "";
    const amount = typed === "" ? null : toCentavos(typed);
    if (typed !== "" && amount == null) return { error: `Withholding tax${list.length > 1 ? `, row ${j + 1}` : ""}: enter a number like 1120.50.` };
    rows.push({ codeId, atc: atcText(typeof row.atc === "string" ? row.atc : null), amount });
  }
  return { rows: rows.length ? rows : [{ codeId: null, atc: null, amount: null }] };
}

/** The form's input names for the Figures. */
export const FIG = {
  layout: "fig_layout",
  vatRegistered: "fig_vat_registered",
  sales: "fig_vatable_sales",
  capital_goods: "fig_capital_goods",
  other_goods: "fig_other_goods",
  services: "fig_services",
  exempt: "fig_vat_exempt",
  zero: "fig_zero_rated",
  vat: "fig_vat",
  gross: "fig_gross",
  noTinTreatment: "fig_no_tin_code",
  /** JSON [{code_id, atc, amount}]: the withholding rows (one per ATC). */
  withholdings: "fig_withholdings",
} as const;

const LINE_INPUT: Record<VatableLine, string> = { sales: FIG.sales, capital_goods: FIG.capital_goods, other_goods: FIG.other_goods, services: FIG.services };
export const lineInputName = (l: VatableLine) => LINE_INPUT[l];

/** Reads the Figures back from a submitted form; `error` names a field that is not a number. */
export function figureInputsFromForm(get: (name: string) => string | null, side: InvoiceSide, vatRegistered: boolean): { inputs: FigureInputs; withholdings: WithholdingEntry[] } | { error: string } {
  const i = blankInputs(side, vatRegistered);
  const read = (name: string, label: string): number | null | string => {
    const v = (get(name) ?? "").trim();
    if (v === "") return null;
    const x = toCentavos(v);
    return x == null ? `${label}: enter a number like 1120.50.` : x;
  };
  const fields: [string, string, (x: number | null) => void][] = [
    ...vatableLines(side).map((l): [string, string, (x: number | null) => void] => [LINE_INPUT[l], l === "sales" ? "VATable sales" : PURCHASE_CATEGORY_LABELS[l], (x) => (i.vatable[l] = x)]),
    [FIG.exempt, "VAT-exempt", (x) => (i.exempt = x)],
    [FIG.zero, "Zero-rated", (x) => (i.zero = x)],
    [FIG.vat, "VAT", (x) => (i.vatOverride = x)],
    [FIG.gross, "Amount", (x) => (i.gross = x)],
    ["discount", "SC/PWD discount", (x) => (i.discount = x)],
    ["withholding", "Withholding tax", (x) => (i.withholding = x)],
    ["vat_withheld", "VAT withheld", (x) => (i.vatWithheld = x)],
    ["other_deduction", "Other deductions", (x) => (i.otherDeduction = x)],
  ];
  for (const [name, label, set] of fields) {
    const x = read(name, label);
    if (typeof x === "string") return { error: x };
    set(x);
  }
  i.noTin = get("no_tin") === "1";
  i.noTinTreatment = get(FIG.noTinTreatment) === "ND" ? "ND" : "NR";
  // The withholding rows, when sent: the withholding is their sum (never the typed total).
  let withholdings: WithholdingEntry[] = [{ codeId: null, atc: atcText(get("atc")), amount: i.withholding }];
  const rawRows = get(FIG.withholdings);
  if (rawRows != null && rawRows.trim() !== "") {
    const parsed = parseWithholdingEntries(rawRows);
    if ("error" in parsed) return { error: parsed.error };
    withholdings = parsed.rows;
    i.withholding = withholdingTotal(withholdings);
  }
  return { inputs: i, withholdings };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PORTIONS: readonly AllocationPortion[] = [...DOCUMENT_PORTIONS, "books_only"];

/** Checks the account rows sent with `books_codes` (never trust the form). */
export function parseAllocations(raw: unknown): { allocations: DocumentAllocation[] } | { error: string } {
  if (raw == null) return { allocations: [] };
  if (!Array.isArray(raw)) return { error: "The account titles could not be read." };
  if (raw.length > 50) return { error: "Too many account titles: 50 at most." };
  const out: DocumentAllocation[] = [];
  for (const r of raw) {
    const row = (r ?? {}) as Record<string, unknown>;
    const account = typeof row.account_id === "string" ? row.account_id.trim().toLowerCase() : "";
    const portion = row.portion as AllocationPortion;
    const amount = typeof row.amount === "string" || typeof row.amount === "number" ? toCentavos(row.amount) : null;
    if (!UUID.test(account)) return { error: "Choose an account title on every row." };
    if (!PORTIONS.includes(portion)) return { error: "Choose a tax line on every account title." };
    if (amount == null || amount <= 0) return { error: "Every account title needs an amount above zero." };
    out.push({ account_id: account, portion, amount: money(amount) });
  }
  return { allocations: out };
}
