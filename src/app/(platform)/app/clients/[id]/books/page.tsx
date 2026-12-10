import Link from "next/link";
import { Suspense } from "react";
import { NotesPanel } from "@/components/notes/notes-panel";
import { Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { COA_TEMPLATES } from "@/lib/ledger/coa";
import { booksAccess, loadQuarterView } from "@/lib/ledger/data";
import { QuarterStatementCard } from "@/components/statement/quarter-statement";
import { TEMPLATE_FOR_TAXPAYER, TEMPLATES, type TemplateCode } from "@/lib/ledger/types";
import { booksHref, booksMonth, booksRange, fsLineOfLabel, moduleForFsLine } from "@/lib/books/ui";
import { manilaToday } from "@/lib/filings/run";
import { formatAmount } from "@/lib/returns/money";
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
 * Summary (Manager.io style): the balance sheet and the profit and loss in fixed quarter
 * columns, Q1 to Q4 and the year to date (Total once the year is over). Each line opens
 * its accounts here, and its module by its name.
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
  // No month or quarter view: the quarters of the taxable year side by side, to the end of the month chosen.
  const range = booksRange(month, "ytd", client.fiscal_year_end_month, books.booksStart);
  const [view, suggested] = await Promise.all([loadQuarterView(supabase, client, month, books.booksStart), countSuggested(supabase, id, range.from, range.to)]);
  const links = Object.fromEntries(
    [...view.position.lines, ...view.income.lines].filter((l) => l.kind === "line").map((l) => [l.label, fsLineOfLabel(l.label)] as const).filter(([, fs]) => fs).map(([label, fs]) => [label, booksHref(id, moduleForFsLine(fs), month)]),
  );
  const off = view.difference.map((d, i) => ({ d, q: view.quarters[i].label })).filter((x) => x.d !== 0);
  const inProgress = view.quarters.find((c) => c.partial);

  return (
    <BooksFrame range={range} fixedPeriod supabase={supabase} clientId={id} clientName={client.name} booksStart={books.booksStart} month={month} active="summary">
      {off.length > 0 && <Notice tone="blocked">Total assets differ from total liabilities and equity ({off.map((x) => `${x.q}: ${formatAmount(x.d)}`).join(", ")}). Check the books.</Notice>}
      {suggested > 0 && (
        <Notice tone="waiting">
          {suggested} suggested entr{suggested === 1 ? "y is" : "ies are"} from the old flow and not in these figures.{" "}
          <Link href={`/app/clients/${id}/books/tools`} className="font-medium underline">Confirm them</Link>
        </Notice>
      )}
      <QuarterStatementCard drill links={links} statement={view.position} subtitle={`As of the end of each quarter${inProgress ? ` (${inProgress.label}: end of ${fmtMonth(month)})` : ""}`} />
      <QuarterStatementCard drill links={links} statement={view.income} subtitle={range.label} />
      <p className="text-caption-1-regular text-text-tertiary">
        Quarters follow the client&rsquo;s taxable year. Open a line to see its accounts; the client sees the same columns, by line only. Full statements, notes and release to the client: <Link href={booksHref(id, "reports", month, {}, "/statements")} className="text-button-ghost-foreground hover:underline">Financial statements</Link>.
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
