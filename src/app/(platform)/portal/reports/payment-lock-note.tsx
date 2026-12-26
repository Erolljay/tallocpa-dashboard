import Link from "next/link";
import { Notice, peso } from "@/components/ui";
import { showDate } from "@/lib/filings/labels";
import { heldWhat, type PaymentLock } from "@/lib/portal/payment-lock";
import { cx } from "@/utils/cx";
import { linkClass } from "./shared";

/**
 * What the client reads while a bill is past due (migration 20270210000001): what is held,
 * the bill behind it, how it opens, and how to ask for a copy they need at once (the filed
 * returns are records a taxpayer must keep and show the BIR). Nothing when nothing is held.
 */
export function PaymentLockNote({ lock, business }: { lock: PaymentLock; business?: string }) {
  const what = heldWhat(lock);
  if (!what) return null;
  return (
    <Notice tone="blocked">
      <p className="text-body-medium">{business ? `${business}: ` : ""}{what} open once your past due bill is paid.</p>
      <p className="mt-1 text-text-secondary">
        {peso.format(lock.pastDue)} is past due{lock.reference ? ` on statement ${lock.reference}` : ""}{lock.dueOn ? `, due ${showDate(lock.dueOn)}` : ""}.{" "}
        {lock.checking ? "We received your proof of payment and are checking it. They open as soon as we verify it." : "They open as soon as we verify your payment."}
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {lock.statementId && <Link href={`/portal/billing/${lock.statementId}`} className={cx(linkClass, "pointer-coarse:py-2")}>{lock.checking ? "See the bill" : "See the bill and pay"}</Link>}
        <Link href="/portal/requests" className={cx(linkClass, "pointer-coarse:py-2")}>Need a copy now? Message us</Link>
      </p>
    </Notice>
  );
}
