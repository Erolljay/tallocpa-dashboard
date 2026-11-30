/**
 * The benchmark check (docs/SECOND-MEMORY.md §11.3, §12.2; build step 8): the client's
 * gross profit rate, income tax ÷ gross sales and VAT ÷ gross sales for a taxable year,
 * computed here from the books and the returns, beside the client's BIR benchmark line
 * (RMO 5-2012 Annex B), with the gap.
 *
 *   GPR      = gross profit ÷ net sales × 100
 *   IT rate  = income tax due ÷ gross sales × 100
 *   VAT rate = VAT payable (net VAT due) ÷ gross sales × 100
 *   gap      = (benchmark − actual) ÷ benchmark × 100   (positive = below the benchmark)
 *
 * Figures (house rule 2: figures come from code; nothing is estimated):
 *   - returns first: the worksheet figures of returns the Owner approved or that are
 *     filed (latest amendment). Annual ITR (1702-RT, 1701, 1701A) for net sales, gross
 *     profit and income tax due; all four 2550Q of the year for VAT payable (61B) and
 *     gross sales (34A); else all four 2551Q for gross sales;
 *   - the books otherwise (trial balance totals, migration 20270116000001): gross sales
 *     on BIR line "sales", returns on "sales_returns", cost on "cost_of_sales" /
 *     "cost_of_services", income tax on FS line "income_tax_expense". Only when the books
 *     in the app cover the whole year and the year is over;
 *   - otherwise the figure is null with the reason. Gross profit and net sales always come
 *     from the same source.
 *
 * The RMO 5-2012 classes (15% or less below = low, 16–30% = middle, over 30% = high) are
 * given as text for display only. The Audit Risk Check (step 10) turns gaps into green /
 * amber / red with the firm's thresholds (step 9). A benchmark is a risk indicator, never
 * a target (§12.4). Rounding to 2 decimals happens only when displayed.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { toCentavos } from "@/lib/returns/money";

export type Centavos = number;

/** A figure and where it came from, or why there is none. */
export type Figure = { amount: Centavos; source: string } | { amount: null; reason: string };

export interface BenchmarkRates {
  gpr: number | null;
  itRate: number | null;
  vatRate: number | null;
}

/** What computeBenchmarkCheck works from: plain figures (centavos) and the benchmark line's rates. */
export interface BenchmarkInput {
  benchmark: BenchmarkRates | null;
  grossProfit: Figure;
  netSales: Figure;
  incomeTaxDue: Figure;
  grossSales: Figure;
  vatPayable: Figure;
}

export type RmoClass = "low" | "middle" | "high";

export interface MetricCheck {
  /** The client's rate, % (unrounded). */
  actual: number | null;
  /** The benchmark line's rate, % as printed. */
  benchmark: number | null;
  /** (benchmark − actual) ÷ benchmark × 100, unrounded; positive = below the benchmark. */
  gap: number | null;
  /** RMO 5-2012's own class of the gap, for display (not the Audit Risk Check's colour). */
  rmoClass: RmoClass | null;
  rmoClassText: string | null;
  /** Where each figure came from, e.g. "Gross profit: 1702-RT FY2025 (filed)". */
  sources: { figure: string; source: string }[];
  /** The sources in one line; null when no figure was found. */
  source: string | null;
  /** Why the actual rate or the gap is missing; null when both are there. */
  reason: string | null;
}

export interface BenchmarkMetrics {
  gpr: MetricCheck;
  itRate: MetricCheck;
  vatRate: MetricCheck;
}

export const METRICS = [
  { key: "gpr", label: "Gross profit rate", short: "GPR", formula: "Gross profit ÷ net sales" },
  { key: "itRate", label: "Income tax ÷ gross sales", short: "IT rate", formula: "Income tax due ÷ gross sales" },
  { key: "vatRate", label: "VAT ÷ gross sales", short: "VAT rate", formula: "VAT payable ÷ gross sales" },
] as const;

/** RMO 5-2012: 15% or less below the benchmark = low, 16–30% = middle, over 30% = high. */
export function rmoClassOf(gap: number): RmoClass {
  if (gap > 30) return "high";
  if (gap > 15) return "middle";
  return "low";
}

export const RMO_CLASS_TEXT: Record<RmoClass, string> = {
  low: "Low: 15% or less below the benchmark (RMO 5-2012)",
  middle: "Middle: 16–30% below the benchmark (RMO 5-2012)",
  high: "High: over 30% below the benchmark (RMO 5-2012)",
};

function rmoText(gap: number): string {
  return gap <= 0 ? "At or above the benchmark (RMO 5-2012: low)" : RMO_CLASS_TEXT[rmoClassOf(gap)];
}

