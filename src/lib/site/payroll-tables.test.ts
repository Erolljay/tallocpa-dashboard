import { describe, expect, it } from "vitest";
import { SSS_ROWS, sssRowFor, withholdingFor, WITHHOLDING_TABLE } from "./payroll-tables";

describe("SSS contribution table (2025 onwards)", () => {
  it("runs from MSC 5,000 to 35,000 in steps of 500", () => {
    expect(SSS_ROWS).toHaveLength(61);
    expect(SSS_ROWS[0]).toMatchObject({ from: 0, to: 5249.99, msc: 5000, employer: 500, employee: 250, ec: 10, total: 760 });
    expect(SSS_ROWS.at(-1)).toMatchObject({ from: 34750, to: null, msc: 35000, regular: 20000, mpf: 15000, employer: 3500, employee: 1750, ec: 30, total: 5280 });
  });
  it("switches EC to 30 at MSC 15,000 and starts MPF above 20,000", () => {
    expect(sssRowFor(14749.99).ec).toBe(10);
    expect(sssRowFor(14750).ec).toBe(30);
    expect(sssRowFor(20000).mpf).toBe(0);
    expect(sssRowFor(20250)).toMatchObject({ msc: 20500, mpf: 500, total: 3105 });
  });
});

describe("BIR withholding tax table (2023 onwards)", () => {
  it("withholds nothing up to the first bracket", () => {
    expect(withholdingFor("monthly", 20833)).toBe(0);
    expect(withholdingFor("semiMonthly", 10417)).toBe(0);
    expect(withholdingFor("weekly", 4808)).toBe(0);
    expect(withholdingFor("daily", 685)).toBe(0);
  });
  it("matches the printed fixed amounts at each bracket start", () => {
    expect(withholdingFor("monthly", 33333)).toBe(1875);
    expect(withholdingFor("monthly", 66667)).toBe(8541.8);
    expect(withholdingFor("monthly", 50000)).toBe(5208.4);
    expect(withholdingFor("semiMonthly", 16667)).toBe(937.5);
  });
  it("has six brackets per pay period, each starting where it says", () => {
    for (const rows of Object.values(WITHHOLDING_TABLE)) {
      expect(rows).toHaveLength(6);
      expect(rows.at(-1)?.to).toBeNull();
    }
  });
});
