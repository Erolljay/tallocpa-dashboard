/**
 * When a new upload is read (migration 20270112000002). Pure.
 *
 * A client's own upload (portal, upload link, Telegram, expense finder) waits for the night's batch,
 * about half the price, unless the Owner switched the batch off or it is the cutoff days:
 * the 1st to the firm's instant day (the 10th unless changed in Settings), or to the
 * client's own document cutoff when that is later. Staff uploads,
 * batch uploads and payroll (its own reader) are always read at once.
 */
export const CLIENT_SOURCES = ["portal", "link", "telegram", "email"] as const;

export function ocrTiming(p: { nightly: boolean; source: string; docType: string; today: string; cutoffDay: number; instantUntilDay: number }): "now" | "tonight" {
  if (!p.nightly) return "now";
  if (!(CLIENT_SOURCES as readonly string[]).includes(p.source)) return "now";
  if (p.docType === "payroll" || p.docType === "z_reading") return "now";
  if (inCutoffDays(p.today, Math.max(p.instantUntilDay, p.cutoffDay))) return "now";
  return "tonight";
}

/** Day 1 to `lastDay` of the month (Manila date, YYYY-MM-DD). */
export const inCutoffDays = (today: string, lastDay: number) => Number(today.slice(8, 10)) <= lastDay;

/** 1st, 2nd, 3rd, 4th … 21st, 22nd, 23rd … 28th. */
export const dayOrdinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th"}`;