/** A rate or gap for display: 2 decimals and a % sign; a dash when missing. */
export function percentText(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return `${(Math.round(v * 100) / 100 + 0).toFixed(2)}%`;
}

/** The gap for display: "12.50% below", "3.10% above", "On the benchmark". */
export function gapText(gap: number | null): string {
  if (gap === null || !Number.isFinite(gap)) return "—";
  const r = Math.round(gap * 100) / 100;
  if (r === 0) return "On the benchmark";
  return `${percentText(Math.abs(r))} ${r > 0 ? "below" : "above"}`;
}

function metric(
  num: { label: string; figure: Figure },
  den: { label: string; figure: Figure; nonPositive: string },
  benchmark: number | null,
  benchmarkMissing: string,
): MetricCheck {
  const sources = [num, den].flatMap((x) => (x.figure.amount !== null ? [{ figure: x.label, source: x.figure.source }] : []));
  const source = sources.length ? sources.map((s) => `${s.figure}: ${s.source}`).join("; ") : null;
  const out: MetricCheck = { actual: null, benchmark, gap: null, rmoClass: null, rmoClassText: null, sources, source, reason: null };
  const missing = [num.figure, den.figure].flatMap((f) => (f.amount === null ? [f.reason] : []));
  if (missing.length) return { ...out, reason: [...new Set(missing)].join(" ") };
  const n = num.figure.amount as number;
  const d = den.figure.amount as number;
  if (d <= 0) return { ...out, reason: den.nonPositive };
  const actual = (n / d) * 100;
  if (benchmark === null) return { ...out, actual, reason: benchmarkMissing };
  if (benchmark === 0) return { ...out, actual, reason: "The benchmark is printed as 0.00%, so no gap can be computed." };
  const gap = ((benchmark - actual) / benchmark) * 100;
  return { ...out, actual, gap, rmoClass: rmoClassOf(gap), rmoClassText: rmoText(gap) };
}

/** The three rates and their gaps. Pure; amounts in centavos. */
export function computeBenchmarkCheck(input: BenchmarkInput): BenchmarkMetrics {
  const b = input.benchmark;
  const noLine = "No benchmark line chosen for this client.";
  const blank = b ? "The benchmark line has no figure for this rate." : noLine;
  return {
    gpr: metric(
      { label: "Gross profit", figure: input.grossProfit },
      { label: "Net sales", figure: input.netSales, nonPositive: "Net sales for the year are zero or negative, so the GPR cannot be computed." },
      b?.gpr ?? null,
      blank,
    ),
    itRate: metric(
      { label: "Income tax due", figure: input.incomeTaxDue },
      { label: "Gross sales", figure: input.grossSales, nonPositive: "Gross sales for the year are zero or negative, so the IT rate cannot be computed." },
      b?.itRate ?? null,
      blank,
    ),
    vatRate: metric(
      { label: "VAT payable", figure: input.vatPayable },
      { label: "Gross sales", figure: input.grossSales, nonPositive: "Gross sales for the year are zero or negative, so the VAT rate cannot be computed." },
      b?.vatRate ?? null,
      blank,
    ),
  };
}

// ── The taxable year ───────────────────────────────────────────

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The taxable year ending in `year`: calendar for a December year end, else the client's fiscal year. */
export function taxableYear(year: number, fiscalYearEndMonth: number): { start: string; end: string; label: string } {
  const m = fiscalYearEndMonth;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const end = `${year}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  const startYear = m === 12 ? year : year - 1;
  const startMonth = m === 12 ? 1 : m + 1;
  const start = `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
  return { start, end, label: m === 12 ? String(year) : `FY ending ${MONTHS[m - 1]} ${year}` };
}

/** The last taxable year that is over by `today` (YYYY-MM-DD). */
export function lastCompleteYear(today: string, fiscalYearEndMonth: number): number {
  const y = Number(today.slice(0, 4));
  return taxableYear(y, fiscalYearEndMonth).end < today ? y : y - 1;
}

// ── From the database's figures to the input ───────────────────

/** One return from public.benchmark_check_figures: worksheet figures in centavos. */
export interface ReturnFigures {
  form: string;
  period_start: string;
  period_end: string;
  status: string;
  amendment_no: number;
  figures: Record<string, number>;
}

/** What public.benchmark_check_figures returns (books amounts in pesos). */
export interface BenchmarkFigures {
  year: number;
  year_start: string;
  year_end: string;
  fiscal_year_end_month: number;
  taxpayer_type: string;
  vat_filer: boolean;
  books: {
    books_start: string;
    months_locked: number;
    sales_accounts: number;
    gross_sales: number | string;
    sales_returns: number | string;
    cost: number | string;
    income_tax: number | string;
  } | null;
  returns: ReturnFigures[];
}

