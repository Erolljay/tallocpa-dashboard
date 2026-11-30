import { describe, expect, it } from "vitest";
import {
  benchmarkInputFromFigures,
  computeBenchmarkCheck,
  gapText,
  lastCompleteYear,
  percentText,
  rmoClassOf,
  taxableYear,
  type BenchmarkFigures,
  type BenchmarkInput,
  type ReturnFigures,
} from "./benchmark-check";

const fig = (amount: number, source = "test") => ({ amount, source });
const none = (reason: string) => ({ amount: null, reason });
const HARDWARE = { gpr: 33.7, itRate: 1.13, vatRate: 4.04 };

function input(over: Partial<BenchmarkInput> = {}): BenchmarkInput {
  return {
    benchmark: HARDWARE,
    grossProfit: fig(250_000_00),
    netSales: fig(1_000_000_00),
    incomeTaxDue: fig(10_000_00),
    grossSales: fig(1_000_000_00),
    vatPayable: fig(40_400_00),
    ...over,
  };
}

describe("computeBenchmarkCheck", () => {
  it("computes the three rates and the gaps, unrounded", () => {
    const m = computeBenchmarkCheck(input());
    expect(m.gpr.actual).toBe(25);
    expect(m.gpr.gap).toBeCloseTo(((33.7 - 25) / 33.7) * 100, 10);
    expect(m.gpr.rmoClass).toBe("middle");
    expect(m.itRate.actual).toBe(1);
    expect(m.itRate.gap).toBeCloseTo(((1.13 - 1) / 1.13) * 100, 10);
    expect(m.itRate.rmoClass).toBe("low");
    expect(m.vatRate.actual).toBeCloseTo(4.04, 10);
    expect(m.vatRate.gap).toBeCloseTo(0, 10);
    expect(m.gpr.reason).toBeNull();
    expect(m.gpr.source).toBe("Gross profit: test; Net sales: test");
  });

  it("keeps full precision; rounding to 2 decimals is for display only", () => {
    const m = computeBenchmarkCheck(input({ grossProfit: fig(1), netSales: fig(3) }));
    expect(m.gpr.actual).toBeCloseTo(33.333333333, 8);
    expect(percentText(m.gpr.actual)).toBe("33.33%");
    expect(percentText(2 / 3)).toBe("0.67%");
    expect(percentText(null)).toBe("—");
    expect(percentText(-0.001)).toBe("0.00%");
  });

  it("classes the gap as RMO 5-2012 does", () => {
    expect(rmoClassOf(-5)).toBe("low");
    expect(rmoClassOf(15)).toBe("low");
    expect(rmoClassOf(15.01)).toBe("middle");
    expect(rmoClassOf(30)).toBe("middle");
    expect(rmoClassOf(30.01)).toBe("high");
    const above = computeBenchmarkCheck(input({ grossProfit: fig(400_000_00) })).gpr;
    expect(above.gap).toBeLessThan(0);
    expect(above.rmoClassText).toMatch(/At or above/);
    const high = computeBenchmarkCheck(input({ grossProfit: fig(100_000_00) })).gpr;
    expect(high.rmoClass).toBe("high");
    expect(high.rmoClassText).toMatch(/over 30%/);
  });

  it("gives no rate for zero or negative sales", () => {
    for (const s of [0, -100]) {
      const m = computeBenchmarkCheck(input({ netSales: fig(s), grossSales: fig(s) }));
      expect(m.gpr.actual).toBeNull();
      expect(m.gpr.reason).toMatch(/Net sales .* zero or negative/);
      expect(m.itRate.actual).toBeNull();
      expect(m.vatRate.reason).toMatch(/Gross sales .* zero or negative/);
    }
  });

  it("keeps a gross loss and an excess of input VAT as negative rates", () => {
    const m = computeBenchmarkCheck(input({ grossProfit: fig(-50_000_00), vatPayable: fig(-10_000_00) }));
    expect(m.gpr.actual).toBe(-5);
    expect(m.gpr.rmoClass).toBe("high");
    expect(m.vatRate.actual).toBe(-1);
  });

  it("returns null with the reason when a figure is missing, never an estimate", () => {
    const m = computeBenchmarkCheck(input({ incomeTaxDue: none("No ITR."), grossSales: none("No sales.") }));
    expect(m.itRate).toMatchObject({ actual: null, gap: null, rmoClass: null, reason: "No ITR. No sales." });
    expect(m.vatRate).toMatchObject({ actual: null, reason: "No sales." });
    expect(m.vatRate.sources).toEqual([{ figure: "VAT payable", source: "test" }]);
    expect(m.gpr.actual).toBe(25);
  });

  it("gives the rate but no gap without a benchmark line, or when the benchmark is 0.00", () => {
    const m = computeBenchmarkCheck(input({ benchmark: null }));
    expect(m.gpr).toMatchObject({ actual: 25, benchmark: null, gap: null, reason: "No benchmark line chosen for this client." });
    const zero = computeBenchmarkCheck(input({ benchmark: { gpr: 100, itRate: 0, vatRate: null } }));
    expect(zero.itRate).toMatchObject({ actual: 1, benchmark: 0, gap: null });
    expect(zero.itRate.reason).toMatch(/0\.00%/);
    expect(zero.vatRate.reason).toMatch(/no figure/);
  });

  it("writes the gap for display", () => {
    expect(gapText(12.499)).toBe("12.50% below");
    expect(gapText(-3.1)).toBe("3.10% above");
    expect(gapText(0.001)).toBe("On the benchmark");
    expect(gapText(null)).toBe("—");
  });
});

