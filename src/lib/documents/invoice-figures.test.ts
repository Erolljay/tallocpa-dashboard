import { describe, expect, it } from "vitest";
import {
  allocationTies,
  BOOKS_ONLY_LABEL,
  blankInputs,
  buildBooksCodes,
  computeFigures,
  defaultRows,
  documentPortions,
  FIG,
  figureInputsFromForm,
  figureMode,
  figureWarnings,
  fromStoredFields,
  invoiceTotalFromStored,
  parseAllocations,
  portionCodes,
  portionOfCode,
  splitInclusive,
  taxLineOptions,
  toAllocations,
  toStoredFields,
  vatFromInclusive,
  booksWithholdings,
  parseWithholdingEntries,
  storedWithholdings,
  withholdingIssues,
  withholdingLinesField,
  withholdingTotal,
  type FigureInputs,
} from "./invoice-figures";
import { prorateVat } from "@/lib/returns/money";

const sale = (o: Partial<FigureInputs> = {}): FigureInputs => ({ ...blankInputs("sales", true), ...o });
const purchase = (o: Partial<FigureInputs> = {}): FigureInputs => ({ ...blankInputs("purchase", true), ...o });
const ID: Record<string, string> = {
  OVAT12: "id-ovat",
  VES: "id-ves",
  ZRS: "id-zrs",
  NVS: "id-nvs",
  "IVAT12-CG": "id-cg",
  "IVAT12-OG": "id-og",
  "IVAT12-S": "id-s",
  VEP: "id-vep",
  ZRP: "id-zrp",
  NVP: "id-nvp",
  NR: "id-nr",
  ND: "id-nd",
  BO: "id-bo",
};
const lookup = (c: string) => ID[c] ?? null;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("vatFromInclusive", () => {
  it("takes 12/112 of a VAT-inclusive amount, to the centavo", () => {
    expect(vatFromInclusive(112000)).toBe(12000);
    expect(vatFromInclusive(100)).toBe(11); // 10.714… → 11
    expect(vatFromInclusive(5)).toBe(1); // 0.5357 → 1
    expect(vatFromInclusive(4)).toBe(0); // 0.4286 → 0
    expect(vatFromInclusive(0)).toBe(0);
  });

  it("rounds half away from zero, also below zero", () => {
    // 14 × 12 / 112 = 1.5 exactly.
    expect(vatFromInclusive(14)).toBe(2);
    expect(vatFromInclusive(-14)).toBe(-2);
    expect(vatFromInclusive(-112000)).toBe(-12000);
  });
});

describe("figureMode", () => {
  it("is VAT, non-VAT or no TIN", () => {
    expect(figureMode({ noTin: false, vatRegistered: true })).toBe("vat");
    expect(figureMode({ noTin: false, vatRegistered: false })).toBe("non_vat");
    expect(figureMode({ noTin: true, vatRegistered: true })).toBe("no_tin");
  });
});

describe("computeFigures", () => {
  it("works out VAT, net of VAT and the net receipt of a VAT sale", () => {
    const t = computeFigures(sale({ vatable: { sales: 112000 }, exempt: 5000, zero: 3000, discount: 1000, withholding: 2000, vatWithheld: 500, otherDeduction: 250 }));
    expect(t).toMatchObject({ mode: "vat", vatableIncl: 112000, computedVat: 12000, vat: 12000, vatableNet: 100000, netOfVat: 108000, total: 120000, deductions: 3750, net: 116250 });
  });

  it("uses a typed VAT over the computed 12%", () => {
    const t = computeFigures(sale({ vatable: { sales: 112000 }, vatOverride: 11999 }));
    expect(t.vat).toBe(11999);
    expect(t.vatableNet).toBe(100001);
    expect(t.computedVat).toBe(12000);
  });

  it("adds the purchase categories and ignores sales-only deductions on a purchase", () => {
    const t = computeFigures(purchase({ vatable: { services: 56000 }, discount: 999, vatWithheld: 999, withholding: 1000, otherDeduction: 100 }));
    expect(t).toMatchObject({ vatableIncl: 56000, vat: 6000, total: 56000, deductions: 1100, net: 54900, categories: ["services"] });
  });

  it("takes one gross amount for a non-VAT client, with no VAT", () => {
    const t = computeFigures(sale({ vatRegistered: false, gross: 50000, vatable: { sales: 999 }, exempt: 1, withholding: 500 }));
    expect(t).toMatchObject({ mode: "non_vat", vat: 0, vatableIncl: 0, exempt: 0, total: 50000, netOfVat: 50000, net: 49500 });
  });

  it("reports nothing on a sale without an invoice: the amount goes to the Books only", () => {
    const t = computeFigures(sale({ noTin: true, gross: 30000, vatable: { sales: 112000 } }));
    expect(t).toMatchObject({ mode: "no_tin", total: 0, booksOnly: 30000, vat: 0, net: 30000 });
  });

  it("keeps a purchase without an invoice as its amount, without VAT", () => {
    const t = computeFigures(purchase({ noTin: true, gross: 30000, vatable: { other_goods: 112000 } }));
    expect(t).toMatchObject({ mode: "no_tin", total: 30000, booksOnly: 0, vat: 0, net: 30000 });
  });
});

