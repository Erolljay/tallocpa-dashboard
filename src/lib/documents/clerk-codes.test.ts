import { describe, expect, it } from "vitest";
import { codeDocument, CodingError, lineWords, vatChoice, withheldWords, withholdingFor, type CodingAccount, type DocumentCoding, type ProposedLine } from "./clerk-codes";
import type { OcrFields } from "@/lib/ocr/fields";

const acc = (code: string, name: string, template_key: string, fs_line = "operating_expenses"): CodingAccount => ({ id: `a${code}`, code, name, template_key, fs_line });
const accounts = [acc("6100", "Repairs and Maintenance", "repairs_maintenance"), acc("6050", "Office Supplies", "office_supplies"), acc("1500", "Office Equipment", "office_equipment", "ppe"), acc("6010", "Rent Expense", "rent"), acc("6120", "Security Services", "security_services"), acc("6020", "Professional Fees", "professional_fees"), acc("6060", "Fuel and Oil", "fuel_oil")];
const tax_codes = [
  ["OVAT12", "Output VAT 12%", "output_vat"], ["VES", "VAT Exempt Sales", "vat_exempt_sales"], ["NVS", "Non-VAT Sales", "non_vat_sales"],
  ["IVAT12-CG", "Input VAT 12% (Capital Goods)", "input_vat_capital"], ["IVAT12-OG", "Input VAT 12% (Other Goods)", "input_vat_goods"], ["IVAT12-S", "Input VAT 12% (Services)", "input_vat_services"],
  ["VEP", "VAT Exempt Purchases", "vat_exempt_purchases"], ["ZRP", "Zero-Rated Purchases", "zero_rated_purchases"], ["NVP", "Non-VAT Purchases", "non_vat_purchases"], ["NR", "No invoice", "not_reported_purchases"],
  ...["WC100", "WI100", "WC158", "WC160", "WI158", "WI160", "WC010", "WC011", "WI010", "WI011"].map((x) => [x, x, "withholding"]),
].map(([code, name, kind]) => ({ id: `t-${code}`, code, name, kind }));
const coding = (over: Partial<DocumentCoding> = {}): DocumentCoding => ({ client_vat_registered: true, top_withholding_agent: false, purchases_from_supplier: 0, tax_codes, history: [], corrections: [], ...over });
const vatReceipt: OcrFields = { vatable: "1000.00", vat: "120.00", total: "1120.00", party_kind: "non_individual" };
const code = (proposed: ProposedLine[], fields: OcrFields = vatReceipt, over: Partial<DocumentCoding> = {}, docType = "purchase_receipt", ruleAccount: string | null = null) =>
  codeDocument({ docType, fields, coding: coding(over), accounts, ruleAccount, proposed });

describe("the VAT category", () => {
  it("a repair shop's invoice with VAT is input VAT on services; supplies are other goods; equipment is capital goods", () => {
    for (const [account, tax] of [["6100", "IVAT12-S"], ["6050", "IVAT12-OG"], ["1500", "IVAT12-CG"]]) {
      expect(code([{ account_code: account }]).lines).toMatchObject([{ account_code: account, tax_code: tax, amount: "1000.00", account_basis: "guess", tax_basis: "guess" }]);
    }
  });

  it("no VAT on it is VAT exempt for a VAT client: certain when the receipt says non-VAT, else a guess", () => {
    const bare: OcrFields = { total: "500.00" };
    expect(code([{ account_code: "6100" }], { ...bare, seller_non_vat: "1" }).lines[0]).toMatchObject({ tax_code: "VEP", tax_basis: "rule", amount: "500.00" });
    expect(code([{ account_code: "6100" }], bare).lines[0]).toMatchObject({ tax_code: "VEP", tax_basis: "guess" });
  });

  it("the Owner's rule wins over an old Non-VAT Purchases default on a VAT client", () => {
    const history = [{ account_code: "6100", tax_code: "NVP", times: 5, last: "2026-11-30" }];
    expect(code([{ account_code: "6100" }], { total: "500.00", seller_non_vat: "1" }, { history }).lines[0].tax_code).toBe("VEP");
  });

  it("a client that is not VAT-registered has Non-VAT Purchases on all of them, VAT kept in the cost", () => {
    expect(code([{ account_code: "6050" }], vatReceipt, { client_vat_registered: false })).toMatchObject({ adds_up: true, lines: [{ tax_code: "NVP", tax_basis: "rule", amount: "1120.00" }] });
    expect(vatChoice("sales_invoice", { client_vat_registered: false }, vatReceipt)).toMatchObject({ usual: "NVS", certain: true });
  });

  it("refuses input VAT where the receipt shows none, and exempt where it is all VATable", () => {
    expect(() => code([{ account_code: "6100", tax_code: "IVAT12-S" }], { total: "500.00" })).toThrow(CodingError);
    expect(() => code([{ account_code: "6100", tax_code: "VEP" }])).toThrow(/cannot go on this document/);
    expect(() => code([{ account_code: "9999" }])).toThrow(/No account 9999/);
  });
});

