"use client";

import { useActionState, useState } from "react";
import { Pick } from "@/components/books/pick";
import { Button, Field, Input, Notice, peso, Select, Textarea } from "@/components/ui";
import { CONTRIBUTION_KEYS, CONTRIBUTIONS, methodLabel, type DepositMethod } from "@/lib/collections/collections";
import {
  addChargeAction,
  applyCreditAction,
  approveLateSurchargeAction,
  waiveLateSurchargeAction,
  clearRemittedAction,
  closePortalLockAction,
  markRemittedAction,
  newBillAction,
  openPortalLockAction,
  recordDepositAction,
  runBillingAction,
  voidDepositAction,
  waiveDueAction,
  type MoneyState,
} from "./actions";

function Result({ state }: { state: MoneyState }) {
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <Notice tone="done">{state.ok}</Notice>;
  return null;
}

/**
 * "Run billing" on a Ready to bill row (one client) or "Run billing for all ready"
 * (clientId null), as of today in Manila.
 */
export function RunReadyButton({ clientId, label, variant = "secondary" }: { clientId: string | null; label: string; variant?: "primary" | "secondary" }) {
  const [state, run, pending] = useActionState(runBillingAction.bind(null, clientId), {} as MoneyState);
  return (
    <form action={run} className="flex flex-col items-end gap-2">
      <Button type="submit" size="sm" variant={variant} disabled={pending}>{pending ? "Billing…" : label}</Button>
      <Result state={state} />
    </form>
  );
}

/** Runs billing now for one client, on a date the Owner picks (today by default). */
export function RunBillingForm({ clientId, today }: { clientId: string | null; today: string }) {
  const [state, run, pending] = useActionState(runBillingAction.bind(null, clientId), {} as MoneyState);
  return (
    <details className="group relative">
      <summary className="pressable inline-flex h-10 cursor-pointer list-none items-center rounded-2lg border border-border-button-default bg-background-primary-default px-5 text-body-medium text-text-primary shadow-xs hover:bg-background-secondary-hover pointer-coarse:h-11">
        {clientId ? "Bill this client now" : "Run billing"}
      </summary>
      <form action={run} className="absolute right-0 z-10 mt-2 w-80 space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-lift">
        <Field label="Billing date" htmlFor="billing_date" hint={clientId ? "Puts everything ready to bill on this date on the client's statement for that month (issued on the first billing, added to after), the month's retainer included." : "Bills every client ready to bill on this date, onto each client's statement for that month."}>
          <Input id="billing_date" name="billing_date" type="date" defaultValue={today} required />
        </Field>
        <Button type="submit" disabled={pending} className="w-full">{pending ? "Billing…" : "Issue Statements"}</Button>
        <Result state={state} />
      </form>
    </details>
  );
}

export interface OpenItem {
  id: string;
  description: string;
  due_on: string;
  open_amount: number;
}

export interface PaymentAccount {
  id: string;
  label: string;
}

