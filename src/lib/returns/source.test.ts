import { describe, expect, it } from "vitest";
import { lookupAtc, normalizeAtc } from "./atc";
import {
  buildPriorFigures,
  flattenFigures,
  fromBooksRow,
  fromRegisterLine,
  isApproved,
  parseWithholdings,
  purchaseCategoryAmounts,
  monthInPeriod,
  monthsInPeriod,
  priorKey,
  taxableYearStart,
  toSourceDocument,
  withholdingEntries,
  type DocumentRow,
} from "./source";

const row = (over: Partial<DocumentRow> = {}): DocumentRow => ({
  id: "d1",
  doc_type: "bir_2307_issued",
  document_month: "2026-02-01",
  status: "posted",
  extractions: {
    approved_fields: {
      date: "2026-02-14", number: "0007", party_name: "ACME Services Corp", party_tin: "111-222-333-00000", party_address: "Iloilo City",
      vatable: null, vat_exempt: "", zero_rated: null, vat: null, total: "100,000.00", atc: "wc 158", withholding: "1000.00",
    },
  },
  ...over,
});

describe("approved documents", () => {
  it("counts only posted documents with approved figures", () => {
    expect(isApproved(row())).toBe(true);
    expect(isApproved(row({ status: "under_review" }))).toBe(false);
    expect(isApproved(row({ extractions: { approved_fields: null } }))).toBe(false);
    expect(isApproved(row({ extractions: null }))).toBe(false);
    expect(isApproved(row({ extractions: [{ approved_fields: { total: "1" } }] }))).toBe(true);
  });

  it("converts approved fields to a SourceDocument in centavos", () => {
    expect(toSourceDocument(row())).toEqual({
      id: "d1", docType: "bir_2307_issued", month: "2026-02-01", date: "2026-02-14", number: "0007",
      partyName: "ACME Services Corp", partyTin: "111-222-333-00000", partyAddress: "Iloilo City",
      vatable: 0, vatExempt: 0, zeroRated: 0, vat: 0, total: 10000000, atc: "WC158", withholding: 100000,
    });
  });

  it("skips documents a return does not read", () => {
    expect(toSourceDocument(row({ doc_type: "cor" }))).toBeNull();
    expect(toSourceDocument(row({ doc_type: "filed_return" }))).toBeNull();
    expect(toSourceDocument(row({ status: "received" }))).toBeNull();
  });
});

describe("periods", () => {
  it("lists months and tests membership", () => {
    expect(monthsInPeriod("2026-11-01", "2027-01-31")).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
    expect(monthInPeriod("2026-02-01", "2026-01-01", "2026-03-31")).toBe(true);
    expect(monthInPeriod("2026-04-01", "2026-01-01", "2026-03-31")).toBe(false);
  });

  it("finds the start of the taxable year for calendar and fiscal years", () => {
    expect(taxableYearStart("2026-03-31", 12)).toBe("2026-01-01");
    expect(taxableYearStart("2026-12-31", 12)).toBe("2026-01-01");
    expect(taxableYearStart("2026-08-31", 6)).toBe("2026-07-01");
    expect(taxableYearStart("2026-03-31", 6)).toBe("2025-07-01");
    expect(taxableYearStart("2026-07-01", 6)).toBe("2026-07-01");
    expect(taxableYearStart("2026-06-30", 6)).toBe("2025-07-01");
  });
});

describe("prior figures", () => {
  it("flattens line amounts and keys earlier worksheets by form and month", () => {
    const figures = flattenFigures({
      sections: [{ title: "x", lines: [{ key: "a", line: "1", label: "A", amount: 5 }, { key: "t", line: "2", label: "T", amount: null, basis: "text" }] }],
    });
    expect(figures).toEqual({ a: 5, __tax_due: 0 });
    expect(
      flattenFigures({ sections: [{ title: "y", lines: [{ key: "total_amount_payable", line: "26", label: "TOTAL", amount: 123_45, emphasis: "payable" }] }] }).__tax_due,
    ).toBe(123_45);
    // An overpayment is nothing to collect.
    expect(flattenFigures({ sections: [{ title: "z", lines: [{ key: "p", line: "1", label: "P", amount: -500, emphasis: "payable" }] }] }).__tax_due).toBe(0);
    const prior = buildPriorFigures([
      { form: "0619-E", periodStart: "2026-02-01", figures: { amount_of_remittance: 200 } },
      { form: "0619-E", periodStart: "2026-01-01", figures: { amount_of_remittance: 100 } },
    ]);
    expect(prior[priorKey("0619-E", "2026-01-01")]).toEqual({ amount_of_remittance: 100 });
    expect(prior["0619-E@2026-02"]).toEqual({ amount_of_remittance: 200 });
    expect(prior["0619-E"]).toEqual({ amount_of_remittance: 200 });
  });
});

