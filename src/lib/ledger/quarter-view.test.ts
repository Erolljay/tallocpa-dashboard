import { describe, expect, it } from "vitest";
import { buildQuarterView, clientQuarterView, composeTrialBalances, quarterSegments, yearQuarters } from "./quarter-view";
import type { StatementRow } from "./statements";

const P = (pesos: number) => Math.round(pesos * 100);
/** A trial balance row; pesos, debit positive. `move` is debit − credit within the range. */
const row = (code: string, name: string, fsLine: string, opening: number, move: number): StatementRow => ({
  code, name, fsLine, opening: P(opening), debit: P(Math.max(move, 0)), credit: P(Math.max(-move, 0)), closing: P(opening + move),
});
const line = (s: { lines: { label: string; kind: string; amounts: (number | null)[] }[] }, label: string) => s.lines.find((l) => l.label === label && l.kind !== "heading");

describe("yearQuarters", () => {
  it("lays out the four quarters of the taxable year up to the month chosen", () => {
    const q = yearQuarters("2026-11", 12, "2026-01-01");
    expect(q.map((c) => [c.label, c.start, c.end, c.shown, c.partial])).toEqual([
      ["Q1", "2026-01-01", "2026-03-31", true, false],
      ["Q2", "2026-04-01", "2026-06-30", true, false],
      ["Q3", "2026-07-01", "2026-09-30", true, false],
      ["Q4", "2026-10-01", "2026-11-30", true, true],
    ]);
  });

  it("follows a fiscal year and leaves out quarters not started or before the books", () => {
    const q = yearQuarters("2026-08", 6, "2026-07-15");
    expect(q.map((c) => [c.label, c.start, c.shown])).toEqual([
      ["Q1", "2026-07-01", true],
      ["Q2", "2026-10-01", false],
      ["Q3", "2027-01-01", false],
      ["Q4", "2027-04-01", false],
    ]);
    expect(yearQuarters("2026-12", 12, "2026-05-01").map((c) => c.shown)).toEqual([false, true, true, true]);
  });

  it("reads a whole quarter at once and a quarter in progress month by month", () => {
    const [q1, , , q4] = yearQuarters("2026-11", 12, "2026-01-01");
    expect(quarterSegments(q1, null)).toEqual([{ from: "2026-01-01", to: "2026-03-31", kind: "quarterly" }]);
    expect(quarterSegments(q4, null)).toEqual([
      { from: "2026-10-01", to: "2026-10-31", kind: "monthly" },
      { from: "2026-11-01", to: "2026-11-30", kind: "monthly" },
    ]);
  });
});

describe("composeTrialBalances", () => {
  it("keeps the first opening, adds the movements and keeps the last closing", () => {
    const out = composeTrialBalances([[row("1010", "Cash", "cash_and_equivalents", 100, 20)], [row("1010", "Cash", "cash_and_equivalents", 120, -5), row("4010", "Sales", "revenue", 0, -30)]]);
    const cash = out.find((r) => r.code === "1010")!;
    expect([cash.opening, cash.debit, cash.credit, cash.closing]).toEqual([P(100), P(20), P(5), P(115)]);
    expect(out).toHaveLength(2);
  });
});

describe("buildQuarterView", () => {
  // Opening: cash 100,000 / capital 100,000. Q1: cash sales 50,000, salaries 10,000. Q2: cash sales 30,000, rent 5,000. Q3, Q4 not yet.
  const q1 = [
    row("1010", "Cash on Hand", "cash_and_equivalents", 100_000, 40_000),
    row("3010", "Share Capital", "share_capital", -100_000, 0),
    row("4010", "Sales", "revenue", 0, -50_000),
    row("6010", "Salaries", "operating_expenses", 0, 10_000),
  ];
  const q2 = [
    row("1010", "Cash on Hand", "cash_and_equivalents", 140_000, 25_000),
    row("3010", "Share Capital", "share_capital", -100_000, 0),
    row("4010", "Sales", "revenue", -50_000, -30_000),
    row("6010", "Salaries", "operating_expenses", 10_000, 0),
    row("6020", "Rent", "operating_expenses", 0, 5_000),
  ];
  const columns = yearQuarters("2026-06", 12, "2026-01-01");
  const view = buildQuarterView({ columns, quarters: [q1, q2, null, null], yearEndMonth: false });

  it("shows Q1 to Q4 and the Total on the profit and loss", () => {
    expect(view.income.columns).toEqual(["Q1", "Q2", "Q3", "Q4", "Total"]);
    expect(line(view.income, "NET INCOME (LOSS)")?.amounts).toEqual([P(40_000), P(25_000), null, null, P(65_000)]);
    expect(line(view.income, "Operating expenses")?.amounts).toEqual([P(10_000), P(5_000), null, null, P(15_000)]);
  });

  it("shows the balance sheet at the end of Q1 to Q4, then as of the last day covered", () => {
    expect(view.position.columns).toEqual(["Q1", "Q2", "Q3", "Q4", "As of Jun 30, 2026"]);
    expect(line(view.position, "TOTAL ASSETS")?.amounts).toEqual([P(140_000), P(165_000), null, null, P(165_000)]);
    expect(line(view.position, "Net income (loss) for the year to date")?.amounts).toEqual([P(40_000), P(65_000), null, null, P(65_000)]);
    expect(view.difference).toEqual([0, 0, 0, 0, 0]);
  });

  it("carries the accounts behind each line for staff, adding up to the line", () => {
    const opex = view.income.lines.find((l) => l.label === "Operating expenses" && l.kind === "line")!;
    expect(opex.accounts?.map((a) => [a.label, a.amounts])).toEqual([
      ["6010 Salaries", [P(10_000), 0, 0, 0, P(10_000)]],
      ["6020 Rent", [0, P(5_000), 0, 0, P(5_000)]],
    ]);
  });

  it("closes the year: Q4 and the last column hold the same balances", () => {
    const q3 = [row("1010", "Cash on Hand", "cash_and_equivalents", 165_000, 1_000), row("4010", "Sales", "revenue", -80_000, -1_000)];
    const q4 = [row("1010", "Cash on Hand", "cash_and_equivalents", 166_000, 2_000), row("4010", "Sales", "revenue", -81_000, -2_000)];
    const full = buildQuarterView({ columns: yearQuarters("2026-12", 12, "2026-01-01"), quarters: [q1, q2, q3, q4], yearEndMonth: true });
    expect(full.complete).toBe(true);
    expect(full.position.columns.at(-1)).toBe("As of Dec 31, 2026");
    expect(line(full.position, "TOTAL ASSETS")?.amounts).toEqual([P(140_000), P(165_000), P(166_000), P(168_000), P(168_000)]);
    expect(line(full.income, "Revenues")?.amounts.at(-1)).toBe(P(83_000));
  });

  it("gives clients the same columns by line only, with no accounts to open", () => {
    const c = clientQuarterView(view);
    expect(c.income.columns).toEqual(view.income.columns);
    expect([...c.income.lines, ...c.position.lines].every((l) => l.accounts === undefined)).toBe(true);
    expect(c.income.lines.map((l) => l.amounts)).toEqual(view.income.lines.map((l) => l.amounts));
  });
});
