"use client";

import { useActionState, useRef, useState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { auditIndependenceWarning, bandForSales, JOB_GROUPS, jobField, parseSales, type JobOption } from "@/lib/fees/proposal";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { CONTACT_ROLES, ROLE_LABEL } from "@/lib/contacts/access";
import { parsePrice } from "@/lib/fees/schedule";
import { auditNote } from "@/lib/fees/template";
import type { Branch } from "@/lib/branches";
import { months } from "@/lib/clients/labels";
import type { TaxpayerType } from "@/lib/clients/obligations";
import { AGENCIES, isIloiloCity, stepsFor } from "@/lib/registration/steps";
import {
  assignReviewerAction,
  bookingLinkAction,
  convertLeadAction,
  emailProposalAction,
  markLostAction,
  recordCallAction,
  reopenLeadAction,
  sendProposalAction,
  setAutoProposalAction,
  setFunnelOpenAction,
  setNewBusinessAction,
  type LeadState,
} from "./actions";

type Person = { user_id: string; full_name: string };

function Result({ state }: { state: LeadState }) {
  if (state.error) return <Notice tone="blocked">{state.error}</Notice>;
  if (state.ok) return <Notice tone="done">{state.ok}</Notice>;
  return null;
}

export function FunnelSwitch({ open }: { open: boolean }) {
  const [state, action, pending] = useActionState(async () => setFunnelOpenAction(!open), {} as LeadState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant={open ? "secondary" : "primary"} disabled={pending}>{pending ? "Saving…" : open ? "Close the funnel" : "Open the funnel to the public"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** The Owner switches the automatic proposal on or off. */
export function AutoProposalSwitch({ on }: { on: boolean }) {
  const [state, action, pending] = useActionState(async () => setAutoProposalAction(!on), {} as LeadState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : on ? "Stop the automatic proposal" : "Email the proposal automatically"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** The Owner assigns the lead's reviewer. */
export function ReviewerForm({ leadId, current, reviewers }: { leadId: string; current: string | null; reviewers: Person[] }) {
  const [state, action, pending] = useActionState(assignReviewerAction.bind(null, leadId), {} as LeadState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Reviewer" htmlFor="l-reviewer" hint="Holds the discovery call and writes its notes.">
        <Select id="l-reviewer" name="reviewer" defaultValue={current ?? ""} className="w-60">
          <option value="">Not assigned</option>
          {reviewers.map((r) => <option key={r.user_id} value={r.user_id}>{r.full_name}</option>)}
        </Select>
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Assign"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/**
 * The reviewer records the discovery call: when, and the notes. With a discovery call
 * script (Q98), the notes can start from its questions, each with a blank answer.
 */
export function DiscoveryCallForm({ leadId, defaultAt, outline }: { leadId: string; defaultAt: string; outline?: string }) {
  const [state, action, pending] = useActionState(recordCallAction.bind(null, leadId), {} as LeadState);
  const notes = useRef<HTMLTextAreaElement>(null);
  const [started, setStarted] = useState(false);
  function startFromScript() {
    const el = notes.current;
    if (!el || !outline) return;
    el.value = el.value.trim() ? `${el.value.trimEnd()}\n\n${outline}` : outline;
    setStarted(true);
    el.focus();
  }
  return (
    <form action={action} className="space-y-3">
      <Field label="Held on (Manila time)" htmlFor="d-at">
        <Input id="d-at" name="held_at" type="datetime-local" defaultValue={defaultAt} className="w-64 tabular-nums" />
      </Field>
      <Field label="Notes of the call" htmlFor="d-notes" hint="What the client needs, their records, deadlines at risk, and what was agreed next.">
        <Textarea ref={notes} id="d-notes" name="notes" rows={outline ? 12 : 6} />
      </Field>
      {outline && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" onClick={startFromScript} disabled={started}>Follow the script&apos;s questions</Button>
          <span className="text-caption-1-regular text-text-secondary">{started ? "The questions are in the notes: write each answer after it." : "Puts the discovery script's questions in the notes, answers blank."}</span>
        </div>
      )}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Record the call"}</Button>
      <Result state={state} />
    </form>
  );
}

/** What the proposal form needs from the active schedule (src/lib/funnel/proposal-quote.ts). */
export interface ProposalSetup {
  jobs: JobOption[];
  monthlyRetainer: number;
  overCap: boolean;
  monthlyCap: number | null;
  /** We keep the client's books (every client pays bookkeeping by documents, or the lead asked for it). */
  keepsBooks: boolean;
}

const pesoFmt = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

/** One job row: tick, price (prefilled from the schedule or the sales band), and a note when the price changes. */
function JobRow({ o, sales, ticked, onTick }: { o: JobOption; sales: number | null; ticked: boolean; onTick: (on: boolean) => void }) {
  const band = o.bands ? (sales === null ? undefined : bandForSales(o.bands, sales)) : undefined;
  const reference = o.bands ? (band?.price ?? null) : o.schedulePrice;
  const [price, setPrice] = useState("");
  const typed = parsePrice(price);
  const differs = ticked && "value" in typed && typed.value !== null && reference !== null && typed.value !== reference;
  const id = `job-${o.code}`;
  const hint = o.bands
    ? sales === null
      ? "Priced by annual gross sales: enter them above."
      : band
        ? `${band.band ?? ""}: ${band.price === null ? "quoted on request" : pesoFmt.format(band.price)}`
        : "No band for these sales."
    : o.onRequest
      ? "Quoted on request"
      : o.schedulePrice === null
        ? "No price in the schedule"
        : pesoFmt.format(o.schedulePrice);
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <label htmlFor={id} className="flex min-w-0 flex-1 items-start gap-2 text-body-regular text-text-primary">
          <input id={id} type="checkbox" name={jobField.ticked(o.code)} value="1" checked={ticked} onChange={(e) => onTick(e.target.checked)} className="mt-1 size-4 shrink-0 accent-accent-600" />
          <span className="min-w-0">
            {o.label}
            {o.band ? <span className="text-text-tertiary"> · {o.band}</span> : null}
            <span className="block text-caption-1-regular text-text-tertiary">{hint} · {o.billed}{o.suggested ? "" : " · not suggested for this lead"}</span>
          </span>
        </label>
        {ticked && (
          <Input
            name={jobField.price(o.code)}
            inputMode="decimal"
            aria-label={`Price of ${o.label}`}
            placeholder={reference === null ? "Price" : String(reference)}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="w-32 text-end tabular-nums"
          />
        )}
      </div>
      {ticked && (differs || o.bands) && (
        <Input name={jobField.note(o.code)} aria-label={`Note on the price of ${o.label}`} placeholder={differs ? "Why the price differs (required), e.g. annual sales about ₱12M" : "Note (optional)"} className="ms-6" />
      )}
    </li>
  );
}

export function ProposalForm({ leadId, defaultTerms, setup, newBusiness = false }: { leadId: string; defaultTerms: string; setup: ProposalSetup | { error: string }; newBusiness?: boolean }) {
  const [state, action, pending] = useActionState(sendProposalAction.bind(null, leadId), {} as LeadState);
  const [copied, setCopied] = useState(false);
  const [salesRaw, setSalesRaw] = useState("");
  // A new business starts with its registration job ticked (the fee schedule's "New business registration" for its kind).
  const [ticked, setTicked] = useState<Set<string>>(() =>
    new Set(newBusiness && !("error" in setup) ? setup.jobs.filter((o) => o.code.startsWith("I.registration_")).map((o) => o.code) : []),
  );
  const url = state.link && typeof window !== "undefined" ? `${window.location.origin}${state.link}` : state.link;
  const parsedSales = parseSales(salesRaw);
  const sales = "value" in parsedSales ? parsedSales.value : null;
  const ready = !("error" in setup);
  const jobs = ready ? setup.jobs : [];
  const auditTicked = jobs.filter((o) => o.group === "audit" && ticked.has(o.code)).map((o) => ({ label: o.label }));
  const warning = ready ? auditIndependenceWarning(auditTicked, setup.keepsBooks) : null;
  const tick = (code: string, on: boolean) => setTicked((t) => { const n = new Set(t); if (on) n.add(code); else n.delete(code); return n; });

  return (
    <form action={action} className="space-y-4">
      {!ready ? (
        <Notice tone="blocked">{setup.error}</Notice>
      ) : (
        <>
          <p className="text-body-regular text-text-secondary">
            Monthly retainer from the lead&apos;s profile: <span className="tabular-nums text-text-primary">{pesoFmt.format(setup.monthlyRetainer)}</span>
            {setup.overCap ? ` — above the monthly cap of ${pesoFmt.format(setup.monthlyCap ?? 0)}, so it is quoted for this client.` : "."}
          </p>
          {setup.overCap && (
            <Field label="Agreed monthly retainer (₱)" htmlFor="p-agreed" hint="Required above the cap. Catch-up is worked out on it.">
              <Input id="p-agreed" name="agreed_monthly" inputMode="decimal" required className="w-40 text-end tabular-nums" />
            </Field>
          )}
          <Field label="Annual gross sales (₱)" htmlFor="p-sales" hint="Once, for jobs priced by sales (the audit). An amount exactly on a band edge takes the lower band." error={"error" in parsedSales ? parsedSales.error : undefined}>
            <Input id="p-sales" name="annual_sales" inputMode="decimal" value={salesRaw} onChange={(e) => setSalesRaw(e.target.value)} className="w-48 text-end tabular-nums" />
          </Field>
          {(["annual", "ad_hoc", "audit"] as const).map((g) => {
            const list = jobs.filter((o) => o.group === g);
            if (list.length === 0) return null;
            return (
              <fieldset key={g} className="rounded-2xl border border-separator-border px-4 pt-3">
                <legend className="px-1 text-body-medium text-text-primary">{JOB_GROUPS[g].title}</legend>
                <p className="text-caption-1-regular text-text-secondary">{g === "audit" ? auditNote(null) : JOB_GROUPS[g].hint} Leave the price empty to use the schedule&apos;s.</p>
                <ul className="divide-y divide-separator-border">
                  {list.map((o) => <JobRow key={o.code} o={o} sales={sales} ticked={ticked.has(o.code)} onTick={(on) => tick(o.code, on)} />)}
                </ul>
              </fieldset>
            );
          })}
          {warning && <Notice tone="waiting">{warning}</Notice>}
        </>
      )}
      <Field label="Terms of engagement" htmlFor="p-terms" hint="Draft terms; edit them for this client if needed.">
        <Textarea id="p-terms" name="terms" rows={12} defaultValue={defaultTerms} />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Valid for (days)" htmlFor="p-days"><Input id="p-days" name="valid_days" type="number" min={1} max={120} defaultValue={30} className="w-28 tabular-nums" /></Field>
        <Button type="submit" disabled={pending || !ready}>{pending ? "Preparing…" : "Prepare the proposal"}</Button>
      </div>
      <p className="text-caption-1-regular text-text-secondary">Priced on today&apos;s active fee schedule from the lead&apos;s profile. A new proposal replaces the one not yet accepted.</p>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
      {state.ok && url && (
        <Notice tone="done">
          {state.ok}{" "}
          <a href={state.link} target="_blank" rel="noreferrer" className="underline">Open it</a>{" · "}
          <button type="button" className="underline" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true))}>{copied ? "Link copied" : "Copy the link"}</button>
        </Notice>
      )}
    </form>
  );
}

/** Copies an app path as a full link (this window's origin). */
function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="underline outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
      onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${path}`).then(() => setCopied(true), () => setCopied(false))}
    >
      {copied ? "Link copied" : "Copy the link"}
    </button>
  );
}

/** The last time the proposal was emailed, as the lead page shows it. */
export interface ProposalSent {
  to: string;
  on: string;
  by: string | null;
  count: number;
}

/**
 * Emails the open proposal's link to the prospect (prefilled with the lead's address),
 * with an optional personal note. Without email set up it says so and offers the link.
 */
export function ProposalEmailForm({ proposalId, link, defaultTo, emailReady, test, sent }: { proposalId: string; link: string; defaultTo: string; emailReady: boolean; test: boolean; sent: ProposalSent | null }) {
  const [state, action, pending] = useActionState(emailProposalAction.bind(null, proposalId), {} as LeadState);
  return (
    <form action={action} className="space-y-4">
      {sent && (
        <p className="text-body-regular text-text-secondary">
          Sent to <bdi dir="ltr" className="text-text-primary">{sent.to}</bdi> on {sent.on}{sent.by ? ` by ${sent.by}` : ""}
          {sent.count > 1 ? ` (${sent.count} times)` : ""}.
        </p>
      )}
      {!emailReady && (
        <Notice tone="waiting">
          Email is not set up on this app (RESEND_API_KEY and EMAIL_FROM), so the proposal cannot be emailed from here. <CopyLink path={link} /> and send it yourself.
        </Notice>
      )}
      <Field label="To" htmlFor="pe-to" hint={test ? "A test lead: the subject starts with [Test]." : "The lead's email address. Change it if needed."}>
        <Input id="pe-to" name="to" type="email" required defaultValue={defaultTo} dir="ltr" className="w-full max-w-sm" />
      </Field>
      <Field label="Personal note (optional)" htmlFor="pe-note" hint="A line or two above the proposal summary.">
        <Textarea id="pe-note" name="note" rows={3} maxLength={1000} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !emailReady}>{pending ? "Sending…" : sent ? "Send again" : "Send the proposal by email"}</Button>
        <span className="text-body-regular text-text-secondary">
          <a href={link} target="_blank" rel="noreferrer" className="underline">Open it</a>{" · "}<CopyLink path={link} />
        </span>
      </div>
      {state.error && (
        <Notice tone="blocked">
          {state.error}
          {state.link && <>{" "}<CopyLink path={state.link} /></>}
        </Notice>
      )}
      {state.ok && <Notice tone="done">{state.ok}</Notice>}
    </form>
  );
}

/** Lost, with the reason (required). */
export function LostForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(markLostAction.bind(null, leadId), {} as LeadState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Why it was lost" htmlFor="l-reason" error={state.error}>
        <Input id="l-reason" name="reason" required maxLength={500} className="w-72" />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Mark lost"}</Button>
    </form>
  );
}

export function ReopenForm({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(async () => reopenLeadAction(leadId), {} as LeadState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Reopen the lead"}</Button>
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** Won → Onboarding: the client's own preparer and reviewer are picked here. */
/** The lead's contact person, and the portal contact already using their email, if any. */
export interface LeadContact {
  name: string;
  email: string;
  existing: { fullName: string; businesses: string[] } | null;
}

/** The lead's business: new (not registered yet, made through its registration) or existing. */
export function NewBusinessSwitch({ leadId, newBusiness }: { leadId: string; newBusiness: boolean }) {
  const [state, action, pending] = useActionState(async () => setNewBusinessAction(leadId, !newBusiness), {} as LeadState);
  return (
    <form action={action} className="space-y-2">
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : newBusiness ? "It is already registered" : "Mark as a new business"}
      </Button>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}

export function ConvertForm({
  leadId, defaultStart, staff, reviewers, leadReviewer, contact, newBusiness, taxpayerType, branches,
}: {
  leadId: string;
  defaultStart: string;
  staff: Person[];
  reviewers: Person[];
  leadReviewer: string | null;
  contact: LeadContact;
  newBusiness: boolean;
  taxpayerType: TaxpayerType;
  branches: Branch[];
}) {
  const [state, action, pending] = useActionState(convertLeadAction.bind(null, leadId), {} as LeadState);
  const [portal, setPortal] = useState(true);
  return (
    <form action={action} className="space-y-3">
      {newBusiness && <RegistrationFields taxpayerType={taxpayerType} branches={branches} errors={state.fieldErrors ?? {}} />}
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label={newBusiness ? "Monthly services start" : "Services start"}
          htmlFor="c-start"
          hint={newBusiness ? "The proposal's retainer. Usually the month the business starts operating." : undefined}
        >
          <Input id="c-start" name="start" type="date" defaultValue={defaultStart} />
        </Field>
        <Field label="Client's preparer" htmlFor="c-prep">
          <Select id="c-prep" name="preparer" defaultValue="" className="w-56">
            <option value="">Assign later</option>
            {staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.full_name}</option>)}
          </Select>
        </Field>
        <Field label="Client's reviewer" htmlFor="c-rev">
          <Select id="c-rev" name="reviewer" defaultValue={leadReviewer ?? ""} className="w-56">
            <option value="">Assign later</option>
            {reviewers.map((s) => <option key={s.user_id} value={s.user_id}>{s.full_name}</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-caption-1-regular text-text-secondary">The client&apos;s reviewer may differ from the lead&apos;s. Either can be left for the Team card; the onboarding checklist asks for both.</p>
      <fieldset className="space-y-3 rounded-2xl border border-border-button-default p-3">
        <legend className="px-1 text-body-medium text-text-primary">Portal access</legend>
        <Checkbox name="portal" value="on" isSelected={portal} onChange={setPortal}>
          Give {contact.existing?.fullName ?? contact.name} (<bdi dir="ltr">{contact.email}</bdi>) portal access to the new client
        </Checkbox>
        <p className="ps-6 text-caption-1-regular text-text-secondary">
          {contact.existing
            ? `Already a portal contact for ${contact.existing.businesses.join(", ")}: the new business is added to the same login and shows in their business switcher.`
            : "A login is made for this email; they sign in with Google or an emailed link. The lead's mobile number is kept on the contact."}
          {newBusiness && " They follow the registration in the portal's Registration tab."}
        </p>
        {portal && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Role" htmlFor="c-portal-role" hint="Maker sends the documents, approver approves and pays. One person may be both.">
              <Select id="c-portal-role" name="portal_role" defaultValue="both" className="w-52">
                {CONTACT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </Select>
            </Field>
            <Field label="Position (optional)" htmlFor="c-portal-position">
              <Input id="c-portal-position" name="portal_position" placeholder="Owner, president…" className="w-56" />
            </Field>
          </div>
        )}
      </fieldset>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : newBusiness ? "Make the client and open the registration" : "Make the client (Onboarding)"}
      </Button>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}

/** A new business's registration, as on Registrations → New registration; the name and kind come from the lead. */
function RegistrationFields({ taxpayerType, branches, errors: e }: { taxpayerType: TaxpayerType; branches: Branch[]; errors: Record<string, string> }) {
  const open = branches.filter((b) => b.active);
  const [branch, setBranch] = useState(open.length === 1 ? open[0].id : "");
  const [city, setCity] = useState("Iloilo City");
  const [lguServed, setLguServed] = useState(true);
  const [employer, setEmployer] = useState(false);
  const steps = stepsFor(taxpayerType, { lguServed, employer }).filter((s) => s.status !== "not_applicable");
  return (
    <fieldset className="space-y-4 rounded-2xl border border-border-button-default p-3">
      <legend className="px-1 text-body-medium text-text-primary">Registration</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Business address" htmlFor="c-address" error={e.registered_address}>
            <Input id="c-address" name="registered_address" maxLength={300} />
          </Field>
        </div>
        <Field label="City / municipality" htmlFor="c-lgu" error={e.lgu} hint="Where the mayor's permit is applied for.">
          <Input id="c-lgu" name="lgu" value={city} onChange={(ev) => { setCity(ev.target.value); setLguServed(isIloiloCity(ev.target.value)); }} />
        </Field>
        <Field label="Branch" htmlFor="c-branch" error={e.branch_id}>
          <Select id="c-branch" name="branch_id" value={branch} onChange={(ev) => setBranch(ev.target.value)} required>
            {!branch && <option value="" disabled>Choose…</option>}
            {open.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="Taxable year ends" htmlFor="c-fy" error={e.fiscal_year_end_month}>
          <Select id="c-fy" name="fiscal_year_end_month" defaultValue="12" disabled={taxpayerType === "individual"}>
            {months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </Select>
          {taxpayerType === "individual" && <input type="hidden" name="fiscal_year_end_month" value="12" />}
        </Field>
        <Field label="Target date" htmlFor="c-target" error={e.target_date} hint="When the client wants to start operating.">
          <Input id="c-target" name="target_date" type="date" />
        </Field>
      </div>
      <div className="space-y-2">
        <Checkbox name="lgu_served" value="on" isSelected={lguServed} onChange={setLguServed}>
          Barangay clearance and mayor&rsquo;s permit (Iloilo City Hall)
        </Checkbox>
        <p className="ps-6 text-caption-1-regular text-text-secondary">Iloilo City clients only. Untick when the client gets these themselves.</p>
        <Checkbox name="employer" value="on" isSelected={employer} onChange={setEmployer}>
          The business will have employees
        </Checkbox>
        <p className="ps-6 text-caption-1-regular text-text-secondary">Adds employer registration with SSS, PhilHealth and Pag-IBIG.</p>
      </div>
      <Field label="Notes (optional)" htmlFor="c-reg-notes" error={e.notes}>
        <Textarea id="c-reg-notes" name="notes" rows={2} maxLength={1000} />
      </Field>
      <details className="text-body-regular">
        <summary className="cursor-pointer text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">The checklist: {steps.length} steps</summary>
        <ol className="mt-2 space-y-1.5 ps-1">
          {steps.map((s) => (
            <li key={s.code}>
              <span className="text-caption-1-semibold text-text-tertiary">{AGENCIES[s.agency]}</span>
              <span className="block text-text-primary">{s.label}</span>
            </li>
          ))}
        </ol>
      </details>
    </fieldset>
  );
}

/** Shows the lead's booking link, to copy into an email. */
export function BookingLink({ leadId }: { leadId: string }) {
  const [state, action, pending] = useActionState(async () => bookingLinkAction(leadId), {} as LeadState);
  const [copied, setCopied] = useState(false);
  const url = state.link && typeof window !== "undefined" ? `${window.location.origin}${state.link}` : state.link;
  if (state.link && url) {
    return (
      <div className="space-y-2">
        <p className="break-all rounded-xl bg-background-secondary-default px-3 py-2 font-mono text-caption-1-regular text-text-primary">{url}</p>
        <p className="text-body-regular text-text-secondary">
          {state.ok}{" "}
          <button
            type="button"
            className="underline outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true), () => setCopied(false))}
          >
            {copied ? "Link copied" : "Copy the link"}
          </button>
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>{pending ? "Getting the link…" : "Get the booking link"}</Button>
      <Result state={state} />
    </form>
  );
}