describe("ATC master", () => {
  it("has taxify's 111 creditable EWT codes with their rates", () => {
    expect(lookupAtc("WC158")).toEqual({ atc: "WC158", desc: "Top WA supplier - goods", rate: 1, payee: "non_individual" });
    expect(lookupAtc(" wi010 ")?.rate).toBe(5);
    expect(lookupAtc("WC011")?.rate).toBe(15);
    expect(lookupAtc("WI820")?.rate).toBe(0.5);
    expect(lookupAtc("WC250")).toBeNull(); // final tax, not creditable EWT
    expect(lookupAtc("WV010")).toBeNull();
    expect(normalizeAtc("  ")).toBeNull();
  });
});

describe("register lines", () => {
  it("give the worksheets the same figures as the approved document they come from", () => {
    const fields = { date: "2026-02-14", number: "SI-0412", party_name: "Bacolod Feeds Corp.", party_tin: "123-456-789-00000", party_address: "Bacolod City", vatable: "120000.00", vat: "14400.00", total: "134400.00", atc: "wc158", withholding: "1200.00" };
    const fromDoc = toSourceDocument({ id: "d1", doc_type: "sales_invoice", document_month: "2026-02-01", status: "posted", extractions: { approved_fields: fields } });
    const fromLine = fromRegisterLine({
      document_id: "d1", kind: "sale", month: "2026-02-01", line_date: "2026-02-14", reference: "SI-0412", party_name: "Bacolod Feeds Corp.", party_tin: "123-456-789-00000", party_address: "Bacolod City",
      vatable: "120000.00", vat_exempt: "0.00", zero_rated: "0.00", vat: "14400.00", total: "134400.00", atc: "WC158", withholding: "1200.00", slp_category: null,
    });
    expect(fromLine).toEqual({ ...fromDoc, slpCategory: null });
  });

  it("map each kind of line to its document type and keep a missing total at zero", () => {
    const base = { document_id: "d", month: "2026-02-01", line_date: null, reference: null, party_name: null, party_tin: null, party_address: null, vatable: "0", vat_exempt: "0", zero_rated: "0", vat: "0", total: "0", atc: null, withholding: "0", slp_category: null };
    expect((["sale", "purchase", "cwt_received", "ewt_issued"] as const).map((kind) => fromRegisterLine({ ...base, kind }).docType)).toEqual(["sales_invoice", "purchase_receipt", "bir_2307_received", "bir_2307_issued"]);
    expect(fromRegisterLine({ ...base, kind: "purchase", vatable: "100.00", vat: "12.00", slp_category: "capital_goods" })).toMatchObject({ total: 0, vatable: 10000, slpCategory: "capital_goods" });
  });

  it("carry a purchase's split by SLP category (Part 2), and nothing on older lines", () => {
    const base = { document_id: "d", kind: "purchase" as const, month: "2026-02-01", line_date: null, reference: null, party_name: null, party_tin: null, party_address: null, vatable: "1500.00", vat_exempt: "0", zero_rated: "0", vat: "180.00", total: "1680.00", atc: null, withholding: "0", slp_category: null };
    expect(fromRegisterLine({ ...base, vatable_capital: null, vatable_goods: "500.00", vatable_services: 1000 })).toMatchObject({ vatableCapital: 0, vatableGoods: 50000, vatableServices: 100000 });
    const old = fromRegisterLine({ ...base, vatable_capital: null, vatable_goods: null, vatable_services: null });
    expect(old).not.toHaveProperty("vatableGoods");
    expect(fromRegisterLine(base)).not.toHaveProperty("vatableGoods");
    const fields = { vatable: "1500.00", vat: "180.00", total: "1680.00", vatable_goods: "500.00", vatable_services: "1000.00" };
    expect(toSourceDocument({ id: "d1", doc_type: "purchase_receipt", document_month: "2026-02-01", status: "posted", extractions: { approved_fields: fields } })).toMatchObject({ vatableCapital: 0, vatableGoods: 50000, vatableServices: 100000 });
    const books = fromBooksRow({
      invoice_id: "i", source: "purchase_receipt", month: "2026-02-01", issue_date: null, reference: null, party_id: null, party_name: null, party_tin: null, slp_category: null,
      vatable: "1500", vatable_goods: "500", vatable_services: "1000", vat_exempt: "0", zero_rated: "0", non_vat: "0", vat: "180", total: "1680", atc: null, tax_code: null, withholding: "0", uncoded: "0", cwt_supported: null, cwt_followed_up_at: null, document_id: null,
    });
    expect(books).toMatchObject({ vatableCapital: 0, vatableGoods: 50000, vatableServices: 100000 });
  });
});

