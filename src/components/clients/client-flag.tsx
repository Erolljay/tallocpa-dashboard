"use client";

import { useActionState, useState, useTransition } from "react";
import { clearFlagAction, flagClientAction, type ApprovalState } from "@/app/(platform)/app/approvals/actions";
import { Button, Card, Field, Notice, Textarea } from "@/components/ui";

/**
 * The client's reviewer tells the Owner that a client is not following the system
 * (migration 20270209000002). While it is on, the client's returns and bills are always
 * ones the Owner opens. Staff only; the client never sees it.
 */
export function ClientFlag({ clientId, clientName, note }: { clientId: string; clientName: string; /** The open flag's note. */ note: string | null }) {
  const [state, flag, pending] = useActionState(flagClientAction.bind(null, clientId), {} as ApprovalState);
  const [open, setOpen] = useState(false);
  const [clearing, start] = useTransition();
  return (
    <Card title="Tell the Owner about this client">
      {note ? (
        <div className="space-y-3">
          <Notice tone="blocked">{clientName} is not following the system: {note}</Notice>
          <Button size="sm" variant="secondary" disabled={clearing} onClick={() => start(async () => { await clearFlagAction(clientId); })}>{clearing ? "Clearing…" : "Clear: they follow it now"}</Button>
        </div>
      ) : open ? (
        <form action={flag} className="space-y-3">
          <Field label="What is the client not following?" htmlFor="client-flag"><Textarea id="client-flag" name="note" rows={3} maxLength={500} required /></Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Tell the Owner"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
          {state.error && <Notice tone="blocked">{state.error}</Notice>}
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-body-regular text-text-secondary">Use this when {clientName} does not follow the system. The Owner then opens every return and bill of this client.</p>
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Not following the system</Button>
        </div>
      )}
    </Card>
  );
}