const ANNUAL = ["1702-RT", "1701", "1701A"];
const statusText = (s: string) => (s === "filed" ? "filed" : "approved by the Owner, not yet filed");
const has = (f: Record<string, number>, k: string) => typeof f[k] === "number";
const cents = (v: number | string) => toCentavos(v) ?? 0;

/** All four quarters of a quarterly form in the year, or how many there are. */
function quarters(rows: ReturnFigures[], form: string) {
  const q = rows.filter((r) => r.form === form);
  const ends = new Set(q.map((r) => r.period_end));
  const filed = q.filter((r) => r.status === "filed").length;
  const status = filed === q.length ? "filed" : filed === 0 ? "approved by the Owner, not yet filed" : `${filed} filed, ${q.length - filed} approved by the Owner`;
  return { rows: q, complete: ends.size === 4 && q.length === 4, count: ends.size, status };
}

const sum = (rows: ReturnFigures[], key: string) => (rows.every((r) => has(r.figures, key)) ? rows.reduce((t, r) => t + r.figures[key], 0) : null);

/**
 * Picks each figure's source: returns first, books otherwise, else null with the reason.
 * `today` is Manila's date (YYYY-MM-DD): books of a year not yet over are not used.
 */
export function benchmarkInputFromFigures(raw: BenchmarkFigures, benchmark: BenchmarkRates | null, today: string): BenchmarkInput {
  const { label } = taxableYear(raw.year, raw.fiscal_year_end_month);
  const annual = raw.returns.find((r) => ANNUAL.includes(r.form) && r.period_end === raw.year_end) ?? null;
  const annualName = annual ? `${annual.form} for ${label} (${statusText(annual.status)})` : "";
  const vat = quarters(raw.returns, "2550Q");
  const pct = quarters(raw.returns, "2551Q");

  // Books: usable only for a whole year that is over.
  const bk = raw.books;
  let booksWhy: string | null = null;
  if (!bk) booksWhy = "The client's books are not kept in the app.";
  else if (bk.books_start > raw.year_start) booksWhy = `The books in the app start on ${bk.books_start}, after the year began (${raw.year_start}).`;
  else if (raw.year_end >= today) booksWhy = `The year is not over yet (it ends ${raw.year_end}).`;
  else if (bk.sales_accounts === 0) booksWhy = "No sales are posted in the books for the year.";
  const books = booksWhy ? null : bk;
  const booksName = books ? `Books for ${label} (${books.months_locked} of 12 months locked)` : "";
  const noAnnual = "No annual income tax return for the year is approved by the Owner or filed with a worksheet in the app.";

  // Net sales and gross profit, from one source.
  let netSales: Figure;
  let grossProfit: Figure;
  const f = annual?.figures ?? {};
  const annualGp =
    annual?.form === "1702-RT"
      ? has(f, "sales") && has(f, "gross_income_operations")
      : annual != null && has(f, "itemized_deductions") && has(f, "sales") && has(f, "gross_income");
  if (annual && annualGp) {
    netSales = { amount: f.sales, source: `${annualName}, sales net of returns, allowances and discounts` };
    grossProfit = { amount: annual.form === "1702-RT" ? f.gross_income_operations : f.gross_income, source: `${annualName}, gross income from operation` };
  } else if (books) {
    const net = cents(books.gross_sales) - cents(books.sales_returns);
    netSales = { amount: net, source: `${booksName}: sales less sales returns, allowances and discounts` };
    grossProfit = { amount: net - cents(books.cost), source: `${booksName}: net sales less cost of sales and services` };
  } else {
    const why = annual
      ? `The ${annual.form} for the year deducts no cost of sales (OSD or 8%), so it gives no gross profit. ${booksWhy}`
      : `${noAnnual} ${booksWhy}`;
    netSales = { amount: null, reason: why };
    grossProfit = { amount: null, reason: why };
  }

  // Income tax due.
  let incomeTaxDue: Figure;
  if (annual?.form === "1702-RT" && has(f, "income_tax_due")) {
    incomeTaxDue = { amount: f.income_tax_due, source: `${annualName}, income tax due (higher of regular income tax and MCIT)` };
  } else if (annual && annual.form !== "1702-RT" && has(f, "tax_8pct")) {
    incomeTaxDue = { amount: f.tax_8pct, source: `${annualName}, income tax at 8%` };
  } else if (annual && annual.form !== "1702-RT" && has(f, "tax_due") && !((f.compensation_income ?? 0) > 0)) {
    incomeTaxDue = { amount: f.tax_due, source: `${annualName}, total income tax due` };
  } else if (books && cents(books.income_tax) !== 0) {
    incomeTaxDue = { amount: cents(books.income_tax), source: `${booksName}: income tax expense` };
  } else {
    const why = annual
      ? `The ${annual.form} for the year combines tax on compensation and business income, which cannot be split.`
      : noAnnual;
    incomeTaxDue = { amount: null, reason: `${why} ${books ? "No income tax expense is recorded in the books for the year." : booksWhy}` };
  }

  // Gross sales: the quarterly returns of the whole year, else the books.
  let grossSales: Figure;
  const vatSales = vat.complete ? sum(vat.rows, "total_sales") : null;
  const pctSales = pct.complete ? sum(pct.rows, "gross_sales") : null;
  if (vatSales !== null) grossSales = { amount: vatSales, source: `2550Q, the four quarters of ${label} (${vat.status}), total sales (34A)` };
  else if (pctSales !== null) grossSales = { amount: pctSales, source: `2551Q, the four quarters of ${label} (${pct.status}), gross sales` };
  else if (books) grossSales = { amount: cents(books.gross_sales), source: `${booksName}: sales before returns, allowances and discounts` };
  else grossSales = { amount: null, reason: `The quarterly VAT or percentage tax returns of the year are not all approved or filed in the app. ${booksWhy}` };

  // VAT payable: all four 2550Q.
  let vatPayable: Figure;
  const vatDue = vat.complete ? sum(vat.rows, "net_vat_payable") : null;
  if (vatDue !== null) vatPayable = { amount: vatDue, source: `2550Q, the four quarters of ${label} (${vat.status}), net VAT payable (61B)` };
  else if (!raw.vat_filer && vat.count === 0) vatPayable = { amount: null, reason: "The client files no quarterly VAT return (2550Q) for the year; the VAT rate applies to VAT-registered clients." };
  else vatPayable = { amount: null, reason: `Only ${vat.count} of the 4 quarterly VAT returns (2550Q) of the year are approved by the Owner or filed with a worksheet in the app; the VAT rate needs all four.` };

  return { benchmark, grossProfit, netSales, incomeTaxDue, grossSales, vatPayable };
}