describe("purchaseCategoryAmounts", () => {
  it("uses the split and prorates the VAT, the last category taking the rounding", () => {
    expect(purchaseCategoryAmounts({ slpCategory: null, vatableCapital: 89, vatableGoods: 89, vatableServices: 91 }, 269, 32)).toEqual({ capital: 89, goods: 89, services: 91, vatCapital: 11, vatGoods: 11, vatServices: 10 });
  });

  it("puts an older document wholly in its category (other goods when none)", () => {
    expect(purchaseCategoryAmounts({ slpCategory: "services" }, 1000, 120)).toEqual({ capital: 0, goods: 0, services: 1000, vatCapital: 0, vatGoods: 0, vatServices: 120 });
    expect(purchaseCategoryAmounts({ slpCategory: "capital_goods" }, 1000, 120)).toMatchObject({ capital: 1000, vatCapital: 120 });
    expect(purchaseCategoryAmounts({ slpCategory: null }, 1000, 120)).toMatchObject({ goods: 1000, vatGoods: 120 });
    expect(purchaseCategoryAmounts({ slpCategory: "exempt" }, 0, 0)).toMatchObject({ capital: 0, goods: 0, services: 0 });
  });

  it("uses a split a centavo off the VATable amount, the last category taking the centavo (as the database allows)", () => {
    expect(purchaseCategoryAmounts({ slpCategory: null, vatableGoods: 1000, vatableServices: 2000 }, 3001, 360)).toMatchObject({ goods: 1000, services: 2001 });
    expect(purchaseCategoryAmounts({ slpCategory: null, vatableGoods: 1000, vatableServices: 2000 }, 2999, 360)).toMatchObject({ goods: 1000, services: 1999 });
  });

  it("does not use a split that does not add up to the VATable amount", () => {
    expect(purchaseCategoryAmounts({ slpCategory: "services", vatableCapital: 1000, vatableServices: 300 }, 300, 36)).toMatchObject({ capital: 0, services: 300, vatServices: 36 });
  });
});

describe("several withholding ATCs on one document", () => {
  const lines = '[{"atc":"WC158","amount":"200.00"},{"atc":"WC160","amount":"1000.00"}]';

  it("reads withholding_lines from the approved fields; the single ATC and sum stay", () => {
    const fields = { date: "2026-02-14", party_name: "City of Iloilo", party_tin: "222-333-444", total: "112000.00", atc: "WC158", withholding: "1200.00", withholding_lines: lines };
    const d = toSourceDocument({ id: "d1", doc_type: "bir_2307_received", document_month: "2026-02-01", status: "posted", extractions: { approved_fields: fields } })!;
    expect(d).toMatchObject({ atc: "WC158", withholding: 120000, withholdings: [{ atc: "WC158", amount: 20000 }, { atc: "WC160", amount: 100000 }] });
    expect(withholdingEntries(d)).toEqual(d.withholdings);
  });

  it("keeps one ATC as before: no withholdings key, one entry from atc and withholding", () => {
    const d = toSourceDocument(row())!;
    expect(d).not.toHaveProperty("withholdings");
    expect(withholdingEntries(d)).toEqual([{ atc: "WC158", amount: 100000 }]);
  });

  it("reads the register's and the Books' withholdings arrays (numbers or numeric strings, base when known)", () => {
    const line = fromRegisterLine({
      document_id: "d", kind: "ewt_issued", month: "2026-02-01", line_date: null, reference: null, party_name: null, party_tin: null, party_address: null,
      vatable: "0", vat_exempt: "0", zero_rated: "0", vat: "0", total: "11500.00", atc: "WC010", withholding: "1150.00", slp_category: null,
      withholdings: [{ atc: "wc010", amount: "1000.00" }, { atc: "WC158", amount: 150, base: "15000" }],
    });
    expect(line.withholdings).toEqual([{ atc: "WC010", amount: 100000 }, { atc: "WC158", amount: 15000, base: 1500000 }]);
    const books = fromBooksRow({
      invoice_id: "i", source: "bir_2307_received", month: "2026-02-01", issue_date: null, reference: null, party_id: null, party_name: null, party_tin: null, slp_category: null,
      vatable: "0", vat_exempt: "0", zero_rated: "0", non_vat: "0", vat: "0", total: "120000", atc: "WC158", tax_code: "WC158", withholding: "1200", uncoded: "0", cwt_supported: true, cwt_followed_up_at: null, document_id: null,
      withholdings: [{ atc: "WC158", amount: 200, base: 20000 }, { atc: "WC160", amount: 1000, base: 50000 }],
    });
    expect(withholdingEntries(books)).toEqual([{ atc: "WC158", amount: 20000, base: 2000000 }, { atc: "WC160", amount: 100000, base: 5000000 }]);
    expect(fromBooksRow({ ...({} as Parameters<typeof fromBooksRow>[0]), invoice_id: "i", source: "sales_invoice", month: "2026-02-01", withholdings: null } as Parameters<typeof fromBooksRow>[0])).not.toHaveProperty("withholdings");
  });

  it("drops entries without an ATC or an amount, and a list that does not read", () => {
    expect(parseWithholdings([{ atc: "", amount: 1 }, { atc: "WC158", amount: 0 }, { atc: "WC160", amount: "x" }])).toBeUndefined();
    expect(parseWithholdings("not json")).toBeUndefined();
    expect(parseWithholdings(null)).toBeUndefined();
    expect(parseWithholdings('[{"atc":"WC158","amount":"20"},{"amount":"5"}]')).toEqual([{ atc: "WC158", amount: 2000 }]);
  });
});
