/** Writes the BIR-style Excel lists described in bir-sheets.ts (server side, exceljs). */
import ExcelJS from "exceljs";
import { colLetter } from "@/lib/payroll/register-xlsx";
import { centavosOf, columnTotals, sheetLayout, type BirCell, type BirSheet } from "./bir-sheets";

/** The font and number format of the exports on file. */
const FONT = { name: "Aptos Narrow", size: 10 };
const AMOUNT = "###,###,###,##0.00";
const DATE = "mm-dd-yy";

const pesos = (c: number) => c / 100;

function put(cell: ExcelJS.Cell, v: BirCell) {
  if (typeof v === "string") {
    if (v) cell.value = v;
  } else if ("date" in v) {
    cell.value = new Date(`${v.date}T00:00:00Z`);
    cell.numFmt = DATE;
  } else if ("amount" in v) {
    cell.value = pesos(v.amount);
    cell.numFmt = AMOUNT;
  } else if ("rate" in v) {
    cell.value = v.rate;
    cell.numFmt = AMOUNT;
  } else {
    cell.value = v.number;
  }
}

function addSheet(wb: ExcelJS.Workbook, sheet: BirSheet) {
  const ws = wb.addWorksheet(sheet.name);
  const { firstRow, totalRow, endRow } = sheetLayout(sheet);
  const n = sheet.rows.length;
  sheet.columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.wide ? 50.7 : 25.7));
  sheet.title.forEach((line, i) => put(ws.getCell(i + 1, 1), line));
  sheet.columns.forEach((c, i) => c.heading.forEach((h, r) => put(ws.getCell(10 + r, i + 1), h)));

  sheet.rows.forEach((row, r) =>
    row.forEach((v, c) => {
      const cell = ws.getCell(firstRow + r, c + 1);
      put(cell, v);
      const parts = sheet.columns[c].sumOf;
      if (parts) cell.value = { formula: parts.map((p) => `${colLetter(p + 1)}${firstRow + r}`).join("+"), result: pesos(centavosOf(v)) };
    }),
  );

  put(ws.getCell(totalRow, 1), "Grand Total :");
  columnTotals(sheet).forEach((t, i) => {
    if (t === null) return;
    const cell = ws.getCell(totalRow, i + 1);
    const col = colLetter(i + 1);
    cell.value = { formula: `SUM(${col}${firstRow}:${col}${firstRow + n - 1})`, result: pesos(t) };
    cell.numFmt = AMOUNT;
  });
  if (sheet.style === "alphalist") {
    const firstAmount = sheet.columns.findIndex((c) => c.total);
    // The double rule goes under the quarter's totals when there are any, else under every figure.
    const quarter = sheet.columns.some((c) => c.sumOf);
    sheet.columns.forEach((c, i) => {
      put(ws.getCell(firstRow - 1, i + 1), "-".repeat(30));
      if (i >= firstAmount) put(ws.getCell(totalRow - 1, i + 1), "-".repeat(18));
      if (quarter ? c.sumOf : i >= firstAmount) put(ws.getCell(totalRow + 1, i + 1), "=".repeat(18));
    });
  }
  put(ws.getCell(endRow, 1), "END OF REPORT");

  ws.eachRow((row, r) => row.eachCell((cell) => (cell.font = { ...FONT, bold: r <= 14 || r === totalRow || r === endRow })));
}

export async function birWorkbook(sheets: BirSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Tallo CPA OS";
  for (const s of sheets) addSheet(wb, s);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
