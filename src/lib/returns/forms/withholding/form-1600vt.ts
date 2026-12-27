/**
 * BIR Form 1600-VT — Monthly Remittance Return of Value-Added Tax Withheld (January 2018
 * ENCS), for the 12% VAT a client in business withholds on digital services bought from
 * non-residents (Tax Code Sec. 114(D), RA 12023; RR 3-2025 Sec. 6(B)(1); RMC 47-2025 Q18:
 * VAT-registered or not). ATC WV080, private withholding agent (RMO 13-2025).
 *
 * The rows are the foreign services paid in the month (foreign_services; load.ts), in pesos
 * at the rate actually paid. Item numbers are the printed form's: 13 to 17 the ATC rows, 18
 * to 27 the computation; page 2 is the Monthly Alphalist of Payees.
 */
import { backgroundLines, PENALTY_INPUTS, readNonNegative } from "../../inputs";
import { formatAmount } from "../../money";
import type { FormModule, ManualInput, WorksheetContext, WorksheetResult } from "../../types";
import { agentBackground, agentErrors } from "./agent";
import { tinDigits } from "./ewt";

export const DIGITAL_SERVICES_ATC = "WV080";
export const PREVIOUSLY: ManualInput = { key: "previously_remitted", label: "Taxes remitted in the return previously filed", kind: "amount", required: false, help: "Only for an amended 1600-VT (item 19)." };
const OTHER: ManualInput = { key: "other_payments", label: "Other payments made", kind: "amount", required: false, help: "Item 20. Attach the proof." };

