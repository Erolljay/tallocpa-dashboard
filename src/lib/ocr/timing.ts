/**
 * When a new upload is read (migration 20270112000002). Pure.
 *
 * A client's own upload (portal, upload link, Telegram) waits for the night's batch,
 * about half the price, unless the Owner switched the batch off or it is that client's
 * cutoff days (day 1 to its cutoff day), when returns are being finished. Staff uploads,
 * batch uploads and payroll (its own reader) are always read at once.
 */
export const CLIENT_SOURCES = ["portal", "link", "telegram"] as const;

export function ocrTiming(p: { nightly: boolean; source: string; docType: string; today: string; cutoffDay: number }): "now" | "tonight" {
  if (!p.nightly) return "now";
  if (!(CLIENT_SOURCES as readonly string[]).includes(p.source)) return "now";
  if (p.docType === "payroll") return "now";
  if (inCutoffDays(p.today, p.cutoffDay)) return "now";
  return "tonight";
}

/** Day 1 to the client's cutoff day (Manila date, YYYY-MM-DD). */
export const inCutoffDays = (today: string, cutoffDay: number) => Number(today.slice(8, 10)) <= cutoffDay;
