/**
 * Pay periods of a payroll run (payroll to the books): a client can send the whole
 * month, or the 1st–15th and the 16th–end separately; each run is posted to the books
 * on its own. A run is keyed by its last day (null = the whole month).
 */
export const PAY_PERIODS = {
  month: "Whole month",
  first: "1st to 15th",
  second: "16th to end of month",
} as const;
export type PayPeriod = keyof typeof PAY_PERIODS;

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** The run's pay_period_end for a month (YYYY-MM-01): null for the whole month. */
export function periodEnd(month: string, p: string | null | undefined): string | null {
  if (p === "first") return `${month.slice(0, 7)}-15`;
  if (p === "second") return lastDay(month);
  return null;
}

const monthName = (month: string) => new Intl.DateTimeFormat("en-PH", { month: "long", timeZone: "UTC" }).format(new Date(`${month.slice(0, 7)}-01T00:00:00Z`));

/**
 * A late payroll carried into `month` from an earlier month of the same year (its own
 * 1601-C was already filed): the run's pay_period_end. Each origin month has its own day
 * inside `month` (the 2nd for January … the 12th for November), clear of the whole-month
 * run (keyed by the 1st), the 15th and the month end.
 */
export function carriedPeriodEnd(month: string, from: string): string {
  return `${month.slice(0, 7)}-${String(Number(from.slice(5, 7)) + 1).padStart(2, "0")}`;
}

/** The earlier months of the same calendar year a late payroll can be carried from into `month`, latest first. */
export function carryChoices(month: string): string[] {
  const y = month.slice(0, 4);
  const m = Number(month.slice(5, 7));
  return Array.from({ length: m - 1 }, (_, i) => `${y}-${String(m - 1 - i).padStart(2, "0")}-01`);
}

/** Whether `from` is a month a late payroll can be carried from into `month`. */
export function canCarry(month: string, from: string): boolean {
  return /^\d{4}-\d{2}-01$/.test(from) && carryChoices(month).includes(from);
}

/** The later months of the same calendar year, earliest first: where a late payroll of `month` can be loaded. */
export function laterMonths(month: string): string[] {
  const y = month.slice(0, 4);
  const m = Number(month.slice(5, 7));
  return Array.from({ length: 12 - m }, (_, i) => `${y}-${String(m + 1 + i).padStart(2, "0")}-01`);
}

/**
 * Why a payroll is loaded late (Owner, 1 December 2026). The client was late: it goes to
 * the next month. The firm's own error is not a reason to carry: the 1601-C is amended.
 */
export const LATE_REASONS = ["Client sent it late", "Client's decision to defer"] as const;
export const LATE_REASON_HINT = "Client late: load it in the next month. Our own error: amend the 1601-C instead.";

/** The reason as typed, tidied; null when blank. */
export function lateReason(raw: unknown): string | null {
  const r = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
  return r || null;
}

/** "March 2027", "March 1–15, 2027" or "March 16–31, 2027"; a carried run is "Late payroll of February 2027". */
export function periodLabel(month: string, end: string | null, carriedFrom?: string | null): string {
  if (carriedFrom) return `Late payroll of ${monthName(carriedFrom)} ${carriedFrom.slice(0, 4)}`;
  const name = monthName(month);
  const year = month.slice(0, 4);
  if (!end) return `${name} ${year}`;
  const d = Number(end.slice(8, 10));
  return d <= 15 ? `${name} 1–${d}, ${year}` : `${name} 16–${d}, ${year}`;
}
