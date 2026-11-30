"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import {
  AUDIT_HISTORY,
  AUDIT_HISTORY_LABEL,
  BRIEF_SECTIONS,
  benchmarkLineLabel,
  groupBenchmarkLines,
  type AuditHistory,
  type BenchmarkLine,
  type BriefSections,
} from "@/lib/clients/brief";
import { saveBriefAction, setClassificationAction, type BriefState } from "./actions";

export interface IndustryOption {
  id: string;
  name: string;
  active: boolean;
}

/** The client's industries (from the managed list), benchmark line and audit history. */
export function ClassificationForm({
  clientId,
  industries,
  chosen,
  lines,
  suggestions,
  lineId,
  history,
  year,
}: {
  clientId: string;
  industries: IndustryOption[];
  chosen: string[];
  lines: BenchmarkLine[];
  /** Suggested benchmark lines per industry. */
  suggestions: { industry_id: string; line_id: string }[];
  lineId: string | null;
  history: AuditHistory;
  year: number | null;
}) {
  const [state, action, pending] = useActionState(setClassificationAction.bind(null, clientId), {} as BriefState);
  const [picked, setPicked] = useState<string[]>(chosen);
  const [audit, setAudit] = useState<AuditHistory>(history);
  const [line, setLine] = useState<string>(lineId ?? "");
  const e = state.fieldErrors ?? {};
  // A deactivated industry stays listed only while the client has it.
  const shown = industries.filter((i) => i.active || chosen.includes(i.id));
  const { suggested, others } = groupBenchmarkLines(lines, suggestions.filter((s) => picked.includes(s.industry_id)).map((s) => s.line_id));
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  return (
    <form action={action} className="flex flex-col gap-4">
      <fieldset>
        <legend className="mb-1.5 text-body-medium text-text-primary">Industry</legend>
        <div className="flex flex-wrap gap-2">
          {shown.map((i) => (
            <label key={i.id} className="flex items-center gap-2 rounded-lg border border-separator-border px-3 py-2 text-body-regular text-text-primary has-checked:border-accent-500 has-checked:bg-button-ghost-background">
              <input type="checkbox" name="industries" value={i.id} checked={picked.includes(i.id)} onChange={() => toggle(i.id)} className="size-4" />
              {i.name}{i.active ? "" : " (no longer offered)"}
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-caption-1-medium text-text-secondary">Several allowed. None means Not yet classified. The Owner manages the list in Settings. Industry changes no filing or deadline.</p>
      </fieldset>
      <Field label="Benchmark line" htmlFor="benchmark_line_id" hint="From the BIR benchmark table. Lines suggested for the ticked industries are listed first." error={e.benchmark_line_id}>
        <Select id="benchmark_line_id" name="benchmark_line_id" value={line} onChange={(ev) => setLine(ev.target.value)}>
          <option value="">None chosen</option>
          {suggested.length > 0 && (
            <optgroup label="Suggested for this client's industries">
              {suggested.map((l) => <option key={l.id} value={l.id}>{benchmarkLineLabel(l)}</option>)}
            </optgroup>
          )}
          <optgroup label={suggested.length > 0 ? "All other lines" : "All lines"}>
            {others.map((l) => <option key={l.id} value={l.id}>{benchmarkLineLabel(l)}</option>)}
          </optgroup>
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="BIR audit history" htmlFor="audit_history" error={e.audit_history}>
          <Select id="audit_history" name="audit_history" value={audit} onChange={(ev) => setAudit(ev.target.value as AuditHistory)}>
            {AUDIT_HISTORY.map((h) => <option key={h} value={h}>{AUDIT_HISTORY_LABEL[h]}</option>)}
          </Select>
        </Field>
        {audit === "audited" && (
          <Field label="Last year audited" htmlFor="last_audited_year" hint="The taxable year the BIR last audited." error={e.last_audited_year}>
            <Input id="last_audited_year" name="last_audited_year" inputMode="numeric" maxLength={4} required defaultValue={year ?? undefined} className="tabular-nums" />
          </Field>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
      </div>
      {state.error && !state.fieldErrors && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}

/** The staff-written sections of the brief. Each save becomes the next version. */
export function BriefForm({ clientId, version, sections, coaRules }: { clientId: string; version: number; sections: BriefSections; coaRules?: ReactNode }) {
  const [state, action, pending] = useActionState(saveBriefAction.bind(null, clientId), {} as BriefState);
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="version" value={version} readOnly />
      {BRIEF_SECTIONS.map((s) => (
        <div key={s.key} className="flex flex-col gap-2">
          <Field label={s.title} htmlFor={`brief-${s.key}`} hint={s.hint}>
            <Textarea id={`brief-${s.key}`} name={s.key} rows={s.key === "decisions" ? 6 : 4} defaultValue={sections[s.key]} />
          </Field>
          {/* The client's active chart-of-accounts mapping rules, read-only (managed in the chart of accounts). */}
          {s.key === "coa_notes" && coaRules}
        </div>
      ))}
      <p className="text-caption-1-medium text-text-secondary">Plain text or Markdown. Internal: never shown in the client portal.</p>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save brief"}</Button>
        {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
      </div>
    </form>
  );
}
