import { describe, expect, it } from "vitest";
import { appliesTo, canGoOn, formsFor, placeOf, RETURN_LINES, returnLinesFor, slpCategoryFromKinds, TAX_CODE_KINDS, taxOn, toTaxCode } from "./tax-codes";

describe("tax code kinds", () => {
  it("covers every kind the database allows, each with the return lines it feeds", () => {
    expect(TAX_CODE_KINDS).toHaveLength(16);
    for (const k of TAX_CODE_KINDS) {
      // Purchases with no invoice are deliberately on no BIR list or return.
      if (k !== "not_reported_purchases" && k !== "non_vat_purchases" && k !== "books_only") for (const side of appliesTo(k)) expect(returnLinesFor(k, side).length, `${k} on ${side}`).toBeGreaterThan(0);
      expect(Object.keys(RETURN_LINES[k]).sort()).toEqual([...appliesTo(k)].sort());
    }
  });

  it("keeps purchases with no invoice off every BIR list, on purchase lines only", () => {
    expect(appliesTo("not_reported_purchases")).toEqual(["purchase"]);
    expect(canGoOn("not_reported_purchases", "purchase", "line")).toBe(true);
    expect(canGoOn("not_reported_purchases", "sales", "line")).toBe(false);
    expect(returnLinesFor("not_reported_purchases", "purchase")).toEqual([]);
    expect(formsFor("not_reported_purchases", "purchase")).toEqual([]);
  });

  it("keeps non-deductible expenses off every VAT return and list, flagged for the income tax add-back", () => {
    expect(appliesTo("non_deductible")).toEqual(["purchase"]);
    expect(formsFor("non_deductible", "purchase")).toEqual(["1702Q", "1701Q"]);
    for (const f of ["2550Q", "SLP", "SAWT", "QAP"]) expect(formsFor("non_deductible", "purchase")).not.toContain(f);
  });

  it("keeps Books-only lines off every BIR return and list, on lines of either invoice", () => {
    expect(appliesTo("books_only")).toEqual(["sales", "purchase"]);
    expect(canGoOn("books_only", "sales", "line")).toBe(true);
    expect(canGoOn("books_only", "purchase", "line")).toBe(true);
    expect(canGoOn("books_only", "sales", "invoice")).toBe(false);
    expect(formsFor("books_only", "sales")).toEqual([]);
    expect(formsFor("books_only", "purchase")).toEqual([]);
  });

  it("codes a non-VAT client's lines: sales feed the 2551Q, purchases no list", () => {
    expect(appliesTo("non_vat_sales")).toEqual(["sales"]);
    expect(formsFor("non_vat_sales", "sales")).toContain("2551Q");
    expect(appliesTo("non_vat_purchases")).toEqual(["purchase"]);
    expect(formsFor("non_vat_purchases", "purchase")).toEqual([]);
  });

  it("puts VAT codes on lines of their own side and withholding codes on the invoice", () => {
    expect(canGoOn("output_vat", "sales", "line")).toBe(true);
    expect(canGoOn("output_vat", "purchase", "line")).toBe(false);
    expect(canGoOn("input_vat_services", "purchase", "line")).toBe(true);
    expect(canGoOn("input_vat_services", "sales", "line")).toBe(false);
    expect(canGoOn("withholding", "sales", "invoice")).toBe(true);
    expect(canGoOn("withholding", "purchase", "invoice")).toBe(true);
    expect(canGoOn("withholding", "sales", "line")).toBe(false);
    expect(canGoOn("govt_vat_withheld", "sales", "invoice")).toBe(true);
    expect(canGoOn("govt_vat_withheld", "purchase", "invoice")).toBe(false);
    expect(placeOf("zero_rated_purchases")).toBe("line");
  });

  it("feeds the 2550Q, SLS and SLP from VAT codes", () => {
    expect(returnLinesFor("output_vat", "sales").map((l) => `${l.form} ${l.line}`)).toEqual(["2550Q 31A", "2550Q 31B", "SLS taxable_sales", "SLS output_tax"]);
    expect(returnLinesFor("input_vat_capital", "purchase").map((l) => l.line)).toContain("capital_goods");
    expect(returnLinesFor("vat_exempt_purchases", "purchase")[0]).toMatchObject({ form: "2550Q", line: "49A" });
    expect(returnLinesFor("output_vat", "purchase")).toEqual([]);
  });

  it("feeds EWT returns from a purchase's withholding and the SAWT from a sale's", () => {
    expect(formsFor("withholding", "purchase")).toEqual(["0619-E", "1601-EQ", "QAP", "2307 issued"]);
    expect(formsFor("withholding", "sales")).toEqual(["SAWT", "2307 received", "1702Q", "1701Q"]);
    expect(formsFor("govt_vat_withheld", "sales")).toEqual(["2550Q", "SAWT"]);
  });

  it("credits a non-VAT seller's WB080 on the 2551Q item 15 and the SAWT, never the 2550Q", () => {
    expect(appliesTo("govt_pt_withheld")).toEqual(["sales"]);
    expect(placeOf("govt_pt_withheld")).toBe("invoice");
    expect(canGoOn("govt_pt_withheld", "sales", "invoice")).toBe(true);
    expect(canGoOn("govt_pt_withheld", "purchase", "invoice")).toBe(false);
    expect(canGoOn("govt_pt_withheld", "sales", "line")).toBe(false);
    expect(returnLinesFor("govt_pt_withheld", "sales").map((l) => `${l.form} ${l.line}`)).toEqual(["2551Q 15", "SAWT pt_withheld"]);
    expect(formsFor("govt_pt_withheld", "sales")).not.toContain("2550Q");
  });

  it("works out tax in centavos and reads database rows", () => {
    expect(taxOn(10_000_000, 0.12)).toBe(1_200_000);
    expect(taxOn(1_005, 0.12)).toBe(121);
    expect(toTaxCode({ id: "x", code: "WC158", name: "WC158", kind: "withholding", rate: "0.0100", atc: "WC158", payee_type: "corporate", active: true })).toMatchObject({ rate: 0.01, payeeType: "corporate" });
  });
});

describe("slpCategoryFromKinds", () => {
  it("takes the category from the Input VAT code", () => {
    expect(slpCategoryFromKinds(["input_vat_capital"])).toBe("capital_goods");
    expect(slpCategoryFromKinds(["input_vat_goods"])).toBe("other_goods");
    expect(slpCategoryFromKinds(["input_vat_services"])).toBe("services");
  });
  it("lets the VATable line decide on a split purchase", () => {
    expect(slpCategoryFromKinds(["vat_exempt_purchases", "input_vat_services", "zero_rated_purchases"])).toBe("services");
    expect(slpCategoryFromKinds(["vat_exempt_purchases", "zero_rated_purchases"])).toBe("zero_rated");
    expect(slpCategoryFromKinds(["vat_exempt_purchases"])).toBe("exempt");
  });
  it("is null without a purchase VAT code", () => {
    expect(slpCategoryFromKinds([null, "non_vat_purchases", "output_vat"])).toBeNull();
    expect(slpCategoryFromKinds([])).toBeNull();
  });
});
