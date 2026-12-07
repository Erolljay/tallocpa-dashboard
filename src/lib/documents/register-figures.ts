/**
 * The Inbox's Approved view as a register (Owner's decision, December 2026): each approved
 * sale reads like a line of the SLS with its SAWT columns, each approved purchase like a
 * line of the SLP with its QAP columns. Worked out from the document's approved fields
 * the same way the returns read them (lib/returns/source.ts, forms/business/sawt.ts):
 * `vatable` is net of VAT, a purchase's VATable amount goes to its SLP category (or its
 * split), and the tax base of a withholding is the income payment net of VAT. Pure, so
 * the page, the totals and the tests share it. Amounts are centavos.
 */
import { lookupAtc, normalizeAtc } from "@/lib/returns/atc";
import { grossUp, toCentavos } from "@/lib/returns/money";
import { categorySplit, purchaseCategoryAmounts } from "@/lib/returns/source";
import type { Centavos, SourceDocument } from "@/lib/returns/types";

export type RegisterSide = "sales" | "purchases";

/** The amount columns of the register, in centavos. */
export interface RegisterAmounts {
  /** SLS/SLP gross sales or purchases: exempt + zero-rated + taxable (net of VAT). */
  gross: Centavos;
  exempt: Centavos;
  zero: Centavos;
  /** Taxable (VATable) amount, net of VAT. */
  taxable: Centavos;
  /** Purchases only: the taxable amount by SLP category. */
  services: Centavos;
  capital: Centavos;
  goods: Centavos;
  /** Output VAT (sales) or input VAT (purchases). */
  vat: Centavos;
  /** Gross taxable: taxable + VAT. */
  grossTaxable: Centavos;
  /** Sales only: the SC/PWD discount. */
  discount: Centavos;
  /** SAWT / QAP: the income payment the tax was withheld on. */
  base: Centavos;
  /** SAWT / QAP: creditable (sales) or expanded (purchases) tax withheld. */
  withheld: Centavos;
  /** Sales to the government: VAT withheld. */
  vatWithheld: Centavos;
}

export interface RegisterFigures extends RegisterAmounts {
  atc: string | null;
  /** The ATC's nature of income payment. */
  nature: string | null;
  /** Percent; from the ATC, else worked out from the base and the tax withheld. */
  rate: number | null;
}

export const AMOUNT_KEYS = ["gross", "exempt", "zero", "taxable", "services", "capital", "goods", "vat", "grossTaxable", "discount", "base", "withheld", "vatWithheld"] as const satisfies readonly (keyof RegisterAmounts)[];
export type AmountKey = (typeof AMOUNT_KEYS)[number];

type Fields = Partial<Record<string, string | null | undefined>>;
const c = (v: string | null | undefined): Centavos => toCentavos(v ?? null) ?? 0;

/** A 2307 (received in sales, issued in purchases): a SAWT / QAP line only. */
const isCertificate = (docType: string) => docType === "bir_2307_received" || docType === "bir_2307_issued";

export function registerFigures(docType: string, f: Fields, side: RegisterSide): RegisterFigures {
  const withheld = c(f.withholding);
  const vatWithheld = side === "sales" ? c(f.vat_withheld) : 0;
  const atc = normalizeAtc(f.atc ?? null);
  const info = lookupAtc(atc);
  const zeroAmounts: RegisterAmounts = { gross: 0, exempt: 0, zero: 0, taxable: 0, services: 0, capital: 0, goods: 0, vat: 0, grossTaxable: 0, discount: 0, base: 0, withheld, vatWithheld };

  if (isCertificate(docType)) {
    // The 2307's income payment is its total; grossed up from the tax when only that was read (as the SAWT does).
    const total = c(f.total);
    const base = total > 0 ? total : info && info.rate > 0 ? grossUp(withheld, info.rate) : 0;
    return { ...zeroAmounts, base, atc, nature: info?.desc ?? null, rate: rateOf(info?.rate, base, withheld) };
  }

  const vatable = c(f.vatable);
  const vat = c(f.vat);
  const exempt = c(f.vat_exempt);
  const zero = c(f.zero_rated);
  const total = c(f.total);
  const parts = vatable !== 0 || exempt !== 0 || zero !== 0;
  // A non-VAT client's or a no-invoice document's one amount: gross, nothing taxable.
  const gross = parts ? vatable + exempt + zero : total - vat;
  let services = 0;
  let capital = 0;
  let goods = 0;
  if (side === "purchases" && vatable !== 0) {
    const split = purchaseCategoryAmounts({ slpCategory: (f.slp_category ?? null) as SourceDocument["slpCategory"], ...categorySplit(f) }, vatable, vat);
    services = split.services;
    capital = split.capital;
    goods = split.goods;
  }
  // The withholding's base: the income payment net of VAT (gross), unless nothing is withheld.
  const base = withheld !== 0 ? gross : 0;
  return {
    gross,
    exempt,
    zero,
    taxable: vatable,
    services,
    capital,
    goods,
    vat,
    grossTaxable: vatable + vat,
    discount: side === "sales" ? c(f.discount) : 0,
    base,
    withheld,
    vatWithheld,
    atc: withheld !== 0 || atc ? atc : null,
    nature: info?.desc ?? null,
    rate: withheld !== 0 ? rateOf(info?.rate, base, withheld) : null,
  };
}

function rateOf(atcRate: number | undefined, base: Centavos, withheld: Centavos): number | null {
  if (atcRate != null) return atcRate;
  if (base <= 0 || withheld === 0) return null;
  return Math.round((withheld / base) * 10000) / 100;
}

/** Column totals over a set of documents. */
export function registerTotals(rows: RegisterAmounts[]): Record<AmountKey, Centavos> {
  const out = Object.fromEntries(AMOUNT_KEYS.map((k) => [k, 0])) as Record<AmountKey, Centavos>;
  for (const r of rows) for (const k of AMOUNT_KEYS) out[k] += r[k];
  return out;
}

/** Search text for a document: number, party name and TIN, lower-cased, TIN also without dashes. */
export function registerSearchText(f: Fields): string {
  const tin = String(f.party_tin ?? "");
  return [f.number, f.party_name, f.party_last_name, f.party_first_name, tin, tin.replace(/\D/g, "")].filter(Boolean).join(" ").toLowerCase();
}
