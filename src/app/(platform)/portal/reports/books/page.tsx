import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { BOOK_KINDS, BOOK_TITLES } from "@/lib/ledger/books";
import { loadPortalBooks, portalBooksClient } from "@/lib/portal/books";
import { booksYears, lockedMonths, monthEnd, provisionalPeriods } from "@/lib/portal/report-periods";
import { loadOpenQuarter } from "@/lib/portal/quarter";
import { quarterLabel, quarterOf } from "@/lib/periods/quarter";
import { manilaToday } from "@/lib/filings/run";
import { Badge } from "@/components/ui";
import { cx } from "@/utils/cx";
import { portalContext } from "../../client-context";
import { ParamSelect } from "../param-select";
import { emptyClass, linkClass, listClass, monthLabel, pickClient, reportsHref, shortMonth } from "../shared";

export default function PortalBooks(props: PageProps<"/portal/reports/books">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <Books searchParams={props.searchParams} />
    </Suspense>
  );
}

const chip = "inline-flex min-w-12 items-center justify-center rounded-full border border-border-button-default px-3 py-1 text-body-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring pointer-coarse:min-h-11";

/** The loose-leaf books (decision 8) of a taxable year: each book bound for the year so far, and each closed month. */
async function Books({ searchParams }: Pick<PageProps<"/portal/reports/books">, "searchParams">) {
  const q = await searchParams;
  const { supabase, clients, all } = await portalContext();
  const picked = pickClient(clients, q.client, all);
  if (!picked) notFound();
  const [client, books] = await Promise.all([portalBooksClient(supabase, picked.id), loadPortalBooks(supabase, picked.id)]);
  if (!client) notFound();
  const closed = lockedMonths(books?.booksStart ?? null, books?.lockedThrough ?? null);
  // The open quarter's months show as they stand, marked provisional.
  const quarter = books ? await loadOpenQuarter(supabase, picked.id) : null;
  const open = new Set(quarter ? provisionalPeriods(quarter, manilaToday(), closed, books?.booksStart ?? null).map((p) => p.month) : []);
  const fye = client.fiscal_year_end_month;
  const years = booksYears([...closed, ...[...open].sort()], fye);
  const year = years.find((y) => y.yearStart === q.year) ?? years[0];
  const cid = clients.length > 1 ? picked.id : null;

  return (
    <div className="space-y-6">
      <Link href={reportsHref("/portal/reports", { client: cid })} className={linkClass}>All reports</Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-title-1-medium text-text-primary">Books of account</h1>
          <p className="text-body-regular text-text-secondary">{client.name}: in the BIR format, quarter by quarter. Months of a quarter still open are provisional.</p>
        </div>
        {years.length > 1 && year && (
          <ParamSelect name="year" label="Year" value={year.yearStart} options={years.map((y) => ({ value: y.yearStart, label: y.label }))} className="w-40" />
        )}
      </div>
      {!year ? (
        <p className={emptyClass}>Your books appear here once the first month has entries.</p>
      ) : (
        <ul className={listClass}>
          {BOOK_KINDS.map((kind) => {
            const closedOfYear = year.months.filter((m) => !open.has(m));
            const quarters = [...new Set(year.months.map((m) => quarterOf(m, fye).start))];
            return (
              <li key={kind} className="space-y-3 px-4 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 className="text-headline-semibold text-text-primary">{BOOK_TITLES[kind]}</h2>
                  {closedOfYear.length > 0 && (
                    <Link href={reportsHref("/portal/reports/books/print", { client: cid, book: kind, from: closedOfYear[0], to: monthEnd(closedOfYear[closedOfYear.length - 1]) })} className={cx(linkClass, "pointer-coarse:py-2")}>
                      {year.complete && closedOfYear.length === year.months.length ? `Bound, ${year.label}` : `${monthLabel(closedOfYear[0])} to ${monthLabel(closedOfYear[closedOfYear.length - 1])}`}
                    </Link>
                  )}
                </div>
                <ul className="space-y-2">
                  {quarters.map((qs) => {
                    const q = quarterOf(qs, fye);
                    const months = year.months.filter((m) => quarterOf(m, fye).start === qs);
                    const provisional = months.some((m) => open.has(m));
                    return (
                      <li key={qs} className="flex flex-wrap items-center gap-2">
                        <span className="w-36 shrink-0 text-caption-1-regular text-text-tertiary">{quarterLabel(q)}</span>
                        {months.map((m) => (
                          <Link
                            key={m}
                            href={reportsHref("/portal/reports/books/print", { client: cid, book: kind, from: m, to: monthEnd(m) })}
                            className={cx(chip, open.has(m) && "border-dashed border-border-button-hover bg-status-yellow-background/30")}
                            aria-label={`${BOOK_TITLES[kind]}, ${monthLabel(m)}${open.has(m) ? ", provisional" : ""}`}
                          >
                            {shortMonth(m)}
                          </Link>
                        ))}
                        {provisional && <Badge tone="waiting">Provisional</Badge>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
