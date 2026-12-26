import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintButton } from "@/components/statement/print-button";
import { StatementTable } from "@/components/statement/statement-table";
import { Notice, Skeleton } from "@/components/ui";
import { quarterViewFrom } from "@/lib/ledger/data";
import { clientQuarterView } from "@/lib/ledger/quarter-view";
import { taxableYearStart } from "@/lib/periods/quarter";
import { loadPortalBooks, loadPortalTrialBalance, loadPortalTrialBalanceLive, portalBooksClient } from "@/lib/portal/books";
import { loadPaymentLock } from "@/lib/portal/payment-lock";
import { loadOpenQuarter } from "@/lib/portal/quarter";
import { provisionalPeriods } from "@/lib/portal/report-periods";
import { quarterName } from "@/lib/periods/quarter";
import { manilaToday } from "@/lib/filings/run";
import { Badge } from "@/components/ui";
import { lockedMonths, yearToDatePeriods } from "@/lib/portal/report-periods";
import { portalContext } from "../../client-context";
import { HeldNote } from "../held-note";
import { ParamSelect } from "../param-select";
import { PaymentLockNote } from "../payment-lock-note";
import { emptyClass, linkClass, monthLabel, pickClient, reportsHref } from "../shared";

export default function PortalStatements(props: PageProps<"/portal/reports/statements">) {
  return (
    <Suspense fallback={<Skeleton rows={12} />}>
      <Statements searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * The client's financial statements in fixed columns (Owner, December 2026), as the
 * Books Summary shows them to staff: the profit and loss Q1 | Q2 | Q3 | Q4 | Total, the
 * balance sheet Q1 | Q2 | Q3 | Q4 | As of <date>, by FS line only (no accounts, no
 * level of reporting). No month or quarter view: the client picks how far into the year. Only closed months whose returns the client has approved can be chosen
 * (yearToDatePeriods); the database refuses anything else (portal_trial_balance).
 * Months waiting for the client's approval are named, with a link to the return.
 * While a bill is past due only the open quarter shows, in its own column: no finished
 * quarter beside it and no year to date (migration 20270210000001).
 */
async function Statements({ searchParams }: Pick<PageProps<"/portal/reports/statements">, "searchParams">) {
  const q = await searchParams;
  const { supabase, clients, all } = await portalContext();
  const picked = pickClient(clients, q.client, all);
  if (!picked) notFound();
  const [client, books, lock] = await Promise.all([portalBooksClient(supabase, picked.id), loadPortalBooks(supabase, picked.id), loadPaymentLock(supabase, picked.id)]);
  if (!client) notFound();
  const closed = lockedMonths(books?.booksStart ?? null, books?.lockedThrough ?? null);
  const holds = books?.statementHolds ?? [];
  const closedPeriods = lock.statements ? [] : yearToDatePeriods(closed, holds, client.fiscal_year_end_month).reverse();
  // The open quarter, as the books stand now: provisional until we close it (its newest month).
  const quarter = books ? await loadOpenQuarter(supabase, picked.id) : null;
  const today = manilaToday();
  const live = quarter ? provisionalPeriods(quarter, today, closed, books?.booksStart ?? null).slice(0, 1) : [];
  const periods = [...live.map((p) => ({ month: p.month, provisional: true })), ...closedPeriods.map((month) => ({ month, provisional: false }))];
  const back = <Link href={reportsHref("/portal/reports", { client: clients.length > 1 ? picked.id : null })} className={`${linkClass} print:hidden`}>All reports</Link>;
  if (periods.length === 0) {
    return (
      <div className="space-y-6">
        {back}
        <h1 className="text-title-1-medium text-text-primary">Financial statements</h1>
        <PaymentLockNote lock={lock} />
        {lock.statements ? null : closed.length === 0 ? (
          <p className={emptyClass}>Your statements appear here once we close the first month of your books.</p>
        ) : (
          <HeldNote holds={holds} />
        )}
      </div>
    );
  }
  const { month, provisional } = periods.find((p) => p.month.slice(0, 7) === q.month) ?? periods[0];
  // Fixed columns, Q1 to Q4 and the year to date, by FS line only: the accounts behind each line stay with us.
  // The database checks each quarter as a quarterly report (a quarter in progress month by month) and the year as the annual one.
  const view = await quarterViewFrom(
    (from, to, kind) => (provisional ? loadPortalTrialBalanceLive(supabase, client.id, from, to) : loadPortalTrialBalance(supabase, client.id, from, to, kind)),
    client.fiscal_year_end_month, month.slice(0, 7), books?.booksStart ?? null,
    lock.statements && quarter ? { from: quarter.start } : undefined,
  ).then(clientQuarterView, (e: unknown) => ({ error: e instanceof Error ? e.message : "Could not load the statements." }));
  const { count: pending } = provisional && quarter
    ? await supabase.from("documents").select("id", { count: "exact", head: true }).eq("client_id", client.id).in("status", ["received", "under_review"]).gte("document_month", quarter.start).lte("document_month", quarter.end)
    : { count: 0 };
  const yearLabel = (m: string) => {
    const ys = taxableYearStart(m, client.fiscal_year_end_month);
    return Number(ys.slice(5, 7)) === 1 ? ys.slice(0, 4) : `FY ${ys.slice(0, 4)}–${Number(ys.slice(0, 4)) + 1}`;
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3 print:hidden">
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-title-1-medium text-text-primary">Financial statements</h1>
          {provisional ? <Badge tone="waiting">Provisional</Badge> : <Badge tone="done">Books closed</Badge>}
        </div>
        <div className="flex flex-wrap gap-3">
          <ParamSelect name="month" label="Through" value={month.slice(0, 7)} options={periods.map((p) => ({ value: p.month.slice(0, 7), label: `${yearLabel(p.month)}, through ${monthLabel(p.month)}${p.provisional ? " (provisional)" : ""}` }))} className="min-w-0 flex-1 sm:flex-none sm:w-80" />
        </div>
        <PaymentLockNote lock={lock} />
        {provisional && quarter ? (
          <Notice tone="waiting">
            The books of {quarterName(quarter.start, quarter.end)} are still open, so its figures are provisional: they change as we record your documents, and quarter-end adjustments are not in them yet.
            {(pending ?? 0) > 0 ? ` ${pending} document${pending === 1 ? " is" : "s are"} still being processed.` : ""} They stop changing once we close the quarter; the final statements are the year-end ones.
          </Notice>
        ) : (
          <p className="text-caption-1-regular text-text-tertiary">
            From your books as closed through {monthLabel(closed[closed.length - 1])}, for the months whose returns you have approved. Quarters follow your taxable year.
          </p>
        )}
        <HeldNote holds={holds} />
      </div>
      {"error" in view ? (
        <Notice tone="blocked">{view.error}</Notice>
      ) : (
        <div className={provisional ? "space-y-6 rounded-3xl border border-dashed border-border-button-hover bg-status-yellow-background/30 p-2 sm:p-3" : "space-y-6"}>
          <header className="space-y-1 text-center">
            <p className="text-title-3-semibold text-text-primary">{client.name}</p>
            {client.tin && <p className="text-body-regular text-text-secondary">TIN {client.tin}</p>}
            <p className="text-body-medium text-text-secondary">{lock.statements && quarter ? quarterName(quarter.start, quarter.end) : yearLabel(month)}, through {monthLabel(month)}</p>
            <div className="flex justify-center print:hidden"><PrintButton /></div>
          </header>
          <StatementTable layout="summary" slots={5} title="Profit and Loss" subtitle={lock.statements ? "The open quarter only" : view.complete ? "By quarter and for the year" : `By quarter, and the year through ${monthLabel(month)}`} s={view.income} />
          <StatementTable layout="summary" slots={5} title="Balance Sheet" subtitle={lock.statements ? "As of the last day covered" : "As of the end of each quarter, and as of the last day covered"} s={view.position} />
          <p className="text-center text-caption-1-regular text-text-tertiary">{provisional ? "Provisional: from your books while the quarter is still open. Not for filing or submission." : "Prepared from your books by Tallo CPA, for months we have closed."}</p>
        </div>
      )}
    </div>
  );
}
