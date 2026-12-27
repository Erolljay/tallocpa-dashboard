"use client";

import { useActionState, useState, useTransition } from "react";
import { Switch } from "@/components/base/switch/switch";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import type { Branch } from "@/lib/branches";
import { ACCESS_LABEL, CONTACT_ACCESS } from "@/lib/contacts/access";
import { StaffOptions } from "../client-form";
import { addEngagementAction, assignStaffAction, setRetainerBillingAction, removeAssignmentAction, setCatchUpAction, setClientStatusAction, setIncomeTaxMethodAction, setTopWithholdingAgentAction, setPortalNetIncomeAction, type ClientStatusTarget, type FormState } from "../actions";
import { addClientUserAction, removeClientUserAction, type FormState as StaffFormState } from "../../staff/actions";

export function EngagementForm({ clientId, serviceLines }: { clientId: string; serviceLines: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addEngagementAction.bind(null, clientId), {} as FormState);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="mt-4 grid gap-3 border-t border-separator-border pt-4 sm:grid-cols-[1fr_9rem_10rem_auto] sm:items-end">
      <Field label="Service line" htmlFor="service_line" error={e.service_line}>
        <Select id="service_line" name="service_line" defaultValue="tax_compliance">
          {serviceLines.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </Select>
      </Field>
      <Field label="Monthly fee (₱)" htmlFor="monthly_retainer" error={e.monthly_retainer}>
        <Input id="monthly_retainer" name="monthly_retainer" type="number" min={0} step="0.01" required className="text-end tabular-nums" />
      </Field>
      <Field label="Starts" htmlFor="start_date" error={e.start_date}>
        <Input id="start_date" name="start_date" type="date" required />
      </Field>
      <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add"}</Button>
      {state.error && !state.fieldErrors && <div className="sm:col-span-4"><Notice tone="blocked">{state.error}</Notice></div>}
    </form>
  );
}

export const RETAINER_BILLING_HINT = {
  advance: "Each month's retainer is billed from the 1st of that month.",
  arrears: "Each month's retainer is billed after the month ends, from the 1st of the next month.",
} as const;

/** Owner: when this client's retainer is billed. Others see the setting. */
export function RetainerBillingForm({ clientId, value, canEdit }: { clientId: string; value: "advance" | "arrears"; canEdit: boolean }) {
  const [state, action, pending] = useActionState(setRetainerBillingAction.bind(null, clientId), {} as FormState);
  const [mode, setMode] = useState(value);
  return (
    <form action={action} className="mt-4 grid gap-3 border-t border-separator-border pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Retainer billed" htmlFor="retainer_billing" hint={RETAINER_BILLING_HINT[mode]}>
        <Select id="retainer_billing" name="retainer_billing" value={mode} onChange={(ev) => setMode(ev.target.value as "advance" | "arrears")} disabled={!canEdit}>
          <option value="advance">In advance</option>
          <option value="arrears">In arrears</option>
        </Select>
      </Field>
      {canEdit && <Button type="submit" variant="secondary" disabled={pending || mode === value}>{pending ? "Saving…" : "Save"}</Button>}
      {state.error && <div className="sm:col-span-2"><Notice tone="blocked">{state.error}</Notice></div>}
      {state.ok && <div className="sm:col-span-2"><Notice tone="done">Saved.</Notice></div>}
    </form>
  );
}

export function AssignForm({ clientId, staff, branches, branch }: { clientId: string; staff: { user_id: string; full_name: string; role: string; branch_id: string | null }[]; branches: Branch[]; branch: string | null }) {
  const [state, action, pending] = useActionState(assignStaffAction.bind(null, clientId), {} as FormState);
  return (
    <form action={action} className="mt-4 grid gap-3 border-t border-separator-border pt-4 sm:grid-cols-[1fr_9rem_auto] sm:items-end">
      <p className="text-body-medium text-text-primary sm:col-span-3">Assign a preparer or reviewer</p>
      <Field label="Staff member" htmlFor="user_id">
        <Select id="user_id" name="user_id" defaultValue="" required>
          <option value="" disabled>Choose…</option>
          <StaffOptions staff={staff} branches={branches} branch={branch} />
        </Select>
      </Field>
      <Field label="Role" htmlFor="role">
        <Select id="role" name="role" defaultValue="preparer">
          <option value="preparer">Preparer</option>
          <option value="reviewer">Reviewer</option>
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Assigning…" : "Assign"}</Button>
      {state.error && <div className="sm:col-span-3"><Notice tone="blocked">{state.error}</Notice></div>}
    </form>
  );
}

