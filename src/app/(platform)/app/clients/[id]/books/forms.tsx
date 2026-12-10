"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { PickInput } from "@/components/books/pick";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import type { PendingReversal } from "@/lib/books/corrections";
import { BIR_LINES } from "@/lib/ledger/bir-lines";
import { CASH_FLOW_CLASSES, defaultCashFlow } from "@/lib/ledger/cash-flow";
import { FS_LINES } from "@/lib/ledger/fs-lines";
import type { ReportKind } from "@/lib/ledger/statements";
import { ACCOUNT_TYPES, CONTROLS, NORMAL_SIDE, TEMPLATES, type AccountType, type LedgerAccount, type TemplateCode } from "@/lib/ledger/types";
import { formatAmount, toCentavos } from "@/lib/returns/money";
import {
  confirmAllAction,
  repostRegisterCashAction,
  decideAmendmentAction,
  relockAmendmentAction,
  closeYearAction,
  releaseReportAction,
  withdrawReportAction,
  requestAmendmentAction,
  savePermitAction,
  confirmEntryAction,
  postArapAction,
  previewArapAction,
  returnArapAction,
  saveArapAction,
  type ArapState,
  deleteAccountAction,
  postEntryAction,
  changeBooksStartAction,
  previewOpeningAction,
  decideReversalAction,
  deleteEntryAction,
  editEntryAction,
  requestReversalAction,
  saveAccountAction,
  saveOpeningAction,
  setupBooksAction,
  type FormState,
  type OpeningState,
} from "./actions";

