"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { RiArrowLeftLine, RiArrowRightSLine, RiCheckLine } from "@remixicon/react";
import { Button, Field, Input, LinkButton, Notice } from "@/components/ui";
import { fromPage } from "@/lib/marketing/attribution";
import type { InstantQuote } from "@/lib/fees/quote";
import { QUESTIONS, answered, answersFromPrefill, fieldsFrom, firstOpenStep, registrationOnly, validMobile, type Answers, type QuestionId } from "@/lib/funnel/quote-steps";
import type { StartPrefill } from "@/lib/site/intake";
import { cx } from "@/utils/cx";
import { requestQuoteAction, type StartState } from "./actions";

const php = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const checkbox = "mt-0.5 size-5 shrink-0 rounded border-border-button-default accent-accent-600";

/**
 * One question card at a time (src/lib/funnel/quote-steps.ts): tapping an answer
 * slides in the next card, and Back returns to the one before with the answer kept.
 * The last card takes the contact details and the Data Privacy Act consent, and
 * "See my quote" sends everything to requestQuoteAction, which prices it with the
 * active fee schedule and records the lead, exactly as before. Nothing is recorded
 * until then.
 *
 * `prefill` comes from the website's "Tell us about your business" picker (src/lib/site/intake.ts): preselected cards only.
 */
