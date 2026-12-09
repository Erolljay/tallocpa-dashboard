/**
 * Who pays the BIR for one return (migration 20270129000001). The client's payment mode
 * is the usual arrangement; the Owner can choose differently on a return before the
 * final approval.
 */
export const BIR_PAYMENTS = ["client_pays_us", "firm_advances", "client_pays_bir"] as const;
export type BirPayment = (typeof BIR_PAYMENTS)[number];

export const BIR_PAYMENT_LABEL: Record<BirPayment, string> = {
  client_pays_us: "Client pays us, we remit",
  firm_advances: "We advance the tax",
  client_pays_bir: "Client pays the BIR directly",
};

export const BIR_PAYMENT_HINT: Record<BirPayment, string> = {
  client_pays_us: "The tax is billed on the client's statement. The final approval waits until its item in Collections is paid.",
  firm_advances: "We pay the BIR now and bill the client. The final approval does not wait; the item stays open in Collections as the client's advance.",
  client_pays_bir: "Nothing is billed; an unpaid item already billed is waived. Filed & paid takes the client's own payment reference.",
};

/** Statuses in which the Owner can still choose (it is settled at the final approval). */
export const BIR_PAYMENT_OPEN_STATUSES = ["not_started", "prepared", "reviewed", "client_approved"] as const;

export const isBirPayment = (v: unknown): v is BirPayment => typeof v === "string" && (BIR_PAYMENTS as readonly string[]).includes(v);

/** The BIR payment a client's payment mode means for its returns. */
export const usualBirPayment = (paymentMode: string): BirPayment => (paymentMode === "firm_remits" ? "client_pays_us" : "client_pays_bir");

/** The return's own choice, else the client's usual arrangement. */
export const birPaymentOf = (stored: string | null | undefined, paymentMode: string): BirPayment =>
  isBirPayment(stored) ? stored : usualBirPayment(paymentMode);