describe("mixed purchase categories (Part 2)", () => {
  it("splits the VAT over the categories, net amounts adding up to the VATable", () => {
    const t = computeFigures(purchase({ vatable: { other_goods: 56000, services: 112000 } }));
    expect(t).toMatchObject({ vatableIncl: 168000, vat: 18000, vatableNet: 150000, categories: ["other_goods", "services"] });
    expect(t.byCategory).toEqual([
      { category: "other_goods", incl: 56000, vat: 6000, net: 50000 },
      { category: "services", incl: 112000, vat: 12000, net: 100000 },
    ]);
  });

  it("lets the last category take the rounding, so the shares add up to the VAT", () => {
    // ₱1.00 + ₱1.00 + ₱1.01 inclusive: VAT 32 centavos, 11 / 11 / 10 by the net amounts.
    const t = computeFigures(purchase({ vatable: { capital_goods: 100, other_goods: 100, services: 101 } }));
    expect(t.vat).toBe(32);
    expect(t.byCategory.map((k) => k.vat)).toEqual([11, 11, 10]);
    expect(t.byCategory.reduce((a, k) => a + k.vat, 0)).toBe(32);
    expect(t.byCategory.reduce((a, k) => a + k.net, 0)).toBe(t.vatableNet);
    // A typed VAT is shared the same way.
    const o = computeFigures(purchase({ vatable: { other_goods: 56000, services: 112000 }, vatOverride: 17999 }));
    expect(o.byCategory.map((k) => k.vat)).toEqual([6000, 11999]);
  });

  it("stores each category's net amount, the sum as VATable, and no single SLP category", () => {
    const f = toStoredFields(purchase({ vatable: { other_goods: 56000, services: 112000 }, exempt: 1000 }));
    expect(f).toEqual({ vatable: "1500.00", vat: "180.00", vat_exempt: "10.00", zero_rated: null, total: "1690.00", slp_category: null, vatable_capital: null, vatable_goods: "500.00", vatable_services: "1000.00" });
    expect(Number(f.vatable_goods) + Number(f.vatable_services)).toBe(Number(f.vatable));
  });

  it("gives each category its own tax line, code and account row", () => {
    const i = purchase({ vatable: { capital_goods: 224000, services: 11200 }, zero: 300 });
    expect(documentPortions(i)).toEqual([
      { portion: "vatable_capital", label: "Purchases – capital goods", amount: 200000 },
      { portion: "vatable_services", label: "Purchases – services", amount: 10000 },
      { portion: "zero_rated", label: "Zero-rated purchases", amount: 300 },
    ]);
    expect(taxLineOptions(i).map((o) => o.portion)).toEqual(["vatable_capital", "vatable_services", "zero_rated", "books_only"]);
    const { codes, missing } = buildBooksCodes(i, lookup, { withholdingCodeId: null, vatWithholdingCodeId: null, rows: defaultRows(i, A) });
    expect(missing).toEqual([]);
    expect(codes).toEqual({
      lines: [
        { portion: "vatable_capital", tax_code_id: "id-cg" },
        { portion: "vatable_services", tax_code_id: "id-s" },
        { portion: "zero_rated", tax_code_id: "id-zrp" },
      ],
      withholding_code_id: null,
      allocations: [
        { account_id: A, portion: "vatable_capital", amount: "2000.00" },
        { account_id: A, portion: "vatable_services", amount: "100.00" },
        { account_id: A, portion: "zero_rated", amount: "3.00" },
      ],
    });
    expect(allocationTies(i, defaultRows(i, A)).every((r) => r.ties)).toBe(true);
    expect(parseAllocations([{ account_id: A, portion: "vatable_services", amount: "100" }])).toEqual({ allocations: [{ account_id: A, portion: "vatable_services", amount: "100.00" }] });
  });

  it("prefills each category VAT inclusive (net + its share of the VAT) and round-trips", () => {
    const stored = { vatable: "1500.00", vat: "180.00", vat_exempt: null, zero_rated: null, total: "1680.00", slp_category: null, vatable_capital: null, vatable_goods: "500.00", vatable_services: "1000.00" };
    const i = fromStoredFields(stored, "purchase", true);
    expect(i.vatable).toEqual({ other_goods: 56000, services: 112000 });
    expect(i.vatOverride).toBeNull();
    expect(toStoredFields(i)).toEqual(stored);
  });

  it("keeps the stored figures through any number of edits; a category comes back at most two centavos off", () => {
    let seed = 7;
    const rnd = (m: number) => (seed = (seed * 48271) % 2147483647) % m;
    let moved = 0;
    for (let k = 0; k < 2000; k++) {
      const base = purchase({ vatable: { capital_goods: rnd(3) ? rnd(5000000) + 1 : null, other_goods: rnd(4000) + 1, services: rnd(2) ? rnd(999999) + 1 : null } });
      const i = { ...base, vatOverride: rnd(3) === 0 ? computeFigures(base).vat + rnd(201) - 100 : null };
      const f = toStoredFields(i);
      const back = fromStoredFields({ ...f }, "purchase", true);
      expect(toStoredFields(back)).toEqual(f);
      const typed = computeFigures(i).byCategory.map((x) => x.incl);
      const shown = computeFigures(back).byCategory.map((x) => x.incl);
      expect(shown.reduce((a, x) => a + x, 0)).toBe(typed.reduce((a, x) => a + x, 0));
      shown.forEach((x, j) => expect(Math.abs(x - typed[j])).toBeLessThanOrEqual(2));
      if (shown.some((x, j) => x !== typed[j])) moved++;
    }
    // net + its share skips about one value in nine: most receipts come back exactly as typed.
    expect(moved).toBeLessThan(400);
  });

  it("brings back a split it cannot reproduce with the same total", () => {
    const i = purchase({ vatable: { capital_goods: 3240559, other_goods: 1615, services: 783071 } });
    const back = fromStoredFields({ ...toStoredFields(i) }, "purchase", true);
    expect(back.vatable).toEqual({ capital_goods: 3240558, other_goods: 1615, services: 783072 });
    expect(toStoredFields(back)).toEqual(toStoredFields(i));
  });

  it("splitInclusive takes off shares that prorateVat gives back from the net amounts", () => {
    const { vat, net } = splitInclusive(32, [100, 100, 101]);
    expect(vat).toEqual(prorateVat(32, net));
    expect(net).toEqual([89, 89, 91]);
  });

  it("keeps one category as before, with its split field and SLP category", () => {
    expect(toStoredFields(purchase({ vatable: { capital_goods: 224000 } }))).toMatchObject({ vatable: "2000.00", vat: "240.00", slp_category: "capital_goods", vatable_capital: "2000.00", vatable_goods: null, vatable_services: null });
  });

  it("prefills an older document (no split fields) from vatable and its SLP category", () => {
    const i = fromStoredFields({ vatable: "1000.00", vat: "120.00", slp_category: "services" }, "purchase", true);
    expect(i.vatable).toEqual({ services: 112000 });
  });

  it("does not split without the VAT lines", () => {
    expect(toStoredFields(purchase({ noTin: true, gross: 100, vatable: { capital_goods: 100, services: 200 } }))).toMatchObject({ slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
    expect(toStoredFields(purchase({ vatRegistered: false, gross: 300, vatable: { capital_goods: 100, services: 200 } }))).toMatchObject({ vatable: null, vatable_capital: null, vatable_services: null });
  });
});

describe("toStoredFields", () => {
  it("stores VATable net of VAT, so the parts add to total − VAT", () => {
    const f = toStoredFields(sale({ vatable: { sales: 112000 }, exempt: 5000, zero: 3000 }));
    expect(f).toEqual({ vatable: "1000.00", vat: "120.00", vat_exempt: "50.00", zero_rated: "30.00", total: "1200.00", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
    expect(Number(f.vatable) + Number(f.vat_exempt) + Number(f.zero_rated)).toBe(Number(f.total) - Number(f.vat));
  });

  it("stores the total after the SC/PWD discount, as the database reads it", () => {
    const f = toStoredFields(sale({ vatable: { sales: 112000 }, exempt: 50000, zero: 3000, discount: 10000 }));
    expect(f).toEqual({ vatable: "1000.00", vat: "120.00", vat_exempt: "500.00", zero_rated: "30.00", total: "1550.00", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
    // private.document_tax_suggestion: vatable + exempt + zero = total − vat + discount.
    expect(Number(f.vatable) + Number(f.vat_exempt) + Number(f.zero_rated)).toBe(Number(f.total) - Number(f.vat) + 100);
    // The form still shows the invoice's total before the discount, and the net receipt after it.
    expect(computeFigures(sale({ vatable: { sales: 112000 }, exempt: 50000, zero: 3000, discount: 10000 }))).toMatchObject({ total: 165000, net: 155000 });
    expect(toStoredFields(sale({ vatRegistered: false, gross: 50000, discount: 2000 })).total).toBe("480.00");
    // A purchase has no discount.
    expect(toStoredFields(purchase({ vatable: { services: 1120 }, discount: 500 })).total).toBe("11.20");
  });

  it("sets the SLP category from the purchase line filled", () => {
    expect(toStoredFields(purchase({ vatable: { capital_goods: 224000 } }))).toMatchObject({ vatable: "2000.00", vat: "240.00", total: "2240.00", slp_category: "capital_goods" });
    expect(toStoredFields(purchase({ vatable: { services: 1120 } })).slp_category).toBe("services");
    expect(toStoredFields(purchase({ zero: 1000 })).slp_category).toBe("zero_rated");
    expect(toStoredFields(purchase({ exempt: 1000 })).slp_category).toBe("exempt");
    expect(toStoredFields(purchase({})).slp_category).toBeNull();
  });

  it("leaves blank lines null", () => {
    expect(toStoredFields(sale({ exempt: 5000 }))).toEqual({ vatable: null, vat: null, vat_exempt: "50.00", zero_rated: null, total: "50.00", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
  });

  it("keeps a typed VAT even with no VATable line (so the warning shows)", () => {
    expect(toStoredFields(sale({ exempt: 5000, vatOverride: 600 }))).toMatchObject({ vatable: null, vat: "6.00" });
  });

  it("stores only the total for a non-VAT client and a purchase without an invoice", () => {
    expect(toStoredFields(sale({ vatRegistered: false, gross: 50000 }))).toEqual({ vatable: null, vat: null, vat_exempt: null, zero_rated: null, total: "500.00", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
    expect(toStoredFields(purchase({ noTin: true, gross: 30050 }))).toEqual({ vatable: null, vat: null, vat_exempt: null, zero_rated: null, total: "300.50", slp_category: null, vatable_capital: null, vatable_goods: null, vatable_services: null });
  });

  it("stores no total for a sale without an invoice", () => {
    expect(toStoredFields(sale({ noTin: true, gross: 30000 })).total).toBeNull();
  });
});

describe("fromStoredFields", () => {
  it("prefills VATable as vatable + vat, in the purchase's SLP category", () => {
    const i = fromStoredFields({ vatable: "2000.00", vat: "240.00", total: "2240.00", slp_category: "capital_goods" }, "purchase", true);
    expect(i.vatable).toEqual({ capital_goods: 224000 });
    expect(i.vatOverride).toBeNull();
  });

  it("defaults a purchase to other goods, and a sale to its one line", () => {
    expect(fromStoredFields({ vatable: "1000", vat: "120" }, "purchase", true).vatable).toEqual({ other_goods: 112000 });
    expect(fromStoredFields({ vatable: "1000", vat: "120" }, "sales", true).vatable).toEqual({ sales: 112000 });
  });

  it("keeps a VAT that is not 12% as a typed VAT", () => {
    const i = fromStoredFields({ vatable: "1000.00", vat: "119.00" }, "sales", true);
    expect(i.vatable.sales).toBe(111900);
    expect(i.vatOverride).toBe(11900);
  });

  it("treats a total with VAT and no breakdown as VATable", () => {
    expect(fromStoredFields({ total: "1120.00", vat: "120.00" }, "sales", true).vatable).toEqual({ sales: 112000 });
    expect(fromStoredFields({ total: "1120.00" }, "sales", true).vatable).toEqual({});
  });

  it("round-trips through toStoredFields", () => {
    const stored = { vatable: "1000.00", vat: "120.00", vat_exempt: "50.00", zero_rated: null, total: "1170.00", slp_category: "services" };
    // An older document gains its split field on approval.
    expect(toStoredFields(fromStoredFields(stored, "purchase", true))).toEqual({ ...stored, vatable_capital: null, vatable_goods: null, vatable_services: "1000.00" });
  });

  it("prefills one gross amount for a non-VAT client and for no invoice", () => {
    expect(fromStoredFields({ total: "500.00" }, "sales", false).gross).toBe(50000);
    expect(fromStoredFields({ vatable: "100", vat: "12" }, "sales", false).gross).toBe(11200);
    const i = fromStoredFields({ total: "300.00", no_tin: "1" }, "purchase", true);
    expect(i.noTin).toBe(true);
    expect(i.gross).toBe(30000);
  });

  it("takes a stored total back to before the discount", () => {
    const stored = { vatable: "1000.00", vat: "120.00", vat_exempt: "500.00", total: "1520.00", discount: "100.00" };
    const i = fromStoredFields(stored, "sales", true);
    expect(i.vatable).toEqual({ sales: 112000 });
    expect(computeFigures(i).total).toBe(162000);
    expect(toStoredFields(i)).toMatchObject({ vatable: "1000.00", vat: "120.00", vat_exempt: "500.00", total: "1520.00" });
    expect(fromStoredFields({ total: "480.00", discount: "20.00" }, "sales", false).gross).toBe(50000);
    expect(fromStoredFields({ total: "1000.00", vat: "107.14", discount: "120.00" }, "sales", true).vatable).toEqual({ sales: 112000 });
  });

  it("compares the invoice total read with the lines before the discount", () => {
    expect(invoiceTotalFromStored({ total: "1520.00", discount: "100.00" }, "sales")).toBe(162000);
    expect(invoiceTotalFromStored({ total: "1520.00", discount: "100.00" }, "purchase")).toBe(152000);
    expect(invoiceTotalFromStored({}, "sales")).toBeNull();
    const i = fromStoredFields({ vatable: "1000.00", vat: "120.00", total: "1020.00", discount: "100.00" }, "sales", true);
    expect(figureWarnings(i, { readTotal: invoiceTotalFromStored({ total: "1020.00", discount: "100.00" }, "sales") })).toEqual([]);
  });

  it("reads the deductions", () => {
    const i = fromStoredFields({ discount: "10", withholding: "20", vat_withheld: "5", other_deduction: "2.50" }, "sales", true);
    expect(i).toMatchObject({ discount: 1000, withholding: 2000, vatWithheld: 500, otherDeduction: 250 });
  });
});

describe("documentPortions and taxLineOptions", () => {
  it("lists the non-zero lines net of VAT, with invoice labels", () => {
    expect(documentPortions(sale({ vatable: { sales: 112000 }, zero: 3000 }))).toEqual([
      { portion: "vatable", label: "VATable sales", amount: 100000 },
      { portion: "zero_rated", label: "Zero-rated sales", amount: 3000 },
    ]);
    expect(documentPortions(purchase({ vatable: { other_goods: 11200 }, exempt: 500 }))).toEqual([
      { portion: "vatable_goods", label: "Purchases – other goods", amount: 10000 },
      { portion: "vat_exempt", label: "VAT-exempt purchases", amount: 500 },
    ]);
  });

  it("is one gross line for a non-VAT client, the treatment for no invoice, none for a receipt that is not a sale", () => {
    expect(documentPortions(purchase({ vatRegistered: false, gross: 100 }))).toEqual([{ portion: "total", label: "Gross purchases", amount: 100 }]);
    expect(documentPortions(purchase({ noTin: true, gross: 100, noTinTreatment: "ND" }))).toEqual([{ portion: "total", label: "Non-deductible expense", amount: 100 }]);
    expect(documentPortions(sale({ noTin: true, gross: 100 }))).toEqual([]);
  });

  it("always offers Books only", () => {
    expect(taxLineOptions(sale({ exempt: 100 }))).toEqual([
      { portion: "vat_exempt", label: "VAT-exempt sales" },
      { portion: "books_only", label: BOOKS_ONLY_LABEL },
    ]);
  });
});

describe("portionCodes", () => {
  it("fixes the sales codes by line", () => {
    expect(portionCodes(sale({ vatable: { sales: 100 }, exempt: 1, zero: 1 }))).toEqual([
      { portion: "vatable", code: "OVAT12" },
      { portion: "vat_exempt", code: "VES" },
      { portion: "zero_rated", code: "ZRS" },
    ]);
    expect(portionCodes(sale({ vatRegistered: false, gross: 100 }))).toEqual([{ portion: "total", code: "NVS" }]);
    // A receipt that is not a sale: no tax line, only Books-only rows.
    expect(portionCodes(sale({ noTin: true, gross: 100 }))).toEqual([]);
  });

  it("fixes the purchase codes by category", () => {
    expect(portionCodes(purchase({ vatable: { capital_goods: 100 } }))).toEqual([{ portion: "vatable_capital", code: "IVAT12-CG" }]);
    expect(portionCodes(purchase({ vatable: { other_goods: 100 }, exempt: 1, zero: 1 }))).toEqual([
      { portion: "vatable_goods", code: "IVAT12-OG" },
      { portion: "vat_exempt", code: "VEP" },
      { portion: "zero_rated", code: "ZRP" },
    ]);
    expect(portionCodes(purchase({ vatable: { services: 100 } }))[0].code).toBe("IVAT12-S");
    // Goods and services on one receipt: one line each.
    expect(portionCodes(purchase({ vatable: { other_goods: 100, services: 100 } }))).toEqual([
      { portion: "vatable_goods", code: "IVAT12-OG" },
      { portion: "vatable_services", code: "IVAT12-S" },
    ]);
    expect(portionCodes(purchase({ vatRegistered: false, gross: 100 }))).toEqual([{ portion: "total", code: "NVP" }]);
    expect(portionCodes(purchase({ noTin: true, gross: 100 }))).toEqual([{ portion: "total", code: "NR" }]);
    expect(portionCodes(purchase({ noTin: true, gross: 100, noTinTreatment: "ND" }))).toEqual([{ portion: "total", code: "ND" }]);
  });

  it("is empty with no figures", () => {
    expect(portionCodes(sale())).toEqual([]);
  });
});

describe("defaultRows and allocationTies", () => {
  it("starts with the usual account on each line at its full net amount, all tied", () => {
    const i = sale({ vatable: { sales: 112000 }, exempt: 5000 });
    const rows = defaultRows(i, A);
    expect(rows).toEqual([
      { accountId: A, portion: "vatable", amount: 100000 },
      { accountId: A, portion: "vat_exempt", amount: 5000 },
    ]);
    expect(allocationTies(i, rows).every((r) => r.ties)).toBe(true);
    expect(figureWarnings(i, { rows })).toEqual([]);
  });

  it("puts all of a receipt that is not a sale on Books only", () => {
    const i = sale({ noTin: true, gross: 30000 });
    expect(defaultRows(i, A)).toEqual([{ accountId: A, portion: "books_only", amount: 30000 }]);
    expect(allocationTies(i, defaultRows(i, A))).toEqual([{ portion: "books_only", label: BOOKS_ONLY_LABEL, expected: 30000, allocated: 30000, ties: true }]);
  });

  it("gives one empty row when there are no figures yet", () => {
    expect(defaultRows(sale(), A)).toEqual([{ accountId: A, portion: "vatable", amount: null }]);
    expect(defaultRows(purchase(), A)).toEqual([{ accountId: A, portion: "vatable_goods", amount: null }]);
  });

  it("flags a line its rows do not add up to, and rows on a line the document does not have", () => {
    const i = purchase({ vatable: { other_goods: 112000 } });
    const ties = allocationTies(i, [
      { accountId: A, portion: "vatable_goods", amount: 60000 },
      { accountId: B, portion: "vatable_goods", amount: 30000 },
      { accountId: B, portion: "vat_exempt", amount: 500 },
      { accountId: B, portion: "vatable_services", amount: 100 },
      { accountId: B, portion: "books_only", amount: 700 },
    ]);
    expect(ties).toEqual([
      { portion: "vatable_goods", label: "Purchases – other goods", expected: 100000, allocated: 90000, ties: false },
      { portion: "vatable_services", label: "Not on this document (services)", expected: 0, allocated: 100, ties: false },
      { portion: "vat_exempt", label: "Not on this document (VAT-exempt)", expected: 0, allocated: 500, ties: false },
      { portion: "books_only", label: BOOKS_ONLY_LABEL, expected: null, allocated: 700, ties: true },
    ]);
  });
});

describe("figureWarnings", () => {
  it("warns when the lines do not add to the invoice total read (more than a centavo)", () => {
    const i = sale({ vatable: { sales: 112000 } });
    expect(figureWarnings(i, { readTotal: 112001 })).toEqual([]);
    expect(figureWarnings(i, { readTotal: 112002 })).toEqual(["The lines add up to ₱1,120.00, but the invoice total reads ₱1,120.02."]);
  });

  it("warns when a typed VAT is more than a peso off 12%", () => {
    expect(figureWarnings(sale({ vatable: { sales: 112000 }, vatOverride: 11900 }))).toEqual([]);
    expect(figureWarnings(sale({ vatable: { sales: 112000 }, vatOverride: 11899 }))[0]).toMatch(/is not 12% of the VATable lines/);
  });

  it("warns when the deductions are more than the total", () => {
    expect(figureWarnings(purchase({ vatable: { services: 100 }, withholding: 200 }))[0]).toMatch(/net payment/);
  });

  it("warns about rows that do not tie, and rows without an account", () => {
    const i = sale({ vatable: { sales: 112000 } });
    const w = figureWarnings(i, { rows: [{ accountId: null, portion: "vatable", amount: 40000 }] });
    expect(w).toEqual([
      "Choose an account title on every row with an amount.",
      "VATable sales: the account titles add up to ₱400.00, not ₱1,000.00. The rest stays on the first account title.",
    ]);
  });

  it("asks for the amount of a receipt that is not a sale, and does not compare it with a total", () => {
    expect(figureWarnings(sale({ noTin: true }), { readTotal: 5000 })).toEqual(["Enter the amount received: it goes to the account titles, not to the BIR."]);
  });
});

describe("buildBooksCodes", () => {
  it("builds the lines from the fixed codes, with the chosen withholding codes and the rows", () => {
    const i = sale({ vatable: { sales: 112000 }, exempt: 5000 });
    const { codes, missing } = buildBooksCodes(i, lookup, { withholdingCodeId: "wc158", vatWithholdingCodeId: "wv010", rows: defaultRows(i, A) });
    expect(missing).toEqual([]);
    expect(codes).toEqual({
      lines: [
        { portion: "vatable", tax_code_id: "id-ovat" },
        { portion: "vat_exempt", tax_code_id: "id-ves" },
      ],
      withholding_code_id: "wc158",
      vat_withholding_code_id: "wv010",
      allocations: [
        { account_id: A, portion: "vatable", amount: "1000.00" },
        { account_id: A, portion: "vat_exempt", amount: "50.00" },
      ],
    });
  });

  it("sends no VAT-withheld code on a purchase", () => {
    const { codes } = buildBooksCodes(purchase({ vatable: { services: 100 } }), lookup, { withholdingCodeId: null, vatWithholdingCodeId: "wv010" });
    expect(codes).toEqual({ lines: [{ portion: "vatable_services", tax_code_id: "id-s" }], withholding_code_id: null });
  });

  it("sends a receipt that is not a sale with no tax line, only its Books-only rows", () => {
    const i = sale({ noTin: true, gross: 30000 });
    const { codes, missing } = buildBooksCodes(i, lookup, { withholdingCodeId: null, vatWithholdingCodeId: null, rows: defaultRows(i, A) });
    expect(missing).toEqual([]);
    expect(codes).toEqual({ lines: [], withholding_code_id: null, vat_withholding_code_id: null, allocations: [{ account_id: A, portion: "books_only", amount: "300.00" }] });
  });

  it("names BO when a row is Books only and the code is not set up (before its migration)", () => {
    const i = sale({ noTin: true, gross: 100 });
    const noBo = (c: string) => (c === "BO" ? null : lookup(c));
    expect(buildBooksCodes(i, noBo, { withholdingCodeId: null, vatWithholdingCodeId: null, rows: defaultRows(i, A) }).missing).toEqual(["BO"]);
    expect(buildBooksCodes(i, noBo, { withholdingCodeId: null, vatWithholdingCodeId: null, booksOnly: true }).missing).toEqual(["BO"]);
    expect(buildBooksCodes(i, noBo, { withholdingCodeId: null, vatWithholdingCodeId: null }).missing).toEqual([]);
  });

  it("codes a purchase without an invoice NR or ND", () => {
    expect(buildBooksCodes(purchase({ noTin: true, gross: 100, noTinTreatment: "ND" }), lookup, { withholdingCodeId: null, vatWithholdingCodeId: null }).codes.lines).toEqual([{ portion: "total", tax_code_id: "id-nd" }]);
  });
});

describe("toAllocations", () => {
  it("sends only rows with an account and a positive amount", () => {
    expect(
      toAllocations([
        { accountId: A, portion: "vatable", amount: 12345 },
        { accountId: null, portion: "vatable", amount: 100 },
        { accountId: B, portion: "books_only", amount: 0 },
        { accountId: B, portion: "books_only", amount: null },
      ]),
    ).toEqual([{ account_id: A, portion: "vatable", amount: "123.45" }]);
  });
});

describe("parseAllocations", () => {
  it("accepts and tidies well-formed rows", () => {
    expect(parseAllocations([{ account_id: A.toUpperCase(), portion: "books_only", amount: "1,000.5" }])).toEqual({ allocations: [{ account_id: A, portion: "books_only", amount: "1000.50" }] });
    expect(parseAllocations(undefined)).toEqual({ allocations: [] });
  });

  it("refuses anything else", () => {
    expect(parseAllocations("x")).toHaveProperty("error");
    expect(parseAllocations([{ account_id: "not-a-uuid", portion: "vatable", amount: "1" }])).toHaveProperty("error");
    expect(parseAllocations([{ account_id: A, portion: "vat", amount: "1" }])).toHaveProperty("error");
    expect(parseAllocations([{ account_id: A, portion: "vatable", amount: "0" }])).toHaveProperty("error");
    expect(parseAllocations([{ account_id: A, portion: "vatable", amount: "-5" }])).toHaveProperty("error");
    expect(parseAllocations([{ account_id: A, portion: "vatable", amount: "abc" }])).toHaveProperty("error");
    expect(parseAllocations([null])).toHaveProperty("error");
    expect(parseAllocations(Array.from({ length: 51 }, () => ({ account_id: A, portion: "vatable", amount: "1" })))).toHaveProperty("error");
  });
});

describe("portionOfCode", () => {
  it("maps an invoice line's tax code to its tax line", () => {
    expect(portionOfCode({ code: "OVAT12", kind: "output_vat" })).toBe("vatable");
    expect(portionOfCode({ code: "IVAT12-S", kind: "input_vat_services" })).toBe("vatable_services");
    expect(portionOfCode({ code: "IVAT12-CG", kind: "input_vat_capital" })).toBe("vatable_capital");
    expect(portionOfCode({ code: "IVAT12-OG", kind: "input_vat_goods" })).toBe("vatable_goods");
    expect(portionOfCode({ code: "VEP", kind: "vat_exempt_purchases" })).toBe("vat_exempt");
    expect(portionOfCode({ code: "ZRS", kind: "zero_rated_sales" })).toBe("zero_rated");
    expect(portionOfCode({ code: "NR", kind: "not_reported_purchases" })).toBe("total");
    expect(portionOfCode({ code: "ND", kind: "non_deductible" })).toBe("total");
    expect(portionOfCode({ code: "NVS", kind: "non_vat_sales" })).toBe("total");
    expect(portionOfCode({ code: "BO", kind: "books_only" })).toBe("books_only");
    expect(portionOfCode({ code: "WC158", kind: "withholding" })).toBeNull();
    expect(portionOfCode(null)).toBeNull();
  });
});

describe("figureInputsFromForm", () => {
  const form = (o: Record<string, string>) => (k: string) => o[k] ?? null;

  it("reads the typed figures back", () => {
    const r = figureInputsFromForm(form({ [FIG.capital_goods]: "2,240.00", [FIG.vat]: "", withholding: "20", no_tin: "", [FIG.noTinTreatment]: "ND" }), "purchase", true);
    expect(r).toEqual({
      inputs: { ...purchase({ vatable: { capital_goods: 224000, other_goods: null, services: null }, withholding: 2000 }), noTinTreatment: "ND" },
      withholdings: [{ codeId: null, atc: null, amount: 2000 }],
    });
  });

  it("reads a typed VAT, the gross and No invoice", () => {
    const r = figureInputsFromForm(form({ [FIG.sales]: "1120", [FIG.vat]: "119", [FIG.gross]: "300", no_tin: "1" }), "sales", true);
    expect("inputs" in r && r.inputs).toMatchObject({ vatable: { sales: 112000 }, vatOverride: 11900, gross: 30000, noTin: true });
  });

  it("names a field that is not a number", () => {
    expect(figureInputsFromForm(form({ [FIG.exempt]: "12abc" }), "sales", true)).toEqual({ error: "VAT-exempt: enter a number like 1120.50." });
  });

  it("ends in the stored fields the action saves", () => {
    const r = figureInputsFromForm(form({ [FIG.services]: "1120" }), "purchase", true);
    expect("inputs" in r && toStoredFields(r.inputs)).toEqual({ vatable: "1000.00", vat: "120.00", vat_exempt: null, zero_rated: null, total: "1120.00", slp_category: "services", vatable_capital: null, vatable_goods: null, vatable_services: "1000.00" });
  });

  it("approves goods and services on one receipt (no one-category rule)", () => {
    const r = figureInputsFromForm(form({ [FIG.other_goods]: "560", [FIG.services]: "1120" }), "purchase", true);
    expect("inputs" in r && toStoredFields(r.inputs)).toMatchObject({ vatable: "1500.00", vat: "180.00", slp_category: null, vatable_goods: "500.00", vatable_services: "1000.00" });
  });
});

const UUID1 = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";

describe("withholding by ATC", () => {
  const form = (o: Record<string, string>) => (k: string) => o[k] ?? null;

  it("adds the rows up: the Figures' withholding is their sum, and the net follows", () => {
    expect(withholdingTotal([{ amount: 100000 }, { amount: 40000 }])).toBe(140000);
    expect(withholdingTotal([{ amount: null }, { amount: null }])).toBeNull();
    const t = computeFigures(sale({ vatable: { sales: 2240000 }, withholding: withholdingTotal([{ amount: 20000 }, { amount: 40000 }]) }));
    expect(t.net).toBe(2240000 - 60000);
  });

  it("reads a multi-ATC sale back from the form (government payor: WC158 on goods, WC160 on services)", () => {
    const rows = JSON.stringify([
      { code_id: UUID1, atc: "wc158", amount: "200.00" },
      { code_id: UUID2, atc: "WC160", amount: "1,000" },
    ]);
    const r = figureInputsFromForm(form({ [FIG.sales]: "112000", withholding: "5", [FIG.withholdings]: rows }), "sales", true);
    expect("inputs" in r && r.inputs.withholding).toBe(120000);
    expect("withholdings" in r && r.withholdings).toEqual([
      { codeId: UUID1, atc: "WC158", amount: 20000 },
      { codeId: UUID2, atc: "WC160", amount: 100000 },
    ]);
  });

  it("keeps the single line of before when only one row is sent", () => {
    const r = figureInputsFromForm(form({ [FIG.services]: "1120", withholding: "20", atc: "wc160", [FIG.withholdings]: JSON.stringify([{ code_id: null, atc: "WC160", amount: "20" }]) }), "purchase", true);
    expect("inputs" in r && r.inputs.withholding).toBe(2000);
    expect("withholdings" in r && r.withholdings).toEqual([{ codeId: null, atc: "WC160", amount: 2000 }]);
    expect(withholdingLinesField("withholdings" in r ? r.withholdings : [])).toBeNull();
  });

  it("refuses a row amount that is not a number, and a code that is not an id", () => {
    expect(parseWithholdingEntries(JSON.stringify([{ amount: "1" }, { amount: "x" }]))).toEqual({ error: "Withholding tax, row 2: enter a number like 1120.50." });
    expect(parseWithholdingEntries(JSON.stringify([{ code_id: "nope", amount: "1" }]))).toEqual({ error: "Withholding tax, row 1: unknown withholding code." });
    expect(parseWithholdingEntries("{")).toEqual({ error: "The withholding tax rows could not be read." });
    expect(parseWithholdingEntries("[]")).toEqual({ rows: [{ codeId: null, atc: null, amount: null }] });
  });

  it("asks for an ATC and an amount on every row once there are two, each ATC once", () => {
    expect(withholdingIssues([{ codeId: null, atc: null, amount: 100 }], true)).toEqual([]);
    expect(withholdingIssues([{ codeId: UUID1, atc: "WC158", amount: 100 }, { codeId: null, atc: null, amount: null }], true)).toEqual([
      "Withholding tax, row 2: choose its ATC.",
      "Withholding tax, row 2: enter the tax withheld.",
    ]);
    expect(withholdingIssues([{ codeId: null, atc: "WC158", amount: 100 }, { codeId: null, atc: "wc158", amount: 200 }], false)).toEqual([
      "Withholding tax: the same ATC WC158 is on two rows. Put its amounts on one row.",
    ]);
    expect(withholdingIssues([{ codeId: null, atc: "WC158", amount: -1 }], false)).toEqual(["Withholding tax: an amount is below zero."]);
    expect(withholdingIssues([{ codeId: null, atc: "WC158", amount: 1 }, { codeId: null, atc: "158", amount: 1 }], false)).toEqual([
      "Withholding tax, row 2: 158 is not an ATC (two letters and three digits, e.g. WC158).",
    ]);
  });

  it("stores withholding_lines only with two or more rows", () => {
    expect(withholdingLinesField([{ atc: "wc158", amount: 20000 }, { atc: "WC160", amount: 100000 }])).toBe('[{"atc":"WC158","amount":"200.00"},{"atc":"WC160","amount":"1000.00"}]');
    expect(withholdingLinesField([{ atc: "WC158", amount: 20000 }])).toBeNull();
  });

  it("prefills from withholding_lines, else the single ATC and amount", () => {
    expect(storedWithholdings({ withholding_lines: '[{"atc":"WC010","amount":"150.00"},{"atc":"WC158","amount":"20.00"}]', atc: "WC010", withholding: "170.00" })).toEqual([
      { atc: "WC010", amount: 15000 },
      { atc: "WC158", amount: 2000 },
    ]);
    expect(storedWithholdings({ atc: "wc158", withholding: "20.00" })).toEqual([{ atc: "WC158", amount: 2000 }]);
    expect(storedWithholdings({ withholding_lines: "not json", atc: null, withholding: null })).toEqual([{ atc: null, amount: null }]);
  });

  it("sends the Books one withholding row per ATC on a multi-ATC purchase (EWT WC010 + WC158)", () => {
    const i = purchase({ vatable: { services: 112000 }, withholding: 17000 });
    const rows = [
      { codeId: "wc010", atc: "WC010", amount: 15000 },
      { codeId: "wc158", atc: "WC158", amount: 2000 },
    ];
    const { codes } = buildBooksCodes(i, lookup, { withholdingCodeId: null, vatWithholdingCodeId: null, withholdings: rows });
    expect(codes.withholding_code_id).toBe("wc010");
    expect(codes.withholdings).toEqual([
      { tax_code_id: "wc010", amount: "150.00" },
      { tax_code_id: "wc158", amount: "20.00" },
    ]);
    expect(booksWithholdings([{ codeId: "wc158", atc: null, amount: 2000 }])).toEqual([]);
  });

  it("leaves a single-ATC invoice's codes as before", () => {
    const i = sale({ vatable: { sales: 112000 }, withholding: 2000 });
    const { codes } = buildBooksCodes(i, lookup, { withholdingCodeId: "wc158", vatWithholdingCodeId: null, withholdings: [{ codeId: "wc158", atc: "WC158", amount: 2000 }] });
    expect(codes).toEqual({ lines: [{ portion: "vatable", tax_code_id: "id-ovat" }], withholding_code_id: "wc158", vat_withholding_code_id: null });
  });
});
