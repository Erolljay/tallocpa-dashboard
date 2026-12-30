"use client";

import { useState } from "react";
import { RiArrowLeftLine, RiArrowRightSLine } from "@remixicon/react";
import { Button } from "@/components/ui";
import type { StartPrefill } from "@/lib/site/intake";
import { StartForm } from "./form";
import { RequestForm } from "./request-form";

const KINDS = [
  { value: "package", label: "Tax compliance or bookkeeping", hint: "See your monthly fee right away" },
  { value: "request", label: "Another service", hint: "Cloud accounting, business process automation, outsourcing, audit, agreed-upon procedures and others" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/**
 * Get a quote opened from the menu: first, what the quote is for. Tax compliance and
 * bookkeeping go to the package questions (StartForm); any other service goes to the
 * short request (pick the service, then contact details and a message).
 */
export function QuoteChooser({ prefill }: { prefill?: StartPrefill }) {
  const [kind, setKind] = useState<Kind | null>(null);

  if (kind) {
    return (
      <div className="space-y-5">
        <Button variant="ghost" size="sm" onClick={() => setKind(null)}>
          <RiArrowLeftLine aria-hidden className="size-4" /> Back
        </Button>
        {kind === "package" ? <StartForm prefill={prefill} /> : <RequestForm />}
      </div>
    );
  }
  return (
    <fieldset className="space-y-4">
      <legend className="contents">
        <h2 className="text-title-2-medium text-text-primary">What do you need a quote for?</h2>
      </legend>
      <div role="radiogroup" aria-label="What do you need a quote for?" className="grid gap-2">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={false}
            onClick={() => setKind(k.value)}
            className="pressable flex min-h-14 w-full items-center gap-3 rounded-2xl border border-separator-border bg-background-primary-default px-4 py-3 text-start outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-headline-medium text-text-primary">{k.label}</span>
              <span className="block text-caption-1-regular text-text-tertiary">{k.hint}</span>
            </span>
            <RiArrowRightSLine aria-hidden className="size-5 shrink-0 text-foreground-icon-tertiary" />
          </button>
        ))}
      </div>
    </fieldset>
  );
}
