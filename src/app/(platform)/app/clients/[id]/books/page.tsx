import Link from "next/link";
import { Suspense } from "react";
import { NotesPanel } from "@/components/notes/notes-panel";
import { Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { COA_TEMPLATES } from "@/lib/ledger/coa";
import { booksAccess, loadStatements, reportForView } from "@/lib/ledger/data";
import type { Statement } from "@/lib/ledger/statements";
import { TEMPLATE_FOR_TAXPAYER, TEMPLATES, type TemplateCode } from "@/lib/ledger/types";
import { booksHref, booksMonth, booksRange, fsLineOfLabel, moduleForFsLine } from "@/lib/books/ui";
import { manilaToday } from "@/lib/filings/run";
import { formatAmount } from "@/lib/returns/money";
import { StatementTable } from "@/components/statement/statement-table";
import { BooksFrame } from "./books-frame";
import { booksViewFor, fmtMonth } from "./books-context";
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
 * Summary (Manager.io style): balance sheet and profit and loss side by side for the
 * period in the header (Month, Q1 to Q4, YTD or Total); each line opens its module,
 * and staff can open each line down to the accounts behind it.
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

  const month = booksMonth(typeof q.month === "string" ? q.month : "", manilaToday(), books.booksStart);
  const range = booksRange(month, await booksViewFor(q), client.fiscal_year_end_month, books.booksStart);
  // A month shows the month beside the year to date; a quarter its months, the quarter and the year to date;
  // YTD the year to date alone; Total each quarter and the whole year.
  const report = reportForView(range.view, range.endMonth);
  const result = await loadStatements(supabase, client, report.kind, report.endMonth, { ...report.opts, noPrior: true });

  return (
    <BooksFrame range={range} supabase={supabase} clientId={id} clientName={client.name} booksStart={books.booksStart} month={month} active="summary">
      {"error" in result ? (
        <Notice tone="blocked">{result.error}</Notice>
      ) : (
        <>
          {result.fs.difference !== 0 && <Notice tone="blocked">Total assets differ from total liabilities and equity by {formatAmount(result.fs.difference)}. Check the books.</Notice>}
          {result.suggested > 0 && (
            <Notice tone="waiting">
              {result.suggested} suggested entr{result.suggested === 1 ? "y is" : "ies are"} from the old flow and not in these figures.{" "}
              <Link href={`/app/clients/${id}/books/tools`} className="font-medium underline">Confirm them</Link>
            </Notice>
          )}
          <div className="grid gap-6 @4xl:grid-cols-2">
            <StatementTable layout="summary" expandable title="Balance Sheet" subtitle={`As of the end of ${fmtMonth(range.endMonth)}`} s={result.fs.position} hrefs={lineHrefs(result.fs.position, id, month)} />
            <StatementTable layout="summary" expandable title="Profit and Loss" subtitle={range.label} s={result.fs.income} hrefs={lineHrefs(result.fs.income, id, month)} />
          </div>
          <p className="text-caption-1-regular text-text-tertiary">
            Full statements, notes and release to the client: <Link href={booksHref(id, "reports", month, {}, "/statements")} className="text-button-ghost-foreground hover:underline">Financial statements</Link>.
          </p>
        </>
      )}
      <NotesPanel clientId={id} anchor={{ type: "books_month", id: month }} path={`/app/clients/${id}/books`} title={`Notes on ${fmtMonth(month)}`} />
    </BooksFrame>
  );
}

/** Where each line of a Summary statement leads: the module that holds its transactions. */
function lineHrefs(statement: Statement, clientId: string, month: string): (string | null)[] {
  return statement.lines.map((l) => {
    const fs = l.kind === "line" ? fsLineOfLabel(l.label) : null;
    return fs ? booksHref(clientId, moduleForFsLine(fs), month) : null;
  });
}
