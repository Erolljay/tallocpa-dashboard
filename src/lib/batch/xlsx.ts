/**
 * The batch upload workbook (B1), server side with exceljs. The template (Owner, 9 December
 * 2026) checks itself before it is uploaded:
 *   - Instructions
 *   - the register sheet: one row per invoice, the lean columns of `templateColumns`, a hint
 *     row under the headers, cell checks (dates, amounts of zero or more, ATCs, Y/N, account
 *     and TIN dropdowns), the party's name looked up from its TIN, and a Check column that
 *     shows OK or the row's first problem
 *   - Parties: the client's customers (or suppliers) already on file, one row per TIN; a new
 *     one is added here once and then picked by TIN on the register sheet
 *   - Accounts: the client's chart, which feeds the account dropdowns
 *   - a hidden Lists sheet
 * Reading it back matches columns by header (so they may be reordered), takes each row's
 * party from the Parties sheet by TIN, skips blank rows, and still reads the earlier
 * template (party details on the row).
 */
import ExcelJS from "exceljs";
import { colLetter, XLSX_TYPE } from "@/lib/payroll/register-xlsx";
import { partyKey } from "@/lib/parties/tin";
import { WALK_IN_NAME } from "@/lib/parties/walk-in";
import { accountLabel, BATCH_KINDS, knownColumns, templateColumns, type BatchAccount, type BatchKind, type ColumnGroup, type RawRow, type SheetParty, type TemplateLayout } from "./register";

export { XLSX_TYPE };
const BRAND = "FF1F4E78";
const GROUP_COLORS: Record<ColumnGroup | "check", string> = {
  id: BRAND,
  party: "FF00695C",
  account: "FF455A64",
  amounts: "FF2E7D32",
  withholding: "FFB71C1C",
  payment: "FF6A1B9A",
  check: "FF616161",
};
const AUTO_FILL = "FFF1F3F4";
const HEADER_ROW = 1;
const HINT_ROW = 2;
const FIRST_ROW = 3;
// 500 rows a file: posting is one statement, which the API stops at 8 seconds (a 2,000-row
// file took 20 on a test database). A larger register goes in several files.
const LAST_ROW = 502;
export const MAX_ROWS = LAST_ROW - FIRST_ROW + 1;
/** Rows prepared with dropdowns, checks and formulas; more rows may be typed below. */
const FORMATTED_ROWS = 500;
/** Blank rows left on the Parties sheet for new customers or suppliers. */
const NEW_PARTY_ROWS = 300;
export const PARTIES_SHEET = "Parties";
const PARTY_HEADERS = ["TIN", "Type", "Registered name", "Last name", "First name", "Middle name", "Address (with ZIP code)", "Name used"] as const;

export const sheetName = (kind: BatchKind) => (kind === "sales" ? "Sales" : "Purchases");

/** A customer or supplier listed on the template's Parties sheet. */
export interface TemplateParty {
  /** 123-456-789-00000 */
  tin: string;
  kind: "individual" | "non_individual";
  registeredName: string | null;
  lastName: string | null;
  firstName: string | null;
  middleName: string | null;
  address: string | null;
}

export interface TemplateInput {
  kind: BatchKind;
  clientName: string;
  accounts: BatchAccount[];
  layout: TemplateLayout;
  parties: TemplateParty[];
}

