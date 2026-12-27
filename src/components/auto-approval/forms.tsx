"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import type { AutoApprovalMode } from "@/lib/documents/auto-approve";
import { confirmAutoApprovalAction, explainClerkCorrectionAction, runAutoApprovalAction, setAutoApprovalModeAction, takeBackAutoApprovalAction, type AutoApprovalState } from "@/lib/documents/auto-approve-actions";

const MODES: { mode: AutoApprovalMode; label: string }[] = [
  { mode: "off", label: "Off" },
  { mode: "watch", label: "Watch only" },
  { mode: "live", label: "On" },
];

/** The Owner's switch, and a run on the documents already waiting. */
export function AutoApprovalSwitch({ mode }: { mode: AutoApprovalMode }) {
  const [state, setState] = useState<AutoApprovalState>({});
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Automatic approval" className="flex flex-wrap items-center gap-2">
        {MODES.map((m) => (
          <Button key={m.mode} size="sm" variant={m.mode === mode ? "primary" : "secondary"} aria-pressed={m.mode === mode} disabled={pending || m.mode === mode} onClick={() => start(async () => setState(await setAutoApprovalModeAction(m.mode)))}>
            {m.label}
          </Button>
        ))}
        {mode !== "off" && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => setState(await runAutoApprovalAction()))}>
            {pending ? "Working…" : "Check waiting documents now"}
          </Button>
        )}
      </div>
      {(state.ok || state.error) && <Notice tone={state.error ? "blocked" : "done"}>{state.error ?? state.ok}</Notice>}
    </div>
  );
}

/** On an automatically booked document: it is right, or take it back. */
export function AutoApprovalCheck({ documentId, checked }: { documentId: string; checked: boolean }) {
  const [state, setState] = useState<AutoApprovalState>({});
  const [pending, start] = useTransition();
  const [back, takeBack, takingBack] = useActionState(takeBackAutoApprovalAction.bind(null, documentId), {} as AutoApprovalState);
  const error = state.error ?? back.error;
  return (
    <div className="mt-3 flex flex-col gap-3">
      {!checked && (
        <div>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => setState(await confirmAutoApprovalAction(documentId)))}>
            {pending ? "Saving…" : "I checked it: it is right"}
          </Button>
        </div>
      )}
      <form action={takeBack} className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Field label="What is wrong with it?" htmlFor="auto-approval-reason">
            <Input id="auto-approval-reason" name="reason" maxLength={500} required />
          </Field>
        </div>
        <Button type="submit" size="sm" variant="secondary" disabled={takingBack}>{takingBack ? "Taking back…" : "Take back"}</Button>
      </form>
      {error && <p role="alert" className="text-body-regular text-text-error-primary">{error}</p>}
    </div>
  );
}

/** Why staff changed the clerk's codes. Optional: the change itself already teaches it. */
export function CorrectionReason({ documentId, why }: { documentId: string; why: string | null }) {
  const [state, action, pending] = useActionState(explainClerkCorrectionAction.bind(null, documentId), {} as AutoApprovalState);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
      <div className="min-w-56 flex-1">
        <Field label="Why did it change?" htmlFor="clerk-correction-why" error={state.error}>
          <Input id="clerk-correction-why" name="why" maxLength={500} defaultValue={why ?? undefined} required />
        </Field>
      </div>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      {state.ok && <p role="status" className="text-caption-1-regular text-text-tertiary">{state.ok}</p>}
    </form>
  );
}
