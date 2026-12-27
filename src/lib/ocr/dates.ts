/**
 * Dates as printed on Philippine invoices and receipts → "YYYY-MM-DD".
 *
 * OCR copies the date exactly as printed; this decides what it means, so the order
 * and the century are never left to the model. Philippine invoices print dates
 * month first (MM/DD/YYYY, the Owner's note of 27 November 2026), so:
 *   11/27/2026, 11-27-2026, 11.27.26, 11/27/26  → 2026-11-27 (two-digit years are 20xx)
 *   27/11/2026                                 → 2026-11-27 (the first number cannot be a month)
 *   Nov 27, 2026 · 27 Nov 2026 · 27-Nov-26     → 2026-11-27
 *   2026-11-27, 2026/11/27                     → as is
 *   12/14/2026 14:05 · 12/14/26 2:05 PM · Mon 12/14/2026 → the time and weekday are dropped
 * Anything else, or a date that does not exist (02/30/2026), gives null.
 */
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const iso = (y: number, m: number, d: number): string | null => {
  if (y < 1900 || y > 2199 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > last) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : s.length === 4 ? Number(s) : NaN);
const month = (s: string) => MONTHS[s.toLowerCase().replace(/\.$/, "").slice(0, s.toLowerCase().startsWith("sept") ? 4 : 3)];

/** The printed text without its label, time of day and weekday (cash register receipts print them beside the date). */
function clean(raw: string): string {
  return String(raw)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(date|dated)\s*[:.]?\s*/i, "")
    // A time: 14:05, 2:05 PM, 10:32:11, 11:02AM, or ISO's T14:05:22.
    .replace(/(?:T|\s+)?\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:[ap]\.?\s?m\.?)?(?:\s*(?:Z|[+-]\d{2}:?\d{2}))?/gi, " ")
    // A weekday, with or without brackets: (Mon), Mon., Monday,
    .replace(/\(?\b(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\b\.?\)?,?/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;-]+|[\s,;-]+$/g, "");
}

export function parsePrintedDate(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const s = clean(String(raw));
  if (!s) return null;

  // Year first: 2026-11-27, 2026/11/27 (also what older readings stored).
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));

  // Numbers: month first unless the first number cannot be a month.
  m = s.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2}|\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = year(m[3]);
    return a > 12 && b <= 12 ? iso(y, b, a) : iso(y, a, b);
  }

  // Month name first: Nov 27, 2026 · November 27 2026 · Nov. 27, '26
  m = s.match(/^([A-Za-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s*'?(\d{2}|\d{4})$/);
  if (m && month(m[1])) return iso(year(m[3]), month(m[1]), Number(m[2]));

  // Day first with a month name: 27 Nov 2026 · 27-Nov-26 · 27th of November, 2026
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?[-/ ]?\s*([A-Za-z]{3,9})\.?\s*[-/,]?\s*'?(\d{2}|\d{4})$/);
  if (m && month(m[2])) return iso(year(m[3]), month(m[2]), Number(m[1]));

  return null;
}

/**
 * Whether a document dated `date` looks out of place for the month it was sent for
 * (documents.document_month, "YYYY-MM-01"): more than three months before it, or after
 * the following month. Usually a misread year. Returns the message, or null.
 */
export function dateFarFromMonth(date: string, documentMonth: string): string | null {
  const [dy, dm] = date.split("-").map(Number);
  const [my, mm] = documentMonth.split("-").map(Number);
  const diff = (dy - my) * 12 + (dm - mm);
  if (diff >= -3 && diff <= 1) return null;
  const fmt = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `The date (${long.format(new Date(`${date}T00:00:00Z`))}) is far from the month this was sent for (${fmt.format(new Date(`${documentMonth.slice(0, 7)}-01T00:00:00Z`))}). Check the year and the month.`;
}

/**
 * A date printed without a year (12/14, Dec 14, 14 Dec): the month and day, read month
 * first like parsePrintedDate. Null when the text has a year or is not such a date.
 */
export function parseMonthDay(raw: string | null | undefined): { month: number; day: number } | null {
  if (raw == null) return null;
  const s = clean(String(raw));
  let m = s.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const [mo, d] = a > 12 && b <= 12 ? [b, a] : [a, b];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? { month: mo, day: d } : null;
  }
  m = s.match(/^([A-Za-z]{3,9})\.?\s*(\d{1,2})(?:st|nd|rd|th)?$/);
  if (m && month(m[1])) return { month: month(m[1]), day: Number(m[2]) };
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?[-/ ]?\s*([A-Za-z]{3,9})\.?$/);
  if (m && month(m[2])) return { month: month(m[2]), day: Number(m[1]) };
  return null;
}

