"use client";

import { useActionState } from "react";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Button, Field, Notice, Textarea } from "@/components/ui";
import { approvePlaybookSectionAction, returnPlaybookSectionAction, savePlaybookSectionAction, type PlaybookState } from "./actions";

function Result({ state, pending }: { state: PlaybookState; pending: boolean }) {
  if (state.error) return <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>;
  if (state.ok && !pending) return <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>;
  return null;
}

/** The Owner or a Reviewer: the section's text and citations, saved as a new version. */
export function EditSectionForm({
  industryId,
  section,
  version,
  body,
  citations,
  isOwner,
}: {
  industryId: string;
  section: string;
  version: number;
  body: string;
  citations: string;
  isOwner: boolean;
}) {
  const [state, action, pending] = useActionState(savePlaybookSectionAction.bind(null, industryId, section, version), {} as PlaybookState);
  const id = (s: string) => `${section}-${s}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field label="Text (Markdown)" htmlFor={id("body")} hint="Explain the reasoning; never put a client's name or figures here.">
        <Textarea id={id("body")} name="body_md" rows={10} maxLength={50000} defaultValue={body} required />
      </Field>
      <Field label="Citations" htmlFor={id("citations")} hint="One per line: source | link | valid as of (YYYY-MM-DD). Leave the link empty when there is none.">
        <Textarea id={id("citations")} name="citations" rows={3} dir="ltr" defaultValue={citations} placeholder="RR No. 3-2024, Sec. 2 | https://bir-cdn.bir.gov.ph/… | 2026-11-30" />
      </Field>
      {isOwner && (
        <Checkbox name="approve" value="on" size="sm">Approve as I save</Checkbox>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save new version"}</Button>
        <Result state={state} pending={pending} />
      </div>
      {!isOwner && <p className="text-caption-1-regular text-text-tertiary">Saving makes it a draft until the Owner approves it.</p>}
    </form>
  );
}

/** The Owner: approve the draft version on screen, or return it with a note. */
export function ReviewSectionForms({ industryId, section, version }: { industryId: string; section: string; version: number }) {
  const [approved, approve, approving] = useActionState(approvePlaybookSectionAction.bind(null, industryId, section, version), {} as PlaybookState);
  const [returned, giveBack, returning] = useActionState(returnPlaybookSectionAction.bind(null, industryId, section), {} as PlaybookState);
  const id = `${section}-return-note`;
  return (
    <div className="flex flex-col gap-3">
      <form action={approve} className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={approving}>{approving ? "Approving…" : `Approve version ${version}`}</Button>
        <Result state={approved} pending={approving} />
      </form>
      <form action={giveBack} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Or return it" htmlFor={id} hint="Say what to change. An earlier approved text stays in force.">
          <Textarea id={id} name="note" rows={2} maxLength={1000} required />
        </Field>
        <Button type="submit" variant="secondary" disabled={returning}>{returning ? "Returning…" : "Return"}</Button>
        {(returned.ok || returned.error) && (
          <div className="sm:col-span-2"><Notice tone={returned.ok ? "done" : "blocked"}>{returned.ok ?? returned.error}</Notice></div>
        )}
      </form>
    </div>
  );
}