describe("what it knows from staff", () => {
  const history = [{ account_code: "6060", tax_code: "IVAT12-OG", times: 4, last: "2026-11-30" }, { account_code: "6100", tax_code: "IVAT12-S", times: 1, last: "2026-10-01" }];
  it("follows the account and category staff booked, and marks them so", () => {
    expect(code([{ account_code: "6060" }], vatReceipt, { history }).lines[0]).toMatchObject({ tax_code: "IVAT12-OG", account_basis: "history", tax_basis: "history" });
  });
  it("a choice staff did not make before is a guess, whatever the clerk says", () => {
    expect(code([{ account_code: "6050" }], vatReceipt, { history }).lines[0]).toMatchObject({ account_basis: "guess", tax_basis: "guess" });
    expect(code([{ account_code: "6060", tax_code: "IVAT12-S" }], vatReceipt, { history }).lines[0]).toMatchObject({ account_basis: "history", tax_basis: "guess" });
  });
  it("a mapping rule's account is by rule", () => {
    expect(code([{ account_code: "6050" }], vatReceipt, {}, "purchase_receipt", "6050").lines[0].account_basis).toBe("rule");
  });
});

describe("parts and labor on one invoice", () => {
  const inv: OcrFields = { vatable: "5000.00", vat: "600.00", total: "5600.00", party_kind: "individual" };
  const split = (parts: number, labor: number): ProposedLine[] => [{ account_code: "6050", tax_code: "IVAT12-OG", amount: parts, what: "Parts" }, { account_code: "6100", tax_code: "IVAT12-S", amount: labor, what: "Labor" }];

  it("each line has its own account, category and amount before VAT, whether printed with VAT or without", () => {
    for (const p of [split(3360, 2240), split(3000, 2000)]) {
      expect(code(p, inv)).toMatchObject({ adds_up: true, issues: [], lines: [{ tax_code: "IVAT12-OG", amount: "3000.00" }, { tax_code: "IVAT12-S", amount: "2000.00" }] });
    }
  });

  it("goes to staff when the lines do not add up", () => {
    expect(code(split(3000, 1500), inv)).toMatchObject({ adds_up: false, issues: ["The lines with VAT do not add up to the VATable amount."] });
  });

  it("a top withholding agent's code differs by line: 1% on goods, 2% on services", () => {
    const l = code(split(33600, 22400), { ...inv, vatable: "50000.00", vat: "6000.00", total: "56000.00" }, { top_withholding_agent: true }).lines;
    expect(l.map((x) => x.withholding_code)).toEqual(["WI158", "WI160"]);
  });

  it("splits a receipt with a VATable and an exempt amount by itself", () => {
    expect(code([{ account_code: "6050" }], { vatable: "1000.00", vat: "120.00", vat_exempt: "300.00", total: "1420.00" })).toMatchObject({
      adds_up: true, lines: [{ tax_code: "IVAT12-OG", amount: "1000.00" }, { tax_code: "VEP", amount: "300.00" }],
    });
  });
});

