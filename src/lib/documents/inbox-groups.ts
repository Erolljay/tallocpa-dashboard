/**
 * The staff Inbox's client list in the quarterly close: what waits for each client, by
 * quarter of its taxable year, and how much of it the monthly returns need (payroll, and
 * purchases with withholding tax). Pure.
 */
import { quarterLabel, quarterOf } from "@/lib/periods/quarter";
import { toCentavos } from "@/lib/returns/money";

export interface WaitingItem {
  clientId: string;
  /** First day of the month the document is for. */
  month: string;
  docType: string;
  /** Withholding tax read from the document, if any. */
  withholding?: string | number | null;
}

export interface ClientWaiting {
  total: number;
  /** Waiting for a monthly return: payroll, and purchases with withholding tax. */
  urgent: number;
  /** Oldest quarter first. */
  quarters: { start: string; label: string; count: number }[];
}

/** Whether a waiting item is needed for a monthly return (1601-C or 0619-E). */
export function neededMonthly(item: Pick<WaitingItem, "docType" | "withholding">): boolean {
  if (item.docType === "payroll") return true;
  return item.docType === "purchase_receipt" && (toCentavos(item.withholding ?? 0) ?? 0) > 0;
}

/** What waits per client. `fyeOf` gives each client's taxable-year end month (12 when unknown). */
export function waitingByClient(items: WaitingItem[], fyeOf: (clientId: string) => number): Map<string, ClientWaiting> {
  const out = new Map<string, ClientWaiting>();
  for (const it of items) {
    const w = out.get(it.clientId) ?? { total: 0, urgent: 0, quarters: [] };
    const q = quarterOf(it.month, fyeOf(it.clientId));
    const row = w.quarters.find((x) => x.start === q.start);
    if (row) row.count += 1;
    else w.quarters.push({ start: q.start, label: quarterLabel(q), count: 1 });
    w.total += 1;
    if (neededMonthly(it)) w.urgent += 1;
    out.set(it.clientId, w);
  }
  for (const w of out.values()) w.quarters.sort((a, b) => a.start.localeCompare(b.start));
  return out;
}
