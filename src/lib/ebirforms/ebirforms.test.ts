/**
 * eBIRForms save files from the worksheets. The field order, spacing and encoding were
 * checked against returns the firm filed (kept out of the repository: client data);
 * everything here is made up.
 */
import { describe, expect, it } from "vitest";
import { AMOUNT_FIELDS, type Employee, type PayAmounts, type PayrollEntry } from "@/lib/payroll/types";
import { form1701, form1702RT } from "@/lib/returns/forms/business/annual";
import { form1701Q, form1702Q } from "@/lib/returns/forms/business/income";
import { form2551Q } from "@/lib/returns/forms/business/percentage";
import { cert2307, ctxFor, doc, mv, purchase, sale } from "@/lib/returns/forms/business/testing";
import { form2550Q } from "@/lib/returns/forms/business/vat";
import { form1601C } from "@/lib/returns/forms/payroll/form-1601c";
import { form1604C } from "@/lib/returns/forms/payroll/form-1604c";
import { form0619E } from "@/lib/returns/forms/withholding/form-0619e";
import { form1601EQ } from "@/lib/returns/forms/withholding/form-1601eq";
import { form1604E } from "@/lib/returns/forms/withholding/form-1604e";
import type { FormModule, WorksheetContext, WorksheetResult } from "@/lib/returns/types";
import { LAYOUTS, type EbirForm } from "./layouts";
import { ebirFile, type EbirFile } from "./returns";
import { amount, escapeText, layoutFields, pesos, toPeso, writeSavefile } from "./savefile";

const CONTACT = { phone: "0335550000", email: "books@example.com" };
const TODAY = "2026-04-20";

const corp = { name: "Sample Trading, Inc.", tin: "123-456-789-00000", rdoCode: "074", registeredAddress: "12 Sample St., Iloilo City 5000", zipCode: "5000" };
const juan = { ...corp, name: "Peña, Juan Santos", tin: "111-222-333-00001", taxpayerType: "individual" as const };
const Q1 = { periodStart: "2026-01-01", periodEnd: "2026-03-31" };
const YEAR = { periodStart: "2026-01-01", periodEnd: "2026-12-31" };

/** The fields of a save file: name without the form's prefix → value. */
function fields(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, inner] of body.matchAll(/<div>(.*?)<\/div>/g)) {
    const i = inner.indexOf("=");
    const name = inner.slice(0, i);
    expect(inner.endsWith(`${name}=`)).toBe(true);
    out[name.replace(/^frm\w+:/, "")] ??= inner.slice(i + 1, inner.length - name.length - 1);
  }
  return out;
}

function make(form: FormModule, ctx: WorksheetContext): { result: WorksheetResult; file: EbirFile; f: Record<string, string> } {
  const result = form.compute(ctx);
  expect(result.errors).toEqual([]);
  const { file, problem } = ebirFile(ctx, result, CONTACT, TODAY);
  expect(problem).toBeNull();
  return { result, file: file!, f: fields(file!.body) };
}

const problemOf = (ctx: WorksheetContext, result: WorksheetResult) => ebirFile(ctx, result, CONTACT, TODAY).problem;

