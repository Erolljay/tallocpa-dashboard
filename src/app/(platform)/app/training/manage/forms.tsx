"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { TRACK_LABEL, TRACKS, type Track } from "@/lib/training/progress";
import { saveCertificateAction, saveTrainingPersonAction, saveTrainingSettingsAction, type TrainingState } from "../actions";

function Result({ state }: { state: TrainingState }) {
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  return state.ok ? <Notice tone="done">{state.ok}</Notice> : null;
}

function Tick({ name, value, defaultChecked, label, hint, disabled }: { name: string; value?: string; defaultChecked: boolean; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-body-regular text-text-primary">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} disabled={disabled} className="mt-0.5 size-4 shrink-0 accent-action" />
      <span>
        {label}
        {hint && <span className="block text-caption-1-regular text-text-secondary">{hint}</span>}
      </span>
    </label>
  );
}

export function SettingsForm({ open, require, oneForAll, passMark }: { open: boolean; require: boolean; oneForAll: boolean; passMark: number }) {
  const [state, action, pending] = useActionState(saveTrainingSettingsAction, {} as TrainingState);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Tick name="open" defaultChecked={open} label="Open the training to staff" hint="Until then only you can see the lessons." />
      <Tick name="require" defaultChecked={require} label="Training before work" hint="Staff who have not finished open only the training, unless you give them a finish-by date or let them through below. You are never locked." />
      <Tick name="one_for_all" defaultChecked={oneForAll} label="One training for everybody" hint="Off: core lessons, then the lessons of each person's role." />
      <div className="max-w-xs">
        <Field label="Passing score (%)" htmlFor="pass_mark" hint="For each module's test. Tests already passed stay passed.">
          <Input id="pass_mark" name="pass_mark" type="number" min={50} max={100} step={5} defaultValue={passMark} required />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button><Result state={state} /></div>
    </form>
  );
}

export function PersonForm({ userId, name, tracks, finishBy, reason, oneForAll }: { userId: string; name: string; tracks: Track[]; finishBy: string | null; reason: string | null; oneForAll: boolean }) {
  const [state, action, pending] = useActionState(saveTrainingPersonAction.bind(null, userId), {} as TrainingState);
  return (
    <form action={action} className="mt-3 flex flex-col gap-4 rounded-2xl bg-background-secondary-default p-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body-medium text-text-primary">Lessons after the core ones</legend>
        <div className="flex flex-wrap gap-4">
          {TRACKS.map((t) => <Tick key={t} name="tracks" value={t} defaultChecked={tracks.includes(t)} label={TRACK_LABEL[t]} />)}
        </div>
        <p className="text-caption-1-regular text-text-secondary">{oneForAll ? "One training for everybody is on, so this has no effect now." : "None ticked: the lessons of their role."}</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Finish by" htmlFor={`${userId}-finish`} hint="They keep working until the end of this day. Empty: training comes first.">
          <Input id={`${userId}-finish`} name="finish_by" type="date" defaultValue={finishBy ?? ""} />
        </Field>
        <Field label="Let them through: reason" htmlFor={`${userId}-reason`} hint="With a reason they work before they finish. Clear it to take that back.">
          <Input id={`${userId}-reason`} name="reason" maxLength={300} defaultValue={reason ?? ""} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : `Save ${name}'s training`}</Button><Result state={state} /></div>
    </form>
  );
}

export function CertificateForm({ title, text }: { title: string; text: string }) {
  const [state, action, pending] = useActionState(saveCertificateAction, {} as TrainingState);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Title" htmlFor="title"><Input id="title" name="title" maxLength={120} defaultValue={title} required /></Field>
      <Field label="Text after the person's name" htmlFor="text" hint="A change needs your approval again. Certificates already made keep their wording."><Textarea id="text" name="text" rows={3} maxLength={600} defaultValue={text} required /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" name="decision" value="approve" disabled={pending}>Save and approve</Button>
        <Button type="submit" name="decision" value="draft" variant="secondary" disabled={pending}>Save as a draft</Button>
        <Result state={state} />
      </div>
    </form>
  );
}
