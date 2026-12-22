import { QUOTE_LABEL } from "@/lib/site/config";
import { requestHref } from "@/lib/site/intake";
import { CtaLink } from "./cta-link";

/**
 * The quote button on service pages without a package price (audit, AUP, outsourcing,
 * automation). The service is known from the page, so /start goes straight to the
 * contact details and a message. While the funnel is closed it goes to the contact page.
 * CtaLink adds the visitor's utm/ref.
 */
export function RequestPicker({ service, toFunnel, fallbackHref }: { service: string; toFunnel: boolean; fallbackHref: string }) {
  return (
    <div>
      <CtaLink href={toFunnel ? requestHref(service) : fallbackHref} className="h-12 px-5">
        {QUOTE_LABEL}
      </CtaLink>
    </div>
  );
}
