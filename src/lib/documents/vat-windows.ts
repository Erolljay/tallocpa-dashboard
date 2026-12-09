/**
 * A client's VAT registration as date ranges: each 2550Q obligation's start and end
 * (end null = still open). Pure, so the review form can decide on the browser, as the
 * date is typed, the same way the server does (./vat-registered).
 */
export interface VatWindow {
  start: string;
  end: string | null;
}

/** "YYYY-MM-DD" from a date (or a document month "YYYY-MM-01"); null when it is not one. */
export function dayOf(date: string | null | undefined): string | null {
  return /^\d{4}-\d{2}-\d{2}/.test(date ?? "") ? String(date).slice(0, 10) : null;
}

/** Whether `day` ("YYYY-MM-DD") falls in one of the client's 2550Q obligations. */
export function vatRegisteredIn(windows: readonly VatWindow[], day: string): boolean {
  return windows.some((w) => w.start <= day && (w.end == null || w.end >= day));
}