describe("the save file", () => {
  it("repeats the field name after each value, between the declaration and the closing line", () => {
    const layout = { prefix: "frm1:", branch5: true, head: "\r\n", separator: "\r\n", tail: "\r\nEnd.", fields: "~name=\n~amt=0.00\nflag=0\n" };
    expect(writeSavefile(layout, { "~name": escapeText("SAMPLE, INC.") })).toBe(
      "<?xml version='1.0'?>\r\n<div>frm1:name=SAMPLE%2C%20INC.frm1:name=</div>\r\n<div>frm1:amt=0.00frm1:amt=</div>\r\n<div>flag=0flag=</div>\r\nEnd.",
    );
  });

  it("refuses a field the form does not have, and fills only the first of two with one name", () => {
    const layout = { prefix: "f:", branch5: true, head: "", separator: "", tail: "", fields: "~a=\n~a=\n" };
    expect(() => writeSavefile(layout, { "~b": "1" })).toThrow(/~b/);
    expect(writeSavefile(layout, { "~a": "1" })).toBe("<?xml version='1.0'?><div>f:a=1f:a=</div><div>f:a=f:a=</div>");
  });

  it("escapes text the way JavaScript's escape() does, one byte per character", () => {
    expect(escapeText("PEÑA & SONS, 5/F")).toBe("PE%D1A%20%26%20SONS%2C%205/F");
    const layout = { prefix: "", branch5: true, head: "", separator: "", tail: "", fields: "a=\n" };
    expect(writeSavefile(layout, { a: "PEÑA <b>\u0101" })).toBe("<?xml version='1.0'?><div>a=PEÑA  b ?a=</div>");
  });

  it("writes amounts as the program does", () => {
    expect([amount(0), amount(123456789), amount(-123400), amount(5)]).toEqual(["0.00", "1,234,567.89", "-1,234.00", "0.05"]);
    expect([toPeso(149), toPeso(150), toPeso(-150), toPeso(-49)]).toEqual([100, 200, -200, 0]);
    expect([pesos(0), pesos(123456789), pesos(-150)]).toEqual(["0", "1,234,568", "-2"]);
  });

  it("starts every layout from an unsubmitted form without client data", () => {
    for (const [form, layout] of Object.entries(LAYOUTS)) {
      const blank = Object.fromEntries(layoutFields(layout));
      expect(layout.tail, form).toMatch(/All Rights Reserved BIR 201[24]\.$/);
      if (form !== "1601-C") expect([form, blank.txtFinalFlag, blank.txtEnroll]).toEqual([form, "0", "N"]);
      for (const [field, value] of Object.entries(blank)) if (/TIN|Name|Address|Email|Tel/.test(field)) expect(value.replace(/^0+$/, ""), `${form} ${field}`).toBe("");
    }
  });
});

const employee = (over: Partial<Employee>): Employee => ({
  id: "e1", employeeNo: "1", lastName: "Santos", firstName: "Ana", middleName: null, tin: "222-333-444", tinBranch: "00000", birthDate: null, address: null, zipCode: null, region: "VI",
  nationality: "Filipino", employmentStatus: "R", isMwe: false, mweDailyRate: null, mweMonthlyRate: null, hireDate: "2020-01-01", separationDate: null, separationReason: null, substitutedFiling: true, active: true, needsDetails: false, ...over,
});
const pay = (payMonth: string, over: Partial<PayAmounts>): PayrollEntry => ({ ...(Object.fromEntries(AMOUNT_FIELDS.map((k) => [k, 0])) as PayAmounts), employeeId: "e1", payMonth, note: null, ...over });