export async function buildBatchTemplate(input: TemplateInput): Promise<Buffer> {
  const { kind, clientName, accounts, layout, parties } = input;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Tallo CPA OS";
  wb.calcProperties.fullCalcOnLoad = true;
  const cols = templateColumns(kind, layout);
  const sales = kind === "sales";
  const party = sales ? "customer" : "supplier";

  const instr = wb.addWorksheet("Instructions");
  instr.getColumn(1).width = 110;
  const t = instr.addRow([`${BATCH_KINDS[kind]}: ${clientName}`]);
  t.font = { bold: true, size: 14, color: { argb: BRAND } };
  for (const line of [
    "",
    `One row per ${sales ? "sales invoice" : "purchase invoice or official receipt"}, on the "${sheetName(kind)}" sheet. Row 2 shows what each column takes; enter data from row 3.`,
    `1. The ${party}: pick its TIN from the dropdown; the name fills in from the "${PARTIES_SHEET}" sheet. A new ${party}: add one row for it on the ${PARTIES_SHEET} sheet first (TIN, type, name, address), then pick it.${sales ? ` A sale with no TIN is "${WALK_IN_NAME}": leave the TIN blank.` : ""}`,
    "   Business: the registered name. Individual: last, first and middle name. The SLS, SLP, QAP and SAWT need them with the TIN.",
    layout.vat
      ? sales
        ? "2. Amounts as on the invoice: VATable sales include VAT (the OS takes 12/112 as output VAT); VAT-exempt and zero-rated sales apart. Amounts are after any SC/PWD discount."
        : "2. Amounts as on the invoice: capital goods, other goods and services include VAT (the OS takes 12/112 as input VAT); one receipt may have all three. Zero-rated and VAT-exempt apart; a non-VAT supplier goes under VAT-exempt."
      : `2. Amount: the invoice amount. The client is not VAT-registered, so no VAT is separated (Non-VAT ${sales ? "Sales" : "Purchases"}).`,
    "3. Account title is optional: leave it blank and the reviewer chooses it before posting. The Accounts sheet lists the client's chart.",
    sales
      ? "4. Withholding: the CWT the customer withheld, with its ATC (e.g. WC158). Collected same day: Y for a cash sale, N for a charge sale."
      : "4. Withholding: the EWT withheld from the supplier, with its ATC (e.g. WC120). Paid same day: Y for a cash purchase, N for a purchase on account.",
    '5. The Check column shows OK, or the first problem of the row. Fix every row until it shows OK, then upload the file.',
    "Dates as YYYY-MM-DD (or an Excel date). Amounts in pesos, without the peso sign; blank means zero.",
    `At most ${MAX_ROWS} rows a file. A larger register goes in several files (for example one per week or per half-month).`,
    "After upload every row is checked again and the file goes for review; nothing posts until a reviewer posts it.",
    "Rows dated before the client's books start go to the register only (for the BIR lists and worksheets), not to the ledger.",
  ])
    instr.addRow([line]).alignment = { wrapText: true };

  // Register sheet.
  const ws = wb.addWorksheet(sheetName(kind));
  const lookupAt = cols.findIndex((c) => c.kind === "lookup") + 1;
  ws.views = [{ state: "frozen", ySplit: HINT_ROW, xSplit: lookupAt }];
  const checkAt = cols.length + 1;
  ws.columns = [...cols.map((c) => ({ key: c.key, width: c.width ?? 14 })), { key: "check", width: 28 }];
  const head = ws.getRow(HEADER_ROW);
  const hint = ws.getRow(HINT_ROW);
  const headerCell = (n: number, text: string, hintText: string, color: string) => {
    const h = head.getCell(n);
    h.value = text;
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    h.alignment = { wrapText: true, vertical: "middle" };
    const s = hint.getCell(n);
    s.value = hintText;
    s.font = { italic: true, size: 9, color: { argb: "FF666666" } };
    s.alignment = { wrapText: true };
  };
  cols.forEach((c, i) => headerCell(i + 1, c.header, c.hint, GROUP_COLORS[c.group ?? "id"]));
  headerCell(checkAt, "Check", "OK, or the row's first problem", GROUP_COLORS.check);
  head.height = 30;
  hint.height = 24;

  // Parties sheet: the client's parties, then blank rows for new ones.
  const ps = wb.addWorksheet(PARTIES_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  ps.columns = [{ width: 19 }, { width: 12 }, { width: 34 }, { width: 16 }, { width: 16 }, { width: 14 }, { width: 40 }, { width: 34 }];
  PARTY_HEADERS.forEach((h, i) => {
    const cell = ps.getRow(1).getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: i === 7 ? GROUP_COLORS.check : GROUP_COLORS.party } };
  });
  const sorted = [...parties].sort((a, b) => partyName(a).localeCompare(partyName(b)));
  sorted.forEach((p, i) => {
    const r = ps.getRow(2 + i);
    r.getCell(1).value = p.tin;
    r.getCell(2).value = p.kind === "individual" ? "Individual" : "Business";
    r.getCell(3).value = p.kind === "individual" ? null : p.registeredName;
    r.getCell(4).value = p.kind === "individual" ? p.lastName : null;
    r.getCell(5).value = p.kind === "individual" ? p.firstName : null;
    r.getCell(6).value = p.kind === "individual" ? p.middleName : null;
    r.getCell(7).value = p.address;
  });
  const partyLast = 1 + sorted.length + NEW_PARTY_ROWS;
  for (let r = 2; r <= partyLast; r++) {
    const tin = ps.getCell(`A${r}`);
    tin.numFmt = "@";
    tin.dataValidation = { type: "custom", allowBlank: true, formulae: [`COUNTIF($A$2:$A$${partyLast},A${r})=1`], showErrorMessage: true, errorStyle: "stop", errorTitle: "TIN already listed", error: "This TIN is already on the Parties sheet." };
    ps.getCell(`B${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ["Lists!$A$1:$A$2"], showErrorMessage: true, errorStyle: "stop", error: "Business or Individual." };
    const name = ps.getCell(`H${r}`);
    name.value = { formula: `IF(A${r}="","",IF(B${r}="Individual",TRIM(E${r}&" "&F${r}&" "&D${r}),C${r}))` };
    name.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AUTO_FILL } };
  }

  const acc = wb.addWorksheet("Accounts");
  acc.columns = [{ header: "Account", key: "a", width: 44 }, { header: "Type", key: "t", width: 14 }];
  acc.getRow(1).font = { bold: true };
  for (const a of accounts) acc.addRow([accountLabel(a), a.type]);
  const lists = wb.addWorksheet("Lists", { state: "veryHidden" });
  lists.getCell("A1").value = "Business";
  lists.getCell("A2").value = "Individual";
  lists.getCell("B1").value = "Y";
  lists.getCell("B2").value = "N";

  const accRange = `Accounts!$A$2:$A$${Math.max(2, accounts.length + 1)}`;
  const tinRange = `${PARTIES_SHEET}!$A$2:$A$${partyLast}`;
  const at = (key: string) => {
    const i = cols.findIndex((c) => c.key === key);
    return i < 0 ? null : colLetter(i + 1);
  };
  const amountKeys = cols.filter((c) => c.group === "amounts" && c.key !== "discount").map((c) => c.key);
  for (let r = FIRST_ROW; r < FIRST_ROW + FORMATTED_ROWS; r++) {
    cols.forEach((c, i) => {
      const cell = ws.getCell(`${colLetter(i + 1)}${r}`);
      if (c.kind === "account") cell.dataValidation = { type: "list", allowBlank: true, formulae: [accRange], showErrorMessage: true, errorStyle: "warning", error: "Pick an account from the dropdown." };
      if (c.kind === "yn") cell.dataValidation = { type: "list", allowBlank: true, formulae: ["Lists!$B$1:$B$2"], showErrorMessage: true, errorStyle: "stop", error: "Y or N." };
      if (c.kind === "tin") {
        cell.numFmt = "@";
        cell.dataValidation = { type: "list", allowBlank: true, formulae: [tinRange], showErrorMessage: true, errorStyle: "stop", errorTitle: `${sales ? "Customer" : "Supplier"} not listed`, error: `Pick the TIN from the dropdown. A new ${party}: add it on the ${PARTIES_SHEET} sheet first.` };
      }
      if (c.kind === "date") {
        cell.numFmt = "yyyy-mm-dd";
        cell.dataValidation = { type: "date", operator: "greaterThan", allowBlank: true, formulae: [new Date(Date.UTC(2000, 0, 1))], showErrorMessage: true, errorStyle: "stop", error: "Enter a date (YYYY-MM-DD)." };
      }
      if (c.kind === "amount") {
        cell.numFmt = "#,##0.00";
        cell.dataValidation = { type: "decimal", operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, errorStyle: "stop", error: "An amount of zero or more, without the peso sign." };
      }
      if (c.key === "atc") cell.dataValidation = { type: "textLength", operator: "equal", allowBlank: true, formulae: [5], showErrorMessage: true, errorStyle: "warning", error: "An ATC looks like WC158." };
      if (c.kind === "lookup") {
        const tin = `${at("party_tin")}${r}`;
        const date = `${at("date")}${r}`;
        const found = `IFERROR(VLOOKUP(${tin},${PARTIES_SHEET}!$A$2:$H$${partyLast},8,FALSE),"Not on the Parties sheet")`;
        cell.value = { formula: sales ? `IF(${tin}="",IF(${date}="","","${WALK_IN_NAME}"),${found})` : `IF(${tin}="","",${found})` };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AUTO_FILL } };
      }
    });
    ws.getCell(`${colLetter(checkAt)}${r}`).value = { formula: checkFormula(r, kind, at, amountKeys, tinRange) };
  }
  const checkCol = colLetter(checkAt);
  ws.addConditionalFormatting({
    ref: `${checkCol}${FIRST_ROW}:${checkCol}${FIRST_ROW + FORMATTED_ROWS - 1}`,
    rules: [
      { type: "expression", priority: 1, formulae: [`AND(${checkCol}${FIRST_ROW}<>"",${checkCol}${FIRST_ROW}<>"OK")`], style: { font: { color: { argb: "FF9C0006" } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFFFC7CE" } } } },
      { type: "expression", priority: 2, formulae: [`${checkCol}${FIRST_ROW}="OK"`], style: { font: { color: { argb: "FF006100" } }, fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFC6EFCE" } } } },
    ],
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

const partyName = (p: TemplateParty) => (p.kind === "individual" ? `${p.lastName ?? ""} ${p.firstName ?? ""}` : (p.registeredName ?? "")).trim();

/** The Check column: "" for a blank row, else the first problem, else OK. */
function checkFormula(r: number, kind: BatchKind, at: (key: string) => string | null, amountKeys: string[], tinRange: string): string {
  const cell = (k: string) => {
    const l = at(k);
    return l ? `${l}${r}` : null;
  };
  const date = cell("date")!;
  const number = cell("number")!;
  const tin = cell("party_tin")!;
  const total = `SUM(${amountKeys.map(cell).join(",")})`;
  const wh = cell("withholding")!;
  const atc = cell("atc")!;
  const vw = cell("vat_withheld");
  const disc = cell("discount");
  const exempt = cell("vat_exempt") ?? cell("amount");
  const checks: [string, string][] = [
    [`${date}=""`, "No date"],
    [`${number}=""`, kind === "sales" ? "No invoice no." : "No invoice / OR no."],
    ...(kind === "purchases" ? ([[`${tin}=""`, "No supplier TIN"]] as [string, string][]) : []),
    [`AND(${tin}<>"",ISNA(MATCH(${tin},${tinRange},0)))`, "TIN not on the Parties sheet"],
    [`${total}=0`, "No amount"],
    [`AND(N(${wh})>0,${atc}="")`, "Give the ATC of the withholding"],
    [`AND(${atc}<>"",N(${wh})=0)`, "Give the amount withheld"],
    [`N(${wh})${vw ? `+N(${vw})` : ""}>${total}`, "Withheld more than the total"],
    ...(disc && exempt ? ([[`AND(N(${disc})>0,N(${exempt})=0)`, "The SC/PWD discount goes with exempt sales"]] as [string, string][]) : []),
  ];
  const blank = `COUNTA(${date},${number},${tin})+${total}=0`;
  return `IF(${blank},"",${checks.reduceRight((rest, [cond, msg]) => `IF(${cond},"${msg}",${rest})`, '"OK"')})`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return v.trim();
  if (typeof v === "boolean") return v ? "Y" : "N";
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((p) => p.text).join("").trim();
    if ("text" in v) return String(v.text).trim();
  }
  return String(v).trim();
}

/** The Parties sheet as typed, by TIN (123-456-789-…); null when the workbook has none. */
function readParties(wb: ExcelJS.Workbook): Map<string, SheetParty> | null {
  const ps = wb.getWorksheet(PARTIES_SHEET);
  if (!ps) return null;
  const at = new Map<string, number>();
  ps.getRow(1).eachCell((cell, n) => at.set(norm(cellText(cell.value)), n));
  const col = (h: string) => at.get(norm(h)) ?? 0;
  const out = new Map<string, SheetParty>();
  ps.eachRow((row, n) => {
    if (n === 1) return;
    const get = (h: string) => (col(h) ? cellText(row.getCell(col(h)).value) : "");
    const tin = partyKey(get("TIN"));
    if (!tin || out.has(tin)) return;
    out.set(tin, {
      kind: get("Type") || "Business",
      name: get("Registered name"),
      last: get("Last name"),
      first: get("First name"),
      middle: get("Middle name"),
      address: get("Address (with ZIP code)") || get("Address"),
    });
  });
  return out;
}

/** Reads the register sheet back; columns are found by their header. */
export async function readBatch(buf: ArrayBuffer, kind: BatchKind): Promise<{ rows: RawRow[] } | { error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    return { error: "The file could not be read as an Excel workbook (.xlsx)." };
  }
  const cols = knownColumns(kind);
  const ws = wb.getWorksheet(sheetName(kind)) ?? wb.worksheets.find((w) => w.state === "visible" && w.name !== "Instructions" && w.name !== PARTIES_SHEET);
  if (!ws) return { error: `The workbook has no "${sheetName(kind)}" sheet.` };

  const byHeader = new Map(cols.map((c) => [norm(c.header), c.key]));
  const at = new Map<number, string>();
  ws.getRow(HEADER_ROW).eachCell((cell, n) => {
    const k = byHeader.get(norm(cellText(cell.value)));
    if (k) at.set(n, k);
  });
  const keys = new Set(at.values());
  const missing = ["date", "number"].filter((k) => !keys.has(k)).map((k) => cols.find((c) => c.key === k)!.header);
  if (missing.length) return { error: `This is not the ${BATCH_KINDS[kind].toLowerCase()} template: no ${missing.join(", ")} column. Download the template from this page.` };
  // The lean template takes the party from the Parties sheet; the earlier one has it on the row.
  const parties = keys.has("party_name") || keys.has("party_last_name") ? null : readParties(wb);
  if (!parties && !keys.has("party_name") && !keys.has("party_last_name")) return { error: `The workbook has no "${PARTIES_SHEET}" sheet. Download the template from this page.` };

  const rows: RawRow[] = [];
  const hints = new Set(cols.map((c) => norm(c.hint)).concat(templateHints(kind)));
  ws.eachRow((row, n) => {
    if (n <= HEADER_ROW) return;
    const cells: Record<string, string> = {};
    for (const [col, key] of at) cells[key] = cellText(row.getCell(col).value);
    const values = Object.values(cells).filter(Boolean);
    if (values.length === 0) return;
    // The hint row of the template.
    if (n === HINT_ROW && values.every((v) => hints.has(norm(v)))) return;
    const tin = partyKey(cells.party_tin);
    rows.push(parties ? { line: n, cells, party: tin ? (parties.get(tin) ?? null) : null } : { line: n, cells });
  });
  if (rows.length > MAX_ROWS) return { error: `The file has ${rows.length} rows; upload at most ${MAX_ROWS} at a time.` };
  return { rows };
}

const templateHints = (kind: BatchKind) =>
  [true, false].flatMap((vat) => [true, false].flatMap((pos) => templateColumns(kind, { vat, pos }).map((c) => norm(c.hint))));
