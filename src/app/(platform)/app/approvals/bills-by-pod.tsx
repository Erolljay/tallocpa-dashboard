"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge, Button, Card, Field, Notice, peso, Textarea } from "@/components/ui";
import { BILL_REASON, byPod, splitBills, sumOf, tick, type BillRow } from "@/lib/approvals/approvals";
import { showMonth } from "@/lib/documents/labels";
import { showDate } from "@/lib/filings/labels";
import { checkBillsAction, returnBillAction, type ApprovalState } from "./actions";
import { Group, Left, PodHead } from "./parts";

export function BillsByPod({ rows, ownerId, ready }: { rows: BillRow[]; ownerId: string; ready: boolean }) {
  if (rows.length === 0) return <Card><p className="text-body-regular text-text-secondary">No bill waits for your check. A bill comes here when a pod makes it, and the client sees it once you approve it.</p></Card>;
  return (
    <div className="space-y-6">
      {byPod(rows, ownerId).map((pod) => <Pod key={pod.key} name={pod.name} rows={pod.rows} ready={ready} />)}
    </div>
  );
}

function Pod({ name, rows, ready }: { name: string; rows: BillRow[]; ready: boolean }) {
  const { open, together, returned } = splitBills(rows);
  return (
    <Card>
      <PodHead name={name} counts={[[open.length, "to open"], [together.length, ready ? "to approve together" : "with no exception"], [returned.length, "sent back"]]} />
      <div className="space-y-6">
        {open.length > 0 && (
          <Group title="Open these first" hint="Check the items, then send the bill to the client or back to the pod.">
            {open.map((b) => <OneBill key={b.soa_id} b={b} />)}
          </Group>
        )}
        {ready ? <Together name={name} rows={together} /> : together.length > 0 && (
          <Group title="No exception found" hint="Save your choices above to approve these together. Until then, open each one.">
            {together.map((b) => <OneBill key={b.soa_id} b={b} />)}
          </Group>
        )}
        {returned.length > 0 && (
          <Group title="Sent back to the pod" hint="They come back here once the pod has fixed them.">
            {returned.map((b) => (
              <li key={b.soa_id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
                <span className="min-w-0">
                  <span className="block text-body-medium text-text-primary">{b.client_name}</span>
                  <span className="block max-w-prose text-body-regular text-text-secondary">You asked: {b.returned_note}</span>
                </span>
                <span className="amount text-body-medium text-text-primary">{peso.format(b.total)}</span>
              </li>
            ))}
          </Group>
        )}
      </div>
    </Card>
  );
}

/** What stands out about the amount: last month's bill, what already went out, the tax deadline. */
function Facts({ b }: { b: BillRow }) {
  const facts = [
    b.already_sent > 0 ? `added to ${peso.format(b.already_sent)} already sent` : null,
    b.last_month != null ? `last month ${peso.format(b.last_month)}` : null,
    b.tax_deadline ? `tax due at the BIR ${showDate(b.tax_deadline)}` : null,
  ].filter(Boolean);
  return <span className="text-text-secondary">{showMonth(b.billing_month)}{facts.length ? `, ${facts.join(", ")}` : ""}</span>;
}

function Lines({ b }: { b: BillRow }) {
  return (
    <ul className="space-y-1.5">
      {b.lines.map((l) => (
        <li key={l.id} id={`item-${l.id}`} className="flex scroll-mt-6 items-baseline justify-between gap-4 text-body-regular">
          <span className="min-w-0 text-text-secondary">
            {l.filing_id ? <Link href={`/app/filings/${l.filing_id}`} className="text-button-ghost-foreground hover:underline">{l.description}</Link> : l.description}
            {l.kind === "other" && l.by ? <span className="text-text-tertiary"> (typed by {l.by})</span> : null}
            {l.sent_amount != null && <span className="text-text-error-primary"> was {peso.format(l.sent_amount)} when sent</span>}
          </span>
          <span className="amount shrink-0 text-text-primary">{peso.format(l.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function OneBill({ b }: { b: BillRow }) {
  const [state, send, sending] = useActionState(checkBillsAction.bind(null, false), {} as ApprovalState);
  const [back, giveBack, returning] = useActionState(returnBillAction.bind(null, b.soa_id), {} as ApprovalState);
  const [asking, setAsking] = useState(false);
  return (
    <li id={`bill-${b.soa_id}`} className="scroll-mt-6 py-4">
      <div className="flex items-baseline justify-between gap-4">
        <p className="min-w-0 text-body-medium text-text-primary">{b.client_name}</p>
        <p className="amount shrink-0 text-body-medium text-text-primary">{peso.format(b.total)}</p>
      </div>
      <p className="text-body-regular"><Facts b={b} /></p>
      {b.reasons.length > 0 && <p className="mt-1.5 flex flex-wrap gap-1.5">{b.reasons.map((x) => <Badge key={x} tone={x === "flagged" || x === "changed" ? "blocked" : "neutral"}>{BILL_REASON[x]}</Badge>)}</p>}
      {b.flag_note && <p className="mt-1.5 max-w-prose text-body-regular text-text-secondary">The reviewer says: {b.flag_note}</p>}
      <div className="my-3 rounded-2xl bg-background-secondary-default px-4 py-3"><Lines b={b} /></div>
      {asking ? (
        <form action={giveBack} className="max-w-xl space-y-3">
          <Field label="What the pod should fix" htmlFor={`note-${b.soa_id}`}><Textarea id={`note-${b.soa_id}`} name="note" rows={2} maxLength={500} required /></Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={returning}>{returning ? "Sending back…" : "Send back"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
          {back.error && <Notice tone="blocked">{back.error}</Notice>}
        </form>
      ) : (
        <form action={send} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="row" value={tick(b.soa_id, b.total)} />
          <Button type="submit" size="sm" disabled={sending}>{sending ? "Sending…" : "Approve and send"}</Button>
          <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>Send back</Button>
          {state.error && <Notice tone="blocked">{state.error}</Notice>}
          <Left left={state.left} nameOf={() => b.client_name} />
        </form>
      )}
    </li>
  );
}

function Together({ name, rows }: { name: string; rows: BillRow[] }) {
  const [state, send, pending] = useActionState(checkBillsAction.bind(null, true), {} as ApprovalState);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<string | null>(null);
  const picked = rows.filter((b) => !off.has(b.soa_id));
  const flip = (id: string) => setOff((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const nameOf = new Map(rows.map((b) => [b.soa_id, b.client_name]));
  const answer = (state.ok || state.error || state.left?.length) ? (
    <div className="mt-3 space-y-2">
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      {state.ok && <Notice tone="done">{state.ok}</Notice>}
      <Left left={state.left} nameOf={(id) => nameOf.get(id) ?? "A bill"} />
    </div>
  ) : null;
  // The last approval's answer stays after its bills leave the list.
  if (rows.length === 0) return answer;
  return (
    <form action={send}>
      <Group title="Approve together" hint="None of your exceptions. Untick any you want to keep.">
        {rows.map((b) => (
          <li key={b.soa_id} id={`bill-${b.soa_id}`} className="scroll-mt-6 py-2">
            <div className="flex items-center gap-3 pointer-coarse:min-h-11">
              <input type="checkbox" name="row" value={tick(b.soa_id, b.total)} checked={!off.has(b.soa_id)} onChange={() => flip(b.soa_id)} aria-label={b.client_name} className="size-4 shrink-0 accent-accent-600" />
              <span className="min-w-0 flex-1 text-body-regular text-text-primary">{b.client_name} <Facts b={b} /></span>
              <button type="button" aria-expanded={shown === b.soa_id} onClick={() => setShown(shown === b.soa_id ? null : b.soa_id)} className="shrink-0 text-body-regular text-button-ghost-foreground hover:underline pointer-coarse:min-h-11">{shown === b.soa_id ? "Hide items" : "Items"}</button>
              <span className="amount shrink-0 text-body-regular text-text-primary sm:min-w-28 sm:text-end">{peso.format(b.total)}</span>
            </div>
            {shown === b.soa_id && <div className="my-2 ms-7 rounded-2xl bg-background-secondary-default px-4 py-3"><Lines b={b} /></div>}
          </li>
        ))}
      </Group>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={pending || picked.length === 0}>{pending ? "Sending…" : `Approve and send ${picked.length} bill${picked.length === 1 ? "" : "s"}`}</Button>
        <p className="text-body-regular text-text-secondary">{name}, total <span className="amount text-text-primary">{peso.format(sumOf(picked))}</span>. Each client is told right away.</p>
      </div>
      {answer}
    </form>
  );
}
