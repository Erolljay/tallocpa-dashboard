/**
 * The Books Summary in fixed columns (Owner, December 2026): the quarters of the
 * client's taxable year side by side, with no period to choose.
 *
 *   Profit and loss   Q1 | Q2 | Q3 | Q4 | Total: each quarter's own income and
 *                     expenses, then the year (to the end of the month chosen).
 *   Balance sheet     Q1 | Q2 | Q3 | Q4 | As of <date>: as of the end of each quarter,
 *                     then as of the last day the figures cover (Owner, December 2026:
 *                     the same five columns as the profit and loss). Once the year is
 *                     over, Q4 and the last column hold the same amounts.
 *
 * Every FS line carries the accounts behind it (`accounts`), for staff to open.
 * Quarters not started yet, and quarters wholly before the books start, have no figures
 * (null on the line, 0 on its accounts). Pure: the caller loads each quarter's trial
 * balance. Amounts are centavos.
 */
import { addMonths, monthEnd, taxableYearStart } from "@/lib/periods/quarter";
import { labelOf, movement, ordered, position, sectionOf, type Fs, type Statement, type StatementLine, type StatementRow } from "./statements";
import type { Section } from "./fs-lines";
import type { Centavos } from "./types";

export interface QuarterColumn {
  /** "Q1" … "Q4". */
  label: string;
  /** First day of the quarter. */
  start: string;
  /** Last day the column covers: the quarter's end, or the end of the month chosen for the quarter in progress. */
  end: string;
  /** Whether the column has figures (started by the month chosen, and not wholly before the books start). */
  shown: boolean;
  /** The quarter is in progress at the month chosen (its column ends before the quarter does). */
  partial: boolean;
}

export interface QuarterView {
  yearStart: string;
  /** Last day the figures cover: the end of the month chosen. */
  end: string;
  /** The month chosen is the last month of the taxable year. */
  complete: boolean;
  quarters: QuarterColumn[];
  position: Statement;
  income: Statement;
  /** Total assets less total liabilities and equity, per balance-sheet column shown: 0 when the books balance. */
  difference: Centavos[];
}

/** The four quarters of the taxable year that holds `endMonth` ("YYYY-MM"), up to the end of that month. */
export function yearQuarters(endMonth: string, fyeMonth: number, booksStart: string | null): QuarterColumn[] {
  const last = `${endMonth}-01`;
  const yearStart = taxableYearStart(last, fyeMonth);
  const lastDay = monthEnd(last);
  return [0, 1, 2, 3].map((i) => {
    const start = addMonths(yearStart, i * 3);
    const qEnd = monthEnd(addMonths(start, 2));
    const end = qEnd > lastDay ? lastDay : qEnd;
    const shown = start <= lastDay && !(booksStart && qEnd < booksStart.slice(0, 10));
    return { label: `Q${i + 1}`, start, end, shown, partial: shown && end < qEnd };
  });
}

/** The same columns with only the open quarter (from its first day on) shown: for `openOnly` below. */
export const openQuarterColumns = (columns: QuarterColumn[], openFrom: string): QuarterColumn[] =>
  columns.map((c) => (c.start < openFrom ? { ...c, shown: false, partial: false } : c));

/**
 * The trial-balance reads one quarter column stands on, each with the report it is read
 * as (the portal's database checks each against the client's approvals): a whole quarter
 * as one quarterly read; a quarter in progress month by month.
 */
export function quarterSegments(q: QuarterColumn, booksStart: string | null): { from: string; to: string; kind: "monthly" | "quarterly" }[] {
  if (!q.shown) return [];
  if (!q.partial) return [{ from: q.start, to: q.end, kind: "quarterly" }];
  const out: { from: string; to: string; kind: "monthly" }[] = [];
  for (let m = q.start; m <= q.end; m = addMonths(m, 1)) {
    if (booksStart && monthEnd(m) < booksStart.slice(0, 10)) continue;
    out.push({ from: m, to: monthEnd(m), kind: "monthly" });
  }
  return out;
}

/**
 * Trial balances of consecutive periods, as one over the whole span: each account's
 * opening from the first period that has it, the movements added, the closing from the last.
 */
export function composeTrialBalances(parts: StatementRow[][]): StatementRow[] {
  const by = new Map<string, StatementRow>();
  for (const rows of parts) {
    for (const r of rows) {
      const key = `${r.code}\u0000${r.name}`;
      const prev = by.get(key);
      if (!prev) by.set(key, { ...r });
      else by.set(key, { ...prev, debit: prev.debit + r.debit, credit: prev.credit + r.credit, closing: r.closing });
    }
  }
  return [...by.values()];
}

