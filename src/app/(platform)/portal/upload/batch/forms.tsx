"use client";

import { useActionState, useState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import type { BatchKind } from "@/lib/batch/register";
import { formatAmount } from "@/lib/returns/money";
import { previewPortalBatchAction, sendPortalBatchAction, type PortalBatchState } from "./actions";

export function PortalBatchUpload({ clientId, kind }: { clientId: string; kind: BatchKind }) {
  const [file, setFile] = useState<File | null>(null);
  const [checked, check, checking] = useActionState(previewPortalBatchAction.bind(null, clientId, kind), {} as PortalBatchState);
  const [sent, send, sending] = useActionState(sendPortalBatchAction.bind(null, clientId, kind), {} as PortalBatchState);
  const preview = sent.preview ?? checked.preview;
  const tooBig = file != null && file.size > 950_000;
  return (
    <div className="space-y-4">
      <form action={check} className="flex flex-wrap items-end gap-3">
        <Field label="Your filled-in register (.xlsx)" htmlFor="portal_batch_file">
          <Input id="portal_batch_file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required onChange={(x) => setFile(x.target.files?.[0] ?? null)} className="py-1.5" />
        </Field>
        <Button type="submit" variant="secondary" disabled={checking || !file || tooBig}>{checking ? "Checking…" : "Check the file"}</Button>
      </form>
      {tooBig && <Notice tone="blocked">The file is over 1 MB. Split it into two files (for example by half-month).</Notice>}
      {checked.error && <Notice tone="blocked">{checked.error}</Notice>}
      {preview && !sent.ok && (
        <div className="space-y-3">
          {preview.errorCount > 0 ? (
            <Notice tone="blocked">{preview.errorCount} of {preview.rowCount} rows need fixing. Correct them in your file and check it again.</Notice>
          ) : (
            <Notice tone="done">All {preview.rowCount} rows are complete: {formatAmount(preview.total)} in total.</Notice>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-body-regular">
              <thead className="text-body-medium text-text-tertiary">
                <tr><th className="pb-2 text-start">Row</th><th className="pb-2 text-start">Date</th><th className="pb-2 text-start">No.</th><th className="pb-2 text-start">Customer / supplier</th><th className="pb-2 text-end">Total</th><th className="pb-2 ps-3 text-start">To fix</th></tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className="border-t border-separator-border align-top">
                    <td className="py-2 pe-3 tabular-nums text-text-secondary">{r.line}</td>
                    <td className="py-2 pe-3 tabular-nums">{r.date ?? "—"}</td>
                    <td className="py-2 pe-3">{r.number ?? "—"}</td>
                    <td className="py-2 pe-3">{r.party}</td>
                    <td className="py-2 text-end tabular-nums">{formatAmount(r.total)}</td>
                    <td className="py-2 ps-3">{r.errors.length ? <ul className="space-y-0.5 text-text-error-primary">{r.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : <span className="text-text-tertiary">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.shown < preview.rowCount && <p className="mt-2 text-caption-1-regular text-text-tertiary">Showing {preview.shown} of {preview.rowCount} rows, the ones to fix first.</p>}
          </div>
        </div>
      )}
      {checked.preview && checked.preview.errorCount === 0 && file && !sent.ok && (
        <form
          action={(fd) => {
            fd.set("file", file);
            return send(fd);
          }}
        >
          <Button type="submit" disabled={sending}>{sending ? "Sending…" : `Send ${checked.preview.rowCount} rows to Tallo CPA`}</Button>
        </form>
      )}
      {sent.error && <Notice tone="blocked">{sent.error}</Notice>}
      {sent.ok && <Notice tone="done">{sent.ok}</Notice>}
    </div>
  );
}
