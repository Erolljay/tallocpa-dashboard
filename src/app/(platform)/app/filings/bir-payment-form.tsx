"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice, Textarea } from "@/components/ui";
import { BIR_PAYMENT_HINT, BIR_PAYMENT_LABEL, BIR_PAYMENTS, type BirPayment } from "@/lib/filings/bir-payment";
import { cx } from "@/utils/cx";
import { setBirPaymentAction, type SignOffState } from "./actions";

/**
 * The Owner's choice of who pays the BIR for one return (migration 20270129000001),
 * until the final approval. A choice other than the client's usual needs a reason.
 */
export function BirPaymentForm({ filingId, current, usual }: { filingId: string; current: BirPayment; usual: BirPayment }) {
  const [state, run, pending] = useActionState(setBirPaymentAction.bind(null, filingId), {} as SignOffState);
  const [chosen, setChosen] = useState<BirPayment>(current);
  const changed = chosen !== current;

  return (
    <form action={run} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-body-medium text-text-primary">Who pays the BIR for this return</legend>
        {BIR_PAYMENTS.map((k) => (
          <label
            key={k}
            className={cx(
              "flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-body-regular",
              chosen === k ? "border-accent-500 bg-background-secondary-default" : "border-separator-border",
            )}
          >
            <input type="radio" name="bir_payment" value={k} checked={chosen === k} onChange={() => setChosen(k)} className="mt-0.5 size-4 accent-action" />
            <span>
              <span className="block text-body-medium text-text-primary">{BIR_PAYMENT_LABEL[k]}</span>
              <span className="text-text-secondary">{BIR_PAYMENT_HINT[k]}</span>
              {k === usual && <span className="mt-1 block text-caption-1-regular text-text-tertiary">The client&rsquo;s usual arrangement</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {changed && chosen !== usual && (
        <Field label="Why this return is paid differently" htmlFor={`bir-payment-reason-${filingId}`} hint="Kept in the return's history.">
          <Textarea id={`bir-payment-reason-${filingId}`} name="reason" rows={2} required maxLength={500} />
        </Field>
      )}
      {changed && chosen === "firm_advances" && (
        <Notice tone="waiting">The firm&rsquo;s money pays the BIR before the client pays us. The amount stays a receivable from the client until they pay it.</Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending || !changed}>{pending ? "Saving…" : "Save"}</Button>
        {state.error && <Notice tone="blocked">{state.error}</Notice>}
        {state.ok && !changed && <span className="text-body-regular text-text-secondary">Saved.</span>}
      </div>
    </form>
  );
}
