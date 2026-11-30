"use client";

import { useActionState } from "react";
import { Button, Field, Textarea } from "@/components/ui";
import { acceptExplanationAction, saveExplanationAction, type BriefState } from "./actions";

function Result({ state }: { state: BriefState }) {
  if (!state.error && !state.ok) return null;
  return <span className={state.error ? "text-caption-1-regular text-text-error-primary" : "text-caption-1-regular text-text-secondary"}>{state.error ?? state.ok}</span>;
}

/** The explanation and the documents to prepare for one signal (Audit readiness). */
export function ExplanationForm({ clientId, year, signal, explanation, documents }: { clientId: string; year: number; signal: string; explanation: string; documents: string }) {
  const [state, action, pending] = useActionState(saveExplanationAction.bind(null, clientId, year, signal), {} as BriefState);
  const id = `ex-${signal}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field label="Explanation" htmlFor={`${id}-text`} hint="The client's reason, in plain words, as you would give it to the examiner." error={state.fieldErrors?.explanation}>
        <Textarea id={`${id}-text`} name="explanation" rows={4} maxLength={10000} required defaultValue={explanation} />
      </Field>
      <Field label="Documents to prepare" htmlFor={`${id}-docs`} hint="The support to have ready now: contracts, letters, ledgers, reconciliations.">
        <Textarea id={`${id}-docs`} name="documents" rows={3} maxLength={10000} defaultValue={documents} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function AcceptExplanationButton({ clientId, id }: { clientId: string; id: string }) {
  const [state, action, pending] = useActionState(acceptExplanationAction.bind(null, clientId, id), {} as BriefState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Accepting…" : "Accept"}</Button>
      <Result state={state} />
    </form>
  );
}