const add = (a: Centavos[], b: Centavos[]) => a.map((x, i) => x + (b[i] ?? 0));
const zero = (n: number) => Array<Centavos>(n).fill(0);
const nonZero = (xs: Centavos[]) => xs.some((x) => x !== 0);
const blank = (n: number) => Array<null>(n).fill(null);

/**
 * The statements in quarter columns. `quarters[i]` is the trial balance of quarter i
 * (its column's dates), or null when the column is not shown.
 *
 * `openOnly`: the open quarter alone, for a client whose finished statements are held for
 * a past due bill (portal_trial_balance_live, migration 20270210000001). The year's total
 * is left out, since it would add up the open quarter only, and the balance sheet's income
 * lines are named for what they hold.
 */
export function buildQuarterView(opts: { columns: QuarterColumn[]; quarters: (StatementRow[] | null)[]; yearEndMonth: boolean; openOnly?: boolean }): QuarterView {
  const { columns, openOnly = false } = opts;
  const shown = columns.map((c) => c.shown);
  // Year to the end of each quarter (the balance sheet and the year to date).
  const cumulative: StatementRow[][] = [];
  const seen: StatementRow[][] = [];
  for (let i = 0; i < 4; i++) {
    if (opts.quarters[i]) seen.push(opts.quarters[i]!);
    cumulative.push(composeTrialBalances(seen));
  }
  const ytd = cumulative[3];

  // ── Balance sheet: the end of Q1 to Q4, then as of the last day covered ──
  const shownBs = [...shown, shown.some(Boolean)];
  const pos = [...cumulative, ytd].map((rows) => position(rows));
  const nb = pos.length;
  const mask = (xs: Centavos[]): (Centavos | null)[] => xs.map((x, i) => (shownBs[i] ? x : null));
  const balanceOf = (k: Fs) => pos.map((p) => [...(p.balances.get(k)?.values() ?? [])].reduce((a, v) => a + v, 0));
  const accountsOf = (k: Fs) => [...new Set(pos.flatMap((p, i) => (shownBs[i] ? [...(p.balances.get(k)?.keys() ?? [])] : [])))].sort();
  const allKeys = ordered(pos.flatMap((p, i) => (shownBs[i] ? [...p.balances.keys()] : [])));
  const posLines: StatementLine[] = [];
  const sfpLine = (k: Fs): Centavos[] => {
    const v = balanceOf(k);
    const accounts = accountsOf(k)
      .map((acc) => ({ label: acc, amounts: pos.map((p, i) => (shownBs[i] ? (p.balances.get(k)?.get(acc) ?? 0) : 0)) }))
      .filter((a) => nonZero(a.amounts));
    posLines.push({ label: labelOf(k), amounts: mask(v), kind: "line", accounts });
    return v;
  };
  const sfpSection = (section: Section, title: string, totalLabel: string): Centavos[] => {
    const keys = allKeys.filter((k) => sectionOf(k) === section);
    if (!keys.length) return zero(nb);
    posLines.push({ label: title, amounts: blank(nb), kind: "heading" });
    let total = zero(nb);
    for (const k of keys) total = add(total, sfpLine(k));
    posLines.push({ label: totalLabel, amounts: mask(total), kind: "subtotal" });
    return total;
  };
  posLines.push({ label: "ASSETS", amounts: blank(nb), kind: "heading" });
  const assets = add(sfpSection("current_assets", "Current assets", "Total current assets"), sfpSection("noncurrent_assets", "Non-current assets", "Total non-current assets"));
  posLines.push({ label: "TOTAL ASSETS", amounts: mask(assets), kind: "total" });
  posLines.push({ label: "LIABILITIES AND EQUITY", amounts: blank(nb), kind: "heading" });
  const liabilities = add(sfpSection("current_liabilities", "Current liabilities", "Total current liabilities"), sfpSection("noncurrent_liabilities", "Non-current liabilities", "Total non-current liabilities"));
  if (nonZero(liabilities)) posLines.push({ label: "Total liabilities", amounts: mask(liabilities), kind: "subtotal" });
  posLines.push({ label: "Equity", amounts: blank(nb), kind: "heading" });
  let equity = zero(nb);
  for (const k of allKeys.filter((k) => sectionOf(k) === "equity")) equity = add(equity, sfpLine(k));
  const priorIncome = pos.map((p) => p.priorIncome);
  if (nonZero(priorIncome.map((x, i) => (shownBs[i] ? x : 0)))) {
    posLines.push({ label: openOnly ? "Income of earlier periods" : "Income of prior years not yet closed", amounts: mask(priorIncome), kind: "line" });
    equity = add(equity, priorIncome);
  }
  const income = pos.map((p) => p.income);
  posLines.push({ label: openOnly ? "Net income (loss) of this quarter so far" : "Net income (loss) for the year to date", amounts: mask(income), kind: "line" });
  equity = add(equity, income);
  posLines.push({ label: "Total equity", amounts: mask(equity), kind: "subtotal" });
  const totalLe = add(liabilities, equity);
  posLines.push({ label: "TOTAL LIABILITIES AND EQUITY", amounts: mask(totalLe), kind: "total" });

  // ── Profit and loss: each quarter, then the year to date ──
  const mv = [...opts.quarters.map((rows) => movement(rows ?? [])), movement(ytd)];
  const shownPl = [...shown, !openOnly];
  const maskPl = (xs: Centavos[]): (Centavos | null)[] => xs.map((x, i) => (shownPl[i] ? x : null));
  const n = mv.length;
  const pnlKeys = ordered(mv.flatMap((c) => [...c.keys()]));
  const pnlAmounts = (k: Fs): Centavos[] => mv.map((c) => [...(c.get(k)?.values() ?? [])].reduce((a, v) => a + v, 0));
  const pnlAccounts = (k: Fs) => [...new Set(mv.flatMap((c) => [...(c.get(k)?.keys() ?? [])]))].sort();
  const inc: StatementLine[] = [];
  const sciSection = (section: Section, title: string | null, totalLabel: string | null): Centavos[] => {
    const keys = pnlKeys.filter((k) => sectionOf(k) === section && nonZero(pnlAmounts(k)));
    if (!keys.length) return zero(n);
    if (title) inc.push({ label: title, amounts: blank(n), kind: "heading" });
    let total = zero(n);
    for (const k of keys) {
      const v = pnlAmounts(k);
      total = add(total, v);
      const accounts = pnlAccounts(k)
        .map((acc) => ({ label: acc, amounts: mv.map((c, i) => (shownPl[i] ? (c.get(k)?.get(acc) ?? 0) : 0)) }))
        .filter((a) => nonZero(a.amounts));
      inc.push({ label: labelOf(k), amounts: maskPl(v), kind: "line", accounts });
    }
    if (totalLabel && keys.length > 1) inc.push({ label: totalLabel, amounts: maskPl(total), kind: "subtotal" });
    return total;
  };
  const revenue = sciSection("revenue", null, "Total revenues");
  const cost = sciSection("cost", null, "Total cost of sales and services");
  const gross = revenue.map((r, i) => r - cost[i]);
  if (nonZero(cost)) inc.push({ label: "Gross profit", amounts: maskPl(gross), kind: "subtotal" });
  const opex = sciSection("operating_expenses", "Operating expenses", "Total operating expenses");
  const operating = gross.map((g, i) => g - opex[i]);
  inc.push({ label: "Income (loss) from operations", amounts: maskPl(operating), kind: "subtotal" });
  const other = sciSection("other_income", null, null);
  const finance = sciSection("finance_costs", null, null);
  const beforeTax = operating.map((o, i) => o + other[i] - finance[i]);
  inc.push({ label: "Income (loss) before income tax", amounts: maskPl(beforeTax), kind: "subtotal" });
  const tax = sciSection("income_tax", null, null);
  const net = beforeTax.map((b, i) => b - tax[i]);
  inc.push({ label: "NET INCOME (LOSS)", amounts: maskPl(net), kind: "total" });

  const qLabels = columns.map((c) => c.label);
  const last = [...columns].reverse().find((c) => c.shown);
  const end = last?.end ?? columns[0].start;
  return {
    yearStart: columns[0].start,
    end,
    complete: opts.yearEndMonth,
    quarters: columns,
    position: { title: "Balance Sheet", columns: [...qLabels, `As of ${asOf(end)}`], lines: posLines },
    income: { title: "Profit and Loss", columns: [...qLabels, "Total"], lines: inc },
    difference: assets.map((a, i) => (shownBs[i] ? a - totalLe[i] : 0)),
  };
}

/** "Dec 31, 2026" for "2026-12-31". */
function asOf(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** The client's copy: the same columns at FS-line level, without the accounts behind each line (no level of reporting). */
export function clientQuarterView(view: QuarterView): QuarterView {
  const strip = (s: Statement): Statement => ({ ...s, lines: s.lines.map((l) => ({ label: l.label, amounts: l.amounts, kind: l.kind })) });
  return { ...view, position: strip(view.position), income: strip(view.income) };
}
