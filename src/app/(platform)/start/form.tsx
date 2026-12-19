"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { Button, Field, Input, LinkButton, Notice, Select, Textarea } from "@/components/ui";
import { fromPage } from "@/lib/marketing/attribution";
import { BUSINESS_TAX_CHOICES, EWT_CHOICES } from "@/lib/fees/params";
import type { InstantQuote } from "@/lib/fees/quote";
import type { StartPrefill } from "@/lib/site/intake";
import { cx } from "@/utils/cx";
import { previewQuoteAction, requestQuoteAction, type PreviewState, type StartState } from "./actions";

const php = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const checkbox = "size-4 rounded border-border-button-default accent-accent-600";

/**
 * Two steps. "details": the business and services, then "See my fee" prices them
 * without recording anything (previewQuoteAction). "review": the fee, a way back to
 * change the answers and price them again, and the contact details that send the
 * request (requestQuoteAction records the lead). The step 1 fields stay mounted,
 * only hidden, so the answers survive going back and are sent with the request.
 *
 * `prefill` comes from the website's "Tell us about your business" picker (src/lib/site/intake.ts): default values only.
 */
export function StartForm({ prefill }: { prefill?: StartPrefill } = {}) {
  const services = prefill?.services.length ? prefill.services : ["tax_compliance"];
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<"details" | "review">("details");
  const [preview, setPreview] = useState<PreviewState>({});
  const [previewing, startPreview] = useTransition();
  const [state, dispatch, pending] = useActionState(requestQuoteAction, {} as StartState);
  // Where the visitor came from (the page's utm_* and ref, and the referrer), sent with the request.
  const action = (form: FormData) => {
    const { search, pathname, hostname } = window.location;
    form.set("attribution", JSON.stringify(fromPage({ search, pathname, hostname, referrer: document.referrer })));
    dispatch(form);
  };
  const top = () => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  const seeFee = () => {
    const form = formRef.current;
    if (!form || !form.reportValidity()) return;
    startPreview(async () => {
      const r = await previewQuoteAction(new FormData(form));
      setPreview(r);
      if (!r.error) {
        setStep("review");
        top();
      }
    });
  };
  const back = () => {
    setStep("details");
    top();
  };

  if (state.name) return <Thanks name={state.name} quote={state.quote ?? null} proposalSent={state.proposalSent} bookingUrl={state.bookingUrl} />;
  return (
    <form
      ref={formRef}
      action={action}
      // Enter in a step 1 field prices the answers instead of sending an incomplete request.
      onSubmit={(e) => {
        if (step === "details") {
          e.preventDefault();
          seeFee();
        }
      }}
      className="scroll-mt-6 space-y-5"
    >
      <div className={cx("space-y-5", step === "review" && "hidden")}>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-headline-medium text-text-primary">Your business</legend>
          <Field label="Type" htmlFor="s-type">
            <Select id="s-type" name="taxpayer_type" defaultValue={prefill?.taxpayerType ?? "individual"}>
              <option value="individual">Sole proprietor or professional</option>
              <option value="opc">One Person Corporation</option>
              <option value="partnership">Partnership</option>
              <option value="corporation">Corporation</option>
              <option value="non_stock">Non-stock, non-profit</option>
            </Select>
          </Field>
          <Field label="Documents a month" htmlFor="s-docs" hint="Sales invoices, receipts, purchases and 2307s, about how many a month.">
            <Input id="s-docs" name="documents" type="number" min={0} defaultValue={30} className="tabular-nums" />
          </Field>
          <Field label="Business tax" htmlFor="s-tax" hint="Your Certificate of Registration (BIR Form 2303) lists your tax types.">
            <Select id="s-tax" name="business_tax" defaultValue={prefill?.vat === true ? "vat" : "percentage_tax"}>
              {BUSINESS_TAX_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
          </Field>
          <Field label="Do you withhold tax on payments to others?" htmlFor="s-ewt" hint="Expanded withholding: 0619-E, 1601-EQ and the 2307s you issue.">
            <Select id="s-ewt" name="ewt" defaultValue={prefill?.ewt ?? "none"}>
              {EWT_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
          </Field>
          <Field label="Employees" htmlFor="s-emp"><Input id="s-emp" name="employees" type="number" min={0} defaultValue={0} className="tabular-nums" /></Field>
          <Field label="Branches besides the main office" htmlFor="s-br"><Input id="s-br" name="branches" type="number" min={0} defaultValue={0} className="tabular-nums" /></Field>
          <Field label="Months behind" htmlFor="s-behind" hint="Months of books and returns not done yet. 0 if you are up to date.">
            <Input id="s-behind" name="behind" type="number" min={0} max={120} defaultValue={0} className="tabular-nums" />
          </Field>
          <div className="flex flex-col justify-end gap-2 text-body-regular sm:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" name="new_business" value="1" className={checkbox} /> Not registered yet: we need the business registered (DTI or SEC, City Hall, BIR)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="contributions" value="1" className={checkbox} /> We remit SSS, PhilHealth, Pag-IBIG</label>
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-headline-medium text-text-primary">Services</legend>
          <label className="flex items-center gap-2 text-body-regular"><input type="checkbox" name="services" value="tax_compliance" defaultChecked={services.includes("tax_compliance")} className={checkbox} /> Tax compliance (BIR returns)</label>
          <label className="flex items-center gap-2 text-body-regular"><input type="checkbox" name="services" value="bookkeeping" defaultChecked={services.includes("bookkeeping")} className={checkbox} /> Bookkeeping</label>
          <label className="flex items-center gap-2 text-body-regular"><input type="checkbox" name="services" value="business_registration" className={checkbox} /> Business registration</label>
          <div className="flex flex-wrap gap-4 text-body-regular">
            <label className="flex items-center gap-2"><input type="checkbox" name="complexity" value="inventory" defaultChecked={prefill?.complexity.includes("inventory")} className={checkbox} /> Inventory</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="complexity" value="manufacturing" defaultChecked={prefill?.complexity.includes("manufacturing")} className={checkbox} /> Manufacturing</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="complexity" value="construction" defaultChecked={prefill?.complexity.includes("construction")} className={checkbox} /> Construction</label>
          </div>
        </fieldset>

        <p className="text-caption-1-regular text-text-secondary">You see your fee before you give us any contact details. Nothing is sent yet.</p>
        <Button type="button" onClick={seeFee} disabled={previewing}>{previewing ? "Working it out…" : "See my fee"}</Button>
        {preview.error && step === "details" && <Notice tone="blocked">{preview.error}</Notice>}
      </div>

      {step === "review" && (
        <>
          <section className="space-y-4">
            <h2 className="text-headline-medium text-text-primary">Your fee</h2>
            {preview.quote ? <QuoteDetails quote={preview.quote} /> : <p className="text-body-regular text-text-secondary">We will work out your fee and send it with the proposal.</p>}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-background-secondary-default p-4">
              <p className="flex-1 text-body-regular text-text-secondary">Over your budget? Change your answers, such as the services or documents a month, and see the fee again.</p>
              <Button type="button" variant="secondary" onClick={back}>Change my answers</Button>
            </div>
          </section>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-2 text-headline-medium text-text-primary">Send this quote to us</legend>
            <Field label="Business name" htmlFor="s-biz"><Input id="s-biz" name="business_name" required autoComplete="organization" /></Field>
            <Field label="Your name" htmlFor="s-name"><Input id="s-name" name="contact_name" required autoComplete="name" /></Field>
            <Field label="Email" htmlFor="s-email"><Input id="s-email" name="email" type="email" required autoComplete="email" /></Field>
            <Field label="Mobile (optional)" htmlFor="s-mobile"><Input id="s-mobile" name="mobile" type="tel" autoComplete="tel" /></Field>
            <div className="sm:col-span-2">
              <Field label="Anything we should know (optional)" htmlFor="s-msg"><Textarea id="s-msg" name="message" rows={3} defaultValue={prefill?.message} /></Field>
            </div>
          </fieldset>

          <p className="text-caption-1-regular text-text-secondary">We use these details only to prepare your quote and proposal (Data Privacy Act of 2012).</p>
          <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send my request"}</Button>
          {state.error && <Notice tone="blocked">{state.error}</Notice>}
        </>
      )}
    </form>
  );
}

/** After the request: the quote again, and what happens next. */
function Thanks({ name, quote: q, proposalSent, bookingUrl }: { name: string; quote: InstantQuote | null; proposalSent?: boolean; bookingUrl?: string | null }) {
  return (
    <div className="space-y-4">
      <h2 className="text-title-2-medium text-text-primary">Thank you, {name}.</h2>
      {q ? <QuoteDetails quote={q} /> : <p className="text-body-regular text-text-secondary">We will work out your fee and send it with the proposal.</p>}
      {proposalSent ? (
        <p className="text-body-regular text-text-primary">Your formal proposal is on its way to your email. You can read it and accept it online.</p>
      ) : (
        <p className="text-body-regular text-text-primary">We will email your proposal within one working day. You can accept it online.</p>
      )}
      {bookingUrl && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-background-secondary-default p-4">
          <p className="flex-1 text-body-regular text-text-secondary">Want to talk it through first? Book a 45-minute discovery call on Google Meet.</p>
          <LinkButton href={bookingUrl}>Book a discovery call</LinkButton>
        </div>
      )}
    </div>
  );
}

/** The monthly fee and catch-up, or the components when the fee is quoted in the proposal. */
function QuoteDetails({ quote: q }: { quote: InstantQuote }) {
  const notIncluded = [...q.notIncluded.annual, ...q.notIncluded.adHoc, ...q.notIncluded.audit.map((a) => `${a} (separate engagement)`)];
  return (
    <div className="space-y-4">
      {q.priced ? (
        <>
          <p className="text-body-regular text-text-secondary">Your monthly fee, from our current fee schedule:</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-background-secondary-default p-4">
              <p className="text-caption-1-regular text-text-tertiary">Monthly retainer</p>
              <p className="text-title-2-medium tabular-nums text-text-primary">{php.format(q.monthlyRetainer ?? 0)}</p>
            </div>
            {q.catchUp && q.catchUp.amount !== null && (
              <div className="rounded-2xl bg-background-secondary-default p-4">
                <p className="text-caption-1-regular text-text-tertiary">Catch-up, one time ({q.catchUp.months} month{q.catchUp.months === 1 ? "" : "s"} behind)</p>
                <p className="text-title-2-medium tabular-nums text-text-primary">{php.format(q.catchUp.amount)}</p>
              </div>
            )}
          </div>
        </>
      ) : (
        <p className="text-body-regular text-text-secondary">
          {q.reason === "over_cap"
            ? "Your business needs more than our standard monthly packages, so we will quote your fee in the proposal."
            : "Part of your fee is quoted for your business, so we will confirm it in the proposal."}
        </p>
      )}
      <ul className="divide-y divide-separator-border text-body-regular">
        {q.lines.map((l, n) => (
          <li key={n} className="flex items-start justify-between gap-4 py-2">
            <span className="text-text-primary">{l.label}{l.band ? <span className="text-text-tertiary"> · {l.band}</span> : null}</span>
            {l.amount !== null && <span className="shrink-0 tabular-nums text-text-primary">{php.format(l.amount)}</span>}
          </li>
        ))}
      </ul>
      {notIncluded.length > 0 && (
        <div className="space-y-1">
          <p className="text-body-medium text-text-primary">Not included in this quote</p>
          <p className="text-body-regular text-text-secondary">Annual returns and one-off jobs are priced in your proposal when you need them: {notIncluded.join("; ")}.</p>
        </div>
      )}
      <div className="space-y-1 text-caption-1-regular text-text-secondary">
        <p>{q.taxNote}</p>
        <p>{q.ewtNote}</p>
      </div>
    </div>
  );
}