export function RemoveAssignmentButton({ clientId, userId, role }: { clientId: string; userId: string; role: "preparer" | "reviewer" }) {
  const [state, action, pending] = useActionState(async () => removeAssignmentAction(clientId, userId, role), {} as FormState);
  return (
    <form action={action}>
      <button type="submit" disabled={pending} className="text-caption-1-regular text-text-error-primary hover:underline">{pending ? "Removing…" : "Remove"}</button>
      {state.error && <span className="ml-2 text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** The client's income tax method (OSD, itemized, or 8% for individuals), used by the 1701Q and 1702Q worksheets. */
export function IncomeTaxMethodForm({ clientId, value, individual, canEdit }: { clientId: string; value: string | null; individual: boolean; canEdit: boolean }) {
  const [state, action, pending] = useActionState(setIncomeTaxMethodAction.bind(null, clientId), {} as FormState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Income tax method" htmlFor="income_tax_method" hint={individual ? "Used by the 1701Q (and the 2551Q: on 8% no percentage tax is due)." : "Used by the 1702Q."}>
        <Select id="income_tax_method" name="income_tax_method" defaultValue={value ?? ""} disabled={!canEdit}>
          <option value="">Not set</option>
          <option value="osd">Optional standard deduction (OSD, 40%)</option>
          <option value="itemized">Itemized deductions</option>
          {individual && <option value="eight_percent">8% on gross sales or receipts</option>}
        </Select>
      </Field>
      {canEdit && <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>}
      {state.error && <div className="sm:col-span-2"><Notice tone="blocked">{state.error}</Notice></div>}
      {state.ok && <div className="sm:col-span-2"><Notice tone="done">Saved.</Notice></div>}
    </form>
  );
}

/** Whether the client is a top withholding agent (RR 11-2018). Not set: a purchase that may need it goes to staff, never booked automatically. */
export function TopWithholdingAgentForm({ clientId, value, canEdit }: { clientId: string; value: boolean | null; canEdit: boolean }) {
  const [state, action, pending] = useActionState(setTopWithholdingAgentAction.bind(null, clientId), {} as FormState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Top withholding agent" htmlFor="top_withholding_agent" hint="On the BIR's list, it withholds 1% on goods and 2% on services, before VAT.">
        <Select id="top_withholding_agent" name="top_withholding_agent" defaultValue={value == null ? "" : value ? "yes" : "no"} disabled={!canEdit}>
          <option value="">Not set</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </Select>
      </Field>
      {canEdit && <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>}
      {state.error && <div className="sm:col-span-2"><Notice tone="blocked">{state.error}</Notice></div>}
      {state.ok && <div className="sm:col-span-2"><Notice tone="done">Saved.</Notice></div>}
    </form>
  );
}

const statusConfirm: Record<ClientStatusTarget, string | null> = {
  active: null,
  inactive: "Mark this client inactive? Their records stay; they drop out of active work. Their portal contacts get view-only access for two months to download their files, then lose access.",
  archived: "Archive this client? Their records stay, but they are hidden from setup prompts and Telegram. Their portal contacts get view-only access for two months (counted from when they first became inactive), then lose access. You can reactivate them later.",
};

export function StatusButton({ clientId, to, label }: { clientId: string; to: ClientStatusTarget; label: string }) {
  const [state, action, pending] = useActionState(setClientStatusAction.bind(null, clientId, to), {} as FormState);
  const message = statusConfirm[to];
  return (
    <form
      action={action}
      onSubmit={(ev) => {
        if (message && !window.confirm(message)) ev.preventDefault();
      }}
    >
      <Button type="submit" variant={to === "active" ? "primary" : "secondary"} disabled={pending}>{label}</Button>
      {state.error && <p className="mt-2 text-caption-1-regular text-text-error-primary">{state.error}</p>}
    </form>
  );
}

export function ClientUserForm({ clientId }: { clientId: string }) {
  const [state, action, pending] = useActionState(addClientUserAction.bind(null, clientId), {} as StaffFormState);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="mt-4 grid gap-3 border-t border-separator-border pt-4 sm:grid-cols-2">
      <Field label="Full name" htmlFor="cu_full_name" error={e.full_name}>
        <Input id="cu_full_name" name="full_name" required />
      </Field>
      <Field label="Email" htmlFor="cu_email" error={e.email}>
        <Input id="cu_email" name="email" type="email" required />
      </Field>
      <Field label="Mobile (optional)" htmlFor="cu_mobile" error={e.mobile}>
        <Input id="cu_mobile" name="mobile" type="tel" inputMode="tel" placeholder="0917 123 4567" dir="ltr" />
      </Field>
      <Field label="Position (optional)" htmlFor="cu_position" error={e.position}>
        <Input id="cu_position" name="position" placeholder="Owner, bookkeeper…" />
      </Field>
      <Field label="Access" htmlFor="cu_access" error={e.access} hint="Same email for several businesses: one login, a business switcher in the portal.">
        <Select id="cu_access" name="access" defaultValue="full">
          {CONTACT_ACCESS.map((a) => <option key={a} value={a}>{ACCESS_LABEL[a]}</option>)}
        </Select>
      </Field>
      <div className="flex items-end sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending} className="w-full">{pending ? "Adding…" : "Give portal access"}</Button>
      </div>
      {(state.ok || (state.error && !state.fieldErrors)) && (
        <div className="sm:col-span-2"><Notice tone={state.ok ? "done" : "blocked"}>{state.ok ?? state.error}</Notice></div>
      )}
    </form>
  );
}

export function RemoveClientUserButton({ clientId, userId }: { clientId: string; userId: string }) {
  const [state, action, pending] = useActionState(async () => removeClientUserAction(clientId, userId), {} as StaffFormState);
  return (
    <form action={action}>
      <button type="submit" disabled={pending} className="text-caption-1-regular text-text-error-primary hover:underline">{pending ? "Removing…" : "Remove"}</button>
      {state.error && <span className="ml-2 text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** The Owner puts the client in catch-up through a month, moves that month, or ends catch-up. */
/** The Owner's switch: the client sees its net income so far this year on the portal Home. Off by default. */
export function PortalNetIncomeSwitch({ clientId, on }: { clientId: string; on: boolean }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2">
      <Switch isSelected={on} isDisabled={pending} onChange={(next) => start(async () => setError((await setPortalNetIncomeAction(clientId, next)).error))}>
        Show net income on the client&rsquo;s portal
      </Switch>
      {error && <Notice tone="blocked">{error}</Notice>}
    </div>
  );
}

export function CatchUpForm({ clientId, through }: { clientId: string; through: string | null }) {
  const [state, set, setting] = useActionState(setCatchUpAction.bind(null, clientId, "set"), {} as FormState);
  const [endState, end, ending] = useActionState(setCatchUpAction.bind(null, clientId, "end"), {} as FormState);
  return (
    <div className="space-y-3">
      <form action={set} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Catch up through" htmlFor="catch_up_through" hint="The last month whose returns are filed outside the app, in your current tools.">
          <Input id="catch_up_through" name="through" type="month" required defaultValue={through ? through.slice(0, 7) : `${new Date().getFullYear()}-12`} />
        </Field>
        <Button type="submit" variant={through ? "secondary" : "primary"} disabled={setting}>{setting ? "Saving…" : through ? "Change" : "Start catch-up"}</Button>
      </form>
      {through && (
        <form action={end} className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" disabled={ending}>{ending ? "Ending…" : "End catch-up"}</Button>
          <span className="text-caption-1-regular text-text-tertiary">The months of the confirmed returns lock in the Books.</span>
        </form>
      )}
      {(state.error || endState.error) && <Notice tone="blocked">{state.error ?? endState.error}</Notice>}
    </div>
  );
}
