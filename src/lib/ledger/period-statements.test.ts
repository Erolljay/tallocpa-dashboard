import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/auth", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: vi.fn() }));

import { reportForView, statementsFrom, type TbRowOut } from "./data";
import { clientLevel, type FinancialStatements, type Statement } from "./statements";

/**
 * A small ledger, then the Books period views (Month, Q1 to Q4, YTD, Total) built from it:
 * every column must equal the ledger's own movement for exactly its dates, and the accounts
 * behind each line must add up to the line.
 */
type Acc = { code: string; name: string; fsLine: string; type: TbRowOut["type"] };
const ACCOUNTS: Acc[] = [
  { code: "1010", name: "Cash on Hand", fsLine: "cash_and_equivalents", type: "asset" },
  { code: "1020", name: "Cash in Bank", fsLine: "cash_and_equivalents", type: "asset" },
  { code: "3010", name: "Capital", fsLine: "owners_capital", type: "equity" },
  { code: "4010", name: "Sales", fsLine: "revenue", type: "revenue" },
  { code: "4020", name: "Service Income", fsLine: "revenue", type: "revenue" },
  { code: "6010", name: "Salaries", fsLine: "operating_expenses", type: "expense" },
  { code: "6040", name: "Rent", fsLine: "operating_expenses", type: "expense" },
];
const P = (pesos: number) => Math.round(pesos * 100);
// [date, code, debit − credit in pesos]
const LEDGER: [string, string, number][] = [
  ["2026-01-01", "1010", 100_000], ["2026-01-01", "3010", -100_000],
];
// Each month: sales and service income into the bank, salaries and rent paid in cash; growing a little each month.
for (let m = 1; m <= 12; m++) {
  const d = `2026-${String(m).padStart(2, "0")}-15`;
  LEDGER.push([d, "1020", 10_000 + m * 100 + 2_000], [d, "4010", -(10_000 + m * 100)], [d, "4020", -2_000]);
  LEDGER.push([d, "6010", 5_000 + m * 10], [d, "6040", 1_500], [d, "1010", -(5_000 + m * 10 + 1_500)]);
}

const tb = async (from: string, to: string): Promise<TbRowOut[]> =>
  ACCOUNTS.map((a) => {
    const before = LEDGER.filter(([d, c]) => c === a.code && d < from).reduce((s, [, , v]) => s + P(v), 0);
    const moves = LEDGER.filter(([d, c]) => c === a.code && d >= from && d <= to);
    const debit = moves.filter(([, , v]) => v > 0).reduce((s, [, , v]) => s + P(v), 0);
    const credit = moves.filter(([, , v]) => v < 0).reduce((s, [, , v]) => s - P(v), 0);
    return {
      accountId: a.code, code: a.code, name: a.name, type: a.type, normalSide: a.type === "asset" || a.type === "expense" ? "debit" : "credit",
      fsLine: a.fsLine, control: null, cashFlow: a.fsLine === "cash_and_equivalents" ? "cash" : a.type === "equity" ? "financing" : "operating",
      opening: before, debit, credit, closing: before + debit - credit,
    } satisfies TbRowOut;
  });

/** Revenue (credit positive) and expenses straight from the ledger for a date range. */
const ledgerSum = (codes: string[], from: string, to: string, sign: 1 | -1) =>
  sign * LEDGER.filter(([d, c]) => codes.includes(c) && d >= from && d <= to).reduce((s, [, , v]) => s + P(v), 0);
const revenue = (from: string, to: string) => ledgerSum(["4010", "4020"], from, to, -1);
const opex = (from: string, to: string) => ledgerSum(["6010", "6040"], from, to, 1);

const client = { name: "Client A", tin: null, registered_address: null, fiscal_year_end_month: 12 };
const build = async (view: "month" | "quarter" | "ytd" | "total", endMonth: string) => {
  const r = reportForView(view, endMonth);
  const out = await statementsFrom(tb, client, r.kind, r.endMonth, "2026-01-01", r.opts);
  if (!out.fs) throw new Error(out.error);
  return out.fs;
};
const line = (s: Statement, label: string) => s.lines.find((l) => l.label === label && l.kind !== "heading");

/** Every FS line's accounts add up to the line, column by column. */
function accountsTie(fs: FinancialStatements) {
  for (const s of [fs.position, fs.income]) {
    for (const l of s.lines.filter((x) => x.kind === "line" && x.accounts)) {
      const sums = l.amounts.map((_, i) => l.accounts!.reduce((a, acc) => a + acc.amounts[i], 0));
      expect(sums, `${s.title}: ${l.label}`).toEqual(l.amounts);
    }
  }
}

