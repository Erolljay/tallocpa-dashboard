/**
 * A client's VAT registration as date ranges, so the review form can decide on the
 * browser, as the date is typed, the same way the server does (./vat-registered).
 */
export interface VatWindow {
  start: string;
  end: string | null;
}

/** "YYYY-MM-DD" from a date (or a document month "YYYY-MM-01"); null when it is not one. */
export function dayOf(date: string | null | undefined): string | null {
  return /^\d{4}-\d{2}-\d{2}/.test(date ?? "") ? String(date).slice(0, 10) : null;
}

/**
 * The ranges the client is VAT-registered in (as private.vat_windows, migration
 * 20270201000001). With clients.vat_registered_since set: from that date until the 2550Q
 * obligations ended (an open one, or none, = still registered). Without it: the 2550Q
 * obligations' own ranges. The obligations' start dates are when the firm tracks the
 * return, which can be later than the registration (tracking starts 1 January 2027).
 */
export function vatWindowsFrom(since: string | null | undefined, obligations: readonly { start_date: string; end_date: string | null }[]): VatWindow[] {
  const sinceDay = dayOf(since);
  if (sinceDay) {
    const open = obligations.length === 0 || obligations.some((o) => o.end_date == null);
    const end = open ? null : obligations.map((o) => String(o.end_date)).sort().at(-1)!;
    return [{ start: sinceDay, end }];
  }
  return obligations.map((o) => ({ start: String(o.start_date), end: o.end_date == null ? null : String(o.end_date) }));
}

/** Whether `day` ("YYYY-MM-DD") falls in one of the client's VAT ranges. */
export function vatRegisteredIn(windows: readonly VatWindow[], day: string): boolean {
  return windows.some((w) => w.start <= day && (w.end == null || w.end >= day));
}
