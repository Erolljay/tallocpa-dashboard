"use client";

import { useActionState, useState } from "react";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Button, Field, Notice, Textarea } from "@/components/ui";
import { markBriefReviewedAction, markScriptReadyAction, saveScriptAction, startScriptAction, type ScriptState } from "@/app/(platform)/app/scripts/actions";
import { SCRIPT_LIMITS, type ScriptSection } from "@/lib/scripts/templates";

function Result({ state }: { state: ScriptState }) {
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <span role="status" className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  return null;
}

/**
 * The script's questions as a checklist to follow during the call or meeting. The ticks
 * help the person keep their place; they are not saved.
 */
export function ScriptChecklist({ sections }: { sections: ScriptSection[] }) {
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const asked = sections.filter((s) => s.questions.length > 0);
  if (asked.length === 0) return <p className="text-body-regular text-text-secondary">No questions in this script.</p>;
  const toggle = (k: string, on: boolean) => setDone((cur) => {
    const next = new Set(cur);
    if (on) next.add(k);
    else next.delete(k);
    return next;
  });
  return (
    <div className="flex flex-col gap-4">
      {asked.map((s, i) => (
        <fieldset key={`${i}-${s.section}`} className="flex flex-col gap-2">
          <legend className="mb-1 text-body-medium text-text-primary">{s.section}</legend>
          {s.questions.map((q, j) => {
            const k = `${i}.${j}`;
            return (
              <Checkbox key={k} size="sm" isSelected={done.has(k)} onChange={(on) => toggle(k, on)}>
                <span className="text-body-regular text-text-primary">{q}</span>
              </Checkbox>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}

/** Starts a script from the firm's template, for a person to fill. */
export function StartScriptButton({ kind, subjectId, label }: { kind: string; subjectId: string; label: string }) {
  const [state, action, pending] = useActionState(async () => startScriptAction(kind, subjectId), {} as ScriptState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Starting…" : label}</Button>
      <Result state={state} />
    </form>
  );
}

/** Marks a script ready for the call or meeting. */
export function MarkReadyButton({ kind, subjectId, scriptId }: { kind: string; subjectId: string; scriptId: string }) {
  const [state, action, pending] = useActionState(async () => markScriptReadyAction(kind, subjectId, scriptId), {} as ScriptState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Mark ready"}</Button>
      <Result state={state} />
    </form>
  );
}

/** Edits the script's Markdown; the questions are read again from its headings. */
export function EditScriptForm({ kind, subjectId, body }: { kind: string; subjectId: string; body: string }) {
  const [state, action, pending] = useActionState(saveScriptAction.bind(null, kind, subjectId), {} as ScriptState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field label="Script (Markdown)" htmlFor={`script-${kind}-${subjectId}`} hint="Keep the numbered headings (## 1. …): the questions and the minutes follow them. Saving makes it a draft again.">
        <Textarea id={`script-${kind}-${subjectId}`} name="body_md" rows={16} maxLength={SCRIPT_LIMITS.body} defaultValue={body} className="font-mono text-caption-1-regular" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** The Owner or the lead's reviewer marks the Prospect Brief reviewed. */
export function MarkBriefReviewedButton({ leadId, briefId }: { leadId: string; briefId: string }) {
  const [state, action, pending] = useActionState(async () => markBriefReviewedAction(leadId, briefId), {} as ScriptState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Mark reviewed"}</Button>
      <Result state={state} />
    </form>
  );
}
