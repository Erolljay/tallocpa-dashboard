/**
 * Walk-in / various customers (Owner, 7 December 2026): a sale to customers with no
 * TIN, picked like a customer on the review screen and in the Books' Sales Invoice
 * form. It is no row in the parties directory (every party there has a TIN): the
 * invoice carries this name and no TIN, and the SLS lists every such sale of a month
 * on one VARIOUS CUSTOMERS line (src/lib/returns/forms/business/vat.ts).
 */
export const WALK_IN_NAME = "Walk-in / Various customers";

/** Whether an invoice's party is the walk-in customer: that name and no TIN. */
export function isWalkIn(name: string | null | undefined, tin: string | null | undefined): boolean {
  return (name ?? "").trim().toLowerCase() === WALK_IN_NAME.toLowerCase() && !(tin ?? "").replace(/\D/g, "");
}