describe("figures that do not agree", () => {
  it("are said, and the document goes to staff", () => {
    expect(code([{ account_code: "6050" }], { vatable: "1000.00", vat: "90.00", total: "1090.00" }).issues).toEqual(["The VAT is not 12% of the VATable amount."]);
    expect(code([{ account_code: "6050" }], { ...vatReceipt, total: "2000.00" }).adds_up).toBe(false);
    expect(code([{ account_code: "6050" }], { ...vatReceipt, seller_non_vat: "1" }).issues).toEqual(["The receipt says the seller is non-VAT but shows VAT."]);
    expect(code([{ account_code: "6050" }], {}).issues).toEqual(["The total could not be read."]);
  });
});

describe("withholdingFor", () => {
  const f: OcrFields = { party_kind: "non_individual" };
  const of = (key: string, over: Partial<DocumentCoding>, net: number, tax = "IVAT12-OG") => withholdingFor(accounts.find((a) => a.template_key === key)!, tax, coding(over), f, net * 100);
  it("applies the top withholding agent's rates only from 10,000 pesos or to a regular supplier, and only where no other rate does", () => {
    expect(of("fuel_oil", { top_withholding_agent: true }, 9999.99).code).toBe(null);
    expect(of("fuel_oil", { top_withholding_agent: true }, 10000).code).toBe("WC158");
    expect(of("fuel_oil", { top_withholding_agent: true, purchases_from_supplier: 6 }, 100).code).toBe("WC158");
    expect(of("repairs_maintenance", { top_withholding_agent: true }, 10000, "IVAT12-S").code).toBe("WC160");
    expect(of("rent", { top_withholding_agent: true }, 50000, "IVAT12-S").code).toBe("WC100");
  });
  it("gives no code while the client's mark is not set, and says so", () => {
    expect(of("fuel_oil", { top_withholding_agent: null }, 20000)).toEqual({ code: null, note: "Staff have not set whether the client is a top withholding agent." });
    expect(of("fuel_oil", { top_withholding_agent: false }, 20000)).toEqual({ code: null, note: null });
  });
  it("says when the app has no code for it: contractors", () => {
    expect(of("security_services", {}, 100, "IVAT12-S")).toMatchObject({ code: null, note: expect.stringMatching(/WC120/) });
  });
});

describe("lineWords", () => {
  it("tells the reviewer what is a guess", () => {
    expect(lineWords(code([{ account_code: "6100", what: "Labor" }]).lines[0])).toBe("Labor: 6100 Repairs and Maintenance (a guess) · Input VAT 12% (Services) (a guess) · 1,000.00 before VAT");
  });
});

