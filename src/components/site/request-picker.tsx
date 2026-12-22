"use client";

import { useState } from "react";
import { Select, SelectItem } from "@/components/base/select/select";
import { Textarea } from "@/components/base/textarea/textarea";
import { withAttribution } from "@/lib/site/attribution";
import { QUOTE_LABEL } from "@/lib/site/config";
import { NOTE_MAX, REQUEST_SERVICES, requestHref } from "@/lib/site/intake";
import { useAttribution } from "./attribution-keeper";
import { CtaLink } from "./cta-link";

/**
 * The simple request on service pages without a package price (audit, AUP, outsourcing,
 * automation): the service, preselected from the page, and a message. "Get a quote"
 * opens /start with both, where the visitor adds their contact details and sends it.
 * While the funnel is closed the button goes to the contact page instead.
 */
export function RequestPicker({ defaultService, toFunnel, fallbackHref }: { defaultService: string; toFunnel: boolean; fallbackHref: string }) {
  const [service, setService] = useState<string>(defaultService);
  const [note, setNote] = useState("");
  const attribution = useAttribution();
  const href = withAttribution(toFunnel ? requestHref(service, note) : fallbackHref, attribution);

  return (
    <div className="flex flex-col gap-5">
      <Select label="Service" selectedKey={service} onSelectionChange={(k) => k && setService(String(k))} triggerClassName="h-11">
        {REQUEST_SERVICES.map((s) => (
          <SelectItem key={s.id} id={s.id}>
            {s.label}
          </SelectItem>
        ))}
      </Select>
      <Textarea
        label="What do you need?"
        placeholder="For example: an audit of our 2026 financial statements for the BIR and SEC."
        rows={4}
        maxLength={NOTE_MAX}
        value={note}
        onChange={setNote}
      />
      <div>
        <CtaLink href={href} className="h-12 px-5">
          {QUOTE_LABEL}
        </CtaLink>
      </div>
    </div>
  );
}