/**
 * The year of the books (Owner, 21 December 2026): a document is dated in the year of the
 * books it was sent for (documents.document_month), unless it clearly shows another
 * year close to it (a real 2025 receipt in 2026 books keeps 2025, and is flagged as prior
 * year). Two cases take the books' year, and are flagged for the reviewer:
 *   - no year printed or readable (12/14, Dec 14);
 *   - a year two or more years away from the books' year (2024 or 2020 in 2026 books):
 *     on the documents staff corrected up to December 2026, every such year was a misread
 *     2026, with the month and day right.
 * The books' year is placed so the date lands where dateFarFromMonth accepts it (the month
 * sent for, up to three months before, or the next month): December receipts in
 * January 2027 books land in 2026.
 */
export function booksYearDate(
  date: string | null | undefined,
  printed: string | null | undefined,
  documentMonth: string | null | undefined,
): { date: string; reason: "no_year" | "far_year" } | null {
  if (!documentMonth || !/^\d{4}-\d{2}/.test(documentMonth)) return null;
  const booksYear = Number(documentMonth.slice(0, 4));
  let md: { month: number; day: number } | null = null;
  let reason: "no_year" | "far_year";
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const y = Number(date.slice(0, 4));
    if (Math.abs(y - booksYear) <= 1) return null;
    md = { month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
    reason = "far_year";
  } else {
    md = parseMonthDay(printed);
    reason = "no_year";
  }
  if (!md) return null;
  const candidates = [booksYear, booksYear - 1, booksYear + 1]
    .map((y) => iso(y, md.month, md.day))
    .filter((d): d is string => d != null);
  const best = candidates.find((d) => dateFarFromMonth(d, documentMonth) == null) ?? candidates[0];
  return best ? { date: best, reason } : null;
}

/** The year a printed date shows, or null when it shows none (or cannot be read). */
export function printedYear(printed: string | null | undefined): number | null {
  const d = parsePrintedDate(printed);
  return d ? Number(d.slice(0, 4)) : null;
}

/** "2026-11-01" → "November 2026", for the OCR prompt. */
export function booksMonthLabel(documentMonth: string | null | undefined): string | null {
  if (!documentMonth || !/^\d{4}-\d{2}/.test(documentMonth)) return null;
  return new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${documentMonth.slice(0, 7)}-01T00:00:00Z`));
}

/**
 * Applies booksYearDate to what OCR read: the date takes the books' year when it shows
 * none, or one far from it, and its confidence drops so the reviewer looks at it.
 * date_printed keeps what the document shows (checks.ts says why the year changed).
 */
export function withBooksYear<T extends { fields: Record<string, string | null | undefined>; confidence: Record<string, number | undefined> }>(
  read: T,
  documentMonth: string | null | undefined,
): T {
  const fixed = booksYearDate(read.fields.date, read.fields.date_printed, documentMonth);
  if (!fixed) return read;
  return {
    ...read,
    fields: { ...read.fields, date: fixed.date },
    confidence: { ...read.confidence, date: Math.min(read.confidence.date ?? 1, 0.5) },
  };
}
