"use client";

import { useState, useTransition } from "react";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { Z_AMOUNTS } from "@/lib/z-reading/fields";
import { confirmZReadingAction } from "./z-reading-actions";

export interface ZFormValues {
  machine_id: string;
  report_kind: "daily" | "monthly";
  period_start: string;
  z_counter: string;
  amounts: Record<string, string>;
}

/** Staff check what OCR read against the photo and confirm; figures OCR was unsure of are marked. */
export function ZReadingForm({ documentId, machines, initial, unsure, editable, minRead }: {
  documentId: string;
  machines: { id: string; min: string; branch: string | null; z_frequency: string }[];
  initial: ZFormValues;
  unsure: string[];
  editable: boolean;
  minRead: string | null;
}) {
  const [v, setV] = useState(initial);
  const [result, setResult] = useState<{ error?: string; ok?: string }>({});
  const [saving, start] = useTransition();
  const mark = (k: string) => (unsure.includes(k) ? "OCR was unsure: check it on the photo" : undefined);
  const confirm = () =>
    start(async () => {
      setResult(await confirmZReadingAction(documentId, { machine_id: v.machine_id, report_kind: v.report_kind, period_start: v.period_start, z_counter: v.z_counter, ...v.amounts }));
    });
  return (
    <div className="space-y-4">
      {machines.length === 0 && <Notice tone="blocked">This client has no POS machines recorded. Add them on its Onboarding page (How the client issues invoices) first.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Machine (MIN)" htmlFor="z_machine" hint={minRead ? `OCR read: ${minRead}` : mark("min")}>
          <Select id="z_machine" value={v.machine_id} disabled={!editable} onChange={(e) => setV({ ...v, machine_id: e.target.value })}>
            <option value="">Choose…</option>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.min}{m.branch ? ` · ${m.branch}` : ""}</option>)}
          </Select>
        </Field>
        <Field label="Reading" htmlFor="z_kind">
          <Select id="z_kind" value={v.report_kind} disabled={!editable} onChange={(e) => setV({ ...v, report_kind: e.target.value as "daily" | "monthly" })}>
            <option value="daily">Daily Z-reading</option>
            <option value="monthly">Monthly report</option>
          </Select>
        </Field>
        <Field label={v.report_kind === "monthly" ? "Any date in the month" : "Date"} htmlFor="z_date" hint={mark("date")}>
          <Input id="z_date" type="date" value={v.period_start} disabled={!editable} onChange={(e) => setV({ ...v, period_start: e.target.value })} />
        </Field>
        <Field label="Z counter" htmlFor="z_counter">
          <Input id="z_counter" value={v.z_counter} disabled={!editable} onChange={(e) => setV({ ...v, z_counter: e.target.value })} />
        </Field>
        {Z_AMOUNTS.map((a) => (
          <Field key={a.key} label={a.key === "net_sales" ? `${a.label} (required)` : a.label} htmlFor={`z_${a.key}`} hint={mark(a.key)}>
            <Input id={`z_${a.key}`} inputMode="decimal" value={v.amounts[a.key] ?? ""} disabled={!editable} onChange={(e) => setV({ ...v, amounts: { ...v.amounts, [a.key]: e.target.value } })} />
          </Field>
        ))}
      </div>
      <p className="text-caption-1-regular text-text-tertiary">Net sales are gross less returns and regular discounts. The SC/PWD discount is separate and not deducted.</p>
      {editable && <Button onClick={confirm} disabled={saving || !v.machine_id || !v.period_start || !v.amounts.net_sales}>{saving ? "Confirming…" : "Confirm the Z-reading"}</Button>}
      {result.error && <Notice tone="blocked">{result.error}</Notice>}
      {result.ok && <Notice tone="done">{result.ok}</Notice>}
    </div>
  );
}