describe("the taxable year", () => {
  it("is the calendar year or the client's fiscal year", () => {
    expect(taxableYear(2025, 12)).toEqual({ start: "2025-01-01", end: "2025-12-31", label: "2025" });
    expect(taxableYear(2025, 6)).toEqual({ start: "2024-07-01", end: "2025-06-30", label: "FY ending June 2025" });
    expect(taxableYear(2024, 2).end).toBe("2024-02-29");
    expect(taxableYear(2025, 1).start).toBe("2024-02-01");
  });

  it("defaults to the last year that is over", () => {
    expect(lastCompleteYear("2026-11-30", 12)).toBe(2025);
    expect(lastCompleteYear("2026-11-30", 6)).toBe(2026);
    expect(lastCompleteYear("2026-06-30", 6)).toBe(2025);
  });
});

describe("benchmarkInputFromFigures", () => {
  const TODAY = "2026-11-30";
  const ret = (form: string, period_end: string, figures: Record<string, number>, status = "filed"): ReturnFigures => ({
    form, period_start: period_end.slice(0, 8) + "01", period_end, status, amendment_no: 0, figures,
  });
  const books = { books_start: "2025-01-01", months_locked: 12, sales_accounts: 2, gross_sales: "1200000.00", sales_returns: "200000.00", cost: "700000.00", income_tax: "15000.00" };
  const raw = (over: Partial<BenchmarkFigures> = {}): BenchmarkFigures => ({
    year: 2025, year_start: "2025-01-01", year_end: "2025-12-31", fiscal_year_end_month: 12, taxpayer_type: "corporation", vat_filer: true, books, returns: [], ...over,
  });
  const vatYear = (status = "filed") => ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"].map((e) => ret("2550Q", e, { total_sales: 300_000_00, net_vat_payable: 10_000_00 }, status));

  it("takes the books when there are no approved or filed returns", () => {
    const i = benchmarkInputFromFigures(raw(), HARDWARE, TODAY);
    expect(i.netSales).toEqual({ amount: 1_000_000_00, source: "Books for 2025 (12 of 12 months locked): sales less sales returns, allowances and discounts" });
    expect(i.grossProfit.amount).toBe(300_000_00);
    expect(i.incomeTaxDue.amount).toBe(15_000_00);
    expect(i.grossSales.amount).toBe(1_200_000_00);
    expect(i.vatPayable.amount).toBeNull();
    expect((i.vatPayable as { reason: string }).reason).toMatch(/Only 0 of the 4/);
  });

  it("prefers the returns: the annual ITR and all four 2550Q", () => {
    const i = benchmarkInputFromFigures(
      raw({ returns: [ret("1702-RT", "2025-12-31", { sales: 900_000_00, gross_income_operations: 270_000_00, income_tax_due: 18_000_00 }), ...vatYear()] }),
      HARDWARE,
      TODAY,
    );
    expect(i.netSales).toEqual({ amount: 900_000_00, source: "1702-RT for 2025 (filed), sales net of returns, allowances and discounts" });
    expect(i.grossProfit.amount).toBe(270_000_00);
    expect(i.incomeTaxDue.amount).toBe(18_000_00);
    expect(i.grossSales).toEqual({ amount: 1_200_000_00, source: "2550Q, the four quarters of 2025 (filed), total sales (34A)" });
    expect(i.vatPayable.amount).toBe(40_000_00);
  });

  it("does not use three quarters of VAT returns", () => {
    const i = benchmarkInputFromFigures(raw({ returns: vatYear().slice(0, 3) }), HARDWARE, TODAY);
    expect(i.vatPayable.amount).toBeNull();
    expect((i.vatPayable as { reason: string }).reason).toMatch(/Only 3 of the 4/);
    expect((i.grossSales as { source: string }).source).toMatch(/^Books/);
  });

  it("says when the client files no VAT return", () => {
    const i = benchmarkInputFromFigures(raw({ vat_filer: false, returns: ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"].map((e) => ret("2551Q", e, { gross_sales: 100_000_00 }, "owner_approved")) }), HARDWARE, TODAY);
    expect((i.vatPayable as { reason: string }).reason).toMatch(/files no quarterly VAT return/);
    expect(i.grossSales).toEqual({ amount: 400_000_00, source: "2551Q, the four quarters of 2025 (approved by the Owner, not yet filed), gross sales" });
  });

  it("does not take gross profit from a 1701 under OSD or 8%, nor income tax mixed with compensation", () => {
    const osd = benchmarkInputFromFigures(raw({ returns: [ret("1701", "2025-12-31", { sales: 900_000_00, cost_of_sales: 0, gross_income: 900_000_00, osd: 360_000_00, compensation_income: 100_000_00, tax_due: 50_000_00 })] }), HARDWARE, TODAY);
    expect((osd.grossProfit as { source: string }).source).toMatch(/^Books/);
    expect((osd.incomeTaxDue as { source: string }).source).toMatch(/^Books/);
    const eight = benchmarkInputFromFigures(raw({ books: null, returns: [ret("1701A", "2025-12-31", { sales: 900_000_00, tax_8pct: 52_000_00, tax_due: 52_000_00 })] }), HARDWARE, TODAY);
    expect(eight.incomeTaxDue).toEqual({ amount: 52_000_00, source: "1701A for 2025 (filed), income tax at 8%" });
    expect(eight.grossProfit.amount).toBeNull();
    expect((eight.grossProfit as { reason: string }).reason).toMatch(/deducts no cost of sales .* not kept in the app/);
  });

  it("does not use books that miss part of the year, or a year not over", () => {
    const late = benchmarkInputFromFigures(raw({ books: { ...books, books_start: "2025-04-01" } }), HARDWARE, TODAY);
    expect((late.netSales as { reason: string }).reason).toMatch(/start on 2025-04-01/);
    const open = benchmarkInputFromFigures(raw({ year: 2026, year_start: "2026-01-01", year_end: "2026-12-31" }), HARDWARE, TODAY);
    expect((open.grossSales as { reason: string }).reason).toMatch(/not over yet/);
    const empty = benchmarkInputFromFigures(raw({ books: { ...books, sales_accounts: 0 } }), HARDWARE, TODAY);
    expect((empty.netSales as { reason: string }).reason).toMatch(/No sales are posted/);
  });

  it("gives no income tax from books that record none", () => {
    const i = benchmarkInputFromFigures(raw({ books: { ...books, income_tax: "0.00" } }), HARDWARE, TODAY);
    expect(i.incomeTaxDue.amount).toBeNull();
    expect((i.incomeTaxDue as { reason: string }).reason).toMatch(/No income tax expense/);
  });
});
