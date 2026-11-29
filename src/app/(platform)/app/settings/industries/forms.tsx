"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { addIndustryAction, updateIndustryAction, type IndustryState } from "./actions";

export function AddIndustryForm() {
  const [state, action, pending] = useActionState(addIndustryAction, {} as IndustryState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Name" htmlFor="name" hint="As staff should see it on a client, e.g. Food service.">
        <Input id="name" name="name" maxLength={80} required />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add industry"}</Button>
      {(state.ok || state.error) && (
        <div className="sm:col-span-2"><Notice tone={state.ok ? "done" : "blocked"}>{state.ok ?? state.error}</Notice></div>
      )}
    </form>
  );
}

export function IndustryRowForm({ industry }: { industry: { id: string; name: string; active: boolean } }) {
  const [state, action, pending] = useActionState(updateIndustryAction.bind(null, industry.id), {} as IndustryState);
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
      <label className="sr-only" htmlFor={`name-${industry.id}`}>Name</label>
      <Input id={`name-${industry.id}`} name="name" defaultValue={industry.name} maxLength={80} required />
      <label className="flex items-center gap-1.5 text-body-regular text-text-primary">
        <input type="checkbox" name="active" defaultChecked={industry.active} className="size-4" /> Offered
      </label>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary sm:col-span-3">{state.error}</span>}
      {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text sm:col-span-3">{state.ok}</span>}
    </form>
  );
}
