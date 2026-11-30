"use client";

import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { MONTHS, NTHS, WEEKDAYS } from "@/lib/sec/deadlines";
import { recordMeetingAction, setSecProfileAction, type SecState } from "./sec-actions";

export interface SecProfileValues {
  sec_registration_no: string;
  meeting_kind: "" | "fixed" | "rule";
  meeting_month: number | null;
  meeting_day: number | null;
  meeting_nth: number | null;
  meeting_weekday: number | null;
  bylaws_reference: string;
}

function Result({ state, pending }: { state: SecState; pending: boolean }) {
  if (pending) return null;
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>;
  return null;
}

/** The SEC registration number and the by-laws annual meeting (a fixed date or a rule). */
export function SecProfileForm({ clientId, values }: { clientId: string; values: SecProfileValues }) {
  const [state, action, pending] = useActionState(setSecProfileAction.bind(null, clientId), {} as SecState);
  const [kind, setKind] = useState(values.meeting_kind);
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="SEC registration no." htmlFor="sec_registration_no" hint="The AFS date follows its last digit.">
          <Input id="sec_registration_no" name="sec_registration_no" maxLength={40} defaultValue={values.sec_registration_no} className="tabular-nums" />
        </Field>
        <Field label="Annual meeting (by-laws)" htmlFor="meeting_kind">
          <Select id="meeting_kind" name="meeting_kind" value={kind} onChange={(e) => setKind(e.target.value as SecProfileValues["meeting_kind"])}>
            <option value="">Not set</option>
            <option value="fixed">A fixed date</option>
            <option value="rule">A rule (e.g. second Tuesday of May)</option>
          </Select>
        </Field>
      </div>
      {kind !== "" && (
        <div className="grid gap-4 sm:grid-cols-3">
          {kind === "rule" && (
            <>
              <Field label="Which" htmlFor="meeting_nth">
                <Select id="meeting_nth" name="meeting_nth" defaultValue={values.meeting_nth ?? 1}>
                  {["1", "2", "3", "4", "-1"].map((n) => <option key={n} value={n}>{NTHS[n]}</option>)}
                </Select>
              </Field>
              <Field label="Day of the week" htmlFor="meeting_weekday">
                <Select id="meeting_weekday" name="meeting_weekday" defaultValue={values.meeting_weekday ?? 2}>
                  {Object.entries(WEEKDAYS).map(([n, name]) => <option key={n} value={n}>{name}</option>)}
                </Select>
              </Field>
            </>
          )}
          <Field label={kind === "rule" ? "Of the month" : "Month"} htmlFor="meeting_month">
            <Select id="meeting_month" name="meeting_month" defaultValue={values.meeting_month ?? 5}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </Field>
          {kind === "fixed" && (
            <Field label="Day" htmlFor="meeting_day" hint="29 February falls on the 28th in other years.">
              <Input id="meeting_day" name="meeting_day" inputMode="numeric" maxLength={2} required defaultValue={values.meeting_day ?? undefined} className="tabular-nums" />
            </Field>
          )}
        </div>
      )}
      <Field label="By-laws reference" htmlFor="bylaws_reference" hint="Article and section, or a note (e.g. amended by-laws of 2021).">
        <Textarea id="bylaws_reference" name="bylaws_reference" rows={2} maxLength={2000} defaultValue={values.bylaws_reference} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save SEC details"}</Button>
        <Result state={state} pending={pending} />
      </div>
    </form>
  );
}

/** The year's actual meeting: held on a date, not held, or not recorded (the by-laws date applies). */
export function MeetingRecordForm({ clientId, year, held, actualOn, note }: { clientId: string; year: number; held: boolean | null; actualOn: string | null; note: string }) {
  const [state, action, pending] = useActionState(recordMeetingAction.bind(null, clientId), {} as SecState);
  const [outcome, setOutcome] = useState(held == null ? "" : held ? "held" : "not_held");
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="year" value={year} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`${year} meeting`} htmlFor={`outcome-${year}`}>
          <Select id={`outcome-${year}`} name="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">Not recorded (by-laws date)</option>
            <option value="held">Held on…</option>
            <option value="not_held">Not held</option>
          </Select>
        </Field>
        {outcome === "held" && (
          <Field label="Date held" htmlFor={`actual-${year}`}>
            <Input id={`actual-${year}`} name="actual_meeting_on" type="date" required min={`${year}-01-01`} max={`${year}-12-31`} defaultValue={actualOn ?? undefined} className="tabular-nums" />
          </Field>
        )}
      </div>
      {outcome !== "" && (
        <Field label="Note" htmlFor={`note-${year}`}>
          <Input id={`note-${year}`} name="note" maxLength={2000} defaultValue={note} />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <Result state={state} pending={pending} />
      </div>
    </form>
  );
}
