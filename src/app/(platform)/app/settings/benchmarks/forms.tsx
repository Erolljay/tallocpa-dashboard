"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { correctBenchmarkLineAction, verifyBenchmarkSetAction, type BenchmarkState } from "./actions";

export function VerifySetForm({ setId }: { setId: string }) {
  const [state, action, pending] = useActionState(verifyBenchmarkSetAction.bind(null, setId), {} as BenchmarkState);
  return (
    <form action={action} className="flex flex-col gap-3">
      <label className="flex items-start gap-2 text-body-regular text-text-primary">
        <input type="checkbox" name="confirm" className="mt-1 size-4 shrink-0" required />
        <span>A second person checked every row below against the scan, and the corrections are made.</span>
      </label>
      <div>
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Mark as checked"}</Button>
      </div>
      {(state.ok || state.error) && <Notice tone={state.ok ? "done" : "blocked"}>{state.ok ?? state.error}</Notice>}
    </form>
  );
}

export interface LineFigures {
  id: string;
  respondents: number | null;
  model_pct: string | null;
  gpr: string | null;
  it_rate: string | null;
  vat_rate: string | null;
  confidence: "high" | "low";
}

export function CorrectLineForm({ line }: { line: LineFigures }) {
  const [state, action, pending] = useActionState(correctBenchmarkLineAction.bind(null, line.id), {} as BenchmarkState);
  const id = (k: string) => `${k}-${line.id}`;
  const fields = [
    ["respondents", "Respondents", line.respondents],
    ["model_pct", "Model %", line.model_pct],
    ["gpr", "GPR", line.gpr],
    ["it_rate", "IT rate", line.it_rate],
    ["vat_rate", "VAT rate", line.vat_rate],
  ] as const;
  return (
    <form action={action} className="mt-3 grid gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {fields.map(([key, label, value]) => (
          <Field key={key} label={label} htmlFor={id(key)}>
            <Input id={id(key)} name={key} defaultValue={value ?? ""} inputMode="decimal" className="tabular-nums" />
          </Field>
        ))}
        <Field label="Confidence" htmlFor={id("confidence")}>
          <Select id={id("confidence")} name="confidence" defaultValue={line.confidence}>
            <option value="high">High</option>
            <option value="low">Low</option>
          </Select>
        </Field>
      </div>
      <Field label="What was corrected and why" htmlFor={id("reason")} hint="Kept on the line with who and when.">
        <Textarea id={id("reason")} name="reason" rows={2} maxLength={2000} required />
      </Field>
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save correction"}</Button>
      </div>
      {(state.ok || state.error) && <Notice tone={state.ok ? "done" : "blocked"}>{state.ok ?? state.error}</Notice>}
    </form>
  );
}
