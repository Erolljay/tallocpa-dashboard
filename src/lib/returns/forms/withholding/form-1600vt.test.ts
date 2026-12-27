import { describe, expect, it } from "vitest";
import { seedDeadlineRules } from "@/lib/deadlines/seed";
import type { ForeignVatRow, WorksheetContext, WorksheetResult } from "../../types";
import { form1600VT } from "./form-1600vt";

const row = (over: Partial<ForeignVatRow>): ForeignVatRow => ({
  documentId: "d1", paidOn: "2026-12-05", supplier: "Canva Pty Ltd", tin: "009-888-777-00000", number: "INV-1", currency: "USD", foreign: 10000, rate: 58.25,
  base: 582500, vat: 69900, approved: true, changed: false, ...over,
});
const ctx = (foreignVat: ForeignVatRow[], over: Partial<WorksheetContext> = {}): WorksheetContext => ({
  client: { id: "c1", name: "Molo Bakeshop", tin: "123-456-789-00000", rdoCode: "074", registeredAddress: "Iloilo City", taxpayerType: "corporation", fiscalYearEndMonth: 12, vatRegistered: true },
  filing: { id: "f", form: "1600-VT", periodLabel: "December 2026", periodStart: "2026-12-01", periodEnd: "2026-12-31", dueDate: "2027-01-11" },
  documents: [], inputs: {}, priorFigures: {}, foreignVat, ...over,
});
const byLine = (r: WorksheetResult) => Object.fromEntries(r.sections.flatMap((s) => s.lines).map((l) => [l.line, l.amount]));

describe("1600-VT", () => {
  const rows = [row({}), row({ documentId: "d2", number: "INV-2", paidOn: "2026-12-20", base: 100000, vat: 12000 }), row({ documentId: "d3", supplier: "Acme Cloud Inc.", tin: null, base: 200000, vat: 24000 })];

  it("adds the month's foreign services to the printed form's items", () => {
    const r = form1600VT.compute(ctx(rows));
    expect(r.errors).toEqual([]);
    expect(byLine(r)).toMatchObject({ "13": 882500, "18": 105900, "19": 0, "20": 0, "21": 0, "22": 105900, "26": 0, "27": 105900 });
    expect(r.documentIds).toEqual(["d1", "d2", "d3"]);
  });

  it("lists each payee once on the alphalist, and flags one with no TIN", () => {
    const r = form1600VT.compute(ctx(rows));
    expect(r.schedules?.[0].rows).toEqual([
      { seq: "1", tin: "", name: "Acme Cloud Inc.", atc: "WV080", base: 200000, rate: "12%", vat: 24000 },
      { seq: "2", tin: "009-888-777-00000", name: "Canva Pty Ltd", atc: "WV080", base: 682500, rate: "12%", vat: 81900 },
    ]);
    expect(r.schedules?.[1].rows).toHaveLength(3);
    expect(r.warnings).toEqual([expect.stringMatching(/Acme Cloud Inc.*no TIN/)]);
  });

  it("takes off what an earlier return or payment covered, and adds the penalties", () => {
    const r = form1600VT.compute(ctx([row({})], { inputs: { previously_remitted: "100", other_payments: "50", surcharge: "25", interest: "10", compromise: "5" } }));
    expect(byLine(r)).toMatchObject({ "21": 15000, "22": 54900, "26": 4000, "27": 58900 });
  });

  it("waits for the invoices still in the Inbox, and says when the approved figures were changed", () => {
    const r = form1600VT.compute(ctx([row({ approved: false }), row({ documentId: "d2", changed: true })]));
    expect(r.errors).toEqual([expect.stringMatching(/1 foreign digital service paid in December 2026 still in the Inbox/)]);
    expect(r.warnings).toEqual([expect.stringMatching(/not the ones worked out/)]);
    expect(byLine(r)["18"]).toBe(69900);
  });

  it("is for a non-VAT client too, and says when nothing was withheld", () => {
    const c = ctx([row({})]);
    expect(form1600VT.compute({ ...c, client: { ...c.client, vatRegistered: false } }).warnings).toEqual([expect.stringMatching(/not VAT-registered: it still withholds/)]);
    expect(form1600VT.compute(ctx([])).warnings).toEqual([expect.stringMatching(/No foreign digital service/)]);
  });

  it("is due on the 10th of the next month", () => {
    expect(seedDeadlineRules.find((r) => r.form === "1600-VT")?.due).toEqual({ kind: "day_of_month_after", monthsAfter: 1, day: 10 });
  });
});
