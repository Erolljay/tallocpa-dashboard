import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { canAct } from "@/lib/contacts/access";
import { monthChoices, nextCutoff, quarterChoices } from "@/lib/documents/cutoff";
import { emailFinderFor } from "@/lib/email-finder/enabled";
import { manilaToday } from "@/lib/filings/run";
import { loadOpenQuarter } from "@/lib/portal/quarter";
import { portalContext } from "../../client-context";
import { EmailFinder, type FinderClient } from "./finder";

/**
 * Expense finder (docs/EXPENSE-FINDER.md): the client connects their own email and picks the
 * invoices to send. The search runs in their browser; this page's server part only says
 * which months are open and which files were already sent.
 */
export default function PortalEmailPage() {
  return (
    <Suspense fallback={<Skeleton rows={6} />}>
      <Email />
    </Suspense>
  );
}

async function Email() {
  const { supabase, clients: linked } = await portalContext();
  const may = linked.filter((c) => canAct(c.access));
  const on = await emailFinderFor(supabase, may.map((c) => c.id));
  const heading = (
    <div className="space-y-1">
      <h1 className="text-title-1-medium text-text-primary">Find invoices in your email</h1>
      <p className="text-body-regular text-text-secondary">
        Connect your email, check the invoices found, and send only the ones you choose. <Link href="/portal/upload" className="text-button-ghost-foreground hover:underline">Back to Upload</Link>
      </p>
    </div>
  );
  if (!on) {
    return (
      <div className="space-y-6">
        {heading}
        <p className="rounded-3xl border border-border-button-default bg-background-primary-default p-6 text-body-regular text-text-secondary">This is not on for your business yet. Ask us if you would like to use it.</p>
      </div>
    );
  }
  const today = manilaToday();
  const { data: sent } = await supabase.from("documents").select("client_id, email_key").in("client_id", on.ids).not("email_key", "is", null).not("status", "in", "(uploading,returned,withdrawn)").order("created_at", { ascending: false }).limit(1000);
  const clients: FinderClient[] = await Promise.all(
    may.filter((c) => on.ids.includes(c.id)).map(async (c) => {
      const quarter = await loadOpenQuarter(supabase, c.id);
      const choices = quarter ? quarterChoices(today, quarter, quarter.quarterlyFrom) : null;
      const main = nextCutoff(today, c.submission_cutoff_day).month;
      const months = choices ? choices.months : monthChoices(today, 6);
      return { id: c.id, name: c.name, months, month: months.includes(main) ? main : (choices?.defaultMonth ?? months[0]), sent: (sent ?? []).filter((d) => d.client_id === c.id).map((d) => d.email_key as string) };
    }),
  );
  return (
    <div className="space-y-6">
      {heading}
      <EmailFinder clients={clients} today={today} google={on.env.google} microsoft={on.env.microsoft} />
    </div>
  );
}
