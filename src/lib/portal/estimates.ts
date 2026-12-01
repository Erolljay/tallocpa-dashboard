/**
 * The tax estimate cards on the portal Home (quarterly close, step 4), from
 * public.portal_tax_estimates: what the client is about to owe for the quarter it works
 * in, by the entries posted so far. Estimates until the quarter is closed. Pure.
 */
import { percentageTaxRate } from "@/lib/returns/rates";
import { toCentavos } from "@/lib/returns/money";
import type { Centavos } from "@/lib/returns/types";

export interface EstimatesRaw {
  quarter_start: string;
  quarter_end: string;
  vat: boolean;
  percentage_tax: boolean;
  output_vat: number | string;
  input_vat: number | string;
  pending_documents: number;
  /** The Owner shows this client its net income (off by default). */
  net_income_card?: boolean;
  /** Net income before income tax since `net_income_from`; only when the card is on. */
  net_income_ytd?: number | string;
  net_income_from?: string;
  months: { month: string; non_vat_sales: number | string; ewt: number | string; compensation: number | string; ewt_filed: boolean; compensation_filed: boolean }[];
}

export interface EstimateCard {
  key: "vat" | "percentage_tax" | "ewt" | "compensation" | "net_income";
  title: string;
  amount: Centavos;
  /** How the figure is made up, in one line. */
  basis: string;
  /** What is not in it yet. */
  caveat: string;
}

const cents = (v: number | string) => toCentavos(v) ?? 0;
const monthFmt = new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" });
const monthOf = (d: string) => monthFmt.format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
const monthYearFmt = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });

/** The cards to show, in order. `today` is YYYY-MM-DD (Manila). */
export function estimateCards(raw: EstimatesRaw, today: string, peso: (c: Centavos) => string): EstimateCard[] {
  const cards: EstimateCard[] = [];
  if (raw.vat) {
    const out = cents(raw.output_vat);
    const inp = cents(raw.input_vat);
    cards.push({
      key: "vat",
      title: out - inp >= 0 ? "VAT to pay for the quarter" : "Excess input VAT for the quarter",
      amount: Math.abs(out - inp),
      basis: `VAT on sales ${peso(out)} less VAT on purchases ${peso(inp)}`,
      caveat: "Credits carried from earlier quarters and VAT withheld by customers are not in it yet.",
    });
  }
  if (raw.percentage_tax) {
    let tax = 0;
    let base = 0;
    for (const m of raw.months) {
      const sales = cents(m.non_vat_sales);
      base += sales;
      tax += Math.round((sales * percentageTaxRate(m.month.slice(0, 10))) / 100);
    }
    cards.push({
      key: "percentage_tax",
      title: "Percentage tax for the quarter",
      amount: tax,
      basis: `On sales of ${peso(base)} so far`,
      caveat: "Not due when you chose the 8% income tax option.",
    });
  }
  // Withholding is remitted month by month: the earliest month of the quarter not yet filed, up to this month.
  const started = raw.months.filter((m) => m.month.slice(0, 7) <= today.slice(0, 7));
  const ewt = started.find((m) => !m.ewt_filed && cents(m.ewt) > 0);
  if (ewt) {
    cards.push({
      key: "ewt",
      title: `Withholding tax on purchases, ${monthOf(ewt.month)}`,
      amount: cents(ewt.ewt),
      basis: "Tax you withheld from suppliers, to remit to the BIR",
      caveat: "Due by the 10th of the next month (with the quarterly return for the quarter's last month).",
    });
  }
  const comp = started.find((m) => !m.compensation_filed && cents(m.compensation) > 0);
  if (comp) {
    cards.push({
      key: "compensation",
      title: `Withholding tax on payroll, ${monthOf(comp.month)}`,
      amount: cents(comp.compensation),
      basis: "Tax withheld from your employees' pay, to remit to the BIR",
      caveat: "Due by the 10th of the next month.",
    });
  }
  // Net income, only when the Owner turned it on for this client. Never a tax figure.
  if (raw.net_income_card === true && raw.net_income_ytd != null) {
    const net = cents(raw.net_income_ytd);
    const since = raw.net_income_from ? ` since ${monthYearFmt.format(new Date(`${raw.net_income_from.slice(0, 10)}T00:00:00Z`))}` : "";
    cards.push({
      key: "net_income",
      title: net >= 0 ? "Net income so far this year" : "Net loss so far this year",
      amount: Math.abs(net),
      basis: `Income less costs and expenses${since}`,
      caveat: "Before income tax and before quarter-end adjustments.",
    });
  }
  return cards;
}
