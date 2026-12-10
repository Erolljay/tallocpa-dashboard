import { describe, expect, it } from "vitest";
import { quarterMonths } from "./quarter-progress";

const base = { quarter: { start: "2027-01-01", end: "2027-03-31" }, today: "2027-02-14", cutoffDay: 5 };

describe("quarterMonths", () => {
  it("lists the three months, the ones not started without lines to act on", () => {
    const m = quarterMonths({ ...base, documents: [], payroll: [], filings: [] });
    expect(m.map((x) => [x.month, x.started])).toEqual([["2027-01-01", true], ["2027-02-01", true], ["2027-03-01", false]]);
    expect(m[0].monthlyCutoff).toBe("2027-02-05");
  });
  it("marks payroll as needed monthly when nothing was sent", () => {
    const m = quarterMonths({ ...base, documents: [], payroll: [], filings: [] });
    expect(m[0].lines.find((l) => l.key === "payroll")).toEqual({ key: "payroll", label: "Payroll: not sent yet", state: "missing", required: true });
    expect(m[0].lines.find((l) => l.key === "sales")?.required).toBeUndefined();
  });
  it("counts what was sent and what is in the books", () => {
    const m = quarterMonths({
      ...base,
      documents: [
        { document_month: "2027-01-01", doc_type: "sales_invoice", status: "posted" },
        { document_month: "2027-01-01", doc_type: "sales_invoice", status: "received" },
        { document_month: "2027-01-01", doc_type: "purchase_receipt", status: "posted" },
      ],
      payroll: [{ pay_month: "2027-01-01", status: "posted" }],
      filings: [{ form: "0619-E", period_end: "2027-01-31", status: "filed" }, { form: "1601-C", period_end: "2027-01-31", status: "prepared" }],
    });
    const of = (k: string) => m[0].lines.find((l) => l.key === k);
    expect(of("sales")).toMatchObject({ label: "Sales: 2 documents sent", state: "waiting", detail: "1 checked into your books" });
    expect(of("purchases")).toMatchObject({ state: "done" });
    expect(of("payroll")).toMatchObject({ label: "Payroll: sent", state: "done" });
    expect(of("ewt_return")).toMatchObject({ state: "done" });
    expect(of("payroll_return")).toMatchObject({ label: "Withholding tax on payroll (1601-C): being prepared", state: "waiting" });
  });
  it("shows what the client confirmed: all sent, or none this month", () => {
    const m = quarterMonths({
      ...base,
      documents: [{ document_month: "2027-01-01", doc_type: "sales_invoice", status: "received" }],
      payroll: [],
      filings: [],
      confirmations: [
        { period: "2027-01-01", stream: "sales", none: false },
        { period: "2027-01-01", stream: "payroll", none: true },
        { period: "2027-02-01", stream: "purchases", none: true },
      ],
    });
    const of = (i: number, k: string) => m[i].lines.find((l) => l.key === k);
    expect(of(0, "sales")).toMatchObject({ state: "waiting", detail: "You confirmed all sent · 0 checked into your books" });
    expect(of(0, "payroll")).toEqual({ key: "payroll", label: "Payroll: none this month", state: "done", detail: "You told us there was none" });
    expect(of(0, "purchases")).toMatchObject({ label: "Purchases and expenses: nothing sent yet", state: "missing" });
    expect(of(1, "purchases")).toMatchObject({ label: "Purchases and expenses: none this month", state: "done" });
  });
});
