"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { acceptBriefDraftAction, rejectBriefDraftAction, type BriefState } from "./actions";

/** Accept the AI draft of the brief (saved as the next version) or reject it with the reason. */
export function BriefDraftDecision({ clientId }: { clientId: string }) {
  const [accepted, accept, accepting] = useActionState(async () => acceptBriefDraftAction(clientId), {} as BriefState);
  const [rejected, reject, rejecting] = useActionState(rejectBriefDraftAction.bind(null, clientId), {} as BriefState);
  return (
    <div className="flex flex-col gap-4 border-t border-separator-border pt-4 sm:flex-row sm:items-end sm:justify-between">
      <form action={accept} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={accepting || rejecting}>{accepting ? "Accepting…" : "Accept the draft"}</Button>
        {accepted.ok && <span role="status" className="text-caption-1-regular text-status-lime-text">{accepted.ok}</span>}
        {accepted.error && <Notice tone="blocked">{accepted.error}</Notice>}
      </form>
      <form action={reject} className="flex min-w-0 flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 sm:w-72">
          <Field label="Or reject, with the reason" htmlFor="brief-draft-reason" error={rejected.fieldErrors?.reason}>
            <Input id="brief-draft-reason" name="reason" maxLength={1000} required />
          </Field>
        </div>
        <Button type="submit" variant="secondary" disabled={accepting || rejecting}>{rejecting ? "Rejecting…" : "Reject"}</Button>
        {rejected.error && !rejected.fieldErrors && <Notice tone="blocked">{rejected.error}</Notice>}
      </form>
    </div>
  );
}
