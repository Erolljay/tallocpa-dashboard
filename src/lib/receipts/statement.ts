/**
 * Missing receipts, step 1: a bank or card statement pasted or opened as CSV, read in the
 * staff's browser. Pure: nothing is sent or stored (docs/EXPENSE-FINDER.md).
 */
import { toCentavos } from "@/lib/returns/money";
import type { Centavos } from "@/lib/returns/types";

export type StatementKind = "bank" | "card";
export interface PaidLine {
  /** Row number in the statement, from 1: keeps equal lines apart. */
  row: number;
  date: string;
  description: string;
  /** Money out, always positive. */
  amount: Centavos;
}
export type Statement = { lines: PaidLine[]; skipped: number } | { error: string };

/** Splits CSV or tab-separated text into cells; quoted cells may hold the separator and line breaks. */
export function cells(text: string): string[][] {
  const first = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 15).join("\n");
  const sep = first.includes("\t") ? "\t" : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) out.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") endRow();
    else if (ch !== "\r" && ch !== "\ufeff") cell += ch;
  }
  endRow();
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d && y >= 2000 && y < 2100 ? at.toISOString().slice(0, 10) : null;
};
const year = (y: string | undefined, fallback: number) => (y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : fallback);

/** A printed date as YYYY-MM-DD; `fallback` is the year when none is printed. Slashes are month first unless `dayFirst`. */
export function readDate(s: string, dayFirst: boolean, fallback: number): string | null {
  const t = s.trim().replace(/\s+\d{1,2}:\d{2}.*$/, "");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T.*)?$/.exec(t);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?$/.exec(t);
  if (m) return dayFirst ? iso(year(m[3], fallback), +m[2], +m[1]) : iso(year(m[3], fallback), +m[1], +m[2]);
  m = /^([A-Za-z]{3})[A-Za-z]*\.?[\s-]+(\d{1,2})(?:,?[\s-]+(\d{4}|\d{2}))?$/.exec(t);
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(year(m[3], fallback), MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = /^(\d{1,2})[\s-]*([A-Za-z]{3})[A-Za-z]*\.?(?:,?[\s-]*(\d{4}|\d{2}))?$/.exec(t);
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(year(m[3], fallback), MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  return null;
}

const OUT = /debit|withdraw|paid out|money out|charges?$/;
const IN = /credit(?! card)|deposit|paid in|money in/;

/**
 * The payments on a statement. The first rows may be the bank's own heading; the table starts
 * at the row that names a date and an amount. Money out is the Debit / Withdrawal column, or
 * with one Amount column: the negatives on a bank account, the positives on a card.
 */
export function parseStatement(text: string, kind: StatementKind, fallbackYear: number): Statement {
  const table = cells(text);
  const head = table.findIndex((r) => {
    const h = r.map((c) => c.toLowerCase());
    return h.some((c) => /\bdate\b/.test(c) && c.length < 40) && h.some((c) => c.length < 40 && (OUT.test(c) || /amount/.test(c)));
  });
  if (head < 0) return { error: "I could not find the table. Keep the row that names the columns, with a Date column and a Debit, Withdrawal or Amount column." };
  const h = table[head].map((c) => c.toLowerCase());
  const at = (re: RegExp) => h.findIndex((c) => re.test(c));
  const date = at(/\bdate\b/);
  const out = h.findIndex((c, i) => i !== date && OUT.test(c) && !IN.test(c));
  const amount = at(/amount/);
  const type = at(/^(type|dr\/?cr|d\/c|cr\/?dr|debit\/credit)$/);
  const named = at(/description|details|particulars|merchant|payee|transaction(?! date)|remarks|narrative/);
  const about = h.flatMap((c, i) => (/description|details|particulars|merchant|payee|remarks|narrative/.test(c) ? [i] : []));
  const body = table.slice(head + 1);
  const dayFirst = body.some((r) => /^(1[3-9]|2\d|3[01])[-/.]\d{1,2}([-/.]|$)/.test(r[date] ?? ""));

  const read = body.map((r, i) => ({
    row: i + 1,
    date: readDate(r[date] ?? "", dayFirst, fallbackYear),
    description: (about.length ? about.map((c) => r[c]) : [r[named]]).filter(Boolean).join(" ").replace(/\s+/g, " "),
    amount: toCentavos(r[out >= 0 ? out : amount] ?? ""),
    type: type >= 0 ? (r[type] ?? "").toLowerCase() : "",
  }));
  const signed = out < 0 && read.some((r) => (r.amount ?? 0) < 0);
  const lines: PaidLine[] = [];
  let skipped = 0;
  for (const r of read) {
    if (!r.date) {
      // A total or a carried balance has an amount but no date; an unreadable date is counted, so it is not lost silently.
      if (r.amount && !/balance|total/i.test(r.description)) skipped++;
      continue;
    }
    if (!r.amount) continue;
    const paid =
      out >= 0 ? true
      : r.type ? /^(d|dr|debit|withdrawal)/.test(r.type)
      : !signed ? true
      : kind === "bank" ? r.amount < 0 : r.amount > 0;
    if (paid) lines.push({ row: r.row, date: r.date, description: r.description || "No description", amount: Math.abs(r.amount) });
  }
  if (lines.length === 0) return { error: "I found the table but no payments in it. Check that it is the right statement, and if it is a bank account or a card." };
  return { lines, skipped };
}
