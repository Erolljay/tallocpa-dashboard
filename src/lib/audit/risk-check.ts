/**
 * The Audit Risk Check (docs/SECOND-MEMORY.md §12.2; build step 10): per client and
 * taxable year, one row per audit-risk threshold (public.audit_risk_thresholds, step 9),
 * green / amber / red by classify(), with the value, where it came from and why.
 *
 * House rule 2: figures come from code. Every value is computed here from the app's own
 * data; nothing is estimated. **No data means 'no_data' with the reason, never green.**
 * A signal that cannot apply to the client (no VAT return to compare, no net loss) is
 * green with the reason saying so.
 *
 * Signals and their sources:
 *   benchmark_gap          worst of the GPR and VAT-rate gaps of the benchmark check (step 8)
 *   sales_drop             % drop in sales vs the prior taxable year: the four 2550Q / 2551Q
 *                          totals or the books (gross sales), else the annual ITR (net sales)
 *   vat_drop               % drop in net VAT payable (61B) over the four 2550Q of each year
 *   input_vat_ratio        current input tax (50B) ÷ output tax (34B), year to date: the 2550Q
 *                          filed so far in the year, from its first quarter (Owner, Q97)
 *   income_tax_ratio       income tax due ÷ gross sales (the benchmark check's IT rate)
 *   asset_growth_with_loss % rise in total assets (books, asset accounts) from the prior
 *                          year-end, only when the books show a net loss for the year
 *   years_never_audited    years from the BIR registration date (COR) to the year's end
 *                          (or today), when the audit history says never audited
 *   third_party_gap        income payments on the 2307s received in the year (register
 *                          lines, income-tax ATCs; total, else the tax grossed up at the
 *                          ATC rate) above the declared sales, in % of declared sales
 *
 * A risk signal, never a target (§12.4): a gap means asking the client for the reason and
 * the support, and recording the explanation.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { atcInfo, atcKind, normalizeAtc } from "@/lib/returns/forms/business/atc";
import { grossUp, toCentavos } from "@/lib/returns/money";
import {
  benchmarkInputFromFigures,
  computeBenchmarkCheck,
  lineLabel,
  percentText,
  taxableYear,
  type BenchmarkFigures,
  type BenchmarkInput,
  type BenchmarkMetrics,
  type BenchmarkRates,
  type Figure,
  type ReturnFigures,
} from "./benchmark-check";
import { classify, describeLimit, THRESHOLD_COLUMNS, THRESHOLD_KEYS, toThreshold, type ThresholdKey, type ThresholdRow, type ThresholdUnit } from "./thresholds";

export type RiskStatus = "green" | "amber" | "red" | "no_data";

export interface RiskRow {
  key: ThresholdKey;
  label: string;
  /** The computed value in the threshold's unit (%, years), unrounded; null when there is no data. */
  value: number | null;
  unit: ThresholdUnit;
  status: RiskStatus;
  /** Why this status: what was compared, or why there is no value. Always filled. */
  reason: string;
  /** Where the figures came from, or null when none was found. */
  source: string | null;
  /** The rule card the threshold comes from (public.audit_rules.key). */
  ruleKey: string | null;
  /** The threshold in words, e.g. "20% or more" / "Off". */
  amberText: string;
  redText: string;
}

export interface RiskCheck {
  year: number;
  rows: RiskRow[];
  counts: Record<RiskStatus, number>;
}

/** What computeRiskCheck works from: plain figures (centavos), all computed by code. */
export interface RiskInput {
  /** "2025", "FY ending June 2025". */
  yearLabel: string;
  priorLabel: string;
  /** The benchmark check of the year (step 8), and whether a benchmark line is chosen / verified. */
  benchmark: BenchmarkMetrics;
  benchmarkLine: { label: string; verified: boolean } | null;
  sales: Figure;
  priorSales: Figure;
  /** Whether the client files 2550Q in each year (from its obligations or the returns). */
  vatFiler: boolean;
  priorVatFiler: boolean;
  vatPayable: Figure;
  priorVatPayable: Figure;
  outputTax: Figure;
  inputTax: Figure;
  totalAssetsEnd: Figure;
  totalAssetsStart: Figure;
  netIncome: Figure;
  audit: {
    history: "unknown" | "never_audited" | "audited";
    lastAuditedYear: number | null;
    registeredOn: string | null;
    /** The date years in operation are counted to: the year's end, or today if earlier. */
    asOf: string;
  };
  /** Income payments on the 2307s received in the year; null amount when none is recorded. */
  thirdParty: Figure;
}

