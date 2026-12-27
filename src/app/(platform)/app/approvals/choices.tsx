"use client";

import { useActionState } from "react";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import type { BillRules, ReturnRules } from "@/lib/approvals/approvals";
import { saveRulesAction, setKeyClientAction, type ApprovalState } from "./actions";

export interface ClientName { id: string; name: string }

/** What the Owner opens before approving. Open until saved once; after that, one line to unfold. */
export function Choices({ kind, rules, keyClients, otherClients }: { keyClients: ClientName[]; otherClients: ClientName[] } & ({ kind: "returns"; rules: ReturnRules } | { kind: "bills"; rules: BillRules })) {
  const [state, save, pending] = useActionState(saveRulesAction.bind(null, kind), {} as ApprovalState);
  const noun = kind === "returns" ? "return" : "bill";
  const options: { name: string; label: string; on: boolean }[] =
    kind === "returns"
      ? [
          { name: "key_clients", label: "The client is a key client", on: rules.key_clients },
          { name: "firm_advances", label: "We advance the tax for the client", on: (rules as ReturnRules).firm_advances },
          { name: "sent_back", label: "The return was sent back at least once", on: (rules as ReturnRules).sent_back },
          { name: "past_due", label: "The BIR deadline has passed", on: (rules as ReturnRules).past_due },
        ]
      : [
          { name: "key_clients", label: "The client is a key client", on: rules.key_clients },
          { name: "typed_items", label: "The bill has a fee typed by hand", on: (rules as BillRules).typed_items },
          { name: "first_bill", label: "It is the client's first bill", on: (rules as BillRules).first_bill },
        ];

  const body = (
    <div className="space-y-6">
      <form action={save} className="space-y-4">
        <fieldset className="space-y-3">
          <legend className="mb-1 text-body-medium text-text-primary">Open a {noun} first when</legend>
          <Field label={kind === "returns" ? "The tax due is over" : "The bill is over"} htmlFor={`${kind}-over`} hint="In pesos. Leave blank to use no amount.">
            <Input id={`${kind}-over`} name="over" inputMode="decimal" defaultValue={rules.over ?? ""} className="max-w-48 tabular-nums" />
          </Field>
          {options.map((o) => (
            <label key={o.name} className="flex items-center gap-2 text-body-regular text-text-primary pointer-coarse:min-h-11">
              <input type="checkbox" name={o.name} defaultChecked={o.on} className="size-4 accent-accent-600" />
              {o.label}
            </label>
          ))}
          <p className="text-body-regular text-text-secondary">
            {kind === "returns"
              ? "A client the reviewer flagged for not following the system is always one to open."
              : "A client the reviewer flagged, and a bill that changed after it was sent, are always ones to open."}
          </p>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save choices"}</Button>
          {state.error && <Notice tone="blocked">{state.error}</Notice>}
          {state.ok && <Notice tone="done">{state.ok}</Notice>}
        </div>
      </form>
      <KeyClients keyClients={keyClients} otherClients={otherClients} />
    </div>
  );

  if (!rules.saved) {
    return (
      <Card title={`Choose which ${noun}s you open`}>
        <p className="mb-4 max-w-prose text-body-regular text-text-secondary">Until you save this, every {noun} is approved one by one. After it, only the {noun}s below wait for you to open them, and the rest of a pod is approved together.</p>
        {body}
      </Card>
    );
  }
  return (
    <details className="group rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:px-6">
      <summary className="cursor-pointer text-body-medium text-text-primary outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring">Which {noun}s you open first</summary>
      <div className="mt-4">{body}</div>
    </details>
  );
}

function KeyClients({ keyClients, otherClients }: { keyClients: ClientName[]; otherClients: ClientName[] }) {
  const [state, add, pending] = useActionState(setKeyClientAction.bind(null, null, true), {} as ApprovalState);
  return (
    <div className="space-y-3 border-t border-separator-border pt-5">
      <p className="text-body-medium text-text-primary">Key clients</p>
      {keyClients.length === 0 ? (
        <p className="text-body-regular text-text-secondary">None yet. Only you see this list.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {keyClients.map((c) => (
            <li key={c.id}><RemoveKey client={c} /></li>
          ))}
        </ul>
      )}
      <form action={add} className="flex flex-wrap items-center gap-2">
        <label htmlFor="key-client" className="sr-only">Client to add</label>
        <Select id="key-client" name="client_id" defaultValue="" className="w-full max-w-72">
          <option value="" disabled>Choose a client</option>
          {otherClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>Add key client</Button>
        {state.error && <Notice tone="blocked">{state.error}</Notice>}
      </form>
    </div>
  );
}

function RemoveKey({ client }: { client: ClientName }) {
  const [, remove, pending] = useActionState(setKeyClientAction.bind(null, client.id, false), {} as ApprovalState);
  return (
    <form action={remove}>
      <Button type="submit" size="sm" variant="secondary" disabled={pending} aria-label={`Remove ${client.name} from key clients`}>{client.name} <span aria-hidden>×</span></Button>
    </form>
  );
}