// ── The loader ─────────────────────────────────────────────────

export interface BenchmarkCheck {
  year: number;
  benchmark: { lineId: string; label: string; setVerified: boolean; gpr: number | null; itRate: number | null; vatRate: number | null } | null;
  metrics: BenchmarkMetrics;
}

const rate = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

/** "23. HARDWARE (NON-IND.) · PSIC 5143/5234". */
export function lineLabel(l: { row_no: number; industry: string; psic: string | null }): string {
  return `${l.row_no}. ${l.industry}${l.psic ? ` · PSIC ${l.psic}` : ""}`;
}

/** Today in Manila, YYYY-MM-DD. */
const manilaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

/**
 * The benchmark check for a client and taxable year, read with the caller's own session:
 * RLS for the benchmark line, and public.benchmark_check_figures for the figures (staff
 * who can see the client; it refuses everyone else). Never the service key.
 */
export async function loadBenchmarkCheck(supabase: SupabaseClient, clientId: string, year: number): Promise<BenchmarkCheck> {
  const [{ data: raw, error }, { data: profile }] = await Promise.all([
    supabase.rpc("benchmark_check_figures", { p_client: clientId, p_year: year }),
    supabase.from("client_internal_profiles").select("benchmark_line_id").eq("client_id", clientId).maybeSingle(),
  ]);
  if (error) throw new Error(`Could not load the benchmark check: ${error.message}`);
  let benchmark: BenchmarkCheck["benchmark"] = null;
  const lineId = (profile?.benchmark_line_id as string | null) ?? null;
  if (lineId) {
    const { data: line } = await supabase
      .from("benchmark_lines")
      .select("id, row_no, psic, industry, gpr, it_rate, vat_rate, benchmark_sets(verified)")
      .eq("id", lineId)
      .maybeSingle();
    if (line) {
      const set = line.benchmark_sets as unknown as { verified: boolean } | { verified: boolean }[] | null;
      const verified = Array.isArray(set) ? Boolean(set[0]?.verified) : Boolean(set?.verified);
      benchmark = { lineId: line.id as string, label: lineLabel(line as never), setVerified: verified, gpr: rate(line.gpr), itRate: rate(line.it_rate), vatRate: rate(line.vat_rate) };
    }
  }
  const input = benchmarkInputFromFigures(raw as BenchmarkFigures, benchmark, manilaDate());
  return { year, benchmark, metrics: computeBenchmarkCheck(input) };
}
