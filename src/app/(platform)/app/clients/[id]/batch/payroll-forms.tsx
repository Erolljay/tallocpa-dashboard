"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { PAY_PERIODS } from "@/lib/payroll/periods";
import { previewRegisterAction, submitRegisterAction, type RegisterState } from "../payroll/actions";
import { PreviewTable } from "../payroll/forms";

/**
 * The payroll tab's upload: check the rows, then send the register for review. Nothing is
 * saved into the month here; a reviewer posts it from the payroll month page.
 */
export function RegisterSubmit({ clientId, month }: { clientId: string; month: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, previewAction, previewing] = useActionState(previewRegisterAction.bind(null, clientId, month), {} as RegisterState);
  const [sent, sendAction, sending] = useActionState(submitRegisterAction.bind(null, clientId, month), {} as RegisterState & { submissionMonth?: string });
  const shown = sent.preview ?? preview.preview;
  const tooBig = file != null && file.size > 950_000;
  if (sent.ok) {
    return (
      <Notice tone="done">
        {sent.ok}{" "}
        {sent.submissionMonth && <Link href={`/app/clients/${clientId}/payroll/month/${sent.submissionMonth}`} className="text-button-ghost-foreground underline">Open the month to review it</Link>}
      </Notice>
    );
  }
  return (
    <div className="space-y-4">
      <form action={previewAction} className="flex flex-wrap items-end gap-3">
        <Field label="Filled-in register (.xlsx)" htmlFor="payroll_register_file">
          <Input id="payroll_register_file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required onChange={(x) => setFile(x.target.files?.[0] ?? null)} className="py-1.5" />
        </Field>
        <Button type="submit" variant="secondary" disabled={previewing || !file || tooBig}>{previewing ? "Checking…" : "Check the rows"}</Button>
      </form>
      {tooBig && <Notice tone="blocked">The file is over 1 MB. Delete unused rows and sheets, or split it into two files.</Notice>}
      {preview.error && <Notice tone="blocked">{preview.error}</Notice>}
      {shown && <PreviewTable preview={shown} />}
      {preview.preview && preview.preview.errors.length === 0 && file && (
        <form
          action={(fd) => {
            fd.set("file", file);
            return sendAction(fd);
          }}
          className="flex flex-wrap items-center gap-4"
        >
          <label className="flex items-center gap-2 text-body-regular text-text-primary" htmlFor="payroll_register_period">
            Pay period
            <Select id="payroll_register_period" name="pay_period" defaultValue="month" className="w-auto">
              {Object.entries(PAY_PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select>
          </label>
          <Button type="submit" disabled={sending}>{sending ? "Sending…" : `Send ${preview.preview.rowCount} row${preview.preview.rowCount === 1 ? "" : "s"} for review`}</Button>
        </form>
      )}
      {sent.error && <Notice tone="blocked">{sent.error}</Notice>}
    </div>
  );
}
