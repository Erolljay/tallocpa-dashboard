/**
 * Quarters of a client's taxable year: the one place that works them out.
 *
 * The books close by the quarter of the client's own taxable year (a year ending in
 * `fyeMonth`; 12 is the calendar year). The withholding returns stay on calendar
 * quarters, as the BIR requires: `calendarQuarterStart`.
 *
 * Dates are ISO strings; a month is its first day ("YYYY-MM-01"). Mirrors
 * private.quarter_start and its companions (migration 20270122000001).
 */

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const yearOf = (d: string) => Number(d.slice(0, 4));
const monthOf = (d: string) => Number(d.slice(5, 7));

/** The first day of the month `n` months after the month of `date`. */
export function addMonths(date: string, n: number): string {
  return iso(yearOf(date), monthOf(date) + n, 1);
}

/** The last day of the month of `date`. */
export function monthEnd(date: string): string {
  return iso(yearOf(date), monthOf(date) + 1, 0);
}

/** First day of the taxable year that contains `date`, for a year ending in month `fyeMonth`. */
export function taxableYearStart(date: string, fyeMonth: number): string {
  const startMonth = (fyeMonth % 12) + 1;
  return monthOf(date) >= startMonth ? iso(yearOf(date), startMonth, 1) : iso(yearOf(date) - 1, startMonth, 1);
}

export interface Quarter {
  /** 1 to 4, counted from the start of the taxable year. */
  n: number;
  /** First day of the quarter. */
  start: string;
  /** Last day of the quarter. */
  end: string;
  /** Its three months, each as its first day. */
  months: [string, string, string];
}

/** The quarter of the taxable year that holds `date`. */
export function quarterOf(date: string, fyeMonth: number): Quarter {
  const yearStart = taxableYearStart(date, fyeMonth);
  const into = (yearOf(date) - yearOf(yearStart)) * 12 + monthOf(date) - monthOf(yearStart);
  const n = Math.floor(into / 3) + 1;
  const start = addMonths(yearStart, (n - 1) * 3);
  return { n, start, end: monthEnd(addMonths(start, 2)), months: [start, addMonths(start, 1), addMonths(start, 2)] };
}

/** The quarter after the one that holds `date`. */
export function nextQuarter(date: string, fyeMonth: number): Quarter {
  return quarterOf(addMonths(quarterOf(date, fyeMonth).start, 3), fyeMonth);
}

/** The first quarter of the taxable year that starts on or after `date`. */
export function firstQuarterOnOrAfter(date: string, fyeMonth: number): Quarter {
  const q = quarterOf(date, fyeMonth);
  return q.start >= date ? q : nextQuarter(date, fyeMonth);
}

/** Whether the client's quarters fall on calendar quarters (year ends in March, June, September or December). */
export function alignsWithCalendar(fyeMonth: number): boolean {
  return fyeMonth % 3 === 0;
}

/** First day of the calendar quarter that holds `date` (the withholding returns' quarter). */
export function calendarQuarterStart(date: string): string {
  return `${yearOf(date)}-${pad(Math.floor((monthOf(date) - 1) / 3) * 3 + 1)}-01`;
}

const short = (d: string) => new Intl.DateTimeFormat("en-PH", { month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** "Q1 · Jan–Mar 2027". */
export function quarterLabel(q: Quarter): string {
  return `Q${q.n} · ${short(q.start)}–${short(q.end)} ${q.end.slice(0, 4)}`;
}

const long = (d: string) => new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));

/** "January to March 2027", from the quarter's first and last day. */
export function quarterName(start: string, end: string): string {
  return `${long(start)} to ${long(end)} ${end.slice(0, 4)}`;
}

/** The day the client's documents of a quarter are due, and the day the firm aims to close it. */
export const QUARTER_CUTOFF_DAY = 10;
export const QUARTER_CLOSE_DAY = 15;

/** The quarter's document cutoff (the 10th of the month after it) and close target (the 15th). */
export function quarterDates(q: Quarter): { cutoff: string; closeTarget: string } {
  const next = addMonths(q.start, 3);
  return { cutoff: `${next.slice(0, 8)}${pad(QUARTER_CUTOFF_DAY)}`, closeTarget: `${next.slice(0, 8)}${pad(QUARTER_CLOSE_DAY)}` };
}
