"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Notice, peso } from "@/components/ui";
import { removeHeldChargeAction, resubmitBillAction, type MoneyState } from "./actions";

interface HeldItem { id: string; kind: string; description: string; amount: number }

/**
 * On a statement with items waiting for the Owner's check (migration 20270209000001): what
 * the client does not see yet and, when the Owner sent it back, what the pod should fix.
 * Prints with the statement, so a copy made before the check says so.
 */
export function HeldBill({ soaId, clientId, items, partly, note, owner, canBill }: { soaId: string; clientId: string; items: HeldItem[]; partly: boolean; note: string | null; owner: boolean; canBill: boolean }) {
  const [state, resubmit, pending] = useActionState(resubmitBillAction.bind(null, soaId, clientId), {} as MoneyState);
  return (
    <Notice tone={note ? "blocked" : "waiting"}>
      <p className="text-body-medium">{note ? "The Owner sent this bill back" : partly ? "New items wait for the Owner's check" : "This bill waits for the Owner's check"}</p>
      <p className="mt-1">{note ?? "The client does not see it yet. The link to send is ready once the Owner approves it."}</p>
      <ul className="mt-2 space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span>{i.description} <span className="amount">{peso.format(i.amount)}</span></span>
            {canBill && (i.kind === "other" || i.kind === "contribution") && <TakeOff dueId={i.id} clientId={clientId} />}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3 print:hidden">
        {owner && !note && <Link href={`/app/approvals/bills#bill-${soaId}`} className="text-body-medium underline">Check it in Approvals</Link>}
        {note && canBill && (
          <form action={resubmit}>
            <Button type="submit" size="sm" disabled={pending}>{pending ? "Sending…" : "Fixed: send for the check again"}</Button>
          </form>
        )}
        {state.error && <span className="text-text-error-primary">{state.error}</span>}
      </div>
    </Notice>
  );
}

/** Takes a fee or charge typed by hand off the held bill; type the right one with Add a Fee or Charge. */
function TakeOff({ dueId, clientId }: { dueId: string; clientId: string }) {
  const [state, run, pending] = useActionState(removeHeldChargeAction.bind(null, dueId, clientId), {} as MoneyState);
  return (
    <form action={run} className="flex items-baseline gap-2 print:hidden">
      <button type="submit" disabled={pending} className="underline disabled:opacity-60 pointer-coarse:min-h-11">Take off</button>
      {state.error && <span className="text-text-error-primary">{state.error}</span>}
    </form>
  );
}
