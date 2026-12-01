"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { Badge, Button, Card, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import type { AccountRef, PartyStatus } from "@/lib/batch/review";
import { formatAmount } from "@/lib/returns/money";
import { discardBatchAction, postStagedBatchAction } from "../actions";

export interface ReviewRow {
  row: number;
  date: string | null;
  number: string | null;
  party: string;
  tin: string | null;
  total: number;
  partyStatus: PartyStatus;
  directoryName: string | null;
  flags: string[];
  fileAccount: AccountRef | null;
  usualAccount: (AccountRef & { times: number; preset: boolean }) | null;
  /** The client's mapping rule for the row: "Rule: … → … — reason". */
  rule: { id: string; label: string; account: AccountRef } | null;
  aiAccountId: string | null;
  aiNote: string | null;
}

const PARTY: Record<PartyStatus, { label: string; tone: "done" | "waiting" | "blocked" | "neutral" }> = {
  same: { label: "In the directory", tone: "done" },
  similar: { label: "Spelled differently", tone: "waiting" },
  different: { label: "Name differs", tone: "blocked" },
  new: { label: "New TIN", tone: "waiting" },
  no_tin: { label: "No TIN", tone: "waiting" },
};

/** A row needs a look when the code or the AI found something, or it has no account title. */
const needsLook = (r: ReviewRow) => r.flags.length > 0 || Boolean(r.aiNote) || (r.aiAccountId != null && r.aiAccountId !== r.fileAccount?.id) || !r.fileAccount;