describe("withholding tax returns", () => {
  it("1601-C: every item from the worksheet, name and address escaped, page 2 as typed", () => {
    const ctx: WorksheetContext = {
      ...ctxFor({ form: "1601-C", periodStart: "2026-03-01", periodEnd: "2026-03-31", client: corp, documents: [] }),
      payroll: { year: 2026, throughMonth: 3, employees: [employee({})], entries: [pay("2026-03-01", { basic: 5000000, taxWithheld: 512345, sssEmployee: 175000 })] },
    };
    const { file, f } = make(form1601C, ctx);
    expect(file.fileName).toBe("12345678900000-1601Cv2018-032026.xml");
    expect(file.branch5).toBe(true);
    expect(f).toMatchObject({
      txtMonth: "03", txtYear: "2026", AmendedRtn_1: "false", AmendedRtn_2: "true", TaxWithheld_1: "true", TaxWithheld_2: "false",
      txtTIN1: "123", txtTIN2: "456", txtTIN3: "789", txtBranchCode: "00000", txtRDOCode: "074", txtTaxpayerName: "SAMPLE%20TRADING%2C%20INC.", txtAddress: "12%20SAMPLE%20ST.%2C%20ILOILO%20CITY", txtZipCode: "5000",
      txtTelNum: "0335550000", txtEmail: "books@example.com", txtTax14: "50,000.00", txtTax19: "1,750.00", txtTax25: "5,123.45", txtTax36: "5,123.45", txtPg2TaxpayerName: "SAMPLE TRADING, INC.", txtPg2BranchCode: "00000",
    });
    expect(file.notes).toEqual(["Line of business"]);
  });

  it("1604-C: the remittances of each month", () => {
    const entries = Array.from({ length: 12 }, (_, m) => pay(`2026-${String(m + 1).padStart(2, "0")}-01`, { basic: 3000000, taxWithheld: 100000 + m }));
    const ctx: WorksheetContext = { ...ctxFor({ form: "1604-C", ...YEAR, client: corp, documents: [] }), payroll: { year: 2026, throughMonth: 12, employees: [employee({})], entries } };
    const { file, f } = make(form1604C, ctx);
    expect(file.fileName).toBe("12345678900000-1604C-2026.xml");
    expect(f).toMatchObject({ txtYear: "2026", registeredName: "SAMPLE%20TRADING%2C%20INC.", txtSched1TaxWheld1: "1,000.00", txtSched1TotalAmt12: "1,000.11", txtSched1TaxWheldTotal: "12,000.66", txtSched1Total: "12,000.66" });
  });

  const ewt = [
    doc("bir_2307_issued", { month: "2026-01", partyName: "Sample Lessor Co.", partyTin: "333-444-555-00000", atc: "WC100", total: 40_000, withholding: 2_000 }),
    doc("bir_2307_issued", { month: "2026-03", partyName: "Cruz, Ana", partyTin: "444-555-666-00000", atc: "WI010", total: 10_000, withholding: 500 }),
  ];

  it("0619-E: due on the 10th of the next month", () => {
    const { file, f } = make(form0619E, ctxFor({ form: "0619-E", periodStart: "2026-12-01", periodEnd: "2026-12-31", client: corp, documents: [doc("bir_2307_issued", { month: "2026-12", partyName: "Sample Lessor Co.", partyTin: "333-444-555-00000", atc: "WC100", total: 40_000, withholding: 2_000 })] }));
    expect(file.fileName).toBe("12345678900000-0619E-122026.xml");
    expect(f).toMatchObject({ txtDueMonth: "01", txtDueDay: "10", txtDueYear: "2027", "optWithheld:Y": "true", "optAmend:N": "true", txtTax14: "2,000.00", txtTax18: "2,000.00", txtBranchCode: "00000" });
  });

  it("1601-EQ: one row per ATC, and the items numbered as in the program", () => {
    const { file, f } = make(form1601EQ, ctxFor({ form: "1601-EQ", ...Q1, client: corp, documents: ewt, inputs: { remitted_month1: "2000", remitted_month2: "0" } }));
    expect(file.fileName).toBe("12345678900000-1601EQ-2026Q1.xml");
    expect(file.branch5).toBe(false);
    expect(f).toMatchObject({
      "optQuarter:1": "true", txtAtcCd1: "WC100", txtTaxBase1: "40,000.00", txtTaxRate1: "5.0", txtTaxbeWithHeld1: "2,000.00", txtAtcCd2: "WI010", txtAtcCd3: "", AtcCode68: "true",
      txtTax19: "2,500.00", txtTax20: "2,000.00", txtTax24: "2,000.00", txtTax25: "500.00", txtTax30: "500.00",
    });
    expect(file.notes).toContain("The ATC list: tick the ATCs again if the program does not show them");
  });

  it("1601-EQ: other payments have no item in the program, so staff are told", () => {
    const { file, f } = make(form1601EQ, ctxFor({ form: "1601-EQ", ...Q1, client: corp, documents: ewt, inputs: { remitted_month1: "0", remitted_month2: "0", other_payments: "100" } }));
    expect(f.txtTax30).toBe("2,500.00");
    expect(file.notes.join()).toMatch(/Other payments of 100.00/);
  });

  it("1604-E has no file: no saved one to copy the layout from", () => {
    const ctx = ctxFor({ form: "1604-E", ...YEAR, client: corp, documents: ewt });
    expect(problemOf(ctx, form1604E.compute(ctx))).toMatch(/no eBIRForms file for the 1604-E/);
  });
});

