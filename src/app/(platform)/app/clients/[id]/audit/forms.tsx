"use client";

import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { AUTHORITY_KINDS, AUTHORITY_LABEL, EVENT_KINDS, EVENT_LABEL, MANUAL_REASON, SECOND_ELA_WARNING, type AuthorityKind, type EventKind } from "@/lib/audit/case-deadlines";
import { addAuditEventAction, openAuditCaseAction, setAuditCaseStatusAction, setAuditEventDoneAction, type AuditCaseState } from "./actions";

function Result({ state }: { state: AuditCaseState }) {
  return (
    <>
      {state.warning && <Notice tone="waiting">{state.warning}</Notice>}
      {(state.error || state.ok) && (
        <span className={state.error ? "text-caption-1-regular text-text-error-primary" : "text-caption-1-regular text-text-secondary"}>{state.error ?? state.ok}</span>
      )}
    </>
  );
}

const TAXES = ["Income tax", "VAT", "Percentage tax", "Withholding tax on compensation", "Expanded withholding tax", "Final withholding tax", "Documentary stamp tax"];

/** Whether a due date is computed for a kind, and the reason when it is not (worked out on the server from the approved cards). */
export type Computed = Partial<Record<EventKind | `authority:${AuthorityKind}`, { computed: boolean; text: string }>>;

function DueHint({ info }: { info: { computed: boolean; text: string } | undefined }) {
  if (!info) return null;
  return <p className="text-caption-1-regular text-text-secondary">{info.computed ? `Computed by the app: ${info.text}` : info.text}</p>;
}

/** Opens an audit case with its authority (the records request). */
export function OpenCaseForm({
  clientId,
  mailId,
  years,
  openElaYears,
  computed,
  initial,
}: {
  clientId: string;
  mailId: string | null;
  years: number[];
  openElaYears: number[];
  computed: Computed;
  initial: { authorityKind: AuthorityKind; receivedOn: string };
}) {
  const [state, action, pending] = useActionState(openAuditCaseAction.bind(null, clientId, mailId), {} as AuditCaseState);
  const [kind, setKind] = useState<AuthorityKind>(initial.authorityKind);
  const [year, setYear] = useState<number>(years[0]);
  const info = computed[`authority:${kind}`];
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Authority" htmlFor="case-kind">
          <Select id="case-kind" name="authority_kind" value={kind} onChange={(e) => setKind(e.target.value as AuthorityKind)}>
            {AUTHORITY_KINDS.map((k) => <option key={k} value={k}>{AUTHORITY_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Taxable year covered" htmlFor="case-year">
          <Select id="case-year" name="taxable_year" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        </Field>
        <Field label="Authority number" htmlFor="case-no">
          <Input id="case-no" name="authority_no" maxLength={100} dir="ltr" />
        </Field>
        <Field label="Issued on" htmlFor="case-issued">
          <Input id="case-issued" name="issued_on" type="date" />
        </Field>
        <Field label="Received on" htmlFor="case-received">
          <Input id="case-received" name="received_on" type="date" required defaultValue={initial.receivedOn} />
        </Field>
        {info && !info.computed && (
          <Field label="Due date from the authority (optional)" htmlFor="case-due">
            <Input id="case-due" name="due_on" type="date" />
          </Field>
        )}
      </div>
      <DueHint info={info} />
      {kind === "eLA" && openElaYears.includes(year) && <Notice tone="waiting">{SECOND_ELA_WARNING}</Notice>}
      <fieldset>
        <legend className="mb-1.5 text-body-medium text-text-primary">Taxes covered</legend>
        <div className="flex flex-wrap gap-2">
          {TAXES.map((t) => (
            <label key={t} className="flex items-center gap-2 rounded-lg border border-separator-border px-3 py-2 text-body-regular text-text-primary has-checked:border-accent-500 has-checked:bg-button-ghost-background">
              <input type="checkbox" name="taxes_covered" value={t} className="size-4" />
              {t}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Periods covered" htmlFor="case-periods" hint="As written on the authority, e.g. January 1 to December 31, 2024.">
        <Input id="case-periods" name="periods" maxLength={500} />
      </Field>
      <Field label="Notes" htmlFor="case-notes">
        <Textarea id="case-notes" name="notes" rows={3} maxLength={10000} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>{pending ? "Opening…" : "Open the case"}</Button>
      </div>
      <Result state={state} />
    </form>
  );
}

/** Adds a notice to an open case; the due date is computed when an approved rule covers it. */
export function AddEventForm({ clientId, caseId, authorityKind, mailId, computed, initial }: { clientId: string; caseId: string; authorityKind: AuthorityKind; mailId: string | null; computed: Computed; initial?: { kind: EventKind; receivedOn: string } }) {
  const [state, action, pending] = useActionState(addAuditEventAction.bind(null, clientId, caseId, authorityKind, mailId), {} as AuditCaseState);
  const [kind, setKind] = useState<EventKind>(initial?.kind ?? "first_notice_records");
  const info = kind === "authority" ? computed[`authority:${authorityKind}`] : computed[kind];
  const id = `ev-${caseId}`;
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Notice" htmlFor={`${id}-kind`}>
          <Select id={`${id}-kind`} name="kind" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
            {EVENT_KINDS.map((k) => <option key={k} value={k}>{EVENT_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Received on" htmlFor={`${id}-received`}>
          <Input id={`${id}-received`} name="received_on" type="date" defaultValue={initial?.receivedOn} />
        </Field>
        {info && !info.computed && (
          <Field label="Due date from the notice" htmlFor={`${id}-due`}>
            <Input id={`${id}-due`} name="due_on" type="date" />
          </Field>
        )}
      </div>
      <DueHint info={info ?? { computed: false, text: MANUAL_REASON[kind] }} />
      <Field label="Notes" htmlFor={`${id}-notes`}>
        <Textarea id={`${id}-notes`} name="notes" rows={2} maxLength={10000} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Adding…" : "Add the notice"}</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function EventDoneForm({ clientId, eventId, answered, today }: { clientId: string; eventId: string; answered: boolean; today: string }) {
  const [state, action, pending] = useActionState(setAuditEventDoneAction.bind(null, clientId, eventId, !answered), {} as AuditCaseState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {!answered && <Input aria-label="Date answered" name="done_on" type="date" defaultValue={today} max={today} className="w-40" />}
      <Button type="submit" size="sm" variant={answered ? "ghost" : "secondary"} disabled={pending}>{answered ? "Mark not answered" : "Mark answered"}</Button>
      <Result state={state} />
    </form>
  );
}

export function CaseStatusForm({ clientId, caseId, status }: { clientId: string; caseId: string; status: "open" | "closed" }) {
  const to = status === "open" ? "closed" : "open";
  const [state, action, pending] = useActionState(setAuditCaseStatusAction.bind(null, clientId, caseId, to), {} as AuditCaseState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      {to === "closed" && (
        <Field label="Closing note" htmlFor={`close-${caseId}`}>
          <Input id={`close-${caseId}`} name="notes" maxLength={1000} placeholder="e.g. Termination letter received" className="w-72" />
        </Field>
      )}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{to === "closed" ? "Close the case" : "Reopen the case"}</Button>
      <Result state={state} />
    </form>
  );
}
