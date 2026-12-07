import { describe, expect, it } from "vitest";
import { registerFigures, registerSearchText, registerTotals } from "./register-figures";

describe("registerFigures", () => {
  it("reads a VAT sale as an SLS line, with its SAWT columns", () => {
    const r = registerFigures("sales_invoice", { vatable: "1000.00", vat: "120.00", vat_exempt: "200.00", total: "1320.00", withholding: "12.00", atc: "wc 158" }, "sales");
    expect(r).toMatchObject({ gross: 120000, exempt: 20000, zero: 0, taxable: 100000, vat: 12000, grossTaxable: 112000, base: 120000, withheld: 1200, atc: "WC158", rate: 1 });
  });

  it("puts a purchase's VATable amount in its SLP category, or its split", () => {
    expect(registerFigures("purchase_receipt", { vatable: "1000.00", vat: "120.00", total: "1120.00", slp_category: "services" }, "purchases")).toMatchObject({ services: 100000, capital: 0, goods: 0, taxable: 100000 });
    expect(registerFigures("purchase_receipt", { vatable: "1000.00", vat: "120.00", total: "1120.00", vatable_capital: "600.00", vatable_goods: "400.00" }, "purchases")).toMatchObject({ capital: 60000, goods: 40000, services: 0 });
    // No category: other goods, as the SLP does.
    expect(registerFigures("purchase_receipt", { vatable: "500.00", vat: "60.00" }, "purchases")).toMatchObject({ goods: 50000 });
  });

  it("takes a non-VAT document's one amount as gross, nothing taxable", () => {
    expect(registerFigures("purchase_receipt", { total: "750.00" }, "purchases")).toMatchObject({ gross: 75000, taxable: 0, vat: 0, grossTaxable: 0 });
  });

  it("reads a 2307 as a SAWT / QAP line only, grossing up the base when only the tax was read", () => {
    expect(registerFigures("bir_2307_issued", { total: "10000.00", withholding: "200.00", atc: "WC158" }, "purchases")).toMatchObject({ gross: 0, base: 1000000, withheld: 20000, rate: 1 });
    expect(registerFigures("bir_2307_received", { withholding: "200.00", atc: "WC158" }, "sales")).toMatchObject({ base: 2000000 });
  });

  it("works the rate out from the base when the ATC is unknown", () => {
    expect(registerFigures("sales_invoice", { vatable: "1000.00", vat: "120.00", withholding: "20.00", atc: "XX999" }, "sales")).toMatchObject({ rate: 2, nature: null });
  });

  it("totals every amount column", () => {
    const a = registerFigures("sales_invoice", { vatable: "100.00", vat: "12.00" }, "sales");
    const b = registerFigures("sales_invoice", { vatable: "200.00", vat: "24.00" }, "sales");
    expect(registerTotals([a, b])).toMatchObject({ taxable: 30000, vat: 3600, grossTaxable: 33600 });
  });

  it("searches by number, name and TIN with or without dashes", () => {
    const t = registerSearchText({ number: "SI-0042", party_name: "Acme Trading", party_tin: "123-456-789-000" });
    expect(t).toContain("si-0042");
    expect(t).toContain("acme");
    expect(t).toContain("123456789000");
  });
});
