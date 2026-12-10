import Link from "next/link";
import { Suspense } from "react";
import { NotesPanel } from "@/components/notes/notes-panel";
import { Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { COA_TEMPLATES } from "@/lib/ledger/coa";
import { booksAccess, loadQuarterView } from "@/lib/ledger/data";
import type { Statement } from "@/lib/ledger/statements";
import { TEMPLATE_FOR_TAXPAYER, TEMPLATES, type TemplateCode } from "@/lib/ledger/types";
import { booksHref, booksMonth, booksRange, fsLineOfLabel, moduleForFsLine, summaryYear } from "@/lib/books/ui";
import { taxableYear } from "@/lib/books/cwt-tracker";
import { manilaToday } from "@/lib/filings/run";
import { formatAmount } from "@/lib/returns/money";
import { StatementTable } from "@/components/statement/statement-table";
import { BooksFrame } from "./books-frame";
import { fmtMonth } from "./books-context";
import { SetupForm } from "./forms";

export default function BooksSummaryPage(props: PageProps<"/app/clients/[id]/books">) {
  return (
    <div data-wide>
      <Suspense fallback={<Skeleton rows={10} />}>
        <Summary params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

/**
 * Summary (Manager.io style), in fixed columns with no period to choose: the profit and
 * loss by quarter and the total for the year, the balance sheet at the end of Q1 to Q3
 * and of the year. Each line opens its module; staff open each line down to its accounts.
 */
async function Summary({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/books">, "params" | "searchParams">) {
  const { id } = await params;
  const q = await searchParams;
  const { supabase, client, books } = await booksAccess(id);

  if (!books) {
    const counts = Object.fromEntries((Object.keys(TEMPLATES) as TemplateCode[]).map((t) => [t, COA_TEMPLATES[t].length])) as Record<TemplateCode, number>;
    return (
      <>
        <PageHeader title="Books" description={<>{client.name}: set up the double-entry books from a chart-of-accounts template.</>} actions={<LinkButton href={`/app/clients/${id}`} variant="ghost">Back to client</LinkButton>} />
        <Card title="Set up books">
          {/* Every client keeps account titles, tax compliance only included (Owner's decision 2). */}
          <SetupForm clientId={id} defaultTemplate={TEMPLATE_FOR_TAXPAYER[client.taxpayer_type] ?? "stock_corporation"} counts={counts} />
        </Card>
      </>
    );
  }

  // No month to pick (Owner, December 2026): the taxable year, to its end or to this month while it runs.
  const today = manilaToday();
  const year = summaryYear(booksMonth(typeof q.month === "string" ? q.month : "", today, books.booksStart), today, client.fiscal_year_end_month, books.booksStart);
  const month = year.month;
  const range = booksRange(month, month === year.yearEnd ? "total" : "ytd", client.fiscal_year_end_month, books.booksStart);
  const summaryHref = (m: string | null) => (m ? `/app/clients/${id}/books?month=${m}` : null);
  const [view, suggested] = await Promise.all([loadQuarterView(supabase, client, month, books.booksStart), countSuggested(supabase, id, range.from, range.to)]);
  const off = view.difference.map((d, i) => ({ d, c: view.position.columns[i] })).filter((x) => x.d !== 0);

  return (
    <BooksFrame range={range} supabase={supabase} clientId={id} clientName={client.name} booksStart={books.booksStart} month={month} active="summary" year={{ label: taxableYear(`${month}-01`, client.fiscal_year_end_month).label, detail: range.label, prevHref: summaryHref(year.prev), nextHref: summaryHref(year.next) }}>
      {off.length > 0 && <Notice tone="blocked">Total assets differ from total liabilities and equity ({off.map((x) => `${x.c}: ${formatAmount(x.d)}`).join(", ")}). Check the books.</Notice>}
      {suggested > 0 && (
        <Notice tone="waiting">
          {suggested} suggested entr{suggested === 1 ? "y is" : "ies are"} from the old flow and not in these figures.{" "}
          <Link href={`/app/clients/${id}/books/tools`} className="font-medium underline">Confirm them</Link>
        </Notice>
      )}
      <StatementTable layout="summary" slots={5} expandable title="Profit and Loss" subtitle={range.label} s={view.income} hrefs={lineHrefs(view.income, id, month)} />
      <StatementTable layout="summary" slots={5} expandable title="Balance Sheet" subtitle={view.complete ? "As of the end of each quarter and of the year" : `As of the end of each quarter; the year as of the end of ${fmtMonth(month)}`} s={view.position} hrefs={lineHrefs(view.position, id, month)} />
      <p className="text-caption-1-regular text-text-tertiary">
        Quarters follow the client&rsquo;s taxable year. Open a line, or Show accounts, to report down to the accounts; clients see the lines only. Full statements, notes and release to the client: <Link href={booksHref(id, "reports", month, {}, "/statements")} className="text-button-ghost-foreground hover:underline">Financial statements</Link>.
      </p>
      <NotesPanel clientId={id} anchor={{ type: "books_month", id: month }} path={`/app/clients/${id}/books`} title={`Notes on ${fmtMonth(month)}`} />
    </BooksFrame>
  );
}

/** Suggested entries of the old flow in the year to date: not posted, so not in the figures. */
async function countSuggested(supabase: Awaited<ReturnType<typeof booksAccess>>["supabase"], clientId: string, from: string, to: string): Promise<number> {
  const { count } = await supabase.from("journal_entries").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("status", "suggested").gte("entry_date", from).lte("entry_date", to);
  return count ?? 0;
}

/** Where each line of a Summary statement leads: the module that holds its transactions. */
function lineHrefs(statement: Statement, clientId: string, month: string): (string | null)[] {
  return statement.lines.map((l) => {
    const fs = l.kind === "line" ? fsLineOfLabel(l.label) : null;
    return fs ? booksHref(clientId, moduleForFsLine(fs), month) : null;
  });
}
