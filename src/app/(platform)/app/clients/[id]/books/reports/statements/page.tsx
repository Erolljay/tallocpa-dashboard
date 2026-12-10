import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FinancialStatementsView } from "@/components/statement/financial-statements-view";
import { Badge, Card, Notice, Skeleton } from "@/components/ui";
import { booksAccess, loadReleasedReports, loadStatements, reportForView } from "@/lib/ledger/data";
import { periodTitle, REPORT_KINDS, type ReportKind } from "@/lib/ledger/statements";
import { formatAmount } from "@/lib/returns/money";
import { ReleaseReportForm, WithdrawReportButton } from "../../forms";
import { BooksFrame } from "../../books-frame";
import { booksHref, booksMonth, booksRange, reportViewForMonth, type BooksView } from "@/lib/books/ui";
import { manilaToday } from "@/lib/filings/run";

export default function ReportsPage(props: PageProps<"/app/clients/[id]/books/reports/statements">) {
  return (
    <div data-wide>
      <Suspense fallback={<Skeleton rows={12} />}>
        <Reports params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));

/** The Books period that shows a report kind (links from before the period switch: ?kind=&to=). */
const VIEW_OF_KIND: Record<ReportKind, BooksView> = { monthly: "ytd", quarterly: "quarter", annual: "total" };

async function Reports({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/books/reports/statements">, "params" | "searchParams">) {
  const { id } = await params;
  const q = await searchParams;
  const { supabase, client, books, me } = await booksAccess(id);
  if (!books) notFound();
  // No period switch: the header month picks the report. The year's last month is the annual report by quarter,
  // a quarter's last month that quarter by month, any other month the year to date. An old link (?kind=&to=) picks the same.
  const legacyKind = typeof q.kind === "string" && q.kind in REPORT_KINDS ? (q.kind as ReportKind) : null;
  const legacyTo = typeof q.to === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(q.to) ? q.to : null;
  const month = booksMonth(legacyTo ?? (typeof q.month === "string" ? q.month : ""), manilaToday(), books.booksStart);
  const view = legacyKind && legacyTo ? VIEW_OF_KIND[legacyKind] : reportViewForMonth(month, client.fiscal_year_end_month);
  const range = booksRange(month, view, client.fiscal_year_end_month, books.booksStart);
  const report = reportForView(range.view, range.endMonth);
  const { kind, endMonth } = report;
  // YTD is a view of the monthly report: it is released as the month beside the year to date.
  const releasable = range.view !== "ytd";
  const owner = me.staff.role === "owner";

  const [result, released] = await Promise.all([loadStatements(supabase, client, kind, endMonth, report.opts), loadReleasedReports(supabase, id)]);
  const current = "error" in result && result.error ? undefined : released.find((r) => r.kind === kind && r.periodEnd === result.fs?.periodEnd);

  return (
    <BooksFrame range={range} supabase={supabase} clientId={id} clientName={client.name} booksStart={books.booksStart} month={month} active="reports" sub="/statements" >
      <div className="print:hidden">
        <h2 className="text-title-2-medium text-text-primary">Financial statements</h2>
        <p className="mt-1 text-body-regular text-text-secondary">From the books, by each account&rsquo;s FS line.</p>
      </div>
      <div className="space-y-6">
        <Card className="print:hidden">
          <p className="text-body-regular text-text-secondary">
            Showing <span className="text-body-medium text-text-primary">{range.label}</span>. Pick the month in the header: the last month of the taxable year shows the year by quarter, a quarter&rsquo;s last month that quarter by month, any other month the year to date.
            Open any line to see the accounts behind it.
          </p>
          <p className="mt-3 text-caption-1-regular text-text-tertiary">
            Quarters and years follow the client&rsquo;s taxable year (year ending month {client.fiscal_year_end_month}). Clients see a report in the portal only after the Owner releases it, at the line level, without the accounts.
          </p>
        </Card>

        {"error" in result ? (
          <Notice tone="blocked">{result.error}</Notice>
        ) : (
          <>
            <div className="space-y-3 print:hidden">
              {result.fs.difference !== 0 && (
                <Notice tone="blocked">Total assets differ from total liabilities and equity by {formatAmount(result.fs.difference)}. Check the books before using these statements.</Notice>
              )}
              {(result.fs.cashDifference ?? []).some((d) => d !== 0) && (
                <Notice tone="waiting">
                  The statement of cash flows does not reconcile to the change in cash ({result.fs.cashDifference.map(formatAmount).join(" / ")}). Check the cash-flow class of cash accounts in the chart of accounts.
                </Notice>
              )}
              {result.fs.unclassified.length > 0 && (
                <Notice tone="blocked">
                  These accounts have no known FS line and show as &ldquo;Unclassified&rdquo;: {result.fs.unclassified.join(", ")}.{" "}
                  <Link href={`/app/clients/${id}/books/accounts`} className="font-medium underline">Chart of accounts</Link>
                </Notice>
              )}
              {result.suggested > 0 && (
                <Notice tone="waiting">
                  {result.suggested} suggested entr{result.suggested === 1 ? "y is" : "ies are"} not posted yet for the year to date and are not in these figures.{" "}
                  <Link href={`/app/clients/${id}/books/tools`} className="font-medium underline">Confirm them</Link>
                </Notice>
              )}
            </div>

            <Card title="Release to the client" className="print:hidden" actions={current ? <Badge tone="done">Released {fmtDate(current.releasedAt)}</Badge> : <Badge>Not released</Badge>}>
              {!releasable ? (
                <p className="text-body-regular text-text-secondary">YTD is not released on its own. Choose Month to release the monthly report, which shows the year to date beside the month.</p>
              ) : owner ? (
                <ReleaseReportForm clientId={id} kind={kind} endMonth={endMonth} released={!!current} />
              ) : (
                <p className="text-body-regular text-text-secondary">The Owner releases reports to the client&rsquo;s portal. The client sees them exactly as released.</p>
              )}
            </Card>

            <FinancialStatementsView fs={result.fs} expandable />
          </>
        )}

        <Card title="Released to the client" className="print:hidden">
          {released.length === 0 ? (
            <p className="text-body-regular text-text-secondary">Nothing released yet.</p>
          ) : (
            <ul className="divide-y divide-separator-border">
              {released.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="min-w-0">
                    <Link href={booksHref(id, "reports", r.periodEnd.slice(0, 7), { view: VIEW_OF_KIND[r.kind] }, "/statements")} className="text-body-medium text-text-primary hover:underline">
                      {REPORT_KINDS[r.kind]} · {periodTitle(r.kind, r.periodEnd).replace(/^For the /, "")}
                    </Link>
                    <span className="block text-caption-1-regular text-text-tertiary">Released {fmtDate(r.releasedAt)}{r.note ? ` · ${r.note}` : ""}</span>
                  </span>
                  {owner && <WithdrawReportButton clientId={id} reportId={r.id} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </BooksFrame>
  );
}