export function StartForm({ prefill }: { prefill?: StartPrefill } = {}) {
  const [answers, setAnswers] = useState<Answers>(() => answersFromPrefill(prefill));
  const [step, setStep] = useState(() => firstOpenStep(answersFromPrefill(prefill)));
  const [dir, setDir] = useState<"forward" | "back">("forward");
  const [mobileError, setMobileError] = useState<string | null>(null);
  const [state, dispatch, pending] = useActionState(requestQuoteAction, {} as StartState);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const question = QUESTIONS[step];

  // After a move, the new card's heading takes focus so screen readers announce it.
  useEffect(() => {
    if (moved.current) heading.current?.focus({ preventScroll: true });
  }, [step]);

  const go = (to: number) => {
    moved.current = true;
    setDir(to > step ? "forward" : "back");
    setStep(to);
    heading.current?.closest("form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const pick = (id: QuestionId, value: string) => {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    // Not registered yet: Business Registration is a separate service, so the questions stop here.
    if (registrationOnly(next)) go(QUESTIONS.length);
    else if (answered(id, next)) go(step + 1);
  };
  const statusStep = QUESTIONS.findIndex((q) => q.id === "status");
  const back = () => go(step === QUESTIONS.length && registrationOnly(answers) ? statusStep : step - 1);
  const registration = registrationOnly(answers);
  const action = (form: FormData) => {
    const mobile = String(form.get("mobile") ?? "");
    if (!validMobile(mobile)) {
      setMobileError("Enter an 11-digit number starting with 09, or +63.");
      return;
    }
    setMobileError(null);
    for (const [k, v] of fieldsFrom(answers)) form.append(k, v);
    // Where the visitor came from (the page's utm_* and ref, and the referrer), sent with the request.
    const { search, pathname, hostname } = window.location;
    form.set("attribution", JSON.stringify(fromPage({ search, pathname, hostname, referrer: document.referrer })));
    dispatch(form);
  };

  const total = registration ? statusStep + 2 : QUESTIONS.length + 1;
  const shown = registration && step === QUESTIONS.length ? total - 1 : step;

  if (state.name) return <Thanks name={state.name} quote={state.quote ?? null} proposalSent={state.proposalSent} bookingUrl={state.bookingUrl} registration={registration} />;
  return (
    <form action={action} className="scroll-mt-6 space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption-1-medium text-text-secondary tabular-nums" aria-live="polite">Step {shown + 1} of {total}</p>
          {step > 0 && (
            <Button variant="ghost" size="sm" onClick={back}>
              <RiArrowLeftLine aria-hidden className="size-4" /> Back
            </Button>
          )}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-background-tertiary-default" aria-hidden>
          <div className="h-full rounded-full bg-accent-600 transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${((shown + 1) / total) * 100}%` }} />
        </div>
      </div>

      <div key={step} className={dir === "forward" ? "animate-card-in" : "animate-card-back"}>
        {question ? (
          <fieldset className="space-y-4">
            <legend className="contents">
              <h2 ref={heading} tabIndex={-1} className="text-title-2-medium text-text-primary outline-none">{question.title}</h2>
            </legend>
            {question.hint && <p className="-mt-2 text-body-regular text-text-secondary">{question.hint}</p>}
            <div role="radiogroup" aria-label={question.title} className="grid gap-2">
              {question.choices.map((c) => {
                const on = answers[question.id] === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => pick(question.id, c.value)}
                    className={cx(
                      "pressable flex min-h-14 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                      on ? "border-accent-500 bg-button-ghost-background shadow-xs" : "border-separator-border bg-background-primary-default hover:bg-background-secondary-hover",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-headline-medium text-text-primary">{c.label}</span>
                      {c.hint && <span className="block text-caption-1-regular text-text-tertiary">{c.hint}</span>}
                    </span>
                    {on ? <RiCheckLine aria-hidden className="size-5 shrink-0 text-button-ghost-foreground" /> : <RiArrowRightSLine aria-hidden className="size-5 shrink-0 text-foreground-icon-tertiary" />}
                  </button>
                );
              })}
            </div>
            {question.id === "staff" && answers.staff === "more" && (
              <NumberStep id="s-emp" label="How many employees?" min={51} max={100000} value={answers.employees} onChange={(n) => setAnswers({ ...answers, employees: n })} onNext={() => answered("staff", answers) && go(step + 1)} />
            )}
            {question.id === "status" && answers.status === "behind" && (
              <NumberStep id="s-behind" label="About how many months behind?" min={1} max={120} value={answers.behind} onChange={(n) => setAnswers({ ...answers, behind: n })} onNext={() => answered("status", answers) && go(step + 1)} />
            )}
          </fieldset>
        ) : (
          <div className="space-y-4">
            <h2 ref={heading} tabIndex={-1} className="text-title-2-medium text-text-primary outline-none">{registration ? "Let's register your business first" : "Where should we send your quote?"}</h2>
            <p className="-mt-2 text-body-regular text-text-secondary">
              {registration
                ? "Business registration (DTI or SEC, City Hall and BIR) is a separate service. Leave your details and we will send you the steps and our fee. Once you are registered, we can quote your monthly package."
                : "You see your monthly fee on the next screen, and we email you the formal proposal."}
            </p>
            <Field label={registration ? "Business name (or the name you plan to register)" : "Business name"} htmlFor="s-biz">
              <Input id="s-biz" name="business_name" required autoComplete="organization" />
            </Field>
            <Field label="Your name" htmlFor="s-name"><Input id="s-name" name="contact_name" required autoComplete="name" /></Field>
            <Field label="Email" htmlFor="s-email"><Input id="s-email" name="email" type="email" required autoComplete="email" /></Field>
            <Field label="Cellphone number" htmlFor="s-mobile" hint="11 digits starting with 09, or +63." error={mobileError ?? undefined}>
              <Input id="s-mobile" name="mobile" type="tel" inputMode="tel" required autoComplete="tel" placeholder="09XX XXX XXXX" aria-invalid={mobileError ? true : undefined} onInput={() => mobileError && setMobileError(null)} />
            </Field>
            {prefill?.message && <input type="hidden" name="message" value={prefill.message} />}
            <label className="flex items-start gap-3 text-body-regular text-text-secondary">
              <input type="checkbox" name="consent" value="1" required className={checkbox} />
              <span>I agree that Tallo CPA may use my name, email and cellphone number to prepare this quote and contact me about it, under the Data Privacy Act of 2012 (Republic Act No. 10173).</span>
            </label>
            <Button type="submit" disabled={pending} className="w-full sm:w-auto">{pending ? "Sending…" : registration ? "Send my details" : "See my quote"}</Button>
            {state.error && <Notice tone="blocked">{state.error}</Notice>}
          </div>
        )}
      </div>
    </form>
  );
}

/** The number a card needs beside its answer ("More than 50" employees, months behind), then Continue. */
function NumberStep({ id, label, min, max, value, onChange, onNext }: { id: string; label: string; min: number; max: number; value?: number; onChange: (n?: number) => void; onNext: () => void }) {
  const ok = value !== undefined && Number.isInteger(value) && value >= min && value <= max;
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-background-secondary-default p-4 sm:flex-row sm:items-end">
      <div className="flex-1">
        <Field label={label} htmlFor={id}>
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            autoFocus
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (ok) onNext();
              }
            }}
            className="tabular-nums"
          />
        </Field>
      </div>
      <Button onClick={onNext} disabled={!ok}>Continue</Button>
    </div>
  );
}

/** After the request: the quote again, and what happens next. */
function Thanks({ name, quote: q, proposalSent, bookingUrl, registration }: { name: string; quote: InstantQuote | null; proposalSent?: boolean; bookingUrl?: string | null; registration?: boolean }) {
  if (registration) {
    return (
      <div className="space-y-4">
        <h2 className="text-title-2-medium text-text-primary">Thank you, {name}.</h2>
        <p className="text-body-regular text-text-primary">We will email you within one working day about registering your business: what we need from you, the steps and our fee.</p>
      </div>
    );
  }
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