describe("business tax returns", () => {
  it("2550Q: the period, sales, input tax and what is payable", () => {
    const ctx = ctxFor({
      form: "2550Q", ...Q1, client: { ...corp, vatRegistered: true }, inputs: { input_tax_carried_over: "500" },
      documents: [
        sale({ month: "2026-01", partyName: "Buyer", partyTin: "222-333-444-00000", vatable: 100_000, vat: 12_000, total: 112_000 }),
        purchase({ month: "2026-02", partyName: "Supplier", partyTin: "333-444-555-00000", vatable: 50_000, vat: 6_000, total: 56_000, slpCategory: "other_goods" }),
        purchase({ month: "2026-02", partyName: "Farm", partyTin: "333-444-666-00000", vatExempt: 7_000, total: 7_000, slpCategory: "exempt" }),
      ],
    });
    const { file, f } = make(form2550Q, ctx);
    expect(file.fileName).toBe("12345678900000-2550Qv2024-122026Q1.xml");
    expect(f).toMatchObject({
      RtnPeriodFromNo4: "1/01/2026", RtnPeriodToNo4: "3/31/2026", OptQuarter1: "true", vatableSales: "100,000.00", outputVatSales: "12,000.00", totalSales: "100,000.00", domesticPurchase: "50,000.00", domesticInputTax: "6,000.00", domesticPurchaseNoTax: "7,000.00",
      inputTaxCarried: "500.00", totalAllowInputTax: "6,500.00", netVatPayable: "5,500.00", excessInputTax: "5,500.00", totalPayable: "5,500.00", Pg2TaxPayer: "SAMPLE TRADING", dateFiled: "2026/04/20",
    });
    expect(file.notes.join()).toMatch(/item 49 is for importations/);

    // Item 45: a foreign digital service whose VAT was withheld and remitted.
    const foreign = { ...purchase({ month: "2026-03", partyName: "Canva Pty Ltd", partyTin: "009-888-777-00000", vatable: 10_000, vat: 1_200, total: 11_200, slpCategory: "services" }), nonResident: "filed" as const };
    expect(make(form2550Q, { ...ctx, documents: [...ctx.documents, foreign] }).f).toMatchObject({ domesticPurchase: "50,000.00", domesticInputTax: "6,000.00", servicesPurchase: "10,000.00", serviceInputTax: "1,200.00", totalPayable: "4,300.00" });
  });

  it("2551Q: named by the taxable year's end, and an amended return ends in V1", () => {
    const ctx = ctxFor({ form: "2551Q", ...Q1, client: corp, documents: [sale({ month: "2026-01", total: 200_000 })] });
    const { file, f } = make(form2551Q, ctx);
    expect(file.fileName).toBe("12345678900000-2551Qv2018-122026Q1.xml");
    expect(f).toMatchObject({ forThe_1: "true", rtnMonth: "12", txtYear: "2026", qtr_1: "true", taxRate1: "true", drpATC1: "1", txtATCAmt1: "200,000.00", txtATCRate1: "3.0", txtATCDue1: "6,000.00", txtTotalSched1: "6,000.00", txt14: "6,000.00", txt24: "6,000.00" });

    const amended = make(form2551Q, { ...ctx, inputs: { amended_tax_paid: "1000" } });
    expect(amended.file.fileName).toBe("12345678900000-2551Qv2018-122026Q1V1.xml");
    expect(amended.f).toMatchObject({ amendedRtn_1: "true", amendedRtn_2: "false", txt16: "1,000.00", txt24: "5,000.00" });
  });

  it("2551Q: a fiscal year's quarter", () => {
    const ctx = ctxFor({ form: "2551Q", ...Q1, client: { ...corp, fiscalYearEndMonth: 6 }, documents: [sale({ month: "2026-01", total: 200_000 })] });
    const { file, f } = make(form2551Q, ctx);
    expect(file.fileName).toBe("12345678900000-2551Qv2018-062026Q3.xml");
    expect(f).toMatchObject({ forThe_2: "true", rtnMonth: "06", qtr_3: "true", taxRate1: "false" });
  });
});

const cwt = (month: string, withholding: number) => cert2307({ month, partyName: "Buyer", partyTin: "222-333-444-00000", atc: "WC158", total: withholding * 100, withholding });
const worksheetTotal = (r: WorksheetResult) => r.sections.flatMap((s) => s.lines).find((l) => l.key === "total_amount_payable")!.amount!;
const inCentavos = (v: string) => Math.round(Number(v.replace(/,/g, "")) * 100);

