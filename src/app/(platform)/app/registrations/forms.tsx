"use client";

import { useActionState, useState } from "react";
import { Badge, Button, Card, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import type { Branch } from "@/lib/branches";
import { months, taxpayerTypeLabel } from "@/lib/clients/labels";
import { TAXPAYER_TYPES, type TaxpayerType } from "@/lib/clients/obligations";
import Link from "next/link";
import {
  AD_HOC_JOBS,
  adHocStepsFor,
  AGENCIES,
  branchStepsFor,
  certificateStepsFor,
  CERTIFICATES,
  closureStepsFor,
  employerStepsFor,
  renewalStepsFor,
  secFilingStepsFor,
  STEP_STATUSES,
  stepsFor,
  UPDATE_CHANGES,
  updateChangesFor,
  updateStepsFor,
  type AdHocJob,
  type Certificate,
  isIloiloCity,
  type PlannedStep,
  type StepStatus,
  type UpdateChange,
} from "@/lib/registration/steps";
import { StaffOptions } from "../clients/client-form";
import { cancelRegistrationAction, completeRegistrationAction, openClientCaseAction, openRegistrationAction, openYearRenewalsAction, updateStepAction, type ClientCaseKind, type FormState } from "./actions";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

/** New registration: the proposed business, what the firm handles, and a preview of the checklist. */
export function NewRegistrationForm({ staff, branches }: { staff: { user_id: string; full_name: string; role: string; branch_id: string | null }[]; branches: Branch[] }) {
  const [state, action, pending] = useActionState(openRegistrationAction, {} as FormState);
  const [type, setType] = useState<TaxpayerType>("individual");
  const [lguServed, setLguServed] = useState(true);
  const [city, setCity] = useState("Iloilo City");
  const [employer, setEmployer] = useState(false);
  const openBranches = branches.filter((b) => b.active);
  const [branch, setBranch] = useState(openBranches.length === 1 ? openBranches[0].id : "");
  const e = state.fieldErrors ?? {};
  const preview = stepsFor(type, { lguServed, employer });

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        {state.error && <Notice tone="blocked">{state.error}</Notice>}
        <Card title="The business">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label="Proposed business name" htmlFor="name" error={e.name} hint="The name to register with DTI or SEC. It can be changed later if the name is not approved.">
                <Input id="name" name="name" required />
              </Field>
            </div>
            <Field label="Kind of business" htmlFor="taxpayer_type" error={e.taxpayer_type}>
              <Select id="taxpayer_type" name="taxpayer_type" value={type} onChange={(ev) => setType(ev.target.value as TaxpayerType)}>
                {TAXPAYER_TYPES.map((t) => <option key={t} value={t}>{t === "individual" ? "Sole proprietorship (Individual)" : taxpayerTypeLabel[t]}</option>)}
              </Select>
            </Field>
            <Field label="Taxable year ends" htmlFor="fiscal_year_end_month" error={e.fiscal_year_end_month}>
              <Select id="fiscal_year_end_month" name="fiscal_year_end_month" defaultValue="12" disabled={type === "individual"}>
                {months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </Select>
              {type === "individual" && <input type="hidden" name="fiscal_year_end_month" value="12" />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Business address" htmlFor="registered_address" error={e.registered_address}>
                <Input id="registered_address" name="registered_address" />
              </Field>
            </div>
            <Field label="City / municipality" htmlFor="lgu" error={e.lgu} hint="Where the mayor's permit is applied for. We handle permits only in Iloilo City.">
              <Input id="lgu" name="lgu" placeholder="Iloilo City" value={city} onChange={(ev) => { setCity(ev.target.value); setLguServed(isIloiloCity(ev.target.value)); }} />
            </Field>
            <Field label="Branch" htmlFor="branch_id" error={e.branch_id}>
              <Select id="branch_id" name="branch_id" value={branch} onChange={(ev) => setBranch(ev.target.value)} required>
                {!branch && <option value="" disabled>Choose…</option>}
                {openBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
          </div>
        </Card>

        <Card title="What we handle">
          <div className="grid gap-3">
            <label className="flex items-start gap-3 text-body-regular text-text-primary">
              <input type="checkbox" name="lgu_served" checked={lguServed} onChange={(ev) => setLguServed(ev.target.checked)} className="mt-1 size-4 shrink-0" />
              <span>Barangay clearance and mayor&rsquo;s permit (Iloilo City Hall)<span className="block text-caption-1-regular text-text-tertiary">Iloilo City clients only, billed as the business permit. Leave unticked when the client gets these themselves.</span></span>
            </label>
            <label className="flex items-start gap-3 text-body-regular text-text-primary">
              <input type="checkbox" name="employer" checked={employer} onChange={(ev) => setEmployer(ev.target.checked)} className="mt-1 size-4 shrink-0" />
              <span>The business will have employees<span className="block text-caption-1-regular text-text-tertiary">Adds employer registration with SSS, PhilHealth (PHIC) and Pag-IBIG (HDMF).</span></span>
            </label>
          </div>
          <div className="mt-4 grid gap-4 border-t border-separator-border pt-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="start_date" error={e.start_date}>
              <Input id="start_date" name="start_date" type="date" required defaultValue={today()} />
            </Field>
            <Field label="Target date" htmlFor="target_date" error={e.target_date} hint="When the client wants to start operating.">
              <Input id="target_date" name="target_date" type="date" />
            </Field>
            <Field label="Preparer" htmlFor="preparer_id" error={e.preparer_id}>
              <Select id="preparer_id" name="preparer_id" defaultValue="">
                <option value="">Assign later</option>
                <StaffOptions staff={staff} branches={branches} branch={branch || null} />
              </Select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Notes" htmlFor="notes" error={e.notes}>
                <Textarea id="notes" name="notes" rows={3} />
              </Field>
            </div>
          </div>
        </Card>
        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>{pending ? "Opening…" : "Open registration"}</Button>
        </div>
      </div>

      <ChecklistPreview steps={preview} note="Opening the registration adds the business as a client (Onboarding) with a Business Registration engagement." />
    </form>
  );
}

export interface StepRow {
  id: string;
  code: string;
  agency: keyof typeof AGENCIES;
  label: string;
  reference_label: string;
  status: StepStatus;
  reference_no: string | null;
  done_on: string | null;
  government_fee: string | null;
  notes: string | null;
}

/** One step, editable in place while the case is open. */
export function StepForm({ caseId, step, editable }: { caseId: string; step: StepRow; editable: boolean }) {
  const [state, action, pending] = useActionState(updateStepAction.bind(null, caseId, step.id), {} as FormState);
  const [status, setStatus] = useState<StepStatus>(step.status);
  const e = state.fieldErrors ?? {};
  const id = (f: string) => `${step.id}-${f}`;
  if (!editable) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="text-body-medium text-text-primary">{step.label}</p>
          <p className="text-caption-1-regular text-text-tertiary">
            {step.reference_no ? `${step.reference_label} ${step.reference_no}` : null}
            {step.done_on ? ` · ${step.done_on}` : null}
            {step.notes ? ` · ${step.notes}` : null}
          </p>
        </div>
        <StepBadge status={step.status} />
      </div>
    );
  }
  return (
    <form action={action} className="grid gap-3 py-4 sm:grid-cols-[1fr_11rem] sm:items-start">
      <div className="min-w-0">
        <p className="text-body-medium text-text-primary">{step.label}</p>
        {state.ok && !pending && <p className="text-caption-1-regular text-text-tertiary">Saved.</p>}
      </div>
      <Field label="Status" htmlFor={id("status")} error={e.status}>
        <Select id={id("status")} name="status" value={status} onChange={(ev) => setStatus(ev.target.value as StepStatus)}>
          {Object.entries(STEP_STATUSES)
            // The firm's own steps have no agency to wait on.
            .filter(([k]) => k !== "waiting_agency" || step.agency !== "firm" || status === "waiting_agency")
            .map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <div className="grid gap-3 sm:col-span-2 sm:grid-cols-[1fr_10rem_9rem]">
        <Field label={step.reference_label} htmlFor={id("reference_no")} error={e.reference_no}>
          <Input id={id("reference_no")} name="reference_no" defaultValue={step.reference_no ?? ""} placeholder={step.code === "bir_cor" ? "123-456-789-00000" : undefined} className="tabular-nums" />
        </Field>
        <Field label="Date done" htmlFor={id("done_on")} error={e.done_on}>
          <Input id={id("done_on")} name="done_on" type="date" defaultValue={step.done_on ?? ""} required={status === "done"} />
        </Field>
        <Field label="Gov't fee (₱)" htmlFor={id("government_fee")} error={e.government_fee}>
          <Input id={id("government_fee")} name="government_fee" type="number" min={0} step="0.01" defaultValue={step.government_fee ?? ""} className="text-end tabular-nums" />
        </Field>
      </div>
      <div className="grid gap-3 sm:col-span-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Notes" htmlFor={id("notes")} error={e.notes}>
          <Input id={id("notes")} name="notes" defaultValue={step.notes ?? ""} />
        </Field>
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </div>
      {state.error && !state.fieldErrors && <div className="sm:col-span-2"><Notice tone="blocked">{state.error}</Notice></div>}
    </form>
  );
}

const statusTone: Record<StepStatus, "neutral" | "progress" | "done" | "waiting" | "blocked"> = {
  pending: "neutral",
  in_progress: "progress",
  waiting_client: "waiting",
  waiting_agency: "waiting",
  done: "done",
  not_applicable: "neutral",
};

export function StepBadge({ status }: { status: StepStatus }) {
  return <Badge tone={statusTone[status]}>{STEP_STATUSES[status]}</Badge>;
}

export function CompleteButton({ caseId }: { caseId: string }) {
  const [state, action, pending] = useActionState(async () => completeRegistrationAction(caseId), {} as FormState);
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <Button type="submit" disabled={pending}>{pending ? "Completing…" : "Complete registration"}</Button>
      {state.error && <p className="max-w-xs text-end text-caption-1-regular text-text-error-primary">{state.error}</p>}
    </form>
  );
}

export function CancelForm({ caseId }: { caseId: string }) {
  const [state, action, pending] = useActionState(cancelRegistrationAction.bind(null, caseId), {} as FormState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Reason for cancelling" htmlFor="reason" error={state.fieldErrors?.reason}>
        <Input id="reason" name="reason" required />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Cancelling…" : "Cancel registration"}</Button>
      {state.error && !state.fieldErrors && <div className="sm:col-span-2"><Notice tone="blocked">{state.error}</Notice></div>}
    </form>
  );
}

function ChecklistPreview({ steps, note }: { steps: PlannedStep[]; note: string }) {
  return (
    <aside className="lg:sticky lg:top-8 lg:self-start">
      <Card title="Checklist">
        <ol className="space-y-2 text-body-regular">
          {steps.map((s) => (
            <li key={s.code} className={s.status === "not_applicable" ? "text-text-tertiary line-through" : "text-text-primary"}>
              <span className="text-caption-1-semibold text-text-tertiary">{AGENCIES[s.agency]}</span>
              <span className="block">{s.label}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-caption-1-regular text-text-tertiary">{note}</p>
      </Card>
    </aside>
  );
}

function Check({ name, checked, onChange, label, hint }: { name: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-3 text-body-regular text-text-primary">
      <input type="checkbox" name={name} checked={checked} onChange={(ev) => onChange(ev.target.checked)} className="mt-1 size-4 shrink-0" />
      <span>{label}<span className="block text-caption-1-regular text-text-tertiary">{hint}</span></span>
    </label>
  );
}

const caseTitle: Record<ClientCaseKind, string> = {
  renewal: "Renewal",
  bir_update: "What changes",
  branch: "The branch",
  sec_filing: "SEC filings",
  certificate: "The certificate",
  employer: "Employer registration",
  closure: "Closing the business",
  ad_hoc: "The job",
};
const caseNote: Record<ClientCaseKind, string> = {
  renewal: "Completing the renewal only closes this case.",
  bir_update: "When tax types change, enter the new tax setup on the client (Edit, with the date of the change) before completing; that starts and ends the filing obligations.",
  branch: "Completing the branch registration only closes this case.",
  sec_filing: "Completing the SEC filings only closes this case.",
  certificate: "Completing the certificate only closes this case.",
  employer: "Completing the employer registration only closes this case. Enter the employer numbers on the client page.",
  closure: "Completing the closure ends the client's filing obligations after the closing date, ends its engagements and makes it inactive.",
  ad_hoc: "Completing the job only closes this case. The fee schedule quotes it per job, so you get a task to price and bill it.",
};
const submitLabel: Record<ClientCaseKind, string> = {
  renewal: "Open renewal",
  bir_update: "Open update",
  branch: "Open branch registration",
  sec_filing: "Open SEC filings",
  certificate: "Open certificate",
  employer: "Open employer registration",
  closure: "Open closure",
  ad_hoc: "Open job",
};

/** Renewal, BIR update or SEC amendment, branch, SEC filings, certificate, employer registration or closure for an existing client. */
export function ClientCaseForm({ clientId, taxpayerType, kind, year, dtiDue, city: knownCity }: { clientId: string; taxpayerType: TaxpayerType; kind: ClientCaseKind; year: number; dtiDue: boolean; city: string | null }) {
  const [state, action, pending] = useActionState(openClientCaseAction.bind(null, clientId, kind), {} as FormState);
  const [city, setCity] = useState(knownCity ?? "");
  // We handle permits only for Iloilo City clients (Owner, 27 Nov 2026).
  const [lguServed, setLguServed] = useState(knownCity === null || isIloiloCity(knownCity));
  const [employer, setEmployer] = useState(false);
  const [dti, setDti] = useState(dtiDue);
  const [changes, setChanges] = useState<UpdateChange[]>([]);
  const [filings, setFilings] = useState({ gis: true, afs: true });
  const [certificate, setCertificate] = useState<Certificate>("tax_clearance");
  const [agencies, setAgencies] = useState({ sss: true, philhealth: true, pagibig: true });
  const [job, setJob] = useState<AdHocJob>("aup");
  const e = state.fieldErrors ?? {};
  const preview =
    kind === "renewal" ? renewalStepsFor(taxpayerType, { lguServed, dtiDue: dti })
    : kind === "bir_update" ? updateStepsFor(taxpayerType, changes, { lguServed, employer })
    : kind === "branch" ? branchStepsFor(taxpayerType, { lguServed })
    : kind === "sec_filing" ? secFilingStepsFor(taxpayerType, filings)
    : kind === "certificate" ? certificateStepsFor(certificate)
    : kind === "employer" ? employerStepsFor(agencies)
    : kind === "ad_hoc" ? adHocStepsFor(job)
    : closureStepsFor(taxpayerType, { lguServed, employer });
  const servesLgu = kind !== "sec_filing" && kind !== "certificate" && kind !== "employer" && kind !== "ad_hoc";
  const toggle = (c: UpdateChange) => setChanges((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        {state.error && !state.fieldErrors && <Notice tone="blocked">{state.error}</Notice>}
        <Card title={caseTitle[kind]}>
          <div className="grid gap-4 sm:grid-cols-2">
            {kind === "renewal" && (
              <>
                <Field label="Permits for the year" htmlFor="period_year" error={e.period_year}>
                  <Input id="period_year" name="period_year" type="number" min={2000} max={2100} required defaultValue={year} className="tabular-nums" />
                </Field>
                <Field label="Renew by" htmlFor="target_date" error={e.target_date} hint="Most LGUs renew the mayor's permit by 20 January.">
                  <Input id="target_date" name="target_date" type="date" defaultValue={`${year}-01-20`} />
                </Field>
                <CityField value={city} error={e.lgu} onChange={(v) => { setCity(v); setLguServed(isIloiloCity(v)); }} />
              </>
            )}
            {kind === "bir_update" && (
              <>
                <fieldset className="grid gap-2 sm:col-span-2">
                  <legend className="mb-1 text-body-medium text-text-primary">Changes filed (Form 1905, DTI or SEC)</legend>
                  {updateChangesFor(taxpayerType).map((c) => (
                    <label key={c} className="flex items-center gap-3 text-body-regular text-text-primary">
                      <input type="checkbox" name="changes" value={c} checked={changes.includes(c)} onChange={() => toggle(c)} className="size-4 shrink-0" />
                      {UPDATE_CHANGES[c]}
                    </label>
                  ))}
                  {e.changes && <p className="text-caption-1-medium text-text-error-primary">{e.changes}</p>}
                </fieldset>
                <Field label="Date of the change" htmlFor="effective_date" error={e.effective_date} hint="For a tax type change, the date it takes effect.">
                  <Input id="effective_date" name="effective_date" type="date" required />
                </Field>
                <Field label="New city / municipality" htmlFor="lgu" error={e.lgu} hint="For an address change or transfer.">
                  <Input id="lgu" name="lgu" />
                </Field>
              </>
            )}
            {kind === "branch" && (
              <>
                <div className="sm:col-span-2">
                  <Field label="Branch name and address" htmlFor="branch_name" error={e.branch_name}>
                    <Input id="branch_name" name="branch_name" required placeholder="Jaro branch, E. Lopez St., Jaro" />
                  </Field>
                </div>
                <Field label="City / municipality" htmlFor="lgu" error={e.lgu}>
                  <Input id="lgu" name="lgu" />
                </Field>
              </>
            )}
            {kind === "sec_filing" && (
              <>
                <Field label="Filed in" htmlFor="period_year" error={e.period_year} hint="The year the GIS and AFS are filed.">
                  <Input id="period_year" name="period_year" type="number" min={2000} max={2100} required defaultValue={year} className="tabular-nums" />
                </Field>
                <div className="grid gap-3 sm:col-span-2">
                  <Check name="gis" checked={filings.gis} onChange={(v) => setFilings((f) => ({ ...f, gis: v }))} label="General Information Sheet" hint="Within 30 days after the annual meeting." />
                  <Check name="afs" checked={filings.afs} onChange={(v) => setFilings((f) => ({ ...f, afs: v }))} label="Annual financial statements" hint="By the SEC filing schedule." />
                  {e.gis && <p className="text-caption-1-medium text-text-error-primary">{e.gis}</p>}
                </div>
              </>
            )}
            {kind === "certificate" && (
              <>
                <Field label="Certificate" htmlFor="certificate" error={e.certificate}>
                  <Select id="certificate" name="certificate" value={certificate} onChange={(ev) => setCertificate(ev.target.value as Certificate)}>
                    {(Object.keys(CERTIFICATES) as Certificate[]).map((c) => <option key={c} value={c}>{CERTIFICATES[c]}</option>)}
                  </Select>
                </Field>
                <Field label="Purpose" htmlFor="purpose" error={e.purpose} hint="What the client needs it for.">
                  <Input id="purpose" name="purpose" placeholder="Bidding with the provincial government" />
                </Field>
              </>
            )}
            {kind === "employer" && (
              <div className="grid gap-3 sm:col-span-2">
                <Check name="sss" checked={agencies.sss} onChange={(v) => setAgencies((a) => ({ ...a, sss: v }))} label="SSS" hint="Untick when the client is already registered." />
                <Check name="philhealth" checked={agencies.philhealth} onChange={(v) => setAgencies((a) => ({ ...a, philhealth: v }))} label="PhilHealth (PHIC)" hint="Untick when the client is already registered." />
                <Check name="pagibig" checked={agencies.pagibig} onChange={(v) => setAgencies((a) => ({ ...a, pagibig: v }))} label="Pag-IBIG (HDMF)" hint="Untick when the client is already registered." />
                {e.sss && <p className="text-caption-1-medium text-text-error-primary">{e.sss}</p>}
              </div>
            )}
            {kind === "ad_hoc" && (
              <>
                <Field label="Job" htmlFor="job" error={e.job} hint="One-time work quoted per job (fee schedule, component K).">
                  <Select id="job" name="job" value={job} onChange={(ev) => setJob(ev.target.value as AdHocJob)}>
                    {(Object.keys(AD_HOC_JOBS) as AdHocJob[]).map((j) => <option key={j} value={j}>{AD_HOC_JOBS[j]}</option>)}
                  </Select>
                </Field>
                <Field label="What it covers" htmlFor="description" error={e.description} hint="Optional: shown with the job in the list.">
                  <Input id="description" name="description" placeholder={job === "aup" ? "Cash receipts, Jan–Jun 2027, for the bank" : undefined} />
                </Field>
                <div className="sm:col-span-2">
                  <LoaNote clientId={clientId} />
                </div>
              </>
            )}
            {kind === "closure" && (
              <>
                <Field label="Stopped operating on" htmlFor="effective_date" error={e.effective_date} hint="Filing obligations end on this day once the closure is completed.">
                  <Input id="effective_date" name="effective_date" type="date" required />
                </Field>
                <CityField value={city} error={e.lgu} onChange={(v) => { setCity(v); setLguServed(isIloiloCity(v)); }} />
              </>
            )}
            {kind !== "renewal" && (
              <Field label="Target date" htmlFor="target_date" error={e.target_date}>
                <Input id="target_date" name="target_date" type="date" />
              </Field>
            )}
            {servesLgu && (
              <div className="grid gap-3 sm:col-span-2">
                <Check
                  name="lgu_served"
                  checked={lguServed}
                  onChange={setLguServed}
                  label={kind === "renewal" ? "Barangay, fire, sanitary and mayor's permits" : kind === "closure" ? "Barangay and City Hall closure" : "Barangay and City Hall"}
                  hint="Iloilo City clients only. Leave unticked when the client handles these themselves."
                />
                {kind === "renewal" && taxpayerType === "individual" && (
                  <Check name="dti_due" checked={dti} onChange={setDti} label="DTI business name is due for renewal" hint="Every 5 years from registration." />
                )}
                {kind === "closure" && (
                  <Check name="employer" checked={employer} onChange={setEmployer} label="Close the SSS, PhilHealth and Pag-IBIG employer numbers" hint="Tick when the business had employees." />
                )}
                {kind === "bir_update" && (
                  <Check name="employer" checked={employer} onChange={setEmployer} label="Update the SSS, PhilHealth and Pag-IBIG employer records" hint="For a new name or address, when the business has employees." />
                )}
              </div>
            )}
            <div className="sm:col-span-2">
              <Field label="Notes" htmlFor="notes" error={e.notes}>
                <Textarea id="notes" name="notes" rows={3} />
              </Field>
            </div>
          </div>
        </Card>
        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>{pending ? "Opening…" : submitLabel[kind]}</Button>
        </div>
      </div>
      <ChecklistPreview steps={preview} note={caseNote[kind]} />
    </form>
  );
}

/** The Owner opens the year's renewals for every active client at once. */
export function YearRenewalsForm({ year }: { year: number }) {
  const [state, action, pending] = useActionState(openYearRenewalsAction, {} as FormState);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="year" value={year} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Opening…" : `Open ${year} renewals`}</Button>
      {state.message && <span className="text-caption-1-regular text-text-secondary">{state.message}</span>}
      {state.error && <span className="text-caption-1-regular text-text-error-primary">{state.error}</span>}
    </form>
  );
}

/** The city or municipality of the permits: we handle them only in Iloilo City. */
function CityField({ value, error, onChange }: { value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <Field label="City / municipality" htmlFor="lgu" error={error} hint="We handle permits only for Iloilo City clients.">
      <Input id="lgu" name="lgu" value={value} onChange={(ev) => onChange(ev.target.value)} placeholder="Iloilo City" />
    </Field>
  );
}

/** BIR audit / LOA support is not an ad hoc job here: it needs analysis and research, kept in the client's Audit tab (Owner). */
export function LoaNote({ clientId }: { clientId?: string }) {
  return (
    <p className="text-caption-1-regular text-text-tertiary">
      BIR audit or LOA support is not opened here: work it in{" "}
      {clientId ? <Link href={`/app/clients/${clientId}/audit`} className="font-medium text-text-secondary underline">the client&rsquo;s Audit tab</Link> : <>the client&rsquo;s Audit tab</>}, where the BIR audit cases, letters and research are kept.
    </p>
  );
}
