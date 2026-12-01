import { describe, expect, it } from "vitest";
import { periodEnd, periodLabel } from "./periods";

describe("pay periods", () => {
  it("keys a run by its last day, null for the whole month", () => {
    expect(periodEnd("2027-03-01", "first")).toBe("2027-03-15");
    expect(periodEnd("2027-02-01", "second")).toBe("2027-02-28");
    expect(periodEnd("2027-03-01", "month")).toBeNull();
    expect(periodEnd("2027-03-01", "nonsense")).toBeNull();
  });
  it("names a run", () => {
    expect(periodLabel("2027-03-01", null)).toBe("March 2027");
    expect(periodLabel("2027-03-01", "2027-03-15")).toBe("March 1–15, 2027");
    expect(periodLabel("2027-03-01", "2027-03-31")).toBe("March 16–31, 2027");
  });
});

describe("a late payroll carried into a later month", () => {
  it("is a run of its own, keyed by a day of the month it is loaded in", async () => {
    const { carriedPeriodEnd } = await import("./periods");
    expect(carriedPeriodEnd("2026-11-01", "2026-10-01")).toBe("2026-11-11");
    expect(carriedPeriodEnd("2026-03-01", "2026-01-01")).toBe("2026-03-02");
    // Never the whole-month key (the 1st), the 15th or the month end.
    for (let from = 1; from <= 11; from++) {
      const day = Number(carriedPeriodEnd("2026-12-01", `2026-${String(from).padStart(2, "0")}-01`).slice(8));
      expect(day).toBeGreaterThan(1);
      expect(day).toBeLessThan(15);
    }
  });
  it("is offered only from earlier months of the same year", async () => {
    const { canCarry, carryChoices } = await import("./periods");
    expect(carryChoices("2026-03-01")).toEqual(["2026-02-01", "2026-01-01"]);
    expect(carryChoices("2027-01-01")).toEqual([]);
    expect(canCarry("2026-11-01", "2026-10-01")).toBe(true);
    expect(canCarry("2027-01-01", "2026-12-01")).toBe(false);
    expect(canCarry("2026-11-01", "2026-11-01")).toBe(false);
  });
  it("goes to a later month of the same year, never past December", async () => {
    const { laterMonths, canCarry } = await import("./periods");
    expect(laterMonths("2026-10-01")).toEqual(["2026-11-01", "2026-12-01"]);
    expect(laterMonths("2026-12-01")).toEqual([]);
    for (const m of laterMonths("2026-03-01")) expect(canCarry(m, "2026-03-01")).toBe(true);
  });
  it("needs a reason", async () => {
    const { lateReason } = await import("./periods");
    expect(lateReason("  Client   sent it late ")).toBe("Client sent it late");
    expect(lateReason("   ")).toBeNull();
    expect(lateReason(null)).toBeNull();
  });
  it("is labelled by the month the pay belongs to", () => {
    expect(periodLabel("2026-11-01", "2026-11-11", "2026-10-01")).toBe("Late payroll of October 2026");
  });
});
