"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge, Button, Card, Notice, peso } from "@/components/ui";
import { byPod, paymentHold, RETURN_REASON, splitReturns, sumOf, tick, type ReturnRow } from "@/lib/approvals/approvals";
import { showDate } from "@/lib/filings/labels";
import { approveReturnsAction, type ApprovalState } from "./actions";
import { Group, Left, PodHead } from "./parts";

const returnName = (r: ReturnRow) => `${r.client_name}, ${r.form} ${r.period_label}`;
const tax = (r: ReturnRow) => (r.tax_due == null ? "—" : r.tax_due === 0 ? "Nil" : peso.format(r.tax_due));

export function ReturnsByPod({ rows, ownerId, ready }: { rows: ReturnRow[]; ownerId: string; /** The Owner has chosen the exceptions. */ ready: boolean }) {
  if (rows.length === 0) return <Card><p className="text-body-regular text-text-secondary">No return waits for your approval. Returns come here once the client has approved them; a nil return comes straight from the reviewer.</p></Card>;
  return (
    <div className="space-y-6">
      {byPod(rows, ownerId).map((pod) => <Pod key={pod.key} name={pod.name} rows={pod.rows} ready={ready} />)}
    </div>
  );
}

function Pod({ name, rows, ready }: { name: string; rows: ReturnRow[]; ready: boolean }) {
  const { open, together, waiting } = splitReturns(rows);
  return (
    <Card>
      <PodHead name={name} counts={[[open.length, "to open"], [together.length, ready ? "to approve together" : "with no exception"], [waiting.length, "waiting for payment"]]} />
      <div className="space-y-6">
        {open.length > 0 && (
          <Group title="Open these first" hint="Read the return, then give the final approval on its page.">
            {open.map((r) => <Row key={r.filing_id} r={r} action="Open and approve" />)}
          </Group>
        )}
        {ready ? <Together name={name} rows={together} /> : together.length > 0 && (
          <Group title="No exception found" hint="Save your choices above to approve these together. Until then, open each one.">
            {together.map((r) => <Row key={r.filing_id} r={r} action="Open" />)}
          </Group>
        )}
        {waiting.length > 0 && (
          <Group title="Not ready for approval" hint="A return is approved once the client's payment for its tax is verified.">
            {waiting.map((r) => <Row key={r.filing_id} r={r} hold />)}
          </Group>
        )}
      </div>
    </Card>
  );
}

function Row({ r, action, hold = false }: { r: ReturnRow; action?: string; hold?: boolean }) {
  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 space-y-1">
        <p className="text-body-medium text-text-primary">{r.client_name}</p>
        <p className="text-body-regular text-text-secondary">
          <Link href={`/app/filings/${r.filing_id}`} className="text-button-ghost-foreground hover:underline">{r.form} {r.period_label}</Link>, due {showDate(r.due_date)}
          {r.prepared_by ? `, prepared by ${r.prepared_by}` : ""}
        </p>
        <p className="flex flex-wrap gap-1.5 empty:hidden">
          {hold && <Badge tone="waiting">{paymentHold(r)}</Badge>}
          {r.reasons.map((x) => <Badge key={x} tone={x === "flagged" || x === "past_due" ? "blocked" : "neutral"}>{RETURN_REASON[x]}</Badge>)}
        </p>
        {r.flag_note && <p className="max-w-prose text-body-regular text-text-secondary">The reviewer says: {r.flag_note}</p>}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
        <span className="amount text-body-medium text-text-primary">{tax(r)}</span>
        {action && <Link href={`/app/filings/${r.filing_id}`} className="text-body-medium text-button-ghost-foreground hover:underline">{action}</Link>}
        {hold && r.bill_held && <Link href={`/app/approvals/bills#bill-${r.bill_held}`} className="text-body-medium text-button-ghost-foreground hover:underline">Check its bill</Link>}
      </div>
    </li>
  );
}

function Together({ name, rows }: { name: string; rows: ReturnRow[] }) {
  const [state, approve, pending] = useActionState(approveReturnsAction, {} as ApprovalState);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const picked = rows.filter((r) => !off.has(r.filing_id));
  const flip = (id: string) => setOff((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  // The last approval's answer stays after its returns leave the list.
  if (rows.length === 0) return <Result state={state} rows={rows} />;
  return (
    <form action={approve}>
      <Group title="Approve together" hint="Reviewed, approved by the client, paid where a payment is needed, and none of your exceptions. Untick any you want to keep.">
        {rows.map((r) => (
          <li key={r.filing_id}>
            <label className="flex cursor-pointer items-center gap-3 py-2 pointer-coarse:min-h-11">
              <input type="checkbox" name="row" value={tick(r.filing_id, r.tax_due)} checked={!off.has(r.filing_id)} onChange={() => flip(r.filing_id)} aria-label={returnName(r)} className="size-4 shrink-0 accent-accent-600" />
              <span className="min-w-0 flex-1 text-body-regular text-text-primary">
                {r.client_name} <span className="text-text-secondary">{r.form} {r.period_label}, due {showDate(r.due_date)}</span>
              </span>
              <span className="amount shrink-0 text-body-regular text-text-primary">{tax(r)}</span>
            </label>
          </li>
        ))}
      </Group>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={pending || picked.length === 0}>{pending ? "Approving…" : `Approve ${picked.length} return${picked.length === 1 ? "" : "s"}`}</Button>
        <p className="text-body-regular text-text-secondary">{name}, total tax <span className="amount text-text-primary">{peso.format(sumOf(picked))}</span>. Your name goes on each one.</p>
      </div>
      <Result state={state} rows={rows} />
    </form>
  );
}

function Result({ state, rows }: { state: ApprovalState; rows: ReturnRow[] }) {
  if (!state.ok && !state.error && !state.left?.length) return null;
  const nameOf = new Map(rows.map((r) => [r.filing_id, returnName(r)]));
  return (
    <div className="mt-3 space-y-2">
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      {state.ok && <Notice tone="done">{state.ok}</Notice>}
      <Left left={state.left} nameOf={(id) => nameOf.get(id) ?? "A return"} />
    </div>
  );
}
