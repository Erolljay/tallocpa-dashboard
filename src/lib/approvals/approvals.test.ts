import { describe, expect, it } from "vitest";
import { byPod, parseRules, paymentHold, readTicks, splitBills, splitReturns, sumOf, tick, type BillRow, type ReturnRow } from "./approvals";

const ret = (o: Partial<ReturnRow>) => ({ pod_user: "a", pod_name: "Ana", can_approve: true, reasons: [], tax_due: 0, ...o }) as ReturnRow;
const ID = "00000000-0000-4000-8000-000000000001";

describe("approvals by pod", () => {
  it("groups by reviewer: named pods first, the Owner's own, then clients with no reviewer", () => {
    const rows = [ret({ pod_user: null, pod_name: null }), ret({ pod_user: "me", pod_name: "Owner" }), ret({ pod_user: "b", pod_name: "Ben" }), ret({}), ret({})];
    expect(byPod(rows, "me").map((p) => [p.name, p.rows.length])).toEqual([["Ana's pod", 2], ["Ben's pod", 1], ["Clients you review", 1], ["No reviewer yet", 1]]);
  });

  it("puts an exception that is not paid with the waiting ones: opening it would not help yet", () => {
    const s = splitReturns([ret({}), ret({ reasons: ["tax_over"] }), ret({ can_approve: false, reasons: ["key_client"] })]);
    expect([s.together.length, s.open.length, s.waiting.length]).toEqual([1, 1, 1]);
  });

  it("keeps a bill sent back out of the rest", () => {
    const bill = (o: Partial<BillRow>) => ({ returned_at: null, reasons: [], ...o }) as BillRow;
    const s = splitBills([bill({}), bill({ reasons: ["first_bill"] }), bill({ returned_at: "2027-01-01", reasons: ["first_bill"] })]);
    expect([s.together.length, s.open.length, s.returned.length]).toEqual([1, 1, 1]);
  });

  it("names what stands between a return and its approval", () => {
    expect(paymentHold({ bill_held: "x", tax_billed: true, payment_status: "unpaid" })).toMatch(/waits for your check/);
    expect(paymentHold({ bill_held: null, tax_billed: false, payment_status: "unpaid" })).toMatch(/not billed/);
    expect(paymentHold({ bill_held: null, tax_billed: true, payment_status: "partial" })).toMatch(/part/);
  });

  it("starts with nothing chosen", () => {
    expect(parseRules(null).returns).toEqual({ saved: false, over: null, key_clients: false, firm_advances: false, sent_back: false, past_due: false });
    expect(parseRules({ bills_saved_at: "2027-01-01", bill_over: "0.00" } as never).bills).toMatchObject({ saved: true, over: 0 });
  });

  it("carries the amount seen with each tick, and drops anything malformed", () => {
    expect(readTicks([tick(ID, 12.5), tick(ID, null), "x|1", ID])).toEqual([{ id: ID, amount: 12.5 }, { id: ID, amount: null }]);
    expect(sumOf([{ total: 0.1 }, { total: 0.2 }])).toBe(0.3);
  });
});