const money = (c: number) => `₱${(c / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = percentText;

function srcOf(...figs: [string, Figure][]): string | null {
  const s = figs.flatMap(([label, f]) => (f.amount !== null ? [`${label}: ${f.source}`] : []));
  return s.length ? s.join("; ") : null;
}

function whyNot(...figs: Figure[]): string {
  return [...new Set(figs.flatMap((f) => (f.amount === null ? [f.reason] : [])))].join(" ");
}

type SignalValue = { value: number | null; reason: string; source: string | null; green?: boolean };

/** One signal's value, before it is classified. `green: true` forces green (the signal cannot apply). */
function signal(key: ThresholdKey, input: RiskInput): SignalValue {
  const y = input.yearLabel;
  const p = input.priorLabel;
  switch (key) {
    case "benchmark_gap": {
      const { gpr, vatRate } = input.benchmark;
      if (!input.benchmarkLine) return { value: null, reason: "No benchmark line chosen for this client: choose one in the Client Brief.", source: null };
      const gaps = [
        { name: "GPR", m: gpr },
        { name: "VAT rate", m: vatRate },
      ];
      const have = gaps.filter((g) => g.m.gap !== null);
      const unverified = input.benchmarkLine.verified ? "" : " The benchmark set is not yet checked against the scan.";
      if (!have.length) return { value: null, reason: `Neither gap can be computed. GPR: ${gpr.reason ?? "—"} VAT rate: ${vatRate.reason ?? "—"}`, source: null };
      const worst = have.reduce((a, b) => ((b.m.gap as number) > (a.m.gap as number) ? b : a));
      const other = gaps.find((g) => g !== worst)!;
      const otherText = other.m.gap === null ? ` The ${other.name} gap is not computed: ${other.m.reason ?? "no figure"}` : ` The ${other.name} gap is ${pct(other.m.gap)}.`;
      return {
        value: worst.m.gap,
        reason: `Worst gap: ${worst.name}, ${pct(Math.abs(worst.m.gap as number))} ${(worst.m.gap as number) >= 0 ? "below" : "above"} the benchmark (${input.benchmarkLine.label}).${otherText}${unverified}`,
        source: worst.m.source,
      };
    }
    case "sales_drop":
      return drop(input.sales, input.priorSales, "Sales", y, p);
    case "vat_drop": {
      if (!input.vatFiler && !input.priorVatFiler) return { value: null, green: true, reason: `Not applicable: the client files no quarterly VAT return (2550Q) in ${p} or ${y}.`, source: null };
      return drop(input.vatPayable, input.priorVatPayable, "Net VAT payable", y, p);
    }
    case "input_vat_ratio": {
      const { inputTax: i, outputTax: o } = input;
      if (!input.vatFiler) return { value: null, green: true, reason: `Not applicable: the client files no quarterly VAT return (2550Q) in ${y}.`, source: null };
      if (i.amount === null || o.amount === null) return { value: null, reason: whyNot(i, o), source: srcOf(["Input tax", i], ["Output tax", o]) };
      if (o.amount <= 0) return { value: null, reason: `Output tax for ${y} is ${money(o.amount)}, so the ratio cannot be computed.`, source: srcOf(["Input tax", i], ["Output tax", o]) };
      const v = (i.amount / o.amount) * 100;
      return { value: v, reason: `Input tax ${money(i.amount)} is ${pct(v)} of output tax ${money(o.amount)} for ${y}.`, source: srcOf(["Input tax", i], ["Output tax", o]) };
    }
    case "income_tax_ratio": {
      const m = input.benchmark.itRate;
      if (m.actual === null) return { value: null, reason: m.reason ?? "Income tax or gross sales not found.", source: m.source };
      return { value: m.actual, reason: `Income tax due is ${pct(m.actual)} of gross sales for ${y}.`, source: m.source };
    }
    case "asset_growth_with_loss": {
      const { netIncome: n, totalAssetsStart: s, totalAssetsEnd: e } = input;
      if (n.amount === null) return { value: null, reason: n.reason, source: null };
      if (n.amount >= 0) return { value: null, green: true, reason: `No net loss: the books show net income of ${money(n.amount)} for ${y}.`, source: srcOf(["Net income", n]) };
      if (s.amount === null || e.amount === null) return { value: null, reason: `Net loss of ${money(-n.amount)} for ${y}, but ${whyNot(s, e)}`, source: srcOf(["Net income", n]) };
      if (s.amount <= 0) return { value: null, reason: `Net loss of ${money(-n.amount)} for ${y}; total assets at the prior year-end are ${money(s.amount)}, so the increase cannot be computed.`, source: srcOf(["Net income", n], ["Total assets, start", s]) };
      const v = ((e.amount - s.amount) / s.amount) * 100;
      return {
        value: v,
        reason: `Net loss of ${money(-n.amount)} for ${y}; total assets went from ${money(s.amount)} to ${money(e.amount)} (${v >= 0 ? "up" : "down"} ${pct(Math.abs(v))}).`,
        source: srcOf(["Net income", n], ["Total assets, start", s], ["Total assets, end", e]),
      };
    }
    case "years_never_audited": {
      const a = input.audit;
      if (a.history === "unknown") return { value: null, reason: "Audit history not recorded: record it in the Client Brief (never audited, or audited and the last year).", source: null };
      if (a.history === "audited") {
        const since = a.lastAuditedYear ? Number(a.asOf.slice(0, 4)) - a.lastAuditedYear : null;
        return {
          value: null,
          green: true,
          reason: `Audited${a.lastAuditedYear ? `, last in ${a.lastAuditedYear} (${since} year${since === 1 ? "" : "s"} ago)` : ""}: RMO 22-2026 (LST) covers taxpayers never audited.`,
          source: "Client Brief: audit history",
        };
      }
      if (!a.registeredOn) return { value: null, reason: "Never audited, but the BIR registration date (COR) is not recorded, so the years in operation are unknown.", source: "Client Brief: audit history" };
      const v = yearsBetween(a.registeredOn, a.asOf);
      return { value: v, reason: `Never audited; ${valueText(v, "years")} in operation, from registration on ${a.registeredOn} to ${a.asOf}.`, source: "Client Brief: audit history; COR registration date" };
    }
    case "third_party_gap": {
      const t = input.thirdParty;
      const d = input.sales;
      if (t.amount === null) return { value: null, reason: t.reason, source: null };
      if (d.amount === null) return { value: null, reason: `2307s received show income payments of ${money(t.amount)}, but declared sales are not found: ${d.reason}`, source: srcOf(["2307s", t]) };
      if (d.amount <= 0) return { value: null, reason: `Declared sales for ${y} are ${money(d.amount)}, so the gap cannot be computed.`, source: srcOf(["2307s", t], ["Declared sales", d]) };
      const v = ((t.amount - d.amount) / d.amount) * 100;
      return {
        value: v,
        reason: v > 0
          ? `Income payments on the 2307s received (${money(t.amount)}) are ${pct(v)} above declared sales (${money(d.amount)}) for ${y}.`
          : `Income payments on the 2307s received (${money(t.amount)}) do not exceed declared sales (${money(d.amount)}) for ${y}.`,
        source: srcOf(["2307s", t], ["Declared sales", d]),
      };
    }
  }
}

/** Years from one YYYY-MM-DD date to another, with the fraction (days ÷ 365.25): 5 years and a day is more than 5. */
export function yearsBetween(from: string, to: string): number {
  return Math.max(0, (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (365.25 * 86_400_000));
}

function drop(cur: Figure, prior: Figure, what: string, y: string, p: string): SignalValue {
  const source = srcOf([`${what} ${y}`, cur], [`${what} ${p}`, prior]);
  if (cur.amount === null || prior.amount === null) {
    const parts = [cur.amount === null ? `${y}: ${cur.reason}` : null, prior.amount === null ? `${p}: ${prior.reason}` : null].filter(Boolean);
    return { value: null, reason: parts.join(" "), source };
  }
  if (prior.amount <= 0) return { value: null, reason: `${what} for ${p} is ${money(prior.amount)}, so a drop cannot be computed.`, source };
  const v = ((prior.amount - cur.amount) / prior.amount) * 100;
  return {
    value: v,
    reason: v > 0
      ? `${what} fell ${pct(v)}, from ${money(prior.amount)} in ${p} to ${money(cur.amount)} in ${y}.`
      : `${what} did not fall: ${money(prior.amount)} in ${p}, ${money(cur.amount)} in ${y}.`,
    source,
  };
}

const LABELS: Record<ThresholdKey, string> = {
  benchmark_gap: "Below the industry benchmark (GPR, VAT rate)",
  sales_drop: "Sales down from the prior year",
  vat_drop: "VAT payments down from the prior year",
  input_vat_ratio: "Input VAT as % of output VAT",
  income_tax_ratio: "Income tax due as % of gross sales",
  asset_growth_with_loss: "Assets up in a year with a net loss",
  years_never_audited: "Years in operation, never audited",
  third_party_gap: "Sales per 2307s above declared",
};

/**
 * One row per threshold key, in THRESHOLD_KEYS order. Pure. A key whose threshold row is
 * missing is no_data ("threshold not set"), never green.
 */
export function computeRiskCheck(input: RiskInput, thresholds: Pick<ThresholdRow, "key" | "label" | "direction" | "amber" | "red" | "amber_inclusive" | "red_inclusive" | "unit" | "rule_key">[]): RiskRow[] {
  return THRESHOLD_KEYS.map((key) => {
    const t = thresholds.find((r) => r.key === key);
    const s = signal(key, input);
    const unit: ThresholdUnit = t?.unit ?? (key === "years_never_audited" ? "years" : "pct");
    const base = {
      key,
      label: t?.label ?? LABELS[key],
      value: s.value,
      unit,
      source: s.source,
      ruleKey: t?.rule_key ?? null,
      amberText: t ? describeLimit(t.amber === null ? null : Number(t.amber), t.amber_inclusive, t.direction, t.unit) : "—",
      redText: t ? describeLimit(t.red === null ? null : Number(t.red), t.red_inclusive, t.direction, t.unit) : "—",
    };
    if (!t) return { ...base, status: "no_data" as const, reason: `The threshold "${key}" is not set in Settings → BIR audit rules. ${s.reason}` };
    if (s.green) return { ...base, status: "green" as const, reason: s.reason };
    if (s.value === null || !Number.isFinite(s.value)) return { ...base, value: null, status: "no_data" as const, reason: s.reason || "No data." };
    return { ...base, status: classify(s.value, toThreshold(t)), reason: s.reason };
  });
}

export function countStatuses(rows: Pick<RiskRow, "status">[]): Record<RiskStatus, number> {
  const c: Record<RiskStatus, number> = { green: 0, amber: 0, red: 0, no_data: 0 };
  for (const r of rows) c[r.status] += 1;
  return c;
}

export const STATUS_LABEL: Record<RiskStatus, string> = { green: "Green", amber: "Amber", red: "Red", no_data: "No data" };
export const STATUS_TONE: Record<RiskStatus, "done" | "waiting" | "blocked" | "neutral"> = { green: "done", amber: "waiting", red: "blocked", no_data: "neutral" };

/** A value in its unit, for display. */
export function valueText(v: number | null, unit: ThresholdUnit): string {
  if (v === null || !Number.isFinite(v)) return "—";
  if (unit === "years") return `${(Math.floor(v * 10) / 10).toFixed(1)} years`;
  return pct(v);
}

// ── From the database's figures to the input ───────────────────

/** What public.audit_risk_figures returns (books amounts in pesos). */
export interface AuditRiskFigures {
  year: number;
  year_start: string;
  year_end: string;
  books: { books_start: string; assets_start: number | string; assets_end: number | string; net_income: number | string; asset_accounts: number } | null;
  cwt: { atc: string | null; total: number | string; withholding: number | string; lines: number }[];
  audit_history: "unknown" | "never_audited" | "audited";
  last_audited_year: number | null;
  registered_on: string | null;
}

const cents = (v: number | string) => toCentavos(v) ?? 0;
const has = (f: Record<string, number>, k: string) => typeof f[k] === "number";

function vatQuarters(raw: BenchmarkFigures): { rows: ReturnFigures[]; complete: boolean; count: number } {
  const q = raw.returns.filter((r) => r.form === "2550Q");
  const ends = new Set(q.map((r) => r.period_end));
  return { rows: q, complete: ends.size === 4 && q.length === 4, count: ends.size };
}

/** Sales: the gross sales of the benchmark input, else the annual ITR's net sales. */
function salesOf(b: BenchmarkInput): Figure {
  if (b.grossSales.amount !== null) return b.grossSales;
  if (b.netSales.amount !== null) return b.netSales;
  return b.grossSales;
}

/** The quarter of the taxable year a 2550Q ends (1–4), from its period end and the fiscal year end month. */
export function quarterOfYear(periodEnd: string, fiscalYearEndMonth: number): number {
  const m = Number(periodEnd.slice(5, 7));
  const k = ((m - fiscalYearEndMonth + 12) % 12) / 3;
  return k === 0 ? 4 : k;
}

/**
 * Year to date (Owner, Q97): the 2550Q of the year from its first quarter, as far as they
 * run without a gap. Q1 alone counts; Q1 and Q3 without Q2 counts Q1 only.
 */
function vatSumYtd(raw: BenchmarkFigures, key: string, label: string, line: string): Figure {
  const q = vatQuarters(raw);
  const { label: y } = taxableYear(raw.year, raw.fiscal_year_end_month);
  if (!raw.vat_filer && q.count === 0) return { amount: null, reason: `The client files no quarterly VAT return (2550Q) for ${y}.` };
  const byQuarter = new Map(q.rows.map((r) => [quarterOfYear(r.period_end, raw.fiscal_year_end_month), r]));
  const run: ReturnFigures[] = [];
  for (let n = 1; n <= 4 && byQuarter.has(n); n++) run.push(byQuarter.get(n)!);
  if (run.length === 0) return { amount: null, reason: `The first quarterly VAT return (2550Q) of ${y} is not approved by the Owner or filed with a worksheet in the app yet.` };
  if (!run.every((r) => has(r.figures, key))) return { amount: null, reason: `A 2550Q worksheet of ${y} has no ${label} (${line}); recompute it.` };
  const span = run.length === 4 ? `the four quarters of ${y}` : `Q1${run.length > 1 ? `–Q${run.length}` : ""} of ${y}, year to date`;
  return { amount: run.reduce((t, r) => t + r.figures[key], 0), source: `2550Q, ${span}, ${label} (${line})` };
}

function vatSum(raw: BenchmarkFigures, key: string, label: string, line: string): Figure {
  const q = vatQuarters(raw);
  const { label: y } = taxableYear(raw.year, raw.fiscal_year_end_month);
  if (!raw.vat_filer && q.count === 0) return { amount: null, reason: `The client files no quarterly VAT return (2550Q) for ${y}.` };
  if (!q.complete) return { amount: null, reason: `Only ${q.count} of the 4 quarterly VAT returns (2550Q) of ${y} are approved by the Owner or filed with a worksheet in the app.` };
  if (!q.rows.every((r) => has(r.figures, key))) return { amount: null, reason: `A 2550Q worksheet of ${y} has no ${label} (${line}); recompute it.` };
  return { amount: q.rows.reduce((t, r) => t + r.figures[key], 0), source: `2550Q, the four quarters of ${y}, ${label} (${line})` };
}

/**
 * Picks each figure from the database's figures. `today` is Manila's date: books of a
 * year not yet over are not used; years in operation count to the year's end or today.
 */
export function riskInputFromFigures(
  current: BenchmarkFigures,
  prior: BenchmarkFigures,
  extra: AuditRiskFigures,
  benchmark: (BenchmarkRates & { label: string; setVerified: boolean }) | null,
  today: string,
): RiskInput {
  const cur = benchmarkInputFromFigures(current, benchmark, today);
  const pri = benchmarkInputFromFigures(prior, benchmark, today);
  const yearLabel = taxableYear(current.year, current.fiscal_year_end_month).label;
  const priorLabel = taxableYear(prior.year, prior.fiscal_year_end_month).label;

  // Books: total assets at the prior year-end (the year's opening) and at the year's end, net income.
  let totalAssetsStart: Figure;
  let totalAssetsEnd: Figure;
  let netIncome: Figure;
  const bk = extra.books;
  let why: string | null = null;
  if (!bk) why = "The client's books are not kept in the app.";
  else if (bk.books_start > extra.year_start) why = `The books in the app start on ${bk.books_start}, after ${yearLabel} began (${extra.year_start}), so the prior year-end assets are not in the app.`;
  else if (extra.year_end >= today) why = `${yearLabel} is not over yet (it ends ${extra.year_end}).`;
  if (why || !bk) {
    totalAssetsStart = totalAssetsEnd = netIncome = { amount: null, reason: why ?? "No books." };
  } else {
    const name = `Books for ${yearLabel}`;
    totalAssetsStart = { amount: cents(bk.assets_start), source: `${name}: asset accounts at the prior year-end` };
    totalAssetsEnd = { amount: cents(bk.assets_end), source: `${name}: asset accounts at the year-end` };
    netIncome = { amount: cents(bk.net_income), source: `${name}: revenue less costs, expenses and income tax (before closing entries)` };
  }

  // 2307s received: income-tax ATCs only (VAT and percentage tax withheld are on the same payments).
  let thirdParty: Figure;
  const income = extra.cwt.filter((c) => atcKind(normalizeAtc(c.atc)) === "income");
  if (!income.length) {
    thirdParty = { amount: null, reason: `No 2307 received (income tax withheld) is recorded for ${yearLabel}: the app has no third-party figure to compare with.` };
  } else {
    let total = 0;
    let lines = 0;
    for (const c of income) {
      const t = cents(c.total);
      const rate = atcInfo(normalizeAtc(c.atc))?.rate ?? 0;
      total += t > 0 ? t : rate > 0 ? grossUp(cents(c.withholding), rate) : 0;
      lines += c.lines;
    }
    thirdParty = { amount: total, source: `${lines} approved 2307${lines === 1 ? "" : "s"} received for ${yearLabel} (income payment, else the tax withheld grossed up at the ATC rate)` };
  }

  const asOf = extra.year_end < today ? extra.year_end : today;
  return {
    yearLabel,
    priorLabel,
    benchmark: computeBenchmarkCheck(cur),
    benchmarkLine: benchmark ? { label: benchmark.label, verified: benchmark.setVerified } : null,
    sales: salesOf(cur),
    priorSales: salesOf(pri),
    vatFiler: current.vat_filer || vatQuarters(current).count > 0,
    priorVatFiler: prior.vat_filer || vatQuarters(prior).count > 0,
    vatPayable: vatSum(current, "net_vat_payable", "net VAT payable", "61B"),
    priorVatPayable: vatSum(prior, "net_vat_payable", "net VAT payable", "61B"),
    outputTax: vatSumYtd(current, "total_output_tax", "total output tax", "34B"),
    inputTax: vatSumYtd(current, "total_current_input_tax", "total current input tax", "50B"),
    totalAssetsStart,
    totalAssetsEnd,
    netIncome,
    audit: { history: extra.audit_history, lastAuditedYear: extra.last_audited_year, registeredOn: extra.registered_on, asOf },
    thirdParty,
  };
}

// ── The loader ─────────────────────────────────────────────────

const rate = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));
const manilaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

/**
 * The Audit Risk Check for a client and taxable year, read with the caller's own session
 * (never the service key): the benchmark check's figures of the year and the prior year,
 * public.audit_risk_figures, the thresholds and the client's benchmark line. Both
 * functions refuse anyone who may not see the client's books totals.
 */
export async function loadRiskCheck(supabase: SupabaseClient, clientId: string, year: number, today: string = manilaDate()): Promise<RiskCheck> {
  const [cur, prior, extra, thresholds, profile] = await Promise.all([
    supabase.rpc("benchmark_check_figures", { p_client: clientId, p_year: year }),
    supabase.rpc("benchmark_check_figures", { p_client: clientId, p_year: year - 1 }),
    supabase.rpc("audit_risk_figures", { p_client: clientId, p_year: year }),
    supabase.from("audit_risk_thresholds").select(THRESHOLD_COLUMNS),
    supabase.from("client_internal_profiles").select("benchmark_line_id").eq("client_id", clientId).maybeSingle(),
  ]);
  const error = cur.error ?? prior.error ?? extra.error ?? thresholds.error;
  if (error) throw new Error(`Could not load the Audit Risk Check: ${error.message}`);
  let benchmark: (BenchmarkRates & { label: string; setVerified: boolean }) | null = null;
  const lineId = (profile.data?.benchmark_line_id as string | null) ?? null;
  if (lineId) {
    const { data: line } = await supabase.from("benchmark_lines").select("id, row_no, psic, industry, gpr, it_rate, vat_rate, benchmark_sets(verified)").eq("id", lineId).maybeSingle();
    if (line) {
      const set = line.benchmark_sets as unknown as { verified: boolean } | { verified: boolean }[] | null;
      const verified = Array.isArray(set) ? Boolean(set[0]?.verified) : Boolean(set?.verified);
      benchmark = { label: lineLabel(line as never), setVerified: verified, gpr: rate(line.gpr), itRate: rate(line.it_rate), vatRate: rate(line.vat_rate) };
    }
  }
  const input = riskInputFromFigures(cur.data as BenchmarkFigures, prior.data as BenchmarkFigures, extra.data as AuditRiskFigures, benchmark, today);
  const rows = computeRiskCheck(input, (thresholds.data ?? []) as unknown as ThresholdRow[]);
  return { year, rows, counts: countStatuses(rows) };
}
