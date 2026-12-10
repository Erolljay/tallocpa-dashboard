"use client";

import { useActionState, useState } from "react";
import { Button, Input } from "@/components/ui";
import type { PendingReversal } from "@/lib/books/corrections";
import { RequestReversalForm, ReversalDecision } from "./forms";
import { voidInvoiceAction, voidSettlementAction, type TxState } from "./transactions-actions";

/**
 * Takes an invoice, receipt or payment out of the books. In an open month it is
 * deleted with the reason (its entry leaves the books); in a closed month it is
 * reversed only once the client's reviewer approves a request.
 */
export function VoidForm({ clientId, target, entryId, minDate, closed = false, pending = null }: {
  clientId: string;
  target: { invoiceId: string; kind: "sales" | "purchase" } | { settlementId: string; kind: "receipt" | "payment" };
  entryId?: string | null;
  minDate?: string;
  closed?: boolean;
  pending?: PendingReversal | null;
}) {
  if (pending) return <ReversalDecision clientId={clientId} request={pending} />;
  if (closed && entryId && minDate) return <RequestReversalForm clientId={clientId} entryId={entryId} minDate={minDate} />;
  return <DeleteForm clientId={clientId} target={target} />;
}

function DeleteForm({ clientId, target }: { clientId: string; target: { invoiceId: string; kind: "sales" | "purchase" } | { settlementId: string; kind: "receipt" | "payment" } }) {
  const action = "invoiceId" in target
    ? voidInvoiceAction.bind(null, clientId, target.invoiceId, target.kind)
    : voidSettlementAction.bind(null, clientId, target.settlementId, target.kind);
  const [state, run, pending] = useActionState(action, {} as TxState);
  const [open, setOpen] = useState(false);
  if (!open) {
    return <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>Delete…</Button>;
  }
  return (
    <form action={run} className="flex flex-wrap items-center gap-2">
      <label htmlFor="void-reason" className="sr-only">Reason</label>
      <Input id="void-reason" name="reason" required placeholder="Why it is deleted, e.g. entered twice" className="min-w-64 flex-1" />
      <Button type="submit" variant="danger" size="sm" disabled={pending}>{pending ? "Deleting…" : "Delete"}</Button>
      <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      {state.error && <p role="alert" className="w-full text-body-regular text-text-error-primary">{state.error}</p>}
    </form>
  );
}
