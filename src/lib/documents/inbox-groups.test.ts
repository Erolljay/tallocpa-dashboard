import { describe, expect, it } from "vitest";
import { neededMonthly, waitingByClient } from "./inbox-groups";

describe("neededMonthly", () => {
  it("is payroll, and a purchase with withholding tax", () => {
    expect(neededMonthly({ docType: "payroll" })).toBe(true);
    expect(neededMonthly({ docType: "purchase_receipt", withholding: "20.00" })).toBe(true);
    expect(neededMonthly({ docType: "purchase_receipt", withholding: "0" })).toBe(false);
    expect(neededMonthly({ docType: "purchase_receipt" })).toBe(false);
    expect(neededMonthly({ docType: "sales_invoice", withholding: "20.00" })).toBe(false);
  });
});

describe("waitingByClient", () => {
  const items = [
    { clientId: "a", month: "2026-10-01", docType: "sales_invoice" },
    { clientId: "a", month: "2026-11-01", docType: "purchase_receipt", withholding: "15" },
    { clientId: "a", month: "2026-09-01", docType: "payroll" },
    { clientId: "b", month: "2026-10-01", docType: "sales_invoice" },
  ];
  it("groups what waits by quarter, oldest first, and counts what the monthly returns need", () => {
    const w = waitingByClient(items, () => 12);
    expect(w.get("a")).toEqual({
      total: 3, urgent: 2,
      quarters: [{ start: "2026-07-01", label: "Q3 · Jul–Sep 2026", count: 1 }, { start: "2026-10-01", label: "Q4 · Oct–Dec 2026", count: 2 }],
    });
    expect(w.get("b")).toMatchObject({ total: 1, urgent: 0 });
    expect(w.has("c")).toBe(false);
  });
  it("follows each client's taxable year", () => {
    // Year ends in June: October is in the second quarter.
    expect(waitingByClient([items[0]], () => 6).get("a")?.quarters[0].label).toBe("Q2 · Oct–Dec 2026");
  });
});