describe("tax the document shows as withheld", () => {
  const big: OcrFields = { vatable: "50000.00", vat: "6000.00", total: "56000.00", party_kind: "non_individual" };
  const of = (account: string, over: OcrFields, party?: Partial<OcrFields>) => code([{ account_code: account }], { ...big, ...over, ...party });

  it("is null when the document shows none, and the line keeps its if-it-applies code", () => {
    expect(of("6050", {})).toMatchObject({ withheld: null });
  });

  it("takes the ATC as printed, apart from the VAT category", () => {
    const d = of("6050", { withholding: "500", atc: "wc 158" });
    expect(d).toMatchObject({ withheld: { amount: "500.00", basis: "printed", note: null, rows: [{ atc: "WC158", amount: "500.00" }] }, lines: [{ tax_code: "IVAT12-OG", withholding_code: "WC158", withholding_note: null }] });
    expect(withheldWords(d.withheld!)).toBe("₱500.00 withheld · WC158 (as printed)");
  });

  it("works the code out from the rate: 1% goods, 2% services, 5% rent, professionals by payee", () => {
    for (const [account, amount, party, atc] of [
      ["6050", "500.00", "non_individual", "WC158"], ["6100", "1000.00", "non_individual", "WC160"], ["6010", "2500.00", "individual", "WI100"],
      ["6020", "5000.00", "non_individual", "WC010"], ["6020", "7500.00", "non_individual", "WC011"], ["6020", "2500.00", "individual", "WI010"], ["6020", "5000.00", "individual", "WI011"],
    ]) {
      expect(of(account, { withholding: amount }, { party_kind: party }).withheld, `${account} ${amount} ${party}`).toMatchObject({ basis: "rate", rows: [{ atc, amount }] });
    }
  });

  it("gives no code, and says why, when none fits or the app does not have it", () => {
    expect(of("6050", { withholding: "1500" }).withheld).toMatchObject({ rows: [], note: "The tax withheld is 3% of the amount before VAT, which fits no usual code for what was bought. Staff choose." });
    expect(of("6120", { withholding: "1000" }).withheld).toMatchObject({ rows: [], note: "The tax withheld is 2% of the amount before VAT: WC120 Contractors, 2%, not among the app's withholding codes yet." });
    expect(of("6120", { withholding: "1000", atc: "WC120" }).withheld).toMatchObject({ rows: [], note: "The document shows WC120 Contractors, 2%, which is not among the app's withholding codes yet." });
    expect(code([{ account_code: "6050" }], { withholding: "10" }).withheld).toMatchObject({ rows: [], note: "The amounts before VAT were not read, so staff choose the code." });
  });

  it("says when the printed code does not agree with the payee or the amount", () => {
    expect(of("6050", { withholding: "900", atc: "WI158" }).withheld?.note).toBe("Check the code: it is for an individual, not this payee; 1% of the amount before VAT is not the tax withheld.");
  });

  it("counts the rate on the amount before VAT, also where the client keeps the VAT in its cost", () => {
    const d = code([{ account_code: "6050" }], { ...big, withholding: "500" }, { client_vat_registered: false });
    expect(d).toMatchObject({ lines: [{ tax_code: "NVP", amount: "56000.00", withholding_code: "WC158" }], withheld: { rows: [{ atc: "WC158", amount: "500.00" }] } });
  });

  it("splits it between parts at 1% and labor at 2%, adding up to the amount shown", () => {
    const f: OcrFields = { ...big, withholding: "700.01" };
    const lines = [{ account_code: "6050", tax_code: "IVAT12-OG", amount: 30000 }, { account_code: "6100", tax_code: "IVAT12-S", amount: 20000 }];
    expect(code(lines, f)).toMatchObject({ withheld: { basis: "rate", rows: [{ atc: "WC158", amount: "300.00" }, { atc: "WC160", amount: "400.01" }] }, lines: [{ withholding_code: "WC158" }, { withholding_code: "WC160" }] });
    // On the labor alone.
    expect(code(lines, { ...big, withholding: "400" })).toMatchObject({ withheld: { rows: [{ atc: "WC160", amount: "400.00" }] }, lines: [{ withholding_code: null }, { withholding_code: "WC160" }] });
  });

  it("on a sale, the payee is the client: an ambiguous rate goes to staff", () => {
    const sale = (withholding: string, clientIndividual: boolean) =>
      codeDocument({ docType: "sales_invoice", fields: { ...big, withholding }, coding: coding(), accounts, ruleAccount: null, proposed: [{ account_code: "6050" }], clientIndividual }).withheld;
    expect(sale("500", false)).toMatchObject({ rows: [{ atc: "WC158" }] });
    expect(sale("1000", false)).toMatchObject({ rows: [{ atc: "WC160" }], note: expect.stringMatching(/It can also be WC120/) });
    expect(sale("2500", true)).toMatchObject({ rows: [], note: "The tax withheld is 5% of the amount before VAT, which fits WI100 Rentals - property/personal, 5% or WI010 Professional fees, <=3M, 5%. Staff choose." });
  });

  it("keeps the clerk's own choice, and says when its rate does not give the amount", () => {
    const f: OcrFields = { ...big, withholding: "1000" };
    expect(code([{ account_code: "6050", withholding_code: "WC160" }], f).withheld).toMatchObject({ basis: "clerk", note: null, rows: [{ atc: "WC160" }] });
    expect(code([{ account_code: "6050", withholding_code: "WC158" }], f).withheld?.note).toBe("The rate of this code does not give the tax withheld on the document: check it.");
    expect(() => code([{ account_code: "6050", withholding_code: "VEP" }], f)).toThrow(/not one of the withholding codes/);
  });

  it("tells the reviewer it was withheld, not that it may be", () => {
    const d = of("6100", { withholding: "1000" });
    expect(lineWords(d.lines[0], true)).toMatch(/tax withheld under WC160/);
    expect(withheldWords(d.withheld!)).toBe("₱1,000.00 withheld · WC160. Worked out from the rate (2% of the amount before VAT): check it.");
  });
});
