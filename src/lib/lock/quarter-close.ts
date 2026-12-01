/**
 * What the quarter close shows and offers (quarterly close, step 1). The database
 * functions (set_quarter_close_check, request_books_quarter_close, close_books_quarter)
 * enforce the rules; this only decides what to show. Pure.
 *
 *   Open / Reopened   preparer: tick the checklist, then ask the reviewer to close
 *                     reviewer / Owner: close it
 *   Close requested   reviewer / Owner: close it
 *   Closed            a month of it is unlocked through the unlock request (month lock)
 *   Monthly           before the quarterly close applies: locked month by month
 */
import type { LockViewer } from "@/lib/lock/month-lock";

export type QuarterStatus = "monthly" | "open" | "close_requested" | "closed" | "reopened";

export const QUARTER_STATUS_LABELS: Record<QuarterStatus, string> = {
  monthly: "Locked month by month",
  open: "Open",
  close_requested: "Close requested",
  closed: "Closed",
  reopened: "Reopened",
};

export type QuarterCheckItem =
  | "bank_reconciliation" | "tie_outs" | "review_notes" | "depreciation" | "accruals_prepayments" | "inventory" | "cwt_2307_received";

/** The steps staff tick, in the order they are done. */
export const QUARTER_CHECK_ITEMS: Record<QuarterCheckItem, string> = {
  bank_reconciliation: "Bank accounts reconciled to the quarter-end statements",
  tie_outs: "Registers tied out to the ledger (sales, purchases, withholding, payroll)",
  review_notes: "Review notes of the quarter cleared",
  depreciation: "Depreciation for the quarter entered",
  accruals_prepayments: "Accruals and prepayments adjusted",
  inventory: "Inventory and cost of sales adjusted",
  cwt_2307_received: "2307s received from customers recorded",
};

export type CheckState = "done" | "not_applicable";

export interface QuarterRow {
  quarter_start: string;
  quarter_end: string;
  status: QuarterStatus;
  months_locked: number;
  waiting_documents: number;
  checks_done: number;
  cutoff: string;
  close_target: string;
  late: boolean;
  requested_by: string | null;
  requested_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  note: string | null;
  reopened_at: string | null;
}

export type QuarterAction = { kind: "request_close"; disabled: string | null } | { kind: "close"; disabled: string | null };

const TOTAL_CHECKS = Object.keys(QUARTER_CHECK_ITEMS).length;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What still stops the quarter from closing, or null when it is ready. `today` is YYYY-MM-DD (Manila). */
export function quarterBlocker(q: QuarterRow, today: string): string | null {
  if (q.quarter_end >= today) return "The quarter has not ended yet.";
  if (q.waiting_documents > 0) return `${plural(q.waiting_documents, "document")} still in the Inbox: approve or return ${q.waiting_documents === 1 ? "it" : "them"} first.`;
  const left = TOTAL_CHECKS - q.checks_done;
  if (left > 0) return `${plural(left, "checklist step")} not done yet.`;
  return null;
}

/** The action the viewer can take on the quarter now, if any. */
export function quarterActionFor(q: QuarterRow, v: LockViewer, today: string): QuarterAction | null {
  if (q.status === "monthly" || q.status === "closed") return null;
  const disabled = quarterBlocker(q, today);
  if (v.owner || v.reviewer) return { kind: "close", disabled };
  if (v.preparer && q.status !== "close_requested") return { kind: "request_close", disabled };
  return null;
}

/** Whether the viewer may tick the checklist of the quarter. */
export function canTick(q: QuarterRow, v: LockViewer): boolean {
  return (q.status === "open" || q.status === "reopened" || q.status === "close_requested") && (v.owner || v.preparer || v.reviewer);
}