export const form1600VT: FormModule = {
  forms: ["1600-VT"],
  title: "1600-VT · Monthly Remittance of Value-Added Tax Withheld",
  manualInputs: () => [PREVIOUSLY, OTHER, ...PENALTY_INPUTS],
  compute(ctx: WorksheetContext): WorksheetResult {
    const errors = agentErrors(ctx);
    const warnings: string[] = [];
    const all = ctx.foreignVat ?? [];
    const rows = all.filter((r) => r.approved);
    const waiting = all.length - rows.length;
    if (waiting > 0) errors.push(`${waiting} foreign digital service${waiting === 1 ? "" : "s"} paid in ${ctx.filing.periodLabel} still in the Inbox: approve or return ${waiting === 1 ? "it" : "them"} first.`);
    for (const r of rows) {
      const who = `${r.supplier}${r.number ? ` ${r.number}` : ""} (${r.paidOn})`;
      if (r.changed) warnings.push(`${who}: the figures approved are not the ones worked out from the pesos paid (₱${formatAmount(r.vat)} VAT). Check the invoice in the Books.`);
      if (r.vat === 0) warnings.push(`${who}: no VAT withheld.`);
      if (tinDigits(r.tin).length < 9) warnings.push(`${who}: no TIN for the alphalist. Enter the supplier's Philippine TIN if it has one, and check with the BIR how to list one that has none.`);
    }
    if (all.length === 0) warnings.push("No foreign digital service with VAT withheld was paid in this month. If the invoice was changed, this return is not needed.");
    if (rows.length > 0 && !ctx.client.vatRegistered) warnings.push("The client is not VAT-registered: it still withholds and remits this VAT, which is part of its cost, not input VAT.");
    const base = rows.reduce((a, r) => a + r.base, 0);
    const withheld = rows.reduce((a, r) => a + r.vat, 0);
    const [i19, i20, s, i, c] = [PREVIOUSLY, OTHER, ...PENALTY_INPUTS].map((d) => readNonNegative(ctx.inputs, d, errors) ?? 0);
    const still = withheld - (i19 + i20);
    const penalties = s + i + c;

    return {
      sections: [
        {
          title: "Part I – Background Information",
          lines: backgroundLines([
            ["3", "any_tax_withheld", "Any Tax Withheld?", withheld > 0 ? "Yes" : "No"],
            ...agentBackground(ctx, ["5", "6", "7", "8"]),
            ["10", "agent_category", "Category of Withholding Agent", "Private"],
          ]),
        },
        {
          title: "Part II – Computation of Tax",
          lines: [
            { key: "tax_base", line: "13", label: `${DIGITAL_SERVICES_ATC}, tax base (12%)`, amount: base, basis: `${rows.length} foreign digital service${rows.length === 1 ? "" : "s"} paid in ${ctx.filing.periodLabel}, in pesos` },
            { key: "total_taxes_withheld", line: "18", label: "Total Taxes Withheld (Sum of Items 13 to 17)", amount: withheld, emphasis: "subtotal" },
            { key: "previously_remitted", line: "19", label: "Less: Taxes Remitted in Return Previously Filed, if this is an Amended Return", amount: i19 },
            { key: "other_payments", line: "20", label: "Other Payments Made (attach proof)", amount: i20 },
            { key: "total_payments", line: "21", label: "Total Tax Payments Made (Sum of Items 19 & 20)", amount: i19 + i20, emphasis: "subtotal" },
            { key: "tax_still_due", line: "22", label: "Tax Still Due/(Overremittance) (Item 18 Less Item 21)", amount: still, emphasis: "subtotal" },
            { key: "surcharge", line: "23", label: "Add: Surcharge", amount: s },
            { key: "interest", line: "24", label: "Add: Interest", amount: i },
            { key: "compromise", line: "25", label: "Add: Compromise", amount: c },
            { key: "total_penalties", line: "26", label: "Total Penalties (Sum of Items 23 to 25)", amount: penalties, emphasis: "subtotal" },
            { key: "total_amount_due", line: "27", label: "TOTAL AMOUNT STILL DUE/(Overremittance) (Sum of Items 22 and 26)", amount: still + penalties, emphasis: "payable" },
          ],
        },
      ],
      schedules: [
        {
          title: "Schedule 1 – Monthly Alphalist of Payees",
          columns: [
            { key: "seq", label: "Seq. no." },
            { key: "tin", label: "TIN" },
            { key: "name", label: "Name of payee" },
            { key: "atc", label: "ATC" },
            { key: "base", label: "Income payment", numeric: true },
            { key: "rate", label: "Rate" },
            { key: "vat", label: "Tax withheld", numeric: true },
          ],
          rows: byPayee(rows).map((r, n) => ({ seq: String(n + 1), tin: r.tin ?? "", name: r.supplier, atc: DIGITAL_SERVICES_ATC, base: r.base, rate: "12%", vat: r.vat })),
        },
        {
          title: "Foreign digital services of the month (for the file)",
          columns: [
            { key: "paid", label: "Date paid" },
            { key: "supplier", label: "Supplier" },
            { key: "number", label: "Invoice" },
            { key: "currency", label: "Currency" },
            { key: "foreign", label: "Amount paid", numeric: true },
            { key: "rate", label: "Peso rate" },
            { key: "base", label: "Net of VAT (₱)", numeric: true },
            { key: "vat", label: "VAT (₱)", numeric: true },
          ],
          rows: rows.map((r) => ({ paid: r.paidOn, supplier: r.supplier, number: r.number ?? "", currency: r.currency, foreign: r.foreign, rate: r.rate.toFixed(4), base: r.base, vat: r.vat })),
        },
      ],
      errors,
      warnings,
      documentIds: rows.map((r) => r.documentId),
    };
  },
};

/** One row per payee (TIN, else name), as the alphalist lists them. */
function byPayee(rows: NonNullable<WorksheetContext["foreignVat"]>) {
  const out = new Map<string, { supplier: string; tin: string | null; base: number; vat: number }>();
  for (const r of rows) {
    const key = tinDigits(r.tin).slice(0, 9) || r.supplier.toLowerCase();
    const g = out.get(key);
    if (g) Object.assign(g, { base: g.base + r.base, vat: g.vat + r.vat });
    else out.set(key, { supplier: r.supplier, tin: r.tin, base: r.base, vat: r.vat });
  }
  return [...out.values()].sort((a, b) => a.supplier.localeCompare(b.supplier));
}
