import { describe, expect, it } from "vitest";
import { computeBenchmarkCheck, type BenchmarkFigures, type Figure } from "./benchmark-check";
import { computeRiskCheck, countStatuses, quarterOfYear, riskInputFromFigures, valueText, type AuditRiskFigures, type RiskInput, type RiskRow } from "./risk-check";
import type { ThresholdRow } from "./thresholds";

/** The seeded thresholds (migration 20270116000002, benchmark_gap per Q96). */
const T: ThresholdRow[] = [
  { key: "benchmark_gap", label: "Below the industry benchmark (GPR, VAT rate)", direction: "above", amber: 15, red: 30, amber_inclusive: false, red_inclusive: false, unit: "pct", rule_key: "rmo-05-2012", notes: "" },
  { key: "sales_drop", label: "Sales down", direction: "above", amber: 20, red: 30, amber_inclusive: true, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
  { key: "vat_drop", label: "VAT down", direction: "above", amber: 20, red: 30, amber_inclusive: true, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
  { key: "input_vat_ratio", label: "Input VAT", direction: "above", amber: null, red: 75, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
  { key: "income_tax_ratio", label: "Income tax", direction: "below", amber: null, red: 2, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
  { key: "asset_growth_with_loss", label: "Assets", direction: "above", amber: null, red: 50, amber_inclusive: true, red_inclusive: false, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
  { key: "years_never_audited", label: "Never audited", direction: "above", amber: null, red: 5, amber_inclusive: true, red_inclusive: false, unit: "years", rule_key: "rmo-22-2026", notes: "" },
  { key: "third_party_gap", label: "2307s", direction: "above", amber: 10, red: 30, amber_inclusive: false, red_inclusive: true, unit: "pct", rule_key: "rmo-22-2026", notes: "" },
];

const fig = (amount: number): Figure => ({ amount, source: "test" });
const none = (reason: string): Figure => ({ amount: null, reason });

/** A clean client: everything green. Amounts in centavos. */
function base(): RiskInput {
  return {
    yearLabel: "2025",
    priorLabel: "2024",
    benchmark: computeBenchmarkCheck({
      benchmark: { gpr: 30, itRate: 1, vatRate: 4 },
      grossProfit: fig(30_000_00),
      netSales: fig(100_000_00),
      incomeTaxDue: fig(3_000_00),
      grossSales: fig(100_000_00),
      vatPayable: fig(4_000_00),
    }),
    benchmarkLine: { label: "23. HARDWARE", verified: true },
    sales: fig(100_000_00),
    priorSales: fig(100_000_00),
    vatFiler: true,
    priorVatFiler: true,
    vatPayable: fig(4_000_00),
    priorVatPayable: fig(4_000_00),
    outputTax: fig(12_000_00),
    inputTax: fig(8_000_00),
    totalAssetsEnd: fig(100_00),
    totalAssetsStart: fig(100_00),
    netIncome: fig(1_00),
    audit: { history: "never_audited", lastAuditedYear: null, registeredOn: "2022-01-01", asOf: "2025-12-31" },
    thirdParty: fig(90_000_00),
  };
}

const row = (input: RiskInput, key: string): RiskRow => computeRiskCheck(input, T).find((r) => r.key === key)!;

describe("computeRiskCheck", () => {
  it("gives one row per threshold, all green for a clean client", () => {
    const rows = computeRiskCheck(base(), T);
    expect(rows.map((r) => r.key)).toEqual(T.map((t) => t.key));
    expect(rows.map((r) => [r.key, r.status])).toEqual(T.map((t) => [t.key, "green"]));
    expect(countStatuses(rows)).toEqual({ green: 8, amber: 0, red: 0, no_data: 0 });
    for (const r of rows) expect(r.reason.length, r.key).toBeGreaterThan(0);
  });

  it("a missing threshold is no_data, never green", () => {
    const r = computeRiskCheck(base(), T.filter((t) => t.key !== "sales_drop")).find((x) => x.key === "sales_drop")!;
    expect(r.status).toBe("no_data");
    expect(r.reason).toMatch(/not set/);
  });

  describe("benchmark_gap", () => {
    it("takes the worse of the GPR and VAT-rate gaps and says which (amber above 15%, red above 30%, Q96)", () => {
      const at = (gpr: number, vat: number) => {
        const i = base();
        i.benchmark = computeBenchmarkCheck({ benchmark: { gpr: 100, itRate: 1, vatRate: 100 }, grossProfit: fig(100 - gpr), netSales: fig(100), incomeTaxDue: fig(3), grossSales: fig(100), vatPayable: fig(100 - vat) });
        return row(i, "benchmark_gap");
      };
      expect(at(15, 0)).toMatchObject({ status: "green" });
      expect(at(16, 0)).toMatchObject({ status: "amber" });
      expect(at(30, 0)).toMatchObject({ status: "amber" });
      expect(at(5, 31)).toMatchObject({ status: "red" });
      expect(at(5, 31).reason).toMatch(/Worst gap: VAT rate, 31\.00% below/);
    });
    it("no benchmark line, or no gap computable, is no_data", () => {
      const i = base();
      i.benchmarkLine = null;
      expect(row(i, "benchmark_gap")).toMatchObject({ status: "no_data", reason: expect.stringMatching(/No benchmark line/) });
      const j = base();
      j.benchmark = computeBenchmarkCheck({ benchmark: { gpr: 30, itRate: 1, vatRate: 4 }, grossProfit: none("No ITR."), netSales: none("No ITR."), incomeTaxDue: none("x"), grossSales: none("No 2550Q."), vatPayable: none("No 2550Q.") });
      expect(row(j, "benchmark_gap")).toMatchObject({ status: "no_data", value: null });
    });
  });

  describe("sales_drop and vat_drop", () => {
    const sales = (prior: number, cur: number) => row({ ...base(), priorSales: fig(prior), sales: fig(cur) }, "sales_drop");
    it("amber at 20%, red at 30% (both inclusive, Q95); a rise is green", () => {
      expect(sales(100, 81).status).toBe("green");
      expect(sales(100, 80).status).toBe("amber");
      expect(sales(100, 70).status).toBe("red");
      expect(sales(100, 70).value).toBeCloseTo(30, 10);
      expect(sales(100, 150)).toMatchObject({ status: "green", reason: expect.stringMatching(/did not fall/) });
    });
    it("no data for either year, or a zero prior year, is no_data", () => {
      expect(row({ ...base(), priorSales: none("No returns for 2024.") }, "sales_drop")).toMatchObject({ status: "no_data", reason: expect.stringMatching(/2024: No returns/) });
      expect(sales(0, 50).status).toBe("no_data");
    });
    it("VAT: compares net VAT payable; not a VAT filer in either year is green", () => {
      expect(row({ ...base(), priorVatPayable: fig(100), vatPayable: fig(60) }, "vat_drop").status).toBe("red");
      expect(row({ ...base(), priorVatPayable: fig(-5) }, "vat_drop").status).toBe("no_data");
      expect(row({ ...base(), vatFiler: false, priorVatFiler: false, vatPayable: none("x"), priorVatPayable: none("x") }, "vat_drop")).toMatchObject({ status: "green", reason: expect.stringMatching(/Not applicable/) });
    });
  });

  describe("input_vat_ratio", () => {
    const at = (input: number, output: number) => row({ ...base(), inputTax: fig(input), outputTax: fig(output) }, "input_vat_ratio");
    it("red above 75% of output VAT, not at 75%", () => {
      expect(at(75, 100).status).toBe("green");
      expect(at(76, 100).status).toBe("red");
    });
    it("no output tax or missing quarters is no_data; no VAT filer is green", () => {
      expect(at(10, 0).status).toBe("no_data");
      expect(row({ ...base(), inputTax: none("Only 3 of the 4") }, "input_vat_ratio")).toMatchObject({ status: "no_data", reason: "Only 3 of the 4" });
      expect(row({ ...base(), vatFiler: false }, "input_vat_ratio").status).toBe("green");
    });
  });

  describe("income_tax_ratio", () => {
    const at = (tax: number) => {
      const i = base();
      i.benchmark = computeBenchmarkCheck({ benchmark: null, grossProfit: fig(30), netSales: fig(100), incomeTaxDue: fig(tax), grossSales: fig(10_000), vatPayable: fig(1) });
      return row(i, "income_tax_ratio");
    };
    it("red below 2% of gross sales, not at 2%", () => {
      expect(at(200).status).toBe("green");
      expect(at(199).status).toBe("red");
    });
    it("no income tax figure is no_data with the benchmark check's reason", () => {
      const i = base();
      i.benchmark = computeBenchmarkCheck({ benchmark: null, grossProfit: fig(30), netSales: fig(100), incomeTaxDue: none("No ITR approved."), grossSales: fig(100), vatPayable: fig(1) });
      expect(row(i, "income_tax_ratio")).toMatchObject({ status: "no_data", reason: expect.stringMatching(/No ITR approved/) });
    });
  });

  describe("asset_growth_with_loss", () => {
    const at = (start: number, end: number, net: number) => row({ ...base(), totalAssetsStart: fig(start), totalAssetsEnd: fig(end), netIncome: fig(net) }, "asset_growth_with_loss");
    it("only in a loss year: red above 50%", () => {
      expect(at(100, 200, 10)).toMatchObject({ status: "green", reason: expect.stringMatching(/No net loss/) });
      expect(at(100, 150, -10).status).toBe("green");
      expect(at(100, 151, -10).status).toBe("red");
    });
    it("no books is no_data", () => {
      expect(row({ ...base(), netIncome: none("The client's books are not kept in the app.") }, "asset_growth_with_loss").status).toBe("no_data");
      expect(at(0, 10, -1).status).toBe("no_data");
    });
  });

  describe("years_never_audited", () => {
    const at = (audit: Partial<RiskInput["audit"]>) => row({ ...base(), audit: { ...base().audit, ...audit } }, "years_never_audited");
    it("red above 5 years in operation, never audited", () => {
      // Exactly five years to 31 Dec 2025 is not more than five; a day more is.
      expect(at({ registeredOn: "2020-12-31" })).toMatchObject({ status: "green" });
      expect(at({ registeredOn: "2020-12-30" })).toMatchObject({ status: "red" });
      expect(at({ registeredOn: "2019-06-30" }).reason).toMatch(/6\.5 years in operation/);
    });
    it("unknown history or no registration date is no_data; audited is green", () => {
      expect(at({ history: "unknown" }).status).toBe("no_data");
      expect(at({ registeredOn: null }).status).toBe("no_data");
      expect(at({ history: "audited", lastAuditedYear: 2015 })).toMatchObject({ status: "green", reason: expect.stringMatching(/last in 2015/) });
    });
    it("shows years", () => expect(valueText(6.04, "years")).toBe("6.0 years"));
  });

  describe("third_party_gap", () => {
    const at = (paid: number, declared: number) => row({ ...base(), thirdParty: fig(paid), sales: fig(declared), priorSales: fig(declared) }, "third_party_gap");
    it("amber above 10%, red at 30%", () => {
      expect(at(110, 100).status).toBe("green");
      expect(at(111, 100).status).toBe("amber");
      expect(at(130, 100).status).toBe("red");
    });
    it("no 2307 recorded, or no declared sales, is no_data", () => {
      expect(row({ ...base(), thirdParty: none("No 2307 received is recorded.") }, "third_party_gap").status).toBe("no_data");
      expect(row({ ...base(), sales: none("No returns.") }, "third_party_gap").status).toBe("no_data");
    });
  });
});

describe("riskInputFromFigures", () => {
  const figures = (year: number, returns: BenchmarkFigures["returns"], vatFiler = true): BenchmarkFigures => ({
    year,
    year_start: `${year}-01-01`,
    year_end: `${year}-12-31`,
    fiscal_year_end_month: 12,
    taxpayer_type: "corporation",
    vat_filer: vatFiler,
    books: null,
    returns,
  });
  const q = (year: number, f: Record<string, number>) =>
    ["03-31", "06-30", "09-30", "12-31"].map((e, i) => ({ form: "2550Q", period_start: `${year}-${String(i * 3 + 1).padStart(2, "0")}-01`, period_end: `${year}-${e}`, status: "filed", amendment_no: 0, figures: f }));
  const extra = (over: Partial<AuditRiskFigures> = {}): AuditRiskFigures => ({
    year: 2025,
    year_start: "2025-01-01",
    year_end: "2025-12-31",
    books: null,
    cwt: [],
    audit_history: "unknown",
    last_audited_year: null,
    registered_on: null,
    ...over,
  });

  it("sums the four 2550Q of each year and grosses up 2307s with no income payment, income-tax ATCs only", () => {
    const cur = figures(2025, q(2025, { total_sales: 1_000_00, net_vat_payable: 50_00, total_output_tax: 120_00, total_current_input_tax: 70_00 }));
    const prior = figures(2024, q(2024, { total_sales: 2_000_00, net_vat_payable: 100_00, total_output_tax: 240_00, total_current_input_tax: 140_00 }));
    const i = riskInputFromFigures(cur, prior, extra({ cwt: [{ atc: "WC160", total: 0, withholding: 20, lines: 1 }, { atc: "WV010", total: 5000, withholding: 250, lines: 1 }] }), null, "2026-11-30");
    expect(i.sales.amount).toBe(4_000_00);
    expect(i.priorSales.amount).toBe(8_000_00);
    expect(i.vatPayable.amount).toBe(200_00);
    expect(i.outputTax.amount).toBe(480_00);
    expect(i.inputTax.amount).toBe(280_00);
    // WC160 is 2%: ₱20 withheld grossed up to ₱1,000; the WV line is left out.
    expect(i.thirdParty).toMatchObject({ amount: 1_000_00 });
    const rows = computeRiskCheck(i, T);
    expect(rows.find((r) => r.key === "sales_drop")).toMatchObject({ status: "red", value: 50 });
    expect(rows.find((r) => r.key === "input_vat_ratio")?.value).toBeCloseTo(58.333, 2);
  });

  it("input VAT ratio is year to date: the 2550Q from the first quarter without a gap (Q97)", () => {
    const quarters = q(2025, { total_sales: 1_000_00, net_vat_payable: 50_00, total_output_tax: 100_00, total_current_input_tax: 60_00 });
    const ytd2 = riskInputFromFigures(figures(2025, quarters.slice(0, 2)), figures(2024, []), extra(), null, "2026-11-30");
    expect(ytd2.inputTax).toMatchObject({ amount: 120_00 });
    expect(ytd2.outputTax).toMatchObject({ source: expect.stringContaining("Q1–Q2 of 2025, year to date") });
    // The full-year signals still need all four quarters.
    expect(ytd2.vatPayable.amount).toBeNull();
    const gap = riskInputFromFigures(figures(2025, [quarters[0], quarters[2]]), figures(2024, []), extra(), null, "2026-11-30");
    expect(gap.inputTax).toMatchObject({ amount: 60_00 });
    expect(gap.inputTax).toMatchObject({ source: expect.stringContaining("Q1 of 2025, year to date") });
    const noQ1 = riskInputFromFigures(figures(2025, [quarters[1]]), figures(2024, []), extra(), null, "2026-11-30");
    expect(noQ1.inputTax.amount).toBeNull();
  });

  it("finds a 2550Q's quarter for calendar and fiscal years", () => {
    expect([quarterOfYear("2025-03-31", 12), quarterOfYear("2025-12-31", 12)]).toEqual([1, 4]);
    expect([quarterOfYear("2025-09-30", 6), quarterOfYear("2026-06-30", 6)]).toEqual([1, 4]);
  });

  it("without books, 2307s or audit history: no_data, never green", () => {
    const i = riskInputFromFigures(figures(2025, [], false), figures(2024, [], false), extra(), null, "2026-11-30");
    const rows = computeRiskCheck(i, T);
    const status = Object.fromEntries(rows.map((r) => [r.key, r.status]));
    expect(status).toEqual({
      benchmark_gap: "no_data",
      sales_drop: "no_data",
      vat_drop: "green",
      input_vat_ratio: "green",
      income_tax_ratio: "no_data",
      asset_growth_with_loss: "no_data",
      years_never_audited: "no_data",
      third_party_gap: "no_data",
    });
    expect(rows.find((r) => r.key === "third_party_gap")?.reason).toMatch(/No 2307 received/);
  });

  it("reads the books' assets and net income only for a whole year that is over", () => {
    const books = { books_start: "2024-01-01", assets_start: "1000.00", assets_end: "1600.00", net_income: "-50.00", asset_accounts: 3 };
    const i = riskInputFromFigures(figures(2025, []), figures(2024, []), extra({ books }), null, "2026-11-30");
    expect(computeRiskCheck(i, T).find((r) => r.key === "asset_growth_with_loss")).toMatchObject({ status: "red", value: 60 });
    const late = riskInputFromFigures(figures(2025, []), figures(2024, []), extra({ books: { ...books, books_start: "2025-02-01" } }), null, "2026-11-30");
    expect(late.netIncome).toMatchObject({ amount: null, reason: expect.stringMatching(/start on 2025-02-01/) });
    const open = riskInputFromFigures(figures(2025, []), figures(2024, []), extra({ books }), null, "2025-06-30");
    expect(open.netIncome).toMatchObject({ amount: null, reason: expect.stringMatching(/not over/) });
    expect(open.audit.asOf).toBe("2025-06-30");
  });
});
