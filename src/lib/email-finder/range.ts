import { addMonths, ymd, type IsoDate } from "@/lib/deadlines/dates";

/**
 * The days searched for a month: the month itself, and the first 10 days after it, when
 * many suppliers send its last invoices. Never past today.
 */
export function searchRange(month: IsoDate, today: IsoDate): { from: IsoDate; to: IsoDate } {
  const next = addMonths(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1);
  const end = ymd(next.year, next.month, 10);
  return { from: `${month.slice(0, 7)}-01`, to: end < today ? end : today };
}
