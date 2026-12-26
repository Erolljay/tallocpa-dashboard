/**
 * The Excel lists of the SLS, SLP, QAP and SAWT, laid out as the BIR's own programs export
 * them (Owner, 25 December 2026): RELIEF for the sales and purchases, the Alphalist Data
 * Entry program for the QAP and SAWT. The SLS, SLP and QAP follow exports the Owner has on
 * file; no SAWT export was at hand, so that one follows the export steps in the Alphalist
 * Data Entry program itself.
 *
 * This file only describes the sheets, from the same rows as the DAT and CSV files, so it
 * can be tested without a workbook; bir-xlsx.ts writes them.
 */
import type { AttachmentFile, Centavos } from "./types";

/** Text, a date ("YYYY-MM-DD"), a plain number, a tax rate in percent, or an amount in centavos. */
export type BirCell = string | { date: string } | { number: number } | { rate: number } | { amount: Centavos };

export interface BirColumn {
  /** Rows 10 to 14 of the sheet: the month band, three lines of heading, and the column number. */
  heading: [band: string, line1: string, line2: string, line3: string, number: string];
  wide?: boolean;
  /** Added up on the Grand Total row. */
  total?: boolean;
  /** Columns this one adds up on every row (its formula), by position from 0. */
  sumOf?: number[];
}

export interface BirSheet {
  name: string;
  /** Column A from row 1; blank lines count. */
  title: string[];
  columns: BirColumn[];
  rows: BirCell[][];
  /** RELIEF leaves space under the last row; the alphalist rules lines of dashes around the rows. */
  style: "relief" | "alphalist";
}

export interface SheetLayout {
  firstRow: number;
  totalRow: number;
  endRow: number;
}

/** Where the BIR's programs put the rows, the grand total and "END OF REPORT". */
export function sheetLayout(sheet: Pick<BirSheet, "style" | "rows">): SheetLayout {
  const n = sheet.rows.length;
  return sheet.style === "relief" ? { firstRow: 15, totalRow: 17 + n, endRow: 19 + n } : { firstRow: 16, totalRow: 17 + n, endRow: 19 + n };
}

/** Centavos of an amount cell; 0 for any other. */
export const centavosOf = (cell: BirCell): Centavos => (typeof cell === "object" && "amount" in cell ? cell.amount : 0);

/** The Grand Total of each totalled column, by position; null for the others. */
export const columnTotals = (sheet: BirSheet): (Centavos | null)[] => sheet.columns.map((c, i) => (c.total ? sheet.rows.reduce((s, r) => s + centavosOf(r[i]), 0) : null));

/** Columns A to F of the alphalists: who, and what the payment was for. */
export const ALPHALIST_PARTY_COLUMNS: BirColumn[] = [
  { heading: ["", "SEQ", "NO", "", "(1)"] },
  { heading: ["", "TAXPAYER", "IDENTIFICATION", "NUMBER", "(2)"] },
  { heading: ["", "CORPORATION", "(Registered Name)", "", "(3)"], wide: true },
  { heading: ["", "INDIVIDUAL", "(Last Name, First Name, Middle Name)", "", "(4)"], wide: true },
  { heading: ["", "ATC CODE", "", "", "(5)"] },
  { heading: ["", "NATURE OF PAYMENT", "", "", ""], wide: true },
];

/** The download of an Excel list; the route writes the workbook. */
export const xlsxFile = (name: string, sheets: BirSheet[]): AttachmentFile => ({
  fileName: `${name}.xlsx`,
  contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  body: "",
  sheets,
});

export const amounts = (...values: Centavos[]): BirCell[] => values.map((amount) => ({ amount }));
