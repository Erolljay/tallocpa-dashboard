"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui";
import { confirmStreamAction, undoStreamAction, type ConfirmStream, type CycleState } from "@/lib/cycle/actions";
import type { MissingRange } from "@/lib/cycle/month";

const noun = { sales: "sales", purchases: "purchases and expenses", payroll: "payroll" } as const;

/**
 * The confirm step of one line of the quarter checklist: "All sent" (or "None this
 * month"), asked once more before it counts, and Undo until the kind's date. The books
 * close by the quarter, so sales and purchases of any month can be confirmed until the
 * quarter's cutoff. Sales answers its missing invoice numbers here first.
 */
export function StreamConfirm(props: {
  clientId: string;
  period: string;
  month: string;
  stream: ConfirmStream;
  count: number;
  confirmed: boolean;
  /** Until when the client may undo it, as shown ("Jan 10"); null once passed. */
  until: string | null;
  ranges: MissingRange[];
}) {
  const none = props.count === 0;
  const what = noun[props.stream];
  const [asking, setAsking] = useState(false);
  const [cancelled, setCancelled] = useState<Set<string>>(new Set());
  const numbers = props.ranges.filter((r) => cancelled.has(r.key)).flatMap((r) => r.numbers.map((n) => ({ prefix: n.prefix, num: n.num })));
  const open = props.ranges.filter((r) => !cancelled.has(r.key));
  const [state, confirm, pending] = useActionState(() => confirmStreamAction(props.clientId, props.period, props.stream, none, numbers), {} as CycleState);
  const [undoState, undo, undoing] = useActionState(() => undoStreamAction(props.clientId, props.period, props.stream), {} as CycleState);
  const error = state.error ?? undoState.error;

  if (props.confirmed) {
    if (!props.until) return null;
    return (
      <form action={undo} className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="ghost" disabled={undoing}>{undoing ? "Undoing…" : "Undo"}</Button>
        <span className="text-caption-1-regular text-text-tertiary">You can undo until {props.until}.</span>
        {error && <span role="alert" className="text-caption-1-regular text-text-error-primary">{error}</span>}
      </form>
    );
  }

  return (
    <div className="mt-2 space-y-2">
      {!none && props.ranges.map((r) => (
        <div key={r.key} className="space-y-1 rounded-xl bg-background-secondary-default px-3 py-2">
          <p className="text-caption-1-regular text-text-secondary">
            {cancelled.has(r.key)
              ? `${r.label}: you said ${r.numbers.length === 1 ? "it was" : "they were"} cancelled. Please keep the cancelled copies.`
              : `Sales invoice${r.numbers.length === 1 ? "" : "s"} ${r.label} ${r.numbers.length === 1 ? "isn't" : "aren't"} here. Send ${r.numbers.length === 1 ? "it" : "them"}, or tell us ${r.numbers.length === 1 ? "it was" : "they were"} cancelled.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {cancelled.has(r.key) ? (
              <Button size="sm" variant="ghost" onClick={() => setCancelled((s) => { const n = new Set(s); n.delete(r.key); return n; })}>Change</Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" onClick={() => setCancelled((s) => new Set(s).add(r.key))}>{r.numbers.length === 1 ? "It was" : "They were"} cancelled</Button>
                <Link href="/portal/upload?stream=sales" className="text-caption-1-medium text-button-ghost-foreground hover:underline">Upload</Link>
              </>
            )}
          </div>
        </div>
      ))}
      {asking ? (
        <div className="space-y-2 rounded-xl border border-accent-500 bg-accent-50 px-3 py-2">
          <p className="text-caption-1-regular text-text-primary">
            {none
              ? `Confirm there were no ${what} in ${props.month}?`
              : `Confirm you've sent all your ${what} for ${props.month}? Anything you send for it later is marked late.`}
          </p>
          <form action={confirm} className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={pending}>{pending ? "Confirming…" : "Yes, confirm"}</Button>
            <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>Not yet</Button>
          </form>
        </div>
      ) : (
        <Button size="sm" variant="secondary" disabled={!none && open.length > 0} onClick={() => setAsking(true)}>
          {none ? `No ${what} this month` : `I've sent all ${what}`}
        </Button>
      )}
      {error && <p role="alert" className="text-caption-1-regular text-text-error-primary">{error}</p>}
    </div>
  );
}
