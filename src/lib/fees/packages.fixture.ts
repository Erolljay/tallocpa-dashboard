/**
 * The Owner's monthly packages of 19 Dec 2026, as saved in the draft fee schedule
 * "2027 packages (draft, 19 Dec 2026)": only the monthly items a quote charges.
 * Tests check that the quote works out each package from them.
 *
 *  - Base by taxpayer type; +₱1,000 for percentage tax (non-VAT); VAT +₱1,500
 *    (individual) or +₱2,000 (non-individual). No business tax (8% or exempt) is the base alone.
 *  - Withholding, one price (₱1,000 individual, ₱1,500 non-individual): expanded
 *    withholding and up to 10 employees with their SSS, PhilHealth and Pag-IBIG.
 *  - Payroll above 10 employees: 11–30 +₱500, 31–50 +₱1,000, then +₱1,000 for each
 *    further 50 (bands to 350; above that the cap sends the client to a quote).
 *  - Bookkeeping only when taken: ₱1,500 up to 150 documents, ₱2,500 for 151–300.
 *  - Monthly cap ₱8,000.
 */
import type { FeeItem } from "./types";

const NON_INDIVIDUAL = ["opc", "partnership", "corporation", "non_stock"] as const;

const m = (code: string, label: string, band: string | null, price: number | null, conditions: FeeItem["conditions"]): FeeItem => ({
  code,
  component: code[0] as FeeItem["component"],
  label,
  band,
  billing: "monthly",
  isCustomQuote: price === null,
  unit: null,
  conditions,
  price,
});

const payroll = [
  [11, 30, 500], [31, 50, 1000], [51, 100, 2000], [101, 150, 3000], [151, 200, 4000], [201, 250, 5000], [251, 300, 6000], [301, 350, 7000],
] as const;

export const PACKAGE_ITEMS: FeeItem[] = [
  m("A.individual", "Base", "Individual", 1000, { taxpayer_types: ["individual"] }),
  m("A.corporate", "Base", "Corporation, OPC or partnership", 2000, { taxpayer_types: ["opc", "partnership", "corporation"] }),
  m("A.non_stock", "Base", "Non-stock, non-profit", 2000, { taxpayer_types: ["non_stock"] }),
  m("A.percentage_tax_individual", "Percentage tax (2551Q)", "Individual, non-VAT", 1000, { vat: false, business_tax: "percentage_tax", taxpayer_types: ["individual"] }),
  m("A.percentage_tax_non_individual", "Percentage tax (2551Q)", "Non-individual, non-VAT", 1000, { vat: false, business_tax: "percentage_tax", taxpayer_types: [...NON_INDIVIDUAL] }),
  m("B.individual", "VAT returns", "Individual", 1500, { vat: true, taxpayer_types: ["individual"] }),
  m("B.non_individual", "VAT returns", "Non-individual", 2000, { vat: true, taxpayer_types: [...NON_INDIVIDUAL] }),
  m("C.withholding_individual", "Withholding", "Individual", 1000, { withholding: true, taxpayer_types: ["individual"] }),
  m("C.withholding_non_individual", "Withholding", "Non-individual", 1500, { withholding: true, taxpayer_types: [...NON_INDIVIDUAL] }),
  ...payroll.map(([min, max, price]) => m(`D.${min}-${max}`, "Payroll and contributions", `${min}–${max} employees`, price, { employees: { min, max } })),
  m("D.351plus", "Payroll and contributions", "351 or more employees", null, { employees: { min: 351, max: null } }),
  m("F.0-150", "Bookkeeping, by documents a month", "Up to 150 a month", 1500, { books: true, documents: { min: 0, max: 150 } }),
  m("F.151-300", "Bookkeeping, by documents a month", "151–300 a month", 2500, { books: true, documents: { min: 151, max: 300 } }),
  m("F.301plus", "Bookkeeping, by documents a month", "301 or more a month", null, { books: true, documents: { min: 301, max: null } }),
];

export const PACKAGE_CAP = 8000;
