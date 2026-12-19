import { describe, expect, it } from "vitest";
import { forms2307, type Raw2307 } from "@/lib/books/form-2307";
import { clientLevel, type FinancialStatements } from "@/lib/ledger/statements";
import { certificatesFromRaw, type Payroll2316Raw } from "@/lib/payroll/certificate";
import { demoData } from "./sample";

// The portal's report pages read these through the demo client: each must give data the pages can render.
describe("demo report data", () => {
  const { tables, rpcs } = demoData("2026-12-19");

  it("has released financial statements that balance", () => {
    const fs = tables.client_reports[0].statements as FinancialStatements;
    expect(fs).toBeTruthy();
    expect(fs.difference).toBe(0);
    expect(clientLevel(fs).position.lines.length).toBeGreaterThan(0);
  });

  it("has 2307s for the locked months only", () => {
    const raw = rpcs.books_2307_data({ p_from: "2026-10-01", p_to: "2026-12-31" }) as Raw2307;
    const set = forms2307(raw, { kind: "quarter", value: "2026-Q4", from: "2026-10-01", to: "2026-12-31", label: "" } as never, "month");
    expect(set.lockedMonths).toEqual(["2026-10", "2026-11"]);
    expect(set.forms.length).toBe(4);
  });

  it("has a 2316 payload the certificates can read", () => {
    const raw = rpcs.payroll_2316_data({ p_year: 2026 }) as Payroll2316Raw;
    expect(certificatesFromRaw(raw, 2026).forms).toEqual([]);
  });
});
