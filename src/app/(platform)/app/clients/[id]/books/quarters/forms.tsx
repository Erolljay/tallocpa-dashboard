"use client";

import { RiLockLine, RiMailSendLine } from "@remixicon/react";
import { useActionState, useId } from "react";
import { Button } from "@/components/base/buttons/button";
import type { CheckState, QuarterAction, QuarterCheckItem } from "@/lib/lock/quarter-close";
import { closeQuarterAction, requestQuarterCloseAction, setQuarterCheckAction, type QuarterState } from "./actions";

function Message({ state }: { state: QuarterState }) {
  if (state.error) return <p role="alert" className="text-caption-1-regular text-text-error-primary">{state.error}</p>;
  if (state.ok) return <p role="status" className="text-caption-1-regular text-text-tertiary">{state.ok}</p>;
  return null;
}

/** Tick a checklist step as done or not applicable, or clear a ticked one. */
export function CheckButtons({ clientId, quarter, item, state }: { clientId: string; quarter: string; item: QuarterCheckItem; state: CheckState | null }) {
  const [doneState, done, doing] = useActionState(setQuarterCheckAction.bind(null, clientId, quarter, item, "done"), {} as QuarterState);
  const [naState, na, skipping] = useActionState(setQuarterCheckAction.bind(null, clientId, quarter, item, "not_applicable"), {} as QuarterState);
  const [clearState, clear, clearing] = useActionState(setQuarterCheckAction.bind(null, clientId, quarter, item, null), {} as QuarterState);
  const busy = doing || skipping || clearing;
  const error = doneState.error ?? naState.error ?? clearState.error;
  return (
    <div className="flex flex-col items-end gap-1">
      {state ? (
        <form action={clear}>
          <Button type="submit" size="small" variant="ghost" disabled={busy}>Clear</Button>
        </form>
      ) : (
        <div className="flex gap-2">
          <form action={done}>
            <Button type="submit" size="small" variant="secondary" disabled={busy}>Mark done</Button>
          </form>
          <form action={na}>
            <Button type="submit" size="small" variant="ghost" disabled={busy}>Does not apply</Button>
          </form>
        </div>
      )}
      {error && <p role="alert" className="text-caption-1-regular text-text-error-primary">{error}</p>}
    </div>
  );
}

/** Ask the reviewer to close the quarter (preparer), or close it (reviewer, Owner). */
export function QuarterControl({ clientId, quarter, action, reviewerName }: { clientId: string; quarter: string; action: QuarterAction; reviewerName: string | null }) {
  const [askState, ask, asking] = useActionState(requestQuarterCloseAction.bind(null, clientId, quarter), {} as QuarterState);
  const [closeState, close, closing] = useActionState(closeQuarterAction.bind(null, clientId, quarter), {} as QuarterState);
  const hint = useId();
  const blocked = action.disabled != null;
  return (
    <div className="flex flex-col items-start gap-1">
      {action.kind === "request_close" ? (
        <form action={ask}>
          <Button type="submit" size="small" variant="secondary" leadingIcon={RiMailSendLine} disabled={asking || blocked} aria-describedby={blocked ? hint : undefined}>
            Ask {reviewerName ?? "the reviewer"} to close the quarter
          </Button>
        </form>
      ) : (
        <form action={close}>
          <Button type="submit" size="small" leadingIcon={RiLockLine} disabled={closing || blocked} aria-describedby={blocked ? hint : undefined}>
            Close the quarter
          </Button>
        </form>
      )}
      {blocked && <p id={hint} className="text-caption-1-regular text-text-tertiary">{action.disabled}</p>}
      <Message state={action.kind === "request_close" ? askState : closeState} />
    </div>
  );
}
