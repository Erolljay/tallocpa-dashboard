"use client";

import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { DOC_TYPES } from "@/lib/documents/labels";
import { COA_MATCH_KINDS, COA_RULE_DOC_TYPES, type CoaMatchKind } from "@/lib/ledger/coa-rules";
import { addRuleAction, decideRuleAction, type RuleState } from "./rule-actions";

const VALUE_HINT: Record<CoaMatchKind, string> = {
  party: "Their TIN (e.g. 123-456-789-00000), or their name exactly as on the invoice.",
  party_contains: "A word in their name, e.g. GrabFood. At least 3 letters; capitals do not matter.",
  document_kind: "Every document of this type.",
  atc: "The ATC on the 2307 or the register row, e.g. WC158.",
};

function Result({ state }: { state: RuleState }) {
  if (!state.error && !state.ok) return null;
  return <span role="status" className={state.error ? "text-caption-1-regular text-text-error-primary" : "text-caption-1-regular text-text-secondary"}>{state.error ?? state.ok}</span>;
}

/** Adds a mapping rule, active at once (the Owner or the client's preparer or reviewer). */
export function AddRuleForm({ clientId, accounts }: { clientId: string; accounts: { id: string; code: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addRuleAction.bind(null, clientId), {} as RuleState);
  const [kind, setKind] = useState<CoaMatchKind>("party_contains");
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-[14rem_1fr_1fr]">
        <Field label="When" htmlFor="rule-kind" error={e.match_kind}>
          <Select id="rule-kind" name="match_kind" value={kind} onChange={(x) => setKind(x.target.value as CoaMatchKind)}>
            {(Object.keys(COA_MATCH_KINDS) as CoaMatchKind[]).map((k) => <option key={k} value={k}>{COA_MATCH_KINDS[k]}</option>)}
          </Select>
        </Field>
        <Field label="Matches" htmlFor="rule-value" hint={VALUE_HINT[kind]} error={e.match_value}>
          {kind === "document_kind" ? (
            <Select id="rule-value" name="match_value" key="doc" defaultValue="purchase_receipt">
              {COA_RULE_DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPES[t]}</option>)}
            </Select>
          ) : (
            <Input id="rule-value" name="match_value" key="text" required maxLength={200} placeholder={kind === "atc" ? "WC158" : kind === "party" ? "123-456-789-00000" : "GrabFood"} />
          )}
        </Field>
        <Field label="Book to" htmlFor="rule-account" error={e.account_id}>
          <Select id="rule-account" name="account_id" required defaultValue="">
            <option value="">Choose…</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Reason" htmlFor="rule-note" hint="The rule's why, in plain words: “gross of commission; commission goes to 6150”.">
        <Textarea id="rule-note" name="note" rows={2} maxLength={2000} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[10rem_14rem]">
        <Field label="Priority" htmlFor="rule-priority" hint="1 is tried first." error={e.priority}>
          <Input id="rule-priority" name="priority" type="number" min={1} max={999} defaultValue={100} className="tabular-nums" />
        </Field>
        <Field label="From" htmlFor="rule-source">
          <Select id="rule-source" name="source" defaultValue="preparer">
            <option value="preparer">Preparer</option>
            <option value="meeting">A meeting with the client</option>
          </Select>
        </Field>
      </div>
      {state.error && state.fieldErrors == null && <Notice tone="blocked">{state.error}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add rule"}</Button>
        {state.ok && !pending && <Result state={state} />}
      </div>
    </form>
  );
}

/** Accept or reject a proposed rule; retire an active one. */
export function RuleDecision({ clientId, id, status }: { clientId: string; id: string; status: "proposed" | "active" }) {
  const [accepted, accept, accepting] = useActionState(decideRuleAction.bind(null, clientId, id, "accept"), {} as RuleState);
  const [rejected, reject, rejecting] = useActionState(decideRuleAction.bind(null, clientId, id, status === "proposed" ? "reject" : "retire"), {} as RuleState);
  const [asking, setAsking] = useState(false);
  const verb = status === "proposed" ? "Reject" : "Retire";
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === "proposed" && (
          <form action={accept}>
            <Button type="submit" size="sm" disabled={accepting}>{accepting ? "Accepting…" : "Accept"}</Button>
          </form>
        )}
        {!asking && <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>{verb}</Button>}
        <Result state={accepted} />
      </div>
      {asking && (
        <form action={reject} className="flex w-full flex-col gap-2">
          <Field label={`Why ${verb.toLowerCase()}?`} htmlFor={`rule-reason-${id}`} hint="Optional; kept with the rule.">
            <Input id={`rule-reason-${id}`} name="reason" maxLength={1000} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" variant="secondary" disabled={rejecting}>{rejecting ? "Saving…" : verb}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
            <Result state={rejected} />
          </div>
        </form>
      )}
    </div>
  );
}