describe("Books period views tie to the ledger", () => {
  it("Month: the month beside the year to date", async () => {
    const fs = await build("month", "2026-05");
    expect(fs.income.columns).toEqual(["May 2026", "Year to date"]);
    expect(line(fs.income, "Revenues")!.amounts).toEqual([revenue("2026-05-01", "2026-05-31"), revenue("2026-01-01", "2026-05-31")]);
    expect(line(fs.income, "Operating expenses")!.amounts).toEqual([opex("2026-05-01", "2026-05-31"), opex("2026-01-01", "2026-05-31")]);
    expect(fs.difference).toBe(0);
    accountsTie(fs);
  });

  it.each([
    [1, "2026-03", "2026-01-01", "2026-03-31"],
    [2, "2026-06", "2026-04-01", "2026-06-30"],
    [3, "2026-09", "2026-07-01", "2026-09-30"],
    [4, "2026-12", "2026-10-01", "2026-12-31"],
  ])("Q%i: its months, the quarter and the year to date", async (_, end, from, to) => {
    const fs = await build("quarter", end);
    const rev = line(fs.income, "Revenues")!.amounts;
    // The quarter column is the ledger's movement for exactly the quarter.
    const quarterCol = fs.income.columns.findIndex((c) => c.startsWith("Quarter"));
    expect(rev[quarterCol]).toBe(revenue(from, to));
    expect(rev[rev.length - 1]).toBe(revenue("2026-01-01", to));
    // Its three months add up to the quarter.
    expect(rev[0]! + rev[1]! + rev[2]!).toBe(revenue(from, to));
    expect(fs.difference).toBe(0);
    accountsTie(fs);
  });

  it("YTD: the year to date alone", async () => {
    const fs = await build("ytd", "2026-08");
    expect(fs.income.columns).toEqual(["Year to date"]);
    expect(line(fs.income, "NET INCOME (LOSS)")!.amounts).toEqual([revenue("2026-01-01", "2026-08-31") - opex("2026-01-01", "2026-08-31")]);
    expect(fs.difference).toBe(0);
    accountsTie(fs);
  });

  it("Total: each quarter, then the whole year, and the quarters add up to the year", async () => {
    const fs = await build("total", "2026-12");
    expect(fs.income.columns).toEqual(["Q1", "Q2", "Q3", "Q4", "Total"]);
    const rev = line(fs.income, "Revenues")!.amounts as number[];
    expect(rev).toEqual([
      revenue("2026-01-01", "2026-03-31"), revenue("2026-04-01", "2026-06-30"), revenue("2026-07-01", "2026-09-30"), revenue("2026-10-01", "2026-12-31"), revenue("2026-01-01", "2026-12-31"),
    ]);
    const net = line(fs.income, "NET INCOME (LOSS)")!.amounts as number[];
    expect(net[0] + net[1] + net[2] + net[3]).toBe(net[4]);
    // The balance sheet is as of the year end, and balances.
    expect(fs.position.columns[0]).toBe("December 31, 2026");
    expect(fs.difference).toBe(0);
    accountsTie(fs);
  });

  it("Total skips a quarter that ended before the books start", async () => {
    const out = await statementsFrom(tb, client, "annual", "2026-12", "2026-05-01", { byQuarter: true, noPrior: true });
    expect(out.fs!.income.columns).toEqual(["Q2", "Q3", "Q4", "Total"]);
  });
});

describe("detail levels", () => {
  it("staff can open each line down to its accounts", async () => {
    const fs = await build("month", "2026-05");
    expect(line(fs.income, "Revenues")!.accounts!.map((a) => a.label)).toEqual(["4010 Sales", "4020 Service Income"]);
    expect(line(fs.position, "Cash and cash equivalents")!.accounts!.map((a) => a.label)).toEqual(["1010 Cash on Hand", "1020 Cash in Bank"]);
  });

  it("clients get the lines only, with the same amounts", async () => {
    const fs = await build("total", "2026-12");
    const c = clientLevel(fs);
    for (const s of [c.position, c.income, c.equity, c.cashFlows]) expect(s.lines.every((l) => l.accounts === undefined)).toBe(true);
    expect(c.income.lines.map((l) => l.amounts)).toEqual(fs.income.lines.map((l) => l.amounts));
    // The notes are left as they are.
    expect(c.notes).toEqual(fs.notes);
  });
});
