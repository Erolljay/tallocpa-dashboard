import { describe, expect, it } from "vitest";
import { heldWhat, NO_LOCK, paymentLockFromRaw } from "./payment-lock";

describe("the portal payment lock", () => {
  it("reads the database's answer", () => {
    expect(paymentLockFromRaw({ filed_returns: true, statements: false, past_due: "3000.00", statement_id: "s1", reference: "TC-0001-2026-11", due_on: "2026-11-06", checking: true })).toEqual({
      filedReturns: true, statements: false, pastDue: 3000, statementId: "s1", reference: "TC-0001-2026-11", dueOn: "2026-11-06", checking: true, openUntil: null, reason: null,
    });
  });

  it("holds nothing without an answer", () => {
    expect(paymentLockFromRaw(null)).toEqual(NO_LOCK);
    expect(heldWhat(NO_LOCK)).toBeNull();
  });

  it("names what is held", () => {
    expect(heldWhat({ filedReturns: true, statements: true })).toBe("Your filed returns and finished statements");
    expect(heldWhat({ filedReturns: true, statements: false })).toBe("Your filed returns");
    expect(heldWhat({ filedReturns: false, statements: true })).toBe("Your finished statements");
  });
});
