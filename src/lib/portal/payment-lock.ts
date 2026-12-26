import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The portal payment lock (Owner, 26 December 2026; migration 20270210000001): while a
 * bill is past due, the portal holds the filed returns' copies and the finished financial
 * statements. The database does the holding (row-level security and the portal_*
 * functions); this only tells the pages what to say, so a page that forgot to ask would
 * show less, never more.
 */
export interface PaymentLock {
  /** The filed returns' copies (return, proof of payment, attachments, validation report) are held now. */
  filedReturns: boolean;
  /** The closed quarters' and years' statements, and the released reports, are held now. */
  statements: boolean;
  /** Past due, less unused credit, in pesos. */
  pastDue: number;
  /** The oldest statement of account past due. */
  statementId: string | null;
  reference: string | null;
  dueOn: string | null;
  /** A proof of payment waits for the firm to verify it. */
  checking: boolean;
  /** Collections only: the Owner opened this client by hand, through this day, and why. */
  openUntil: string | null;
  reason: string | null;
}

export const NO_LOCK: PaymentLock = { filedReturns: false, statements: false, pastDue: 0, statementId: null, reference: null, dueOn: null, checking: false, openUntil: null, reason: null };

export interface PaymentLockRaw {
  filed_returns: boolean;
  statements: boolean;
  past_due: number | string | null;
  statement_id: string | null;
  reference: string | null;
  due_on: string | null;
  checking: boolean;
  open_until?: string | null;
  reason?: string | null;
}

export function paymentLockFromRaw(raw: PaymentLockRaw | null | undefined): PaymentLock {
  if (!raw) return NO_LOCK;
  return {
    filedReturns: Boolean(raw.filed_returns),
    statements: Boolean(raw.statements),
    pastDue: Number(raw.past_due ?? 0),
    statementId: raw.statement_id,
    reference: raw.reference,
    dueOn: raw.due_on?.slice(0, 10) ?? null,
    checking: Boolean(raw.checking),
    openUntil: raw.open_until?.slice(0, 10) ?? null,
    reason: raw.reason ?? null,
  };
}

/** The lock of one client, for its own users, the Owner, and its staff with Billing. No lock when it cannot be read: the database still holds. */
export async function loadPaymentLock(supabase: SupabaseClient, clientId: string): Promise<PaymentLock> {
  const { data, error } = await supabase.rpc("portal_payment_lock", { p_client: clientId });
  return error ? NO_LOCK : paymentLockFromRaw(data as PaymentLockRaw | null);
}

/** What the client is told is held: "Your filed returns and finished statements". */
export function heldWhat(lock: Pick<PaymentLock, "filedReturns" | "statements">): string | null {
  if (lock.filedReturns && lock.statements) return "Your filed returns and finished statements";
  if (lock.filedReturns) return "Your filed returns";
  if (lock.statements) return "Your finished statements";
  return null;
}
