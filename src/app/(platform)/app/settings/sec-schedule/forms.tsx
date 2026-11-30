"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { approveScheduleAction, saveScheduleAction, type ScheduleState } from "./actions";

export interface ScheduleValues {
  year: number;
  dueDates: string[];
  source: string;
  notes: string;
}

/** A year's schedule: ten dates, by the last digit of the SEC registration number, and the source. */
export function ScheduleForm({ values }: { values: ScheduleValues }) {
  const [state, action, pending] = useActionState(saveScheduleAction, {} as ScheduleState);
  const id = (s: string) => `${s}-${values.year}`;
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Year" htmlFor={id("year")} hint="The year the AFS is filed.">
          <Input id={id("year")} name="year" inputMode="numeric" maxLength={4} required defaultValue={values.year} className="tabular-nums" />
        </Field>
        <Field label="Source" htmlFor={id("source")} hint="The SEC notice or memorandum the dates come from.">
          <Input id={id("source")} name="source" maxLength={1000} required defaultValue={values.source} />
        </Field>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-5">
        <legend className="mb-1.5 text-body-medium text-text-primary">Due date by the last digit of the SEC registration number</legend>
        {Array.from({ length: 10 }, (_, d) => (
          <Field key={d} label={`Ends in ${d}`} htmlFor={id(`digit_${d}`)}>
            <Input id={id(`digit_${d}`)} name={`digit_${d}`} type="date" required defaultValue={values.dueDates[d] ?? undefined} className="tabular-nums" />
          </Field>
        ))}
      </fieldset>
      <Field label="Notes" htmlFor={id("notes")}>
        <Textarea id={id("notes")} name="notes" rows={2} maxLength={2000} defaultValue={values.notes} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save schedule"}</Button>
        {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
      </div>
      {state.error && !pending && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}

export function ApproveScheduleButton({ year }: { year: number }) {
  const [state, action, pending] = useActionState(approveScheduleAction.bind(null, year), {} as ScheduleState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={pending}>{pending ? "Approving…" : `Approve the ${year} schedule`}</Button>
      {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
      {state.error && !pending && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}