describe("income tax returns, in whole pesos", () => {
  const q = (regime: string) => ctxFor({ form: "1701Q", ...Q1, client: juan, inputs: { regime, has_compensation_income: "no" }, documents: [sale({ month: "2026-02", total: 900_000.55 }), cwt("2026-02", 1_000.4)] });

  it("1701Q on the graduated rates with OSD: last name on page 2, totals of the rounded figures", () => {
    const { file, f, result } = make(form1701Q, q("graduated_osd"));
    expect(file.fileName).toBe("11122233300001-1701Qv2018-2026Q1.xml");
    expect(f).toMatchObject({ txtTaxpayerName: "PE%D1A%2C%20JUAN%20SANTOS", txtPg2TaxpayerName: "PEÑA", txtBranchCode: "00001", optTaxRate_1: "true", "optMethodOfDeduction:_2": "true", txt36A: "900,001.00", txt40A: "360,000.00", txt41A: "540,001.00", txt58A: "1,000.00" });
    expect(f.txt31).toBe(f.txt68A);
    expect(Math.abs(inCentavos(f.txt68A) - worksheetTotal(result))).toBeLessThan(200);
  });

  it("1701Q at 8% leaves the graduated column alone", () => {
    const { f } = make(form1701Q, q("8pct"));
    expect(f).toMatchObject({ optTaxRate_2: "true", txt47A: "900,001.00", txt52A: "250,000.00", txt53A: "650,001.00", txt54A: "52,000.00", txt36A: "0.00", txt63A: "51,000.00" });
  });

  it("1702Q: the rate's ATC and, from the fourth year, the MCIT schedule", () => {
    const ctx = ctxFor({ form: "1702Q", ...Q1, client: corp, inputs: { deduction: "osd", corporate_rate: "regular", mcit_applies: "yes" }, documents: [sale({ month: "2026-02", total: 1_000_000 })] });
    const { file, f, result } = make(form1702Q, ctx);
    expect(file.fileName).toBe("12345678900000-1702Qv2018C-2026Q1.xml");
    expect(f).toMatchObject({ txtYrEndYear: "26", rbQuarter_1: "true", rbATC_1: "false", rbATC_2: "true", cbATC_2: "IC010_25%", "Sched2:txtTax1": "1,000,000.00", "Sched2:txtTax6": "400,000.00", "Sched2:txtTax10": "25.00", "Sched2:txtTax11": "150,000.00", txtTax25: "150,000.00", rbMthdOfDdctns_2: "true" });
    expect(inCentavos(f.txtTax25)).toBe(worksheetTotal(result));
  });

  /** Books for the whole year: sales, and deductions of 300,000 in all, one of them with no item of its own on the form. */
  const books = (sales: number): WorksheetContext["ledger"] => ({ booksStart: "2026-01-01", period: [mv("sales", -sales), mv("ded_rental", 120_000), mv("ded_salaries", 150_000), mv("ded_office_supplies", 30_000)], earlier: [], suggested: 0 });

  it("1702-RT: no centavos, and the deductions by item from the books", () => {
    const ctx = ctxFor({ form: "1702-RT", ...YEAR, client: corp, inputs: { deduction: "itemized", corporate_rate: "regular" }, ledger: books(1_000_000), documents: [cwt("2026-02", 700), cwt("2026-11", 300)] });
    const { file, f } = make(form1702RT, ctx);
    expect(file.fileName).toBe("12345678900000-1702RTv2018C-122026.xml");
    expect(f).toMatchObject({
      txtPg1Pt1I6TIN4: "00000", BranchMaskP1: "00000", txtPg2Pt4I27Sales: "1,000,000", txtPg2Pt4I34OrdinaryAllowable: "300,000", txtPg2Pt4I39NetTaxable: "700,000", txtPg2Pt4I41IncomeTaxDue: "175,000",
      txtPg2Pt4I48CreditableTaxWithheldFromPrevious: "700", txtPg2Pt4I49CreditableTaxWithheldFor4thQuarter: "300", txtPg1Pt2I21TotalAmount: "174,000", txtPg3Sc1I11Rental: "120,000", txtPg3Sc1I13Salaries: "150,000", txtPg3Sc1I17dC2: "30,000", txtPg3Sc1I18TotalOrdinaryAllowable: "300,000", txtPg4RegisteredName: "SAMPLE TRADING, INC.",
    });
  });

  const annual = (form: string, inputs: Record<string, string>) => ctxFor({ form, ...YEAR, client: juan, inputs: { quarterly_payments: "0", ...inputs }, documents: [sale({ month: "2026-02", total: 900_000 }), cwt("2026-05", 700), cwt("2026-12", 300)] });

  it("1701A: the 8% rate and the OSD columns", () => {
    const eight = make(form1701, annual("1701A", { regime: "8pct", has_compensation_income: "no" }));
    expect(eight.file.fileName).toBe("11122233300001-1701A-122026.xml");
    expect(eight.f).toMatchObject({ optTaxRate_2: "true", txt47A: "900,000.00", txt54A: "250,000.00", txt56A: "52,000.00", txt59A: "700.00", txt60A: "300.00", txt29A: "51,000.00", txt36A: "0" });
    const osd = make(form1701, annual("1701A", { regime: "graduated_osd", has_compensation_income: "no" }));
    expect(osd.f).toMatchObject({ optTaxRate_1: "true", txt36A: "900,000.00", txt39A: "360,000.00", txt40A: "540,000.00", txt47A: "0" });
    expect(osd.f.txt20A).toBe(osd.f.txt46A);
  });

  it("1701: itemized deductions, and page headings on every page", () => {
    const { file, f, result } = make(form1701, { ...annual("1701", { regime: "graduated_itemized", has_compensation_income: "no" }), ledger: books(900_000) });
    expect(file.fileName).toBe("11122233300001-1701v2018-122026.xml");
    expect(f).toMatchObject({ txtPg1I4BranchCode: "00001", txtPg2IShed3_8A: "900,000.00", txtPg2IShed3_13A: "300,000.00", txtPg2IShed3_24A: "600,000.00", txtPg3IShed4_11A: "120,000.00", txtPg3IShed4_17dA: "30,000.00", txtPg3IShed4_18A: "300,000.00", txtPg4IPart7_3A: "700.00", txtPg4IPart7_4A: "300.00", txtPg4mTaxpayerName: "PEÑA", rdoPg1I21AMethodDeductionI: "true" });
    expect(inCentavos(f.txtPg1I31ATotalAmtPyble)).toBe(worksheetTotal(result));
  });

  it("1701 on the 8% rate has no file yet", () => {
    const ctx = annual("1701", { regime: "8pct", has_compensation_income: "no" });
    expect(problemOf(ctx, form1701.compute(ctx))).toMatch(/8% rate/);
  });
});

