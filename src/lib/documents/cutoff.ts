/**
 * The monthly document cutoff (spec §3.10, Q28): documents for a month are due by
 * the client's cutoff day of the next month. Mirrors private.document_period().
 */
import { addMonths, ymd, type IsoDate } from "@/lib/deadlines/dates";

/** The month now open for documents: last month until its cutoff, then this month. */
export function openMonth(today: IsoDate, cutoffDay: number): IsoDate {
  const [y, m, d] = today.split("-").map(Number);
  const back = d <= cutoffDay ? addMonths(y, m, -1) : { year: y, month: m };
  return ymd(back.year, back.month, 1);
}

/** The cutoff for the open month, and how many days are left (0 = today). */
export function nextCutoff(today: IsoDate, cutoffDay: number): { month: IsoDate; cutoff: IsoDate; daysLeft: number } {
  const month = openMonth(today, cutoffDay);
  const [y, m] = month.split("-").map(Number);
  const next = addMonths(y, m, 1);
  const cutoff = ymd(next.year, next.month, cutoffDay);
  const daysLeft = Math.round((Date.parse(`${cutoff}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return { month, cutoff, daysLeft };
}

/** Months a document can be for, newest first: this month back `count` months. */
export function monthChoices(today: IsoDate, count = 15): IsoDate[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const t = addMonths(y, m, -i);
    return ymd(t.year, t.month, 1);
  });
}

export type MonthGroup = "open" | "held" | "closed" | "monthly";

export interface QuarterChoices {
  /** Months offered, the open quarter's first (newest first), then held ones, then earlier ones. */
  months: IsoDate[];
  /** Why a month is not in the open quarter: held for the next quarter, its quarter closed, or still on the monthly close. */
  groups: Record<IsoDate, MonthGroup>;
  /** The month a new upload starts on. */
  defaultMonth: IsoDate;
}

const monthStart = (d: IsoDate): IsoDate => `${d.slice(0, 7)}-01`;
const shift = (month: IsoDate, n: number): IsoDate => {
  const t = addMonths(Number(month.slice(0, 4)), Number(month.slice(5, 7)), n);
  return ymd(t.year, t.month, 1);
};

/**
 * The months a client can send documents for in the quarterly close: the months of the open
 * quarter that have started; the months after it (held until that quarter is closed); and
 * the three months before it (their quarter is closed, or they are before the quarterly
 * close and still locked month by month). Never a future month.
 */
export function quarterChoices(today: IsoDate, quarter: { start: IsoDate; end: IsoDate }, quarterlyFrom: IsoDate | null): QuarterChoices {
  const now = monthStart(today);
  const groups: Record<IsoDate, MonthGroup> = {};
  const open: IsoDate[] = [];
  const held: IsoDate[] = [];
  const earlier: IsoDate[] = [];
  for (let m = monthStart(quarter.start); m <= monthStart(quarter.end) && m <= now; m = shift(m, 1)) open.unshift(m);
  for (let m = shift(monthStart(quarter.end), 1); m <= now; m = shift(m, 1)) held.unshift(m);
  for (let i = 1; i <= 3; i++) earlier.push(shift(monthStart(quarter.start), -i));
  for (const m of open) groups[m] = "open";
  for (const m of held) groups[m] = "held";
  for (const m of earlier) groups[m] = quarterlyFrom && m >= monthStart(quarterlyFrom) ? "closed" : "monthly";
  // Once the quarter has ended, new uploads are usually still for its last month until the cutoff.
  return { months: [...open, ...held, ...earlier], groups, defaultMonth: open[0] ?? held[0] ?? now };
}

export const MONTH_GROUP_NOTE: Record<MonthGroup, string | null> = {
  open: null,
  held: "next quarter",
  closed: "quarter closed",
  monthly: null,
};

export const MONTH_GROUP_HINT: Record<MonthGroup, string | null> = {
  open: null,
  held: "This month belongs to the next quarter. We receive it now and work on it once the current quarter is closed.",
  closed: "The books of this quarter are closed. We still receive it, and we will tell you how it is recorded.",
  monthly: null,
};

/**
 * The month a file with no month chosen is filed in (upload link, Telegram): the month open
 * for documents, but never a month before the open quarter (its quarter is closed). After
 * the quarter it stays the open month: that month is held for the next quarter.
 */
export function intakeMonth(today: IsoDate, cutoffDay: number, quarter: { start: IsoDate } | null): IsoDate {
  const month = openMonth(today, cutoffDay);
  return quarter && month < monthStart(quarter.start) ? monthStart(quarter.start) : month;
}

/**
 * The month buttons staff get in Telegram: the open quarter's started months first (newest
 * first), then the rest of this month and the `count - 1` before it. Without a quarter, the
 * months as before.
 */
export function staffMonthChoices(today: IsoDate, quarter: { start: IsoDate; end: IsoDate } | null, count = 4): IsoDate[] {
  const recent = monthChoices(today, count);
  if (!quarter) return recent;
  const open = quarterChoices(today, quarter, null).months.filter((m) => m >= monthStart(quarter.start) && m <= monthStart(quarter.end));
  return [...open, ...recent.filter((m) => !open.includes(m))];
}
