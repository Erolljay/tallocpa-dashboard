import { describe, expect, it } from "vitest";
import { classify, describeLimit, parseLimit, toThreshold, type Threshold } from "./thresholds";

/** As seeded by migration 20270116000002. */
const benchmarkGap: Threshold = { direction: "above", amber: 15, red: 30, amberInclusive: false, redInclusive: false };
const salesDrop: Threshold = { direction: "above", amber: 20, red: 30, amberInclusive: true, redInclusive: true };
const inputVat: Threshold = { direction: "above", amber: null, red: 75, amberInclusive: true, redInclusive: false };
const incomeTax: Threshold = { direction: "below", amber: null, red: 2, amberInclusive: true, redInclusive: false };
const thirdParty: Threshold = { direction: "above", amber: 10, red: 30, amberInclusive: false, redInclusive: true };

describe("classify", () => {
  it("benchmark gap: amber at 16% below, red only over 30% below (RMO 5-2012)", () => {
    expect(classify(0, benchmarkGap)).toBe("green");
    expect(classify(15, benchmarkGap)).toBe("green");
    expect(classify(15.01, benchmarkGap)).toBe("amber");
    expect(classify(16, benchmarkGap)).toBe("amber"); // RMO 5-2012: over 15% below is no longer low risk
    expect(classify(30, benchmarkGap)).toBe("amber");
    expect(classify(30.01, benchmarkGap)).toBe("red");
  });

  it("sales or VAT drop: amber at exactly 20%, red at exactly 30% (Q95)", () => {
    expect(classify(19.99, salesDrop)).toBe("green");
    expect(classify(20, salesDrop)).toBe("amber");
    expect(classify(29.99, salesDrop)).toBe("amber");
    expect(classify(30, salesDrop)).toBe("red");
    expect(classify(-10, salesDrop)).toBe("green");
  });

  it("input VAT: red only above 75%, no amber", () => {
    expect(classify(74, inputVat)).toBe("green");
    expect(classify(75, inputVat)).toBe("green");
    expect(classify(75.01, inputVat)).toBe("red");
  });

  it("income tax: red only below 2% (direction below)", () => {
    expect(classify(2, incomeTax)).toBe("green");
    expect(classify(1.99, incomeTax)).toBe("red");
    expect(classify(0, incomeTax)).toBe("red");
  });

  it("third-party gap: amber above 10%, red at 30% or more (FRD)", () => {
    expect(classify(10, thirdParty)).toBe("green");
    expect(classify(10.5, thirdParty)).toBe("amber");
    expect(classify(30, thirdParty)).toBe("red");
  });

  it("inclusive below and amber-only thresholds", () => {
    const t: Threshold = { direction: "below", amber: 5, red: 2, amberInclusive: true, redInclusive: true };
    expect(classify(5.01, t)).toBe("green");
    expect(classify(5, t)).toBe("amber");
    expect(classify(2, t)).toBe("red");
    expect(classify(50, { direction: "above", amber: 40, red: null, amberInclusive: true, redInclusive: false })).toBe("amber");
  });

  it("refuses a value that is not a number", () => {
    expect(() => classify(Number.NaN, salesDrop)).toThrow();
    expect(() => classify(Number.POSITIVE_INFINITY, salesDrop)).toThrow();
  });

  it("reads a database row, numerics as text", () => {
    expect(toThreshold({ direction: "above", amber: "15", red: "30", amber_inclusive: false, red_inclusive: false })).toEqual(benchmarkGap);
    expect(toThreshold({ direction: "above", amber: null, red: 75, amber_inclusive: true, red_inclusive: false })).toEqual(inputVat);
  });
});

describe("describeLimit and parseLimit", () => {
  it("says when a level fires", () => {
    expect(describeLimit(20, true, "above", "pct")).toBe("20% or more");
    expect(describeLimit(30, false, "above", "pct")).toBe("above 30%");
    expect(describeLimit(2, false, "below", "pct")).toBe("below 2%");
    expect(describeLimit(5, false, "above", "years")).toBe("above 5 years");
    expect(describeLimit(null, true, "above", "pct")).toBe("Off");
  });

  it("parses a typed limit", () => {
    expect(parseLimit("", "pct")).toEqual({ value: null });
    expect(parseLimit(" 20% ", "pct")).toEqual({ value: 20 });
    expect(parseLimit("2.5", "pct")).toEqual({ value: 2.5 });
    expect(parseLimit("-1", "pct")).toHaveProperty("error");
    expect(parseLimit("abc", "pct")).toHaveProperty("error");
    expect(parseLimit("101", "years")).toHaveProperty("error");
    expect(parseLimit(null, "pct")).toEqual({ value: null });
  });
});
