import { describe, expect, it } from "vitest";
import { matchMachine, parseZReading } from "./fields";

describe("Z-reading", () => {
  it("reads the model's reply into figures staff can confirm", () => {
    const z = parseZReading({
      report_kind: "daily",
      date: "January 5, 2027",
      min: " 1234567890123 ",
      z_counter: "0456",
      amounts: { gross_sales: "₱12,500.00", returns: "300", discounts: "200.50", sc_pwd_discount: "1,000", voids: "560.00", net_sales: "12,000.00", vat: "1285.71", bogus: "9" },
      confidence: { net_sales: 0.97, min: 1.4 },
    });
    expect(z).toEqual({
      report_kind: "daily",
      date: "2027-01-05",
      min: "1234567890123",
      z_counter: "0456",
      amounts: { gross_sales: "12500.00", returns: "300.00", discounts: "200.50", sc_pwd_discount: "1000.00", voids: "560.00", net_sales: "12000.00", vatable_sales: null, vat: "1285.71", vat_exempt: null, zero_rated: null },
      confidence: { net_sales: 0.97 },
    });
    expect(parseZReading({ report_kind: "monthly", amounts: { net_sales: "n/a" } })).toMatchObject({ report_kind: "monthly", date: null, min: null, amounts: { net_sales: null } });
  });

  it("finds the client's machine by MIN, ignoring spaces and dashes", () => {
    const machines = [{ id: "a", min: "MIN-0001" }, { id: "b", min: "1234567890123" }];
    expect(matchMachine("min-0001", machines)?.id).toBe("a");
    expect(matchMachine("MIN 0001", machines)?.id).toBe("a");
    expect(matchMachine("12345-67890-123", machines)?.id).toBe("b");
    expect(matchMachine("9999", machines)).toBeNull();
    expect(matchMachine(null, machines)).toBeNull();
  });
});