describe("a worksheet the file cannot follow", () => {
  const ctx = ctxFor({ form: "2551Q", ...Q1, client: corp, documents: [sale({ month: "2026-01", total: 200_000 })] });
  const without = (r: WorksheetResult, key: string): WorksheetResult => ({ ...r, sections: r.sections.map((s) => ({ ...s, lines: s.lines.filter((l) => l.key !== key) })) });

  it("is refused when a line is missing (saved in an older layout) rather than left at zero", () => {
    expect(problemOf(ctx, without(form2551Q.compute(ctx), "surcharge"))).toMatch(/older layout/);
  });

  it("is refused when the total payable would differ", () => {
    const taxed = ctxFor({ form: "1702Q", ...Q1, client: corp, inputs: { deduction: "osd", corporate_rate: "regular" }, documents: [sale({ month: "2026-02", total: 1_000_000 })] });
    const r = form1702Q.compute(taxed);
    for (const s of r.sections) for (const l of s.lines) if (l.key === "total_amount_payable") l.amount = 100;
    expect(problemOf(taxed, r)).toMatch(/150,000.00 payable but the worksheet 1.00/);
  });

  it("is refused without a TIN, which names the file", () => {
    expect(problemOf({ ...ctx, client: { ...ctx.client, tin: null } }, form2551Q.compute(ctx))).toMatch(/TIN/);
  });
});

it("covers every form with a layout", () => {
  const covered: EbirForm[] = ["0619-E", "1601-C", "1601-EQ", "1604-C", "2550Q", "2551Q", "1701Q", "1702Q", "1701", "1701A", "1702-RT"];
  expect(Object.keys(LAYOUTS).sort()).toEqual([...covered].sort());
});