// ---------------------------------------------------------------------------
// Setting up the books.
// ---------------------------------------------------------------------------
export function SetupForm({ clientId, defaultTemplate, counts }: { clientId: string; defaultTemplate: TemplateCode; counts: Record<TemplateCode, number> }) {
  const [state, action, pending] = useActionState(setupBooksAction.bind(null, clientId), {} as FormState);
  const [template, setTemplate] = useState<TemplateCode>(defaultTemplate);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Chart-of-accounts template" htmlFor="template" hint={`${counts[template]} accounts; you can add, rename or deactivate accounts afterwards.`}>
          <Select id="template" name="template" value={template} onChange={(e) => setTemplate(e.target.value as TemplateCode)}>
            {(Object.keys(TEMPLATES) as TemplateCode[]).map((t) => <option key={t} value={t}>{TEMPLATES[t]}</option>)}
          </Select>
        </Field>
        <Field label="First month of the books" htmlFor="books_start" hint="The opening balances are dated the day before (31 December 2026 for January 2027).">
          <Input id="books_start" name="books_start" type="month" defaultValue="2027-01" required />
        </Field>
      </div>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <Button type="submit" disabled={pending}>{pending ? "Setting up…" : "Set up books"}</Button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Chart of accounts.
// ---------------------------------------------------------------------------
export function AccountForm({ clientId, account, used }: { clientId: string; account: LedgerAccount | null; used: boolean }) {
  const [state, action, pending] = useActionState(saveAccountAction.bind(null, clientId, account?.id ?? null), {} as FormState);
  const [del, setDel] = useState<FormState>({});
  const [deleting, setDeleting] = useState(false);
  const [type, setType] = useState<AccountType>(account?.type ?? "expense");
  const e = state.fieldErrors ?? {};
  const p = account?.id ?? "new";
  const pnl = !["asset", "liability", "equity"].includes(type);
  if (del.ok) return <p className="text-body-regular text-text-secondary">Deleted.</p>;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[6rem_1fr_10rem] lg:grid-cols-[6rem_1.4fr_9rem_8rem_1fr_1fr]">
      <Field label="Code" htmlFor={`code-${p}`} error={e.code}>
        <Input id={`code-${p}`} name="code" defaultValue={account?.code ?? ""} required className="tabular-nums" />
      </Field>
      <Field label="Account title" htmlFor={`name-${p}`} error={e.name}>
        <Input id={`name-${p}`} name="name" defaultValue={account?.name ?? ""} required />
      </Field>
      <Field label="Type" htmlFor={`type-${p}`} error={e.type} hint={used ? "Has entries: fixed." : undefined}>
        <Select id={`type-${p}`} name="type" value={type} onChange={(x) => setType(x.target.value as AccountType)} disabled={used}>
          {(Object.keys(ACCOUNT_TYPES) as AccountType[]).map((t) => <option key={t} value={t}>{ACCOUNT_TYPES[t]}</option>)}
        </Select>
        {used && <input type="hidden" name="type" value={type} />}
      </Field>
      <Field label="Normal balance" htmlFor={`side-${p}`}>
        <Select id={`side-${p}`} name="normal_side" defaultValue={account?.normalSide ?? NORMAL_SIDE[type]} key={account ? "fixed" : type} disabled={used}>
          <option value="debit">Debit</option>
          <option value="credit">Credit</option>
        </Select>
        {used && <input type="hidden" name="normal_side" value={account?.normalSide} />}
      </Field>
      <Field label="FS line" htmlFor={`fs-${p}`} error={e.fs_line}>
        <Select id={`fs-${p}`} name="fs_line" defaultValue={account?.fsLine ?? (pnl ? "operating_expenses" : "")} required>
          <option value="">Choose…</option>
          {Object.entries(FS_LINES).filter(([, l]) => (l.statement === "sci") === pnl).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}
        </Select>
      </Field>
      <Field label="BIR income tax line" htmlFor={`bir-${p}`} error={e.bir_line}>
        <Select id={`bir-${p}`} name="bir_line" defaultValue={account?.birLine ?? ""} disabled={!pnl}>
          <option value="">{pnl ? "Choose…" : "Not on the income tax return"}</option>
          {pnl && Object.entries(BIR_LINES).map(([k, l]) => <option key={k} value={k}>{l.label}</option>)}
        </Select>
      </Field>
      <Field label="Cash flow" htmlFor={`cf-${p}`} hint={pnl ? "Part of net income." : undefined}>
        <Select id={`cf-${p}`} name="cash_flow" defaultValue={account?.cashFlow ?? ""} disabled={pnl}>
          <option value="">{account && !pnl ? `Automatic: ${CASH_FLOW_CLASSES[defaultCashFlow(account)]}` : "Automatic (from the FS line)"}</option>
          {!pnl && Object.entries(CASH_FLOW_CLASSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      <Field label="Control role" htmlFor={`control-${p}`} error={e.control} hint={used ? "Has entries: fixed." : undefined}>
        <Select id={`control-${p}`} name="control" defaultValue={account?.control ?? ""} disabled={used}>
          <option value="">None</option>
          {Object.entries(CONTROLS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        {used && <input type="hidden" name="control" value={account?.control ?? ""} />}
      </Field>
      <Field label="Order" htmlFor={`order-${p}`}>
        <Input id={`order-${p}`} name="sort_order" type="number" step={1} defaultValue={account?.sortOrder ?? 1000} className="text-end tabular-nums" />
      </Field>
      <div className="flex flex-wrap items-center gap-3 pb-1 sm:col-span-3 lg:col-span-4 lg:self-end">
        <label className="flex items-center gap-2 text-body-regular text-text-primary"><input type="checkbox" name="active" defaultChecked={account?.active ?? true} className="size-4" /> Active</label>
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : account ? "Save" : "Add account"}</Button>
        {account && !used && (
          <button
            type="button"
            disabled={deleting}
            onClick={async () => { setDeleting(true); setDel(await deleteAccountAction(clientId, account.id)); setDeleting(false); }}
            className="text-caption-1-regular text-text-error-primary hover:underline"
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        )}
        {state.ok && <span className="text-body-regular text-text-secondary">{state.ok}</span>}
      </div>
      {(state.error || del.error) && <div className="sm:col-span-3 lg:col-span-6"><Notice tone="blocked">{state.error ?? del.error}</Notice></div>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Opening balances upload.
// ---------------------------------------------------------------------------
export function OpeningUpload({ clientId }: { clientId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, previewAction, previewing] = useActionState(previewOpeningAction.bind(null, clientId), {} as OpeningState);
  const [saved, saveAction, saving] = useActionState(saveOpeningAction.bind(null, clientId), {} as OpeningState);
  const c = saved.checked ?? preview.checked;
  return (
    <div className="space-y-4">
      <form action={previewAction} className="flex flex-wrap items-end gap-3">
        <Field label="Opening balances (.xlsx)" htmlFor="opening_file">
          <Input id="opening_file" name="file" type="file" accept=".xlsx" required onChange={(x) => setFile(x.target.files?.[0] ?? null)} className="py-1.5" />
        </Field>
        <Button type="submit" variant="secondary" disabled={previewing || !file}>{previewing ? "Reading…" : "Preview"}</Button>
      </form>
      {preview.error && <Notice tone="blocked">{preview.error}</Notice>}
      {c && !saved.ok && (
        <div className="space-y-2 text-body-regular">
          {c.errors.length > 0 && (
            <Notice tone="blocked"><ul className="list-disc space-y-0.5 ps-5">{c.errors.map((x, i) => <li key={i}>{x}</li>)}</ul></Notice>
          )}
          <dl className="grid gap-x-6 gap-y-1 text-text-secondary sm:grid-cols-2">
            <div className="flex justify-between gap-3"><dt>Accounts with a balance</dt><dd className="tabular-nums text-text-primary">{c.lines.length}</dd></div>
            <div className="flex justify-between gap-3"><dt>Total debits / credits</dt><dd className="tabular-nums text-text-primary">{formatAmount(c.totalDebit)} / {formatAmount(c.totalCredit)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Receivables ({c.items.filter((i) => i.kind === "receivable").length})</dt><dd className="tabular-nums text-text-primary">{formatAmount(c.arItems)} of {formatAmount(c.arBalance)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Payables ({c.items.filter((i) => i.kind === "payable").length})</dt><dd className="tabular-nums text-text-primary">{formatAmount(c.apItems)} of {formatAmount(c.apBalance)}</dd></div>
          </dl>
        </div>
      )}
      {preview.checked && preview.checked.errors.length === 0 && file && !saved.ok && (
        <form action={(fd) => { fd.set("file", file); return saveAction(fd); }}>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save opening balances"}</Button>
        </form>
      )}
      {saved.error && <Notice tone="blocked">{saved.error}</Notice>}
      {saved.ok && <Notice tone="done">{saved.ok}</Notice>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Manual journal entry.
// ---------------------------------------------------------------------------
/** Adjustment kinds (recommendation 2): an adjustment is only ever a journal entry, never a typed figure. */
const ADJUSTMENT_KINDS = {
  disallowance: "Disallowance (e.g. input VAT or an expense not allowed)",
  reclassification: "Reclassification to another account",
  accrual: "Accrual or deferral",
  correction: "Correction of an error",
  other: "Other",
} as const;

/** A manual entry being edited in its open month: its figures fill the form. */
export type EditedEntry = {
  id: string;
  date: string;
  memo: string;
  reference: string | null;
  lines: { account_id: string; description: string | null; debit: string; credit: string }[];
};

export function EntryForm({ clientId, accounts, minDate, documents = [], editing }: { clientId: string; accounts: LedgerAccount[]; minDate: string; documents?: { id: string; label: string }[]; editing?: EditedEntry }) {
  const [state, action, pending] = useActionState(editing ? editEntryAction.bind(null, clientId, editing.id) : postEntryAction.bind(null, clientId), {} as FormState);
  const [adjustment, setAdjustment] = useState(false);
  const [rows, setRows] = useState(Math.max(4, editing?.lines.length ?? 0));
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries((editing?.lines ?? []).flatMap((l, i) => [[`debit_${i}`, Number(l.debit) ? l.debit : ""], [`credit_${i}`, Number(l.credit) ? l.credit : ""]])),
  );
  const line = (i: number) => editing?.lines[i];
  const e = state.fieldErrors ?? {};
  const totals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (let i = 0; i < rows; i++) {
      dr += toCentavos(amounts[`debit_${i}`] ?? "") ?? 0;
      cr += toCentavos(amounts[`credit_${i}`] ?? "") ?? 0;
    }
    return { dr, cr };
  }, [amounts, rows]);
  const active = accounts.filter((a) => a.active);
  const accountOptions = active.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}`, group: ACCOUNT_TYPES[a.type] }));
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="rows" value={rows} />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_12rem]">
        <Field label="Date" htmlFor="date" error={e.date}><Input id="date" name="date" type="date" min={minDate} required defaultValue={editing?.date} /></Field>
        <Field label="Explanation" htmlFor="memo" error={e.memo}><Input id="memo" name="memo" required placeholder="e.g. Depreciation for January 2027" defaultValue={editing?.memo} /></Field>
        <Field label="Reference" htmlFor="reference"><Input id="reference" name="reference" placeholder="JV-0001" defaultValue={editing?.reference ?? undefined} /></Field>
      </div>
      {editing && (
        <Field label="Reason for the edit" htmlFor="reason" error={e.reason} hint="Kept in the entry's history. An adjustment keeps its kind, reason and support.">
          <Input id="reason" name="reason" required placeholder="e.g. Wrong account: representation, not supplies" />
        </Field>
      )}
      {!editing && <div className="space-y-3 rounded-2xl bg-background-secondary-default p-3">
        <label className="flex items-center gap-2 text-body-medium text-text-primary">
          <input type="checkbox" name="is_adjustment" checked={adjustment} onChange={(x) => setAdjustment(x.target.checked)} className="size-4 accent-accent-600" />
          This is an adjustment (the reviewer ticks it in the workpapers)
        </label>
        {adjustment && (
          <div className="grid gap-3 sm:grid-cols-[16rem_1fr]">
            <Field label="Kind" htmlFor="adjustment_kind" error={e.adjustment_kind}>
              <Select id="adjustment_kind" name="adjustment_kind" defaultValue="" required>
                <option value="" disabled>Choose…</option>
                {Object.entries(ADJUSTMENT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Reason" htmlFor="adjustment_reason" error={e.adjustment_reason}>
              <Input id="adjustment_reason" name="adjustment_reason" required placeholder="Why the figures change, for the reviewer and the file" />
            </Field>
            <Field label="Supporting document" htmlFor="adjustment_document" hint="Optional: an uploaded document of this client.">
              <Select id="adjustment_document" name="adjustment_document" defaultValue="" className="sm:col-span-2">
                <option value="">None</option>
                {documents.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </Select>
            </Field>
          </div>
        )}
      </div>}
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1.6fr_1fr_8rem_8rem]">
            <Field label={i === 0 ? "Account" : ""} htmlFor={`account_${i}`} error={e[`account_${i}`]}>
              <PickInput id={`account_${i}`} ariaLabel={`Line ${i + 1} account`} name={`account_${i}`} defaultValue={line(i)?.account_id ?? null} options={accountOptions} noneLabel="—" />
            </Field>
            <Field label={i === 0 ? "Line description" : ""} htmlFor={`description_${i}`}><Input id={`description_${i}`} name={`description_${i}`} defaultValue={line(i)?.description ?? undefined} /></Field>
            <Field label={i === 0 ? "Debit" : ""} htmlFor={`debit_${i}`} error={e[`debit_${i}`]}>
              <Input id={`debit_${i}`} name={`debit_${i}`} defaultValue={amounts[`debit_${i}`]} inputMode="decimal" className="text-end tabular-nums" onChange={(x) => setAmounts((s) => ({ ...s, [`debit_${i}`]: x.target.value }))} />
            </Field>
            <Field label={i === 0 ? "Credit" : ""} htmlFor={`credit_${i}`} error={e[`credit_${i}`]}>
              <Input id={`credit_${i}`} name={`credit_${i}`} defaultValue={amounts[`credit_${i}`]} inputMode="decimal" className="text-end tabular-nums" onChange={(x) => setAmounts((s) => ({ ...s, [`credit_${i}`]: x.target.value }))} />
            </Field>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => setRows((r) => Math.min(r + 2, 100))}>Add lines</Button>
        <p className="text-body-regular tabular-nums text-text-secondary">
          Debits {formatAmount(totals.dr)} · Credits {formatAmount(totals.cr)}
          {totals.dr !== totals.cr && <span className="text-text-error-primary"> · Difference {formatAmount(totals.dr - totals.cr)}</span>}
        </p>
      </div>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <Button type="submit" disabled={pending || totals.dr === 0 || totals.dr !== totals.cr}>{pending ? (editing ? "Saving…" : "Posting…") : editing ? "Save the edit" : adjustment ? "Post adjustment" : "Post entry"}</Button>
    </form>
  );
}


/**
 * How a posted entry is corrected. In an open month: Edit (a manual entry) and Delete,
 * each with the reason. In a closed month: Request reversal (date and reason) for the
 * client's reviewer to approve; the reviewer approves or rejects it here.
 */
export function EntryCorrection({ clientId, entryId, minDate, closed, pending, editHref, manual }: {
  clientId: string; entryId: string; minDate: string; closed: boolean; pending: PendingReversal | null; editHref?: string; manual: boolean;
}) {
  if (pending) return <ReversalDecision clientId={clientId} request={pending} />;
  if (closed) return <RequestReversalForm clientId={clientId} entryId={entryId} minDate={minDate} />;
  if (!manual) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {editHref && <Link href={editHref} className="text-caption-1-regular text-text-secondary hover:underline">Edit</Link>}
      <DeleteEntryForm clientId={clientId} entryId={entryId} />
    </div>
  );
}

function DeleteEntryForm({ clientId, entryId }: { clientId: string; entryId: string }) {
  const [state, action, pending] = useActionState(deleteEntryAction.bind(null, clientId, entryId), {} as FormState);
  const [open, setOpen] = useState(false);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-caption-1-regular text-text-secondary hover:underline">Delete</button>;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Input name="reason" required placeholder="Why it is deleted, e.g. entered twice" aria-label="Reason" className="w-64" />
      <Button type="submit" size="sm" variant="danger" disabled={pending}>{pending ? "…" : "Delete"}</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

export function RequestReversalForm({ clientId, entryId, minDate }: { clientId: string; entryId: string; minDate: string }) {
  const [state, action, pending] = useActionState(requestReversalAction.bind(null, clientId, entryId), {} as FormState);
  const [open, setOpen] = useState(false);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-caption-1-regular text-text-tertiary">The books of this month are closed.</span>
        <button type="button" onClick={() => setOpen(true)} className="text-caption-1-regular text-text-secondary hover:underline">Request reversal</button>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Input name="date" type="date" min={minDate} defaultValue={minDate} required aria-label="Reversal date" className="w-40" />
      <Input name="reason" required placeholder="Reason, for the reviewer" aria-label="Reason" className="w-64" />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "…" : "Send to the reviewer"}</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      <p className="w-full text-caption-1-regular text-text-tertiary">Date it in a month that is still open. Nothing is posted until the client&apos;s reviewer approves.</p>
      {state.error && <span className="w-full text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

export function ReversalDecision({ clientId, request }: { clientId: string; request: PendingReversal }) {
  const [approved, approve, approving] = useActionState(decideReversalAction.bind(null, clientId, request.id, true), {} as FormState);
  const [rejected, reject, rejecting] = useActionState(decideReversalAction.bind(null, clientId, request.id, false), {} as FormState);
  const done = approved.ok ?? rejected.ok;
  return (
    <div className="space-y-2 rounded-2xl bg-background-secondary-default p-3">
      <p className="text-body-regular text-text-primary">
        Reversal requested{request.requested_by ? ` by ${request.requested_by}` : ""}, dated {request.reversal_date}: {request.reason}
      </p>
      {done ? (
        <p className="text-caption-1-regular text-text-secondary">{done}</p>
      ) : request.can_decide ? (
        <div className="flex flex-wrap items-end gap-2">
          <form action={approve}><Button type="submit" size="sm" disabled={approving || rejecting}>{approving ? "…" : "Approve and post"}</Button></form>
          <form action={reject} className="flex flex-wrap items-end gap-2">
            <Input name="note" placeholder="Why it is rejected" aria-label="Reason for rejecting" className="w-56" />
            <Button type="submit" size="sm" variant="secondary" disabled={approving || rejecting}>{rejecting ? "…" : "Reject"}</Button>
          </form>
          {(approved.error ?? rejected.error) && <span className="w-full text-caption-1-regular text-text-error-primary">{approved.error ?? rejected.error}</span>}
        </div>
      ) : (
        <p className="text-caption-1-regular text-text-tertiary">Waiting for the client&apos;s reviewer.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Suggested entries from documents.
// ---------------------------------------------------------------------------
export function ConfirmButton({ clientId, entryId }: { clientId: string; entryId: string }) {
  const [state, action, pending] = useActionState(async () => confirmEntryAction(clientId, entryId), {} as FormState);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">Posted</span>;
  return (
    <form action={action} className="flex items-center gap-2">
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Posting…" : "Confirm"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

export function ConfirmAllButton({ clientId, count }: { clientId: string; count: number }) {
  const [state, action, pending] = useActionState(async () => confirmAllAction(clientId), {} as FormState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Button type="submit" size="sm" disabled={pending || count === 0}>{pending ? "Posting…" : `Confirm all ${count}`}</Button>
      {state.ok && <span className="text-body-regular text-text-secondary">{state.ok}</span>}
      {state.error && <span className="text-body-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** Moves the register's cash sales and purchases into the Sales and Purchase Journals. */
export function RepostRegisterButton({ clientId, count }: { clientId: string; count: number }) {
  const [state, action, pending] = useActionState(async () => repostRegisterCashAction(clientId), {} as FormState);
  return (
    <form action={action} className="space-y-2">
      <Button type="submit" size="sm" disabled={pending || count === 0}>{pending ? "Moving…" : `Move ${count} into the journals`}</Button>
      {state.ok && <p role="status" className="text-body-regular text-text-secondary">{state.ok}</p>}
      {state.error && <p role="alert" className="text-body-regular text-text-error-primary">{state.error}</p>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// The monthly AR/AP update (staff upload, posted at once).
// ---------------------------------------------------------------------------
export function ArapUpload({ clientId, defaultMonth }: { clientId: string; defaultMonth: string }) {
  const [month, setMonth] = useState(defaultMonth);
  const [file, setFile] = useState<File | null>(null);
  const [preview, previewAction, previewing] = useActionState(previewArapAction.bind(null, clientId), {} as ArapState);
  const [saved, saveAction, saving] = useActionState(saveArapAction.bind(null, clientId), {} as ArapState);
  const c = saved.checked ?? preview.checked;
  return (
    <div className="space-y-4">
      <form action={previewAction} className="flex flex-wrap items-end gap-3">
        <Field label="Month" htmlFor="arap_month">
          <Input id="arap_month" name="month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} required className="w-40" />
        </Field>
        <a href={`/app/clients/${clientId}/books/export?kind=arap&month=${month}`} className="pb-2 text-body-medium text-text-primary hover:underline">Download workbook</a>
        <Field label="Filled-in workbook (.xlsx)" htmlFor="arap_file">
          <Input id="arap_file" name="file" type="file" accept=".xlsx" required onChange={(x) => setFile(x.target.files?.[0] ?? null)} className="py-1.5" />
        </Field>
        <Button type="submit" variant="secondary" disabled={previewing || !file}>{previewing ? "Reading…" : "Preview"}</Button>
      </form>
      {preview.error && <Notice tone="blocked">{preview.error}</Notice>}
      {c && !saved.ok && (
        <div className="space-y-2 text-body-regular">
          {c.errors.length > 0 && <Notice tone="blocked"><ul className="list-disc space-y-0.5 ps-5">{c.errors.map((x, i) => <li key={i}>{x}</li>)}</ul></Notice>}
          {c.rows.length > 0 && (
            <ul className="divide-y divide-separator-border">
              {c.rows.map((r, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-3 py-1.5">
                  <span className="text-text-primary">{r.kind === "receivable" ? "Collected from" : "Paid to"} {r.partyName}{r.docNumber ? ` · ${r.docNumber}` : ""}</span>
                  <span className="tabular-nums text-text-secondary">{r.date} · {formatAmount(r.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="tabular-nums text-text-secondary">Collected {formatAmount(c.collected)} · Paid {formatAmount(c.paid)}</p>
        </div>
      )}
      {preview.checked && preview.checked.errors.length === 0 && file && !saved.ok && (
        <form action={(fd) => { fd.set("file", file); fd.set("month", month); return saveAction(fd); }}>
          <Button type="submit" disabled={saving}>{saving ? "Posting…" : "Post to the books"}</Button>
        </form>
      )}
      {saved.error && <Notice tone="blocked">{saved.error}</Notice>}
      {saved.ok && <Notice tone="done">{saved.ok}</Notice>}
    </div>
  );
}

/** A client's AR/AP update waiting for staff: post it, or return it with a reason. */
export function ArapDecision({ clientId, updateId }: { clientId: string; updateId: string }) {
  const [posted, post, posting] = useActionState(async () => postArapAction(clientId, updateId), {} as FormState);
  const [ret, retAction, returning] = useActionState(returnArapAction.bind(null, clientId, updateId), {} as FormState);
  if (posted.ok || ret.ok) return <span className="text-caption-1-regular text-text-secondary">{posted.ok ?? ret.ok}</span>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={post}><Button type="submit" size="sm" disabled={posting}>{posting ? "Posting…" : "Post"}</Button></form>
      <form action={retAction} className="flex items-center gap-2">
        <Input name="reason" required placeholder="Reason to return" aria-label="Reason to return" className="w-48" />
        <Button type="submit" size="sm" variant="secondary" disabled={returning}>Return</Button>
      </form>
      {(posted.error || ret.error) && <span className="text-caption-1-regular text-text-error-primary">{posted.error ?? ret.error}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Books of account: print or download a book for a period.
// ---------------------------------------------------------------------------
const BOOK_OPTIONS = [
  ["general_journal", "General Journal"],
  ["general_ledger", "General Ledger"],
  ["cash_receipts", "Cash Receipts Book"],
  ["cash_disbursements", "Cash Disbursements Book"],
  ["sales", "Sales Journal"],
  ["purchases", "Purchase Journal"],
] as const;

export function BookPicker({ clientId, defaultFrom, defaultTo }: { clientId: string; defaultFrom: string; defaultTo: string }) {
  const [book, setBook] = useState<string>("general_journal");
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const qs = `book=${book}&from=${from}&to=${to}`;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Book" htmlFor="book_kind">
        <Select id="book_kind" value={book} onChange={(e) => setBook(e.target.value)} className="w-60">
          {BOOK_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      <Field label="From" htmlFor="book_from"><Input id="book_from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" /></Field>
      <Field label="To" htmlFor="book_to"><Input id="book_to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-40" /></Field>
      <a href={`/app/clients/${clientId}/books/print?${qs}`} className="pb-2 text-body-medium text-text-primary hover:underline">Print pages</a>
      <a href={`/app/clients/${clientId}/books/export?kind=book&${qs}`} className="pb-2 text-body-medium text-text-primary hover:underline">Excel</a>
    </div>
  );
}

export function PermitForm({ clientId, permit }: { clientId: string; permit: string | null }) {
  const [state, action, pending] = useActionState(savePermitAction.bind(null, clientId), {} as FormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Loose-leaf books permit / registration reference" htmlFor="permit" hint="Printed on every page, e.g. the ORUS books registration reference and date.">
        <Input id="permit" name="permit" defaultValue={permit ?? ""} className="w-96 max-w-full" />
      </Field>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      {state.ok && <span className="pb-2 text-body-regular text-text-secondary">{state.ok}</span>}
      {state.error && <span className="pb-2 text-body-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Period lock: amendments.
// ---------------------------------------------------------------------------

/** Ask to reopen a filed return's months. The Owner's own request reopens them at once. */
export function AmendmentRequestForm({ clientId, filings, owner }: { clientId: string; filings: { id: string; label: string }[]; owner: boolean }) {
  const [state, action, pending] = useActionState(requestAmendmentAction.bind(null, clientId), {} as FormState);
  if (state.ok) return <Notice tone="done">{state.ok}</Notice>;
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[16rem_1fr]">
        <Field label="Filed return" htmlFor="amend_filing">
          <Select id="amend_filing" name="filing" required defaultValue="">
            <option value="" disabled>Choose…</option>
            {filings.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select>
        </Field>
        <Field label="Reason" htmlFor="amend_reason" hint="What has to change in the books, and why it cannot wait for an open month.">
          <Textarea id="amend_reason" name="reason" required rows={2} />
        </Field>
      </div>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Sending…" : owner ? "Reopen the months" : "Ask the Owner to reopen"}
      </Button>
    </form>
  );
}

/** The Owner approves a requested amendment, or rejects it with a reason. */
export function AmendmentDecision({ clientId, amendmentId }: { clientId: string; amendmentId: string }) {
  const [approved, approve, approving] = useActionState(decideAmendmentAction.bind(null, clientId, amendmentId, true), {} as FormState);
  const [rejected, reject, rejecting] = useActionState(decideAmendmentAction.bind(null, clientId, amendmentId, false), {} as FormState);
  if (approved.ok || rejected.ok) return <span className="text-caption-1-regular text-text-secondary">{approved.ok ?? rejected.ok}</span>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={approve}><Button type="submit" size="sm" disabled={approving}>{approving ? "Approving…" : "Approve and reopen"}</Button></form>
      <form action={reject} className="flex items-center gap-2">
        <Input name="note" required placeholder="Reason to reject" aria-label="Reason to reject" className="w-48" />
        <Button type="submit" size="sm" variant="secondary" disabled={rejecting}>Reject</Button>
      </form>
      {(approved.error || rejected.error) && <span className="text-caption-1-regular text-text-error-primary">{approved.error ?? rejected.error}</span>}
    </div>
  );
}

/** Lock the reopened months again, noting what was changed. */
export function RelockForm({ clientId, amendmentId }: { clientId: string; amendmentId: string }) {
  const [state, action, pending] = useActionState(relockAmendmentAction.bind(null, clientId, amendmentId), {} as FormState);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <Input name="changes" required placeholder="What was changed, e.g. booked OR-77 on 10 Feb" aria-label="What was changed in the books" className="w-80 max-w-full" />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Locking…" : "Lock again"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Reports: the Owner releases statements to the client's portal.
// ---------------------------------------------------------------------------
export function ReleaseReportForm({ clientId, kind, endMonth, released }: { clientId: string; kind: ReportKind; endMonth: string; released: boolean }) {
  const [state, action, pending] = useActionState(releaseReportAction.bind(null, clientId, kind, endMonth), {} as FormState);
  if (state.ok) return <Notice tone="done">{state.ok}</Notice>;
  return (
    <form action={action} className="space-y-3">
      <Field label="Note to the client (optional)" htmlFor="report_note" hint="Shown above the statements in the portal.">
        <Input id="report_note" name="note" className="w-full" />
      </Field>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      <Button type="submit" size="sm" disabled={pending}>{pending ? "Releasing…" : released ? "Release again (replaces the released copy)" : "Release to the client"}</Button>
    </form>
  );
}

export function WithdrawReportButton({ clientId, reportId }: { clientId: string; reportId: string }) {
  const [state, action, pending] = useActionState(async () => withdrawReportAction(clientId, reportId), {} as FormState);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  return (
    <form action={action} className="flex items-center gap-2">
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>{pending ? "Withdrawing…" : "Withdraw"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Year-end closing.
// ---------------------------------------------------------------------------
export function CloseYearForm({ clientId, yearEnd, partners }: { clientId: string; yearEnd: string; partners: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(closeYearAction.bind(null, clientId, yearEnd, partners.map((p) => p.id)), {} as FormState);
  if (state.ok) return <span className="text-caption-1-regular text-text-secondary">{state.ok}</span>;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      {partners.length > 1 &&
        partners.map((p) => (
          <Field key={p.id} label={`${p.name} share (%)`} htmlFor={`share-${yearEnd}-${p.id}`}>
            <Input id={`share-${yearEnd}-${p.id}`} name={`share_${p.id}`} inputMode="decimal" required defaultValue={String(Math.round((100 / partners.length) * 100) / 100)} className="w-28 tabular-nums" />
          </Field>
        ))}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Closing…" : "Close the year"}</Button>
      {state.error && <span className="pb-2 text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** Moves the cut-off while only the opening balances are in the books (they are removed; enter them again). */
export function ChangeBooksStartForm({ clientId, current, hasOpening }: { clientId: string; current: string; hasOpening: boolean }) {
  const [state, action, pending] = useActionState(changeBooksStartAction.bind(null, clientId), {} as FormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Field label="Books start (cut-off)" htmlFor="books_start_change" hint={hasOpening ? "Changing it removes the opening balances; enter them again as of the new cut-off." : "Any month: the start of the calendar or fiscal year, or a later quarter."}>
        <Input id="books_start_change" name="books_start" type="month" required defaultValue={current} className="w-44" />
      </Field>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Change books start"}</Button>
      {state.error && <span role="alert" className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
      {state.ok && <span role="status" className="text-caption-1-regular text-status-lime-text">{state.ok}</span>}
    </form>
  );
}