export function BatchReviewForm({
  clientId,
  batchId,
  rows,
  chart,
  editable,
  reviewed,
  isOwner,
  aiName,
  alreadyPosted = 0,
}: {
  clientId: string;
  batchId: string;
  rows: ReviewRow[];
  chart: AccountRef[];
  editable: boolean;
  reviewed: boolean;
  isOwner: boolean;
  aiName: string | null;
  /** Rows already posted by an earlier, interrupted posting. */
  alreadyPosted?: number;
}) {
  // Each row starts on the AI's suggestion, else the file's account title.
  const [account, setAccount] = useState<Record<number, string>>(() => Object.fromEntries(rows.map((r) => [r.row, r.aiAccountId ?? r.fileAccount?.id ?? ""])));
  const [useDirectory, setUseDirectory] = useState<Record<number, boolean>>({});
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const [override, setOverride] = useState("");
  const [result, setResult] = useState<{ error?: string; ok?: string }>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [posting, startPosting] = useTransition();
  const byId = useMemo(() => new Map(chart.map((a) => [a.id, a])), [chart]);
  const shown = showAll ? rows : rows.filter(needsLook);
  const missing = rows.filter((r) => !account[r.row]).length;
  const aiRows = rows.filter((r) => r.aiAccountId);
  const takenAi = aiRows.filter((r) => account[r.row] === r.aiAccountId).length;

  const post = () =>
    startPosting(async () => {
      const choices = rows.map((r) => ({
        row: r.row,
        account_id: account[r.row] && account[r.row] !== r.fileAccount?.id ? account[r.row] : null,
        party_name: useDirectory[r.row] && r.directoryName ? r.directoryName : null,
      }));
      // Part by part, so a large file stays inside the time limit; each part is its own transaction.
      setResult({});
      let left = rows.length - alreadyPosted;
      setProgress({ done: alreadyPosted, total: rows.length });
      while (left > 0) {
        const r = await postStagedBatchAction(clientId, batchId, choices, reviewed ? null : override || null);
        if (r.error) {
          setResult({ error: `${r.error} The rows before it are posted; correct this one and post the rest.` });
          return;
        }
        left = r.left ?? 0;
        setProgress({ done: rows.length - left, total: rows.length });
      }
      setResult({ ok: `Posted all ${rows.length} rows to the Books.` });
    });

  const label = (id: string | null | undefined) => {
    const a = id ? byId.get(id) : null;
    return a ? `${a.code} · ${a.name}` : "—";
  };

  return (
    <Card
      title={`Rows (${shown.length} of ${rows.length})`}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowAll((v) => !v)}>{showAll ? "Only rows that need a look" : "Show all rows"}</Button>
          {editable && aiRows.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setAccount((a) => ({ ...a, ...Object.fromEntries(aiRows.map((r) => [r.row, r.aiAccountId!])) }))}>
              Take all {aiRows.length} AI suggestions
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[60rem] text-body-regular">
            <thead className="text-body-medium text-text-tertiary">
              <tr>
                <th className="pb-2 text-start">Row</th>
                <th className="pb-2 text-start">Date · No.</th>
                <th className="pb-2 text-start">Party</th>
                <th className="pb-2 text-end">Total</th>
                <th className="pb-2 ps-3 text-start">Account title</th>
                <th className="pb-2 ps-3 text-start">Findings</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const chosen = account[r.row];
                const changed = chosen && chosen !== r.fileAccount?.id;
                return (
                  <tr key={r.row} className="border-t border-separator-border align-top">
                    <td className="py-2 pe-3 tabular-nums text-text-secondary">{r.row}</td>
                    <td className="py-2 pe-3 tabular-nums">
                      {r.date ?? "—"}
                      <div className="text-caption-1-regular text-text-tertiary">{r.number ?? "—"}</div>
                    </td>
                    <td className="py-2 pe-3">
                      <div>{useDirectory[r.row] && r.directoryName ? r.directoryName : r.party}</div>
                      <div className="text-caption-1-regular text-text-tertiary tabular-nums">{r.tin ?? "No TIN"}</div>
                      <div className="mt-1"><Badge tone={PARTY[r.partyStatus].tone}>{PARTY[r.partyStatus].label}</Badge></div>
                      {editable && r.directoryName && (r.partyStatus === "similar" || r.partyStatus === "different") && (
                        <label className="mt-1 flex items-center gap-1.5 text-caption-1-regular text-text-secondary">
                          <input type="checkbox" checked={Boolean(useDirectory[r.row])} onChange={(e) => setUseDirectory((u) => ({ ...u, [r.row]: e.target.checked }))} />
                          Use the directory&apos;s name ({r.directoryName})
                        </label>
                      )}
                    </td>
                    <td className="py-2 pe-3 text-end tabular-nums">{formatAmount(r.total)}</td>
                    <td className="py-2 ps-3">
                      {editable && (open[r.row] || needsLook(r)) ? (
                        <Select aria-label={`Account title, row ${r.row}`} value={chosen} onChange={(e) => setAccount((a) => ({ ...a, [r.row]: e.target.value }))} className="max-w-72">
                          <option value="">Choose…</option>
                          {chart.map((a) => (
                            <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                          ))}
                        </Select>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span>{label(chosen)}</span>
                          {editable && <button type="button" className="text-caption-1-regular text-button-ghost-foreground underline outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring" onClick={() => setOpen((o) => ({ ...o, [r.row]: true }))}>Change</button>}
                        </div>
                      )}
                      <div className="mt-1 space-y-0.5 text-caption-1-regular text-text-tertiary">
                        <div>File: {r.fileAccount ? `${r.fileAccount.code} · ${r.fileAccount.name}` : "none"}</div>
                        {r.rule && <div className="text-text-secondary">{r.rule.label}</div>}
                        {r.usualAccount && <div>Usual: {r.usualAccount.code} · {r.usualAccount.name}{r.usualAccount.preset ? " (preset)" : ` (${r.usualAccount.times}×)`}</div>}
                        {r.aiAccountId && <div>{aiName ?? "AI"}: {label(r.aiAccountId)}{chosen === r.aiAccountId ? " ✓" : ""}</div>}
                        {changed && <div className="text-text-secondary">Changed from the file</div>}
                      </div>
                    </td>
                    <td className="py-2 ps-3">
                      <ul className="space-y-0.5 text-caption-1-regular">
                        {r.flags.map((x, i) => <li key={i} className="text-text-secondary">{x}</li>)}
                        {r.aiNote && <li className="text-text-primary">{aiName ?? "AI"}: {r.aiNote}</li>}
                        {r.flags.length === 0 && !r.aiNote && <li className="text-text-tertiary">—</li>}
                      </ul>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="py-3 text-body-regular text-text-secondary">No row needs a look. Show all rows to check them anyway.</p>}
        </div>

        {editable && (
          <div className="space-y-3 border-t border-separator-border pt-4">
            <p className="text-body-regular text-text-secondary">
              {missing > 0 ? `${missing} row${missing === 1 ? "" : "s"} still without an account title. ` : ""}
              {aiRows.length > 0 ? `${takenAi} of ${aiRows.length} AI suggestions taken.` : ""}
            </p>
            {!reviewed && isOwner && (
              <Field label="Reason for posting without the AI review" htmlFor="override" hint="Only the Owner can post before the Batch Reviewer has reviewed the file.">
                <Textarea id="override" rows={2} value={override} onChange={(e) => setOverride(e.target.value)} />
              </Field>
            )}
            <Button onClick={post} disabled={posting || missing > 0 || (!reviewed && (!isOwner || !override.trim()))}>
              {posting ? "Posting…" : alreadyPosted > 0 ? `Post the other ${rows.length - alreadyPosted} rows to the Books` : `Post ${rows.length} row${rows.length === 1 ? "" : "s"} to the Books`}
            </Button>
            {progress && (
              <div className="space-y-1" role="status" aria-live="polite">
                <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-background-tertiary-default">
                  <div className="h-full rounded-full bg-accent-600 transition-[width] duration-300" style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }} />
                </div>
                <p className="text-caption-1-regular text-text-secondary tabular-nums">Posted {progress.done} of {progress.total}</p>
              </div>
            )}
            {alreadyPosted > 0 && !progress && <Notice tone="waiting">{alreadyPosted} of {rows.length} rows are already posted. Post the rest.</Notice>}
            {!reviewed && !isOwner && <Notice tone="waiting">Posting opens once the Batch Reviewer has reviewed this file.</Notice>}
          </div>
        )}
        {result.error && <Notice tone="blocked">{result.error}</Notice>}
        {result.ok && <Notice tone="done">{result.ok}</Notice>}
      </div>
    </Card>
  );
}

export function DiscardBatch({ clientId, batchId }: { clientId: string; batchId: string }) {
  const [state, action, pending] = useActionState(discardBatchAction.bind(null, clientId, batchId), {});
  return (
    <Card title="Set this file aside">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <Field label="Reason (the client sees it)" htmlFor="discard_reason">
          <Input id="discard_reason" name="reason" required placeholder="e.g. January is incomplete; please send the whole month" className="min-w-80" />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Set aside"}</Button>
      </form>
      {state.error && <div className="mt-3"><Notice tone="blocked">{state.error}</Notice></div>}
      {state.ok && <div className="mt-3"><Notice tone="done">{state.ok}</Notice></div>}
    </Card>
  );
}
