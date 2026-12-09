import { describe, expect, it } from "vitest";
import { birPaymentOf, isBirPayment, usualBirPayment } from "./bir-payment";

describe("BIR payment of a return", () => {
  it("follows the client's payment mode until the return has its own", () => {
    expect(usualBirPayment("firm_remits")).toBe("client_pays_us");
    expect(usualBirPayment("client_pays_direct")).toBe("client_pays_bir");
    expect(birPaymentOf(null, "firm_remits")).toBe("client_pays_us");
    expect(birPaymentOf("firm_advances", "firm_remits")).toBe("firm_advances");
    expect(birPaymentOf("client_pays_us", "client_pays_direct")).toBe("client_pays_us");
    expect(birPaymentOf("nonsense", "client_pays_direct")).toBe("client_pays_bir");
  });

  it("knows the three choices only", () => {
    expect(isBirPayment("firm_advances")).toBe(true);
    expect(isBirPayment("firm_remits")).toBe(false);
    expect(isBirPayment(null)).toBe(false);
  });
});
