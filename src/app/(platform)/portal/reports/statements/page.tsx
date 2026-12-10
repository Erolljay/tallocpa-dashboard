import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FinancialStatementsView } from "@/components/statement/financial-statements-view";
import { Notice, Skeleton } from "@/components/ui";
import { statementsFrom } from "@/lib/ledger/data";
import { REPORT_KINDS, type ReportKind } from "@/lib/ledger/statements";
import { loadPortalBooks, loadPortalTrialBalance, loadPortalTrialBalanceLive, portalBooksClient } from "@/lib/portal/books";
import { loadOpenQuarter } from "@/lib/portal/quarter";
import { provisionalPeriods } from "@/lib/portal/report-periods";
import { quarterName } from "@/lib/periods/quarter";
import { manilaToday } from "@/lib/filings/run";
import { Badge } from "@/components/ui";
import { lockedMonths, monthEnd, statementPeriods } from "@/lib/portal/report-periods";
import { portalContext } from "../../client-context";
import { HeldNote } from "../held-note";
import { ParamSelect } from "../param-select";
import { emptyClass, linkClass, monthLabel, pickClient, reportsHref } from "../shared";

export default function PortalStatements(props: PageProps<"/portal/reports/statements">) {
  return (
    <Suspense fallback={<Skeleton rows={12} />}>
      <Statements searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * The client's financial statements for a closed month, quarter or year (decision 19),
 * built from the books now. Only closed months whose returns the client has approved
 * can be chosen (statementPeriods); the database refuses anything else
 * (portal_trial_balance). Months waiting for the client's approval are named, with a
 * link to the return.
 */
async function Statements({ searchParams }: Pick<PageProps<"/portal/reports/statements">, "searchParams">) {
  const q = await searchParams;
  const { supabase, clients, all } = await portalContext();
  const picked = pickClient(clients, q.client, all);
  if (!picked) notFound();
  const [client, books] = await Promise.all([portalBooksClient(supabase, picked.id), loadPortalBooks(supabase, picked.id)]);
  if (!client) notFound();
  const closed = lockedMonths(books?.booksStart ?? null, books?.lockedThrough ?? null);
  const holds = books?.statementHolds ?? [];
  const closedPeriods = statementPeriods(closed, holds, client.fiscal_year_end_month).reverse();
  // The open quarter, as the books stand now: provisional until we close it.
  const quarter = books ? await loadOpenQuarter(supabase, picked.id) : null;
  const today = manilaToday();
  const live = quarter ? provisionalPeriods(quarter, today, closed, books?.booksStart ?? null) : [];
  const periods = [...live.map((p) => ({ ...p, provisional: true })), ...closedPeriods.map((p) => ({ ...p, provisional: false }))];
  const back = <Link href={reportsHref("/portal/reports", { client: clients.length > 1 ? picked.id : null })} className={`${linkClass} print:hidden`}>All reports</Link>;
  if (periods.length === 0) {
    return (
      <div className="space-y-6">
        {back}
        <h1 className="text-title-1-medium text-text-primary">Financial statements</h1>
        {closed.length === 0 ? (
          <p className={emptyClass}>Your statements appear here once we close the first month of your books.</p>
        ) : (
          <HeldNote holds={holds} />
        )}
      </div>
    );
  }
  const { month, kinds, provisional } = periods.find((p) => p.month.slice(0, 7) === q.month) ?? periods[0];
  const kind: ReportKind = kinds.find((k) => k === q.kind) ?? kinds[0];
  // The database checks the months the report stands on; the annual statement's prior-year column is read as that year's last month.
  const end = monthEnd(month);
  const result = await statementsFrom(
    (from, to) => (provisional ? loadPortalTrialBalanceLive(supabase, client.id, from, to) : loadPortalTrialBalance(supabase, client.id, from, to, to === end ? kind : "monthly")),
    client, kind, month.slice(0, 7), books?.booksStart ?? null,
    // The year shows its quarters beside it, as staff see it under Total.
    kind === "annual" ? { byQuarter: true } : {},
  );
  const { count: pending } = provisional && quarter
    ? await supabase.from("documents").select("id", { count: "exact", head: true }).eq("client_id", client.id).in("status", ["received", "under_review"]).gte("document_month", quarter.start).lte("document_month", quarter.end)
    : { count: 0 };

  return (
    <div className="space-y-6">
      <div className="space-y-3 print:hidden">
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-title-1-medium text-text-primary">Financial statements</h1>
          {provisional ? <Badge tone="waiting">Provisional</Badge> : <Badge tone="done">Books closed</Badge>}
        </div>
        <div className="flex flex-wrap gap-3">
          <ParamSelect name="month" label="Month" value={month.slice(0, 7)} options={periods.map((p) => ({ value: p.month.slice(0, 7), label: `${monthLabel(p.month)}${p.provisional ? " (provisional)" : ""}` }))} className="min-w-0 flex-1 sm:flex-none sm:w-56" />
          <ParamSelect name="kind" label="Report" value={kind} options={kinds.map((k) => ({ value: k, label: REPORT_KINDS[k] }))} className="min-w-0 flex-1 sm:flex-none sm:w-40" />
        </div>
        {provisional && quarter ? (
          <Notice tone="waiting">
            The books of {quarterName(quarter.start, quarter.end)} are still open, so these figures are provisional: they change as we record your documents, and quarter-end adjustments are not in them yet.
            {(pending ?? 0) > 0 ? ` ${pending} document${pending === 1 ? " is" : "s are"} still being processed.` : ""} They stop changing once we close the quarter; the final statements are the year-end ones.
          </Notice>
        ) : (
          <p className="text-caption-1-regular text-text-tertiary">
            From your books as closed through {monthLabel(closed[closed.length - 1])}, for the months whose returns you have approved. Quarters and the year follow your taxable year.
          </p>
        )}
        <HeldNote holds={holds} />
      </div>
      {"error" in result && result.error ? (
        <Notice tone="blocked">{result.error}</Notice>
      ) : result.fs ? (
        <div className={provisional ? "rounded-3xl border border-dashed border-border-button-hover bg-status-yellow-background/30 p-2 sm:p-3" : undefined}>
          <FinancialStatementsView
            fs={result.fs}
            footer={<p className="text-center text-caption-1-regular text-text-tertiary">{provisional ? "Provisional: from your books while the quarter is still open. Not for filing or submission." : "Prepared from your books by Tallo CPA, for months we have closed."}</p>}
          />
        </div>
      ) : null}
    </div>
  );
}
