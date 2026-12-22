"use client";

import { useState } from "react";
import { Select, SelectItem } from "@/components/base/select/select";
import { withAttribution } from "@/lib/site/attribution";
import { QUOTE_LABEL } from "@/lib/site/config";
import {
  INDUSTRIES,
  STATUS_CHOICES,
  TAX_CHOICES,
  WHO_CHOICES,
  startHref,
  type IndustryId,
  type PickerService,
  type StatusChoice,
  type TaxChoice,
  type WhoChoice,
} from "@/lib/site/intake";
import { useAttribution } from "./attribution-keeper";
import { CtaLink } from "./cta-link";

/**
 * "Tell us about your business": the quote form's first questions, in its own words
 * (who the business is registered to, whether it is registered with the BIR, its
 * business tax), plus its industry. "Get a quote" opens /start with these as query
 * parameters (plus utm/ref, by CtaLink), where they preselect the form's cards and the
 * form opens on the first card still to answer. While the funnel is closed the button
 * goes to the contact page instead.
 */
export function IntakePicker({ service, toFunnel, fallbackHref }: { service: PickerService | null; toFunnel: boolean; fallbackHref: string }) {
  const [industry, setIndustry] = useState<IndustryId | null>(null);
  const [who, setWho] = useState<WhoChoice | null>(null);
  const [status, setStatus] = useState<StatusChoice | null>(null);
  const [tax, setTax] = useState<TaxChoice | null>(null);
  const attribution = useAttribution();
  const unregistered = status === "new";

  /* The href follows the choices, so the attribution is added here rather than by AttributionKeeper. */
  const href = withAttribution(toFunnel ? startHref({ industry, who, status, tax, service }) : fallbackHref, attribution);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select label="Registered to" placeholder="Choose one" selectedKey={who} onSelectionChange={(k) => setWho((k as WhoChoice) ?? null)} triggerClassName="h-11">
          {WHO_CHOICES.map((c) => (
            <SelectItem key={c.id} id={c.id}>
              {c.label}
            </SelectItem>
          ))}
        </Select>
        <Select label="Registered with the BIR?" placeholder="Choose one" selectedKey={status} onSelectionChange={(k) => setStatus((k as StatusChoice) ?? null)} triggerClassName="h-11">
          {STATUS_CHOICES.map((c) => (
            <SelectItem key={c.id} id={c.id}>
              {c.label}
            </SelectItem>
          ))}
        </Select>
        {!unregistered && (
          <Select label="Business tax" placeholder="Choose one" selectedKey={tax} onSelectionChange={(k) => setTax((k as TaxChoice) ?? null)} triggerClassName="h-11">
            {TAX_CHOICES.map((c) => (
              <SelectItem key={c.id} id={c.id}>
                {c.label}
              </SelectItem>
            ))}
          </Select>
        )}
        <Select label="Industry" placeholder="Choose one" selectedKey={industry} onSelectionChange={(k) => setIndustry((k as IndustryId) ?? null)} triggerClassName="h-11">
          {INDUSTRIES.map((i) => (
            <SelectItem key={i.id} id={i.id}>
              {i.label}
            </SelectItem>
          ))}
        </Select>
      </div>
      {unregistered && (
        <p className="max-w-[60ch] text-body-regular text-text-secondary">
          Business registration is a separate service. Leave your details on the next page and we will send you the steps and our fee.
        </p>
      )}
      <div>
        <CtaLink href={href} className="h-12 px-5">
          {QUOTE_LABEL}
        </CtaLink>
      </div>
    </div>
  );
}
