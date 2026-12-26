import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { birWorkbook } from "./bir-xlsx";
import { ctxFor, doc, sale } from "./forms/business/testing";
import { form2550Q } from "./forms/business/vat";
import { form1601EQ } from "./forms/withholding/form-1601eq";
import type { FormModule, WorksheetContext } from "./types";

async function read(form: FormModule, ctx: WorksheetContext, kind: string) {
  const sheets = form.attachments!(ctx, form.compute(ctx)).find((a) => a.kind === kind)!.build().sheets!;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await birWorkbook(sheets)).buffer);
  return wb;
}

describe("the BIR-style workbooks", () => {
  it("places the SLS where RELIEF does, with formulas for the grand total", async () => {
    const ctx = ctxFor({
      form: "2550Q", periodStart: "2026-01-01", periodEnd: "2026-03-31", client: { name: "Sample Trading", tin: "123-456-789-00000", vatRegistered: true },
      documents: [sale({ month: "2026-01", partyName: "Alpha Builders Inc.", partyTin: "111-222-333-00000", total: 22_400 }), sale({ month: "2026-02", partyName: "Walk-in", total: 11_200 })],
    });
    const ws = (await read(form2550Q, ctx, "sls_xlsx")).getWorksheet("SLS")!;
    expect([ws.getCell("A1").value, ws.getCell("F12").value, ws.getCell("K14").value]).toEqual(["SALES TRANSACTION", "GROSS SALES", "(11)"]);
    expect([ws.getCell("A15").value, ws.getCell("B15").value, ws.getCell("F15").value]).toEqual([new Date("2026-01-31T00:00:00Z"), "111-222-333", 20_000]);
    expect([ws.getCell("B16").value, ws.getCell("C16").value]).toEqual([null, "VARIOUS CUSTOMERS"]);
    expect([ws.getCell("A19").value, ws.getCell("A21").value]).toEqual(["Grand Total :", "END OF REPORT"]);
    expect(ws.getCell("F19").value).toEqual({ formula: "SUM(F15:F16)", result: 30_000 });
    expect([ws.getCell("F15").numFmt, ws.getCell("F19").font.bold, ws.getCell("F15").font.bold ?? false]).toEqual(["###,###,###,##0.00", true, false]);
  });

  it("writes a quarter's SAWT on one sheet, headed by its form, with bold headings", async () => {
    const c = (month: string, atc: string, total: number, withholding: number) => doc("bir_2307_received", { month, partyName: "City Agency", partyTin: "555-666-777-00000", atc, total, withholding });
    const ctx = ctxFor({
      form: "2550Q", periodStart: "2026-10-01", periodEnd: "2026-12-31", client: { name: "Sample Trading", tin: "123-456-789-00000", vatRegistered: true },
      documents: [c("2026-10", "WV010", 10_000, 500), c("2026-11", "WV010", 6_000, 300), c("2026-12", "WV020", 4_000, 200), c("2026-12", "WC158", 10_000, 100)],
    });
    const wb = await read(form2550Q, ctx, "sawt_xlsx");
    expect(wb.worksheets.map((w) => w.name)).toEqual(["SAWT"]);
    const ws = wb.worksheets[0];
    expect([ws.getCell("A1").value, ws.getCell("A3").value]).toEqual(["BIR FORM 2550Q", "FOR THE QUARTER ENDING DECEMBER, 2026"]);
    for (const k of ["A1", "A2", "A3", "A7", "A11", "E11", "I11", "I14", "I19"]) expect([k, ws.getCell(k).font.bold]).toEqual([k, true]);
    expect([16, 17].map((r) => ["A", "E", "G", "I"].map((c) => ws.getCell(`${c}${r}`).value))).toEqual([[1, "WV010", 16_000, 800], [2, "WV020", 4_000, 200]]);
    expect([ws.getCell("A19").value, ws.getCell("I19").value, ws.getCell("A21").value]).toEqual(["Grand Total :", { formula: "SUM(I16:I17)", result: 1_000 }, "END OF REPORT"]);
  });

  it("places the QAP where the Alphalist Data Entry program does", async () => {
    const ctx = ctxFor({
      form: "1601-EQ", periodStart: "2026-01-01", periodEnd: "2026-03-31", client: { name: "Sample Trading", tin: "123-456-789-00000" },
      documents: [doc("bir_2307_issued", { month: "2026-01", partyName: "Lessor Realty Inc.", partyTin: "333-444-555-00000", atc: "WC100", total: 10_000, withholding: 500 })],
    });
    const ws = (await read(form1601EQ, ctx, "qap_xlsx")).getWorksheet("QAP")!;
    expect([ws.getCell("G10").value, ws.getCell("P10").value, ws.getCell("Q14").value]).toEqual(["1ST MONTH OF THE QUARTER", "TOTAL FOR THE QUARTER", "(16)"]);
    expect([ws.getCell("A15").value, ws.getCell("A16").value, ws.getCell("H16").value, ws.getCell("K16").value]).toEqual(["-".repeat(30), 1, 5, 0]);
    expect(ws.getCell("P16").value).toEqual({ formula: "G16+J16+M16", result: 10_000 });
    expect(ws.getCell("Q18").value).toEqual({ formula: "SUM(Q16:Q16)", result: 500 });
    expect([ws.getCell("O19").value, ws.getCell("P19").value, ws.getCell("A20").value]).toEqual([null, "=".repeat(18), "END OF REPORT"]);
  });
});
