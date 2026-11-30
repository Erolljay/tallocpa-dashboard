"use client";

import { useActionState } from "react";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import type { Approval } from "@/lib/audit/cards";
import type { ThresholdDirection, ThresholdUnit } from "@/lib/audit/thresholds";
import { setRuleApprovalAction, setThresholdAction, type AuditRulesState } from "./actions";

/** Owner only: approve a card, put it on hold, or send it back to draft. */
export function ApprovalForm({ ruleKey, approval, note }: { ruleKey: string; approval: Approval; note: string | null }) {
  const [state, action, pending] = useActionState(setRuleApprovalAction.bind(null, ruleKey), {} as AuditRulesState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
      <Field label="Approval" htmlFor="approval">
        <Select id="approval" name="approval" defaultValue={approval}>
          <option value="approved">Approved</option>
          <option value="on_hold">On hold</option>
          <option value="draft">Draft</option>
        </Select>
      </Field>
      <Field label="Note" htmlFor="note" hint="Optional, e.g. why it is on hold.">
        <Input id="note" name="note" defaultValue={note ?? ""} maxLength={500} />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save approval"}</Button>
      {(state.ok || state.error) && (
        <div className="sm:col-span-3"><Notice tone={state.ok ? "done" : "blocked"}>{state.ok ?? state.error}</Notice></div>
      )}
    </form>
  );
}

export interface ThresholdEditorProps {
  thresholdKey: string;
  direction: ThresholdDirection;
  unit: ThresholdUnit;
  amber: number | null;
  red: number | null;
  amberInclusive: boolean;
  redInclusive: boolean;
  notes: string;
}

/** Owner only: one threshold's limits, whether reaching a limit exactly counts, and its note. */
export function ThresholdEditor(p: ThresholdEditorProps) {
  const [state, action, pending] = useActionState(setThresholdAction.bind(null, p.thresholdKey, p.unit), {} as AuditRulesState);
  const unit = p.unit === "years" ? "years" : p.unit === "pct" ? "%" : "";
  const id = (s: string) => `${p.thresholdKey}-${s}`;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <Field label={`Amber${unit ? ` (${unit})` : ""}`} htmlFor={id("amber")} hint="Blank: no amber.">
        <Input id={id("amber")} name="amber" inputMode="decimal" defaultValue={p.amber ?? ""} />
      </Field>
      <Field label={`Red${unit ? ` (${unit})` : ""}`} htmlFor={id("red")} hint="Blank: no red.">
        <Input id={id("red")} name="red" inputMode="decimal" defaultValue={p.red ?? ""} />
      </Field>
      <Checkbox name="amber_inclusive" value="on" defaultSelected={p.amberInclusive} size="sm">Amber when exactly at the limit</Checkbox>
      <Checkbox name="red_inclusive" value="on" defaultSelected={p.redInclusive} size="sm">Red when exactly at the limit</Checkbox>
      <div className="sm:col-span-2">
        <Field label="Note" htmlFor={id("notes")}>
          <Textarea id={id("notes")} name="notes" rows={2} maxLength={2000} defaultValue={p.notes} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save threshold"}</Button>
        {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
        {state.ok && !pending && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
      </div>
    </form>
  );
}