/** Records money received and matches it to the ticked open items, oldest first. */
/** `preticked`: the items ticked at first (default: all), e.g. one statement's items when recorded from that statement. */
export function RecordDepositForm(props: { clientId: string; today: string; items: OpenItem[]; accounts: PaymentAccount[]; staff: { id: string; name: string }[]; preticked?: string[] }) {
  const [state, run, pending] = useActionState(recordDepositAction.bind(null, props.clientId), {} as MoneyState);
  const [method, setMethod] = useState<DepositMethod>("transfer");
  const [ticked, setTicked] = useState(() => new Set(props.preticked ?? props.items.map((i) => i.id)));
  const tickedTotal = props.items.filter((i) => ticked.has(i.id)).reduce((s, i) => s + i.open_amount, 0);
  const toggle = (id: string) => setTicked((t) => {
    const n = new Set(t);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <form action={run} className="space-y-4">
      {props.items.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-body-medium text-text-primary">Apply to</legend>
          <ul className="divide-y divide-separator-border rounded-xl border border-separator-border">
            {props.items.map((i) => (
              <li key={i.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-body-regular hover:bg-background-secondary-hover pointer-coarse:min-h-11">
                  <input type="checkbox" name="due_ids" value={i.id} checked={ticked.has(i.id)} onChange={() => toggle(i.id)} className="size-4" />
                  <span className="min-w-0 flex-1 text-text-primary">{i.description}</span>
                  <span className="amount shrink-0 text-text-primary">{peso.format(i.open_amount)}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="text-body-regular text-text-secondary">Ticked: <span className="tabular-nums text-text-primary">{peso.format(tickedTotal)}</span>. Paid oldest first; anything left over becomes the client&apos;s credit.</p>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (₱)" htmlFor="amount">
          <Input id="amount" name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required defaultValue={tickedTotal ? tickedTotal.toFixed(2) : undefined} key={tickedTotal} className="text-end tabular-nums" />
        </Field>
        <Field label="Date received" htmlFor="received_on">
          <Input id="received_on" name="received_on" type="date" required defaultValue={props.today} max={props.today} />
        </Field>
        <Field label="How the client paid" htmlFor="method">
          <Select id="method" name="method" value={method} onChange={(e) => setMethod(e.target.value as DepositMethod)}>
            {(Object.keys(methodLabel) as DepositMethod[]).map((m) => (
              <option key={m} value={m}>{methodLabel[m]}</option>
            ))}
          </Select>
        </Field>
        <Field label="Received in" htmlFor="payment_account_id" hint="The firm account the money landed in.">
          <Select id="payment_account_id" name="payment_account_id" defaultValue="">
            <option value="">Not recorded</option>
            {props.accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </Select>
        </Field>
        <Field label={method === "check" ? "Check number" : method === "cash" ? "Deposit slip number" : "Transfer reference"} htmlFor="reference">
          <Input id="reference" name="reference" required={method === "check"} />
        </Field>
        {method === "cash" ? (
          <Field label="Deposited by" htmlFor="deposited_by" hint="Cash is deposited to the bank by our staff.">
            <Select id="deposited_by" name="deposited_by" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {props.staff.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="BIR invoice number" htmlFor="bir_invoice_number" hint="From the registered booklet, if issued.">
            <Input id="bir_invoice_number" name="bir_invoice_number" />
          </Field>
        )}
      </div>
      {method === "cash" && (
        <Field label="BIR invoice number" htmlFor="bir_invoice_number" hint="From the registered booklet, if issued.">
          <Input id="bir_invoice_number" name="bir_invoice_number" />
        </Field>
      )}
      <Field label="Note (optional)" htmlFor="note">
        <Textarea id="note" name="note" rows={2} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Record Payment"}</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Adds one item per agency and kind (SSS, PhilHealth, Pag-IBIG contributions, SSS or Pag-IBIG loan payments) or a one-off charge for the next statement. */
/** Common one-off charges, offered as the Owner types (any other description still works). */
const CHARGE_SUGGESTIONS = [
  "Consultation fee",
  "Appearance fee",
  "Professional fee",
  "Tax advisory fee",
  "BIR registration",
  "Business permit processing",
  "Notarial fee",
  "Out-of-pocket expenses",
  "Transportation expenses",
];

/** `clients`: on New Bill (no client yet), the Owner picks the client first. */
export function AddChargeForm({ clientId, today, clients }: { clientId: string | null; today: string; clients?: { id: string; label: string }[] }) {
  const [state, run, pending] = useActionState(clientId ? addChargeAction.bind(null, clientId) : newBillAction, {} as MoneyState);
  const [kind, setKind] = useState<"contribution" | "other">("other");
  const [client, setClient] = useState<string | null>(null);
  const lastMonth = (() => {
    const [y, m] = today.split("-").map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  })();
  return (
    <form action={run} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {!clientId && (
          <div className="sm:col-span-2">
            {/* Type part of the name or code (e.g. "espinosa", "TC-0033") and the list narrows. */}
            <Pick id="client_id" name="client_id" label="Client" placeholder="Type a name or code…" value={client} onChange={setClient} options={clients ?? []} />
            <p className="mt-1.5 text-caption-1-medium text-text-secondary">Not listed? Add the client under Clients first.</p>
          </div>
        )}
        <Field label="Kind" htmlFor="kind">
          <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as "contribution" | "other")}>
            <option value="other">Fee or other charge (consultation, appearance, ad hoc job)</option>
            <option value="contribution">Contribution or loan payment (SSS, PhilHealth, Pag-IBIG)</option>
          </Select>
        </Field>
        {kind === "contribution" ? (
          <>
            <Field label="Agency" htmlFor="agency">
              <Select id="agency" name="agency" required defaultValue="sss">
                {CONTRIBUTION_KEYS.map((c) => (
                  <option key={c} value={c}>{CONTRIBUTIONS[c].option}</option>
                ))}
              </Select>
            </Field>
            <Field label="For the month of" htmlFor="month">
              <Input id="month" name="month" type="month" required defaultValue={lastMonth} />
            </Field>
          </>
        ) : (
          <Field label="Description" htmlFor="description" hint="As the client will read it. Pick a suggestion or type your own, e.g. Consultation fee, 27 November 2026.">
            <Input id="description" name="description" required list="charge-suggestions" autoComplete="off" />
            <datalist id="charge-suggestions">
              {CHARGE_SUGGESTIONS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        )}
        <Field label="Amount (₱)" htmlFor="charge_amount">
          <Input id="charge_amount" name="amount" type="number" inputMode="decimal" min="0.01" step="0.01" required className="text-end tabular-nums" />
        </Field>
        <Field label="Due on" htmlFor="due_on" hint="When the client must pay it.">
          <Input id="due_on" name="due_on" type="date" required defaultValue={today} />
        </Field>
      </div>
      <p className="text-caption-1-regular text-text-tertiary">
        Add and Bill Now issues today&rsquo;s statement with this charge (and anything else ready to bill) and opens it, so you can copy the link for the client.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" name="then" value="bill" disabled={pending}>{pending ? "Working…" : "Add and Bill Now"}</Button>
        <Button type="submit" variant="secondary" disabled={pending}>Add to Next Statement</Button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** A small "with a reason" action behind a disclosure: void a payment, waive an item. */
function ReasonAction({ label, confirm, reasonLabel, action }: { label: string; confirm: string; reasonLabel: string; action: (s: MoneyState, f: FormData) => Promise<MoneyState> }) {
  const [state, run, pending] = useActionState(action, {} as MoneyState);
  return (
    <details>
      <summary className="cursor-pointer list-none text-body-regular text-text-error-primary hover:underline">{label}</summary>
      <form action={run} className="mt-2 space-y-2">
        <Field label={reasonLabel} htmlFor={`${label}-reason`}>
          <Input id={`${label}-reason`} name="reason" required />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="secondary" size="sm" disabled={pending} className="border-border-error-default text-text-error-primary">{pending ? "Saving…" : confirm}</Button>
          <Result state={state} />
        </div>
      </form>
    </details>
  );
}

export function VoidDepositForm({ clientId, depositId }: { clientId: string; depositId: string }) {
  return <ReasonAction label="Void" confirm="Void Payment" reasonLabel="Why (e.g. bounced check)" action={voidDepositAction.bind(null, clientId, depositId)} />;
}

export function WaiveDueForm({ clientId, dueId }: { clientId: string; dueId: string }) {
  return <ReasonAction label="Waive" confirm="Waive the Rest" reasonLabel="Why it is waived" action={waiveDueAction.bind(null, clientId, dueId)} />;
}

/** The Owner opens one client's portal until a date, with a reason, or ends that. */
export function PortalLockForm({ clientId, today, openUntil }: { clientId: string; today: string; openUntil: string | null }) {
  const [state, open, pending] = useActionState(openPortalLockAction.bind(null, clientId), {} as MoneyState);
  const [closeState, close, closing] = useActionState(closePortalLockAction.bind(null, clientId), {} as MoneyState);
  if (openUntil) {
    return (
      <form action={close} className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" disabled={closing}>{closing ? "Saving…" : "Lock Again"}</Button>
        <Result state={closeState} />
      </form>
    );
  }
  return (
    <form action={open} className="flex flex-wrap items-end gap-3">
      <Field label="Open until" htmlFor="portal-until">
        <Input id="portal-until" name="until" type="date" min={today} required />
      </Field>
      <Field label="Why" htmlFor="portal-reason">
        <Input id="portal-reason" name="reason" placeholder="e.g. needs the return for a bank loan" required />
      </Field>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Opening…" : "Open for This Client"}</Button>
      <Result state={state} />
    </form>
  );
}

/** Approve or waive (with a reason) a late-submission surcharge waiting for the Owner. */
export function LateSurchargeActions({ clientId, surchargeId }: { clientId: string; surchargeId: string }) {
  const [state, approve, pending] = useActionState(approveLateSurchargeAction.bind(null, clientId, surchargeId), {} as MoneyState);
  return (
    <div className="flex flex-col items-end gap-2">
      <form action={approve} className="flex flex-wrap items-center justify-end gap-2">
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Approving…" : "Approve"}</Button>
        <Result state={state} />
      </form>
      <ReasonAction label="Waive" confirm="Waive Surcharge" reasonLabel="Why it is waived" action={waiveLateSurchargeAction.bind(null, clientId, surchargeId)} />
    </div>
  );
}

export function ApplyCreditButton({ clientId }: { clientId: string }) {
  const [state, run, pending] = useActionState(applyCreditAction.bind(null, clientId), {} as MoneyState);
  return (
    <form action={run} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? "Applying…" : "Apply Credit Now"}</Button>
      <Result state={state} />
    </form>
  );
}

/** Records a contribution's remittance to the agency (date and reference), or undoes one recorded by mistake. */
export function RemittedForm({ clientId, dueId, today, remitted }: { clientId: string; dueId: string; today: string; remitted: boolean }) {
  const [state, run, pending] = useActionState(markRemittedAction.bind(null, clientId, dueId), {} as MoneyState);
  const [undoState, setUndoState] = useState<MoneyState>({});
  const [undoing, setUndoing] = useState(false);
  if (remitted) {
    return (
      <div className="space-y-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={undoing}
          onClick={async () => {
            setUndoing(true);
            setUndoState(await clearRemittedAction(clientId, dueId));
            setUndoing(false);
          }}
        >
          {undoing ? "Undoing…" : "Undo remitted"}
        </Button>
        <Result state={undoState} />
      </div>
    );
  }
  return (
    <details className="group">
      <summary className="cursor-pointer list-none text-body-medium text-button-ghost-foreground hover:underline pointer-coarse:min-h-11">Mark remitted</summary>
      <form action={run} className="mt-2 grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end">
        <Field label="Date remitted" htmlFor={`remitted_on_${dueId}`}>
          <Input id={`remitted_on_${dueId}`} name="remitted_on" type="date" defaultValue={today} max={today} required />
        </Field>
        <Field label="Reference" htmlFor={`remit_ref_${dueId}`} hint="PRN or receipt number">
          <Input id={`remit_ref_${dueId}`} name="reference" maxLength={100} />
        </Field>
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        <div className="sm:col-span-3">
          <Result state={state} />
        </div>
      </form>
    </details>
  );
}
