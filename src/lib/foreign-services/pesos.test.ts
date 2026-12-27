import { describe, expect, it } from "vitest";
import { FOREIGN_CASES } from "./cases";
import { pesoFigures, pesosAt, remitBy, startFrom } from "./pesos";
import { isForeignSupplier } from "./suppliers";
import { toCentavos } from "@/lib/returns/money";

describe("foreign services in pesos", () => {
  it.each(FOREIGN_CASES)("$name", ({ input, net, vat, total, slp }) => {
    const f = pesoFigures({ currency: "USD", net: toCentavos(input.net)!, vat: toCentavos(input.vat)!, vatBy: input.vatBy, claimVat: input.claimVat, pesoPaid: toCentavos(input.pesoPaid), paidOn: null })!;
    expect([f.net, f.vat, f.total, f.slp]).toEqual([toCentavos(net), toCentavos(vat), toCentavos(total), slp]);
  });
  it("gives nothing until the pesos are known", () => {
    expect(pesoFigures({ currency: "USD", net: 10000, vat: 0, vatBy: "client", claimVat: false, pesoPaid: null, paidOn: null })).toBeNull();
  });
  it("works out the pesos from a day's rate", () => {
    expect(pesosAt("58.25", 11200)).toBe(652400);
    expect(pesosAt("", 11200)).toBeNull();
    expect(pesosAt("abc", 11200)).toBeNull();
  });
  it("puts the 1600-VT on the 10th of the next month", () => {
    expect(remitBy("2026-11-05")).toBe("2026-12-10");
    expect(remitBy("2026-12-31")).toBe("2027-01-10");
  });
  it("starts from the figures printed on the invoice", () => {
    expect(startFrom({ vatable: "100.00", vat: "12.00", total: "112.00" }, toCentavos)).toEqual({ net: 10000, vat: 1200, vatBy: "supplier" });
    expect(startFrom({ total: "14.99" }, toCentavos)).toEqual({ net: 1499, vat: 0, vatBy: "client" });
  });
  it("knows the common foreign suppliers, not their local companies", () => {
    for (const n of ["Google Cloud Asia Pte. Ltd.", "Zoom Communications, Inc.", "CANVA PTY LTD", "Meta Platforms Ireland Limited"]) expect(isForeignSupplier(n)).toBe(true);
    for (const n of ["Microsoft Philippines, Inc.", "Globe Telecom, Inc.", "Zoomers Bakeshop", "", null]) expect(isForeignSupplier(n)).toBe(false);
  });
});
