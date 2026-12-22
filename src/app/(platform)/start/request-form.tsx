"use client";

import { useActionState, useState } from "react";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { fromPage } from "@/lib/marketing/attribution";
import { validMobile } from "@/lib/funnel/quote-steps";
import { NOTE_MAX, REQUEST_SERVICES, WHO_CHOICES, requestServiceLabel } from "@/lib/site/intake";
import { requestServiceAction, type StartState } from "./actions";

const checkbox = "mt-0.5 size-5 shrink-0 rounded border-border-button-default accent-accent-600";

/**
 * The simple request for a service without a package price. From that service's page
 * the service is already known, so the form asks only for the contact details and a
 * message; from Get a quote it asks for the service first. Staff reply with a quote;
 * nothing is priced here.
 */
export function RequestForm({ service, note }: { service?: string; note?: string } = {}) {
  const fixed = service ? requestServiceLabel(service) : null;
  const [state, dispatch, pending] = useActionState(requestServiceAction, {} as StartState);
  const [mobileError, setMobileError] = useState<string | null>(null);

  const action = (form: FormData) => {
    if (!validMobile(String(form.get("mobile") ?? ""))) {
      setMobileError("Enter an 11-digit number starting with 09, or +63.");
      return;
    }
    setMobileError(null);
    const { search, pathname, hostname } = window.location;
    form.set("attribution", JSON.stringify(fromPage({ search, pathname, hostname, referrer: document.referrer })));
    dispatch(form);
  };

  if (state.name) {
    return (
      <div className="space-y-4">
        <h2 className="text-title-2-medium text-text-primary">Thank you, {state.name}.</h2>
        <p className="text-body-regular text-text-primary">We will read your request and email you a quote within one working day.</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5">
      {fixed && service ? (
        <>
          <input type="hidden" name="request" value={service} />
          <p className="text-body-regular text-text-secondary">
            Service: <span className="text-body-medium text-text-primary">{fixed}</span>
          </p>
        </>
      ) : (
        <Field label="Which service?" htmlFor="r-service">
          <Select id="r-service" name="request" defaultValue="" required>
            <option value="" disabled>
              Choose one
            </option>
            {REQUEST_SERVICES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Who is the business registered to?" htmlFor="r-who">
        <Select id="r-who" name="who" defaultValue="" required>
          <option value="" disabled>
            Choose one
          </option>
          {WHO_CHOICES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Business name" htmlFor="r-biz">
        <Input id="r-biz" name="business_name" required autoComplete="organization" />
      </Field>
      <Field label="Your name" htmlFor="r-name">
        <Input id="r-name" name="contact_name" required autoComplete="name" />
      </Field>
      <Field label="Email" htmlFor="r-email">
        <Input id="r-email" name="email" type="email" required autoComplete="email" />
      </Field>
      <Field label="Cellphone number" htmlFor="r-mobile" hint="11 digits starting with 09, or +63." error={mobileError ?? undefined}>
        <Input id="r-mobile" name="mobile" type="tel" inputMode="tel" required autoComplete="tel" placeholder="09XX XXX XXXX" aria-invalid={mobileError ? true : undefined} onInput={() => mobileError && setMobileError(null)} />
      </Field>
      <Field label="What do you need?" htmlFor="r-note">
        <Textarea id="r-note" name="note" rows={4} required maxLength={NOTE_MAX} defaultValue={note ?? ""} />
      </Field>
      <label className="flex items-start gap-3 text-body-regular text-text-secondary">
        <input type="checkbox" name="consent" value="1" required className={checkbox} />
        <span>I agree that Tallo CPA may use my name, email and cellphone number to prepare this quote and contact me about it, under the Data Privacy Act of 2012 (Republic Act No. 10173).</span>
      </label>
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending ? "Sending…" : "Send my request"}
      </Button>
      {state.error && <Notice tone="blocked">{state.error}</Notice>}
    </form>
  );
}
