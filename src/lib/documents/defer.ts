import { addMonths, nextQuarter } from "@/lib/periods/quarter";

/** Moving a sale or purchase to a later period (defer_document). Months are "YYYY-MM-01". */
export const MOVE_TARGETS = {
  next_month: "Next month",
  next_quarter: "Next quarter",
} as const;
export type MoveTarget = keyof typeof MOVE_TARGETS;

/**
 * The month a document of `month` moves to: the next month, or the first month of the next
 * quarter of the client's taxable year (ending in `fyeMonth`, 12 = calendar year).
 */
export function moveTarget(month: string, to: MoveTarget, fyeMonth = 12): string {
  return to === "next_month" ? addMonths(month, 1) : nextQuarter(month, fyeMonth).start;
}

/** Whether the move leaves the taxable year (fiscal year ending in `fyeMonth`, 12 = calendar year). */
export function crossesYear(from: string, to: string, fyeMonth = 12): boolean {
  const year = (iso: string) => {
    const y = Number(iso.slice(0, 4));
    return Number(iso.slice(5, 7)) > fyeMonth ? y + 1 : y;
  };
  return year(from) !== year(to);
}
