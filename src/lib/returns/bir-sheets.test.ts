import { describe, expect, it } from "vitest";
import { columnTotals, sheetLayout, type BirSheet } from "./bir-sheets";
import { topDatFiles } from "./dat-files";
import { ctxFor, doc, purchase, sale } from "./forms/business/testing";
import { form2550Q } from "./forms/business/vat";
import { form1601EQ } from "./forms/withholding/form-1601eq";
import type { FormModule, WorksheetContext } from "./types";

const files = (form: FormModule, ctx: WorksheetContext) => Object.fromEntries(form.attachments!(ctx, form.compute(ctx)).map((a) => [a.kind, a.build()]));
const centavos = (s: string) => Math.round(Number(s) * 100);
/** The amounts of a DAT line, from field `from` (counted from 1), `count` of them. */
const fields = (line: string, from: number, count: number) => line.match(/("[^"]*"|[^,]*)(,|$)/g)!.map((v) => v.replace(/,$/, "")).slice(from - 1, from - 1 + count).map(centavos);
const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
/** The last figures of the CSV's Grand Total line. */
const csvTotals = (body: string, n: number) => body.split("\r\n").find((l) => l.includes("Grand Total :"))!.split(",").slice(-n).map(centavos);
const totals = (s: BirSheet) => columnTotals(s).filter((v): v is number => v !== null);
const header = (s: BirSheet) => s.columns.map((c) => c.heading.filter(Boolean).join(" "));

const vat = ctxFor({
  form: "2550Q", periodStart: "2026-01-01", periodEnd: "2026-03-31",
  client: { name: "Sample Trading", tin: "123-456-789-00000", vatRegistered: true, registeredAddress: "Iloilo City" },
  documents: [
    sale({ month: "2026-01", partyName: "Walk-in", total: 11_200 }),
    sale({ month: "2026-01", partyName: "Alpha Builders Inc.", partyTin: "111-222-333-00000", total: 22_400 }),
    sale({ month: "2026-02", partyName: "Beta Supply Corp.", partyTin: "222-333-444-00000", total: 5_601.01 }),
    purchase({ month: "2026-01", partyName: "Gamma Hardware", partyTin: "333-444-555-00000", vatable: 3_000, vat: 360, total: 3_360, vatableGoods: 1_000, vatableCapital: 2_000 }),
    purchase({ month: "2026-03", partyName: "Delta Paper Co.", partyTin: "444-555-666-00000", vatable: 1_000.5, vat: 120.06, vatExempt: 50, total: 1_170.56, vatableServices: 1_000.5 }),
    doc("bir_2307_received", { month: "2026-01", partyName: "City Agency", partyTin: "555-666-777-00000", atc: "WV010", total: 20_000, withholding: 1_000 }),
    doc("bir_2307_received", { month: "2026-02", partyName: "City Agency", partyTin: "555-666-777-00000", atc: "WV010", total: 4_000, withholding: 200 }),
  ],
});
const f = files(form2550Q, vat);

describe("the SLS and SLP Excel lists", () => {
  it("add up to the same totals as the DAT files and the CSV", () => {
    const sls = f.sls_xlsx.sheets![0];
    // DAT header: exempt, zero-rated, taxable, output tax.
    const [exempt, zero, taxable, tax] = [f["sls_dat_2026-01"], f["sls_dat_2026-02"]].map((d) => fields(d.body.split("\r\n")[0], 11, 4)).reduce(add);
    expect(totals(sls)).toEqual([exempt + zero + taxable, exempt, zero, taxable, tax, taxable + tax]);
    expect(totals(sls)).toEqual(csvTotals(f.sls_csv.body, 6));

    const slp = f.slp_xlsx.sheets![0];
    // DAT header: exempt, zero-rated, services, capital goods, other goods, input tax.
    const [ex, zr, services, capital, other, input] = [f["slp_dat_2026-01"], f["slp_dat_2026-03"]].map((d) => fields(d.body.split("\r\n")[0], 11, 6)).reduce(add);
    const net = services + capital + other;
    expect([ex, services, capital, other, input]).toEqual([5_000, 100_050, 200_000, 100_000, 48_006]);
    expect(totals(slp)).toEqual([ex + zr + net, ex, zr, net, services, capital, other, input, net + input]);
    expect(totals(slp)).toEqual(csvTotals(f.slp_csv.body, 9));
  });

  it("carry RELIEF's titles and columns, and leave a walk-in's TIN blank", () => {
    const sls = f.sls_xlsx.sheets![0];
    expect(f.sls_xlsx.fileName).toBe("SLS_2026-01_2026-03.xlsx");
    expect(sls.title).toEqual([
      "SALES TRANSACTION", "RECONCILIATION OF LISTING FOR ENFORCEMENT", "", "", "",
      "TIN : 123456789", "OWNER'S NAME: SAMPLE TRADING", "OWNER'S TRADE NAME : SAMPLE TRADING", "OWNER'S ADDRESS: ILOILO CITY",
    ]);
    expect(header(sls)).toEqual([
      "TAXABLE MONTH (1)", "TAXPAYER IDENTIFICATION NUMBER (2)", "REGISTERED NAME (3)", "NAME OF CUSTOMER (Last Name, First Name, Middle Name) (4)", "CUSTOMER'S ADDRESS (5)",
      "AMOUNT OF GROSS SALES (6)", "AMOUNT OF EXEMPT SALES (7)", "AMOUNT OF ZERO RATED SALES (8)", "AMOUNT OF TAXABLE SALES (9)", "AMOUNT OF OUTPUT TAX (10)", "AMOUNT OF GROSS TAXABLE SALES (11)",
    ]);
    expect(sls.rows.find((r) => r[2] === "VARIOUS CUSTOMERS")!.slice(0, 2)).toEqual([{ date: "2026-01-31" }, ""]);
    expect(header(f.slp_xlsx.sheets![0]).slice(-1)).toEqual(["AMOUNT OF GROSS TAXABLE PURCHASE (14)"]);
    expect(sheetLayout(sls)).toEqual({ firstRow: 15, totalRow: 20, endRow: 22 });
  });
});

describe("the SAWT Excel list", () => {
  it("has a sheet for each month's DAT, with the same totals, and the CSV's for the quarter", () => {
    const sheets = f.sawt_xlsx.sheets!;
    expect(sheets.map((s) => [s.name, s.title[2]])).toEqual([["January 2026", "FOR THE MONTH OF JANUARY, 2026"], ["February 2026", "FOR THE MONTH OF FEBRUARY, 2026"]]);
    sheets.forEach((s, i) => expect(totals(s)).toEqual(fields(f[`sawt_dat_2026-0${i + 1}`].body.split("\r\n").at(-2)!, 6, 2)));
    const csv = f.sawt_csv.body.split("\r\n").find((l) => l.startsWith("Grand Total :"))!.split(",");
    expect(sheets.map(totals).reduce(add)).toEqual([centavos(csv[6]), centavos(csv[8])]);
    expect(sheets[0].title[1]).toBe("SUMMARY ALPHALIST OF WITHHOLDING TAXES (SAWT)");
    expect(sheets[0].rows[0]).toEqual([{ number: 1 }, "555-666-777-0000", "CITY AGENCY", "", "WV010", "VAT withholding on purchase of goods (government)", { amount: 2_000_000 }, { rate: 5 }, { amount: 100_000 }]);
  });
});

describe("the QAP Excel list", () => {
  const ewt = (month: string, partyName: string, partyTin: string, atc: string, total: number, withholding: number) => doc("bir_2307_issued", { month, partyName, partyTin, atc, total, withholding });
  const q = files(form1601EQ, ctxFor({
    form: "1601-EQ", periodStart: "2026-01-01", periodEnd: "2026-03-31", client: { name: "Sample Trading", tin: "123-456-789-00000" },
    documents: [
      ewt("2026-01", "Lessor Realty Inc.", "333-444-555-00000", "WC100", 10_000, 500),
      ewt("2026-03", "Lessor Realty Inc.", "333-444-555-00000", "WC100", 10_000, 500),
      ewt("2026-03", "Dela Cruz, Juan", "444-555-666-00000", "WI100", 6_000.5, 300.03),
    ],
  }));

  it("adds each month up to that month's DAT, and the quarter to the CSV", () => {
    const sheet = q.qap_xlsx.sheets![0];
    const [b1, t1, b2, t2, b3, t3, base, tax] = totals(sheet);
    expect([b1, t1]).toEqual(fields(q["qap_dat_2026-01"].body.split("\r\n").at(-2)!, 6, 2));
    expect([b2, t2]).toEqual([0, 0]);
    expect([b3, t3]).toEqual(fields(q["qap_dat_2026-03"].body.split("\r\n").at(-2)!, 6, 2));
    expect([base, tax]).toEqual([b1 + b2 + b3, t1 + t2 + t3]);
    expect([base, tax]).toEqual(csvTotals(q["qap-csv"].body, 2));
  });

  it("puts individuals in their own column and leaves the rate of an empty month at zero", () => {
    const sheet = q.qap_xlsx.sheets![0];
    expect(sheet.title[2]).toBe("FOR THE QUARTER ENDING MARCH, 2026");
    expect(sheet.rows[0].slice(1, 5)).toEqual(["444-555-666-0000", "", "DELA CRUZ, JUAN", "WI100"]);
    expect(sheet.rows[0].slice(6, 9)).toEqual([{ amount: 0 }, { rate: 0 }, { amount: 0 }]);
    expect(sheet.columns.map((c) => c.heading[4]).filter(Boolean)).toEqual(Array.from({ length: 16 }, (_, i) => `(${i + 1})`));
  });
});

it("the Excel lists are at the top of the worksheet with the DAT files", () => {
  const kinds = topDatFiles(form2550Q.attachments!(vat, form2550Q.compute(vat))).map((a) => a.kind);
  expect(kinds).toEqual(["sls_dat_2026-01", "sls_dat_2026-02", "sls_xlsx", "slp_dat_2026-01", "slp_dat_2026-03", "slp_xlsx", "sawt_dat_2026-01", "sawt_dat_2026-02", "sawt_xlsx"]);
});
