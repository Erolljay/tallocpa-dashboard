import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { Badge } from "@/components/ui";
import { quarterName } from "@/lib/periods/quarter";
import { estimateCards, type EstimatesRaw } from "@/lib/portal/estimates";
import { formatPeso } from "@/lib/returns/money";

/**
 * What the client is about to owe for the quarter it works in (quarterly close, step 4):
 * VAT or percentage tax for the quarter and the month's withholding, from the entries
 * posted so far. Shown as estimates, on a dashed tinted surface, until the quarter is closed.
 * When the Owner turned it on for the client, the net income of the year so far follows
 * (before income tax, never a tax figure).
 */
export async function EstimateCards({ supabase, client, several, today }: {
  supabase: SupabaseClient;
  client: { id: string; name: string };
  several: boolean;
  today: string;
}) {
  const { data, error } = await supabase.rpc("portal_tax_estimates", { p_client: client.id });
  if (error || !data) return null;
  const raw = data as EstimatesRaw;
  const cards = estimateCards(raw, today, formatPeso);
  if (cards.length === 0) return null;
  const pending = Number(raw.pending_documents) || 0;
  // With only the net income card (the Owner's switch) there is no tax to head the section with.
  const onlyNetIncome = cards.every((c) => c.key === "net_income");

  return (
    <section aria-labelledby={`estimates-${client.id}`} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`estimates-${client.id}`} className="text-title-3-semibold text-text-primary">
          {several ? `${client.name}: ` : ""}{onlyNetIncome ? "Your books so far" : `Taxes so far, ${quarterName(raw.quarter_start, raw.quarter_end)}`}
        </h2>
        <Link href="/portal/reports/statements" className="text-body-medium text-button-ghost-foreground hover:underline">See the statements</Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <li key={c.key} className="flex flex-col gap-2 rounded-3xl border border-dashed border-border-button-hover bg-status-yellow-background/30 p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-body-medium text-text-primary">{c.title}</p>
              <Badge tone="waiting">Estimate</Badge>
            </div>
            <p className="text-title-2-medium tabular-nums text-text-primary">{formatPeso(c.amount)}</p>
            <p className="text-caption-1-regular text-text-secondary">{c.basis}. {c.caveat}</p>
          </li>
        ))}
      </ul>
      <p className="text-caption-1-regular text-text-tertiary">
        These move each time we record a transaction and stay estimates until we close the quarter.
        {pending > 0 ? ` ${pending} document${pending === 1 ? " is" : "s are"} still being processed and not in them yet.` : ""}
      </p>
    </section>
  );
}
