import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { booksQuarterStatus } from "@/lib/books/actions";
import { isLocked } from "@/lib/books/periods";
import { manilaToday } from "@/lib/filings/run";
import { monthName } from "@/lib/lock/month-lock";
import { canTick, QUARTER_CHECK_ITEMS, QUARTER_STATUS_LABELS, quarterActionFor, type CheckState, type QuarterCheckItem, type QuarterRow, type QuarterStatus } from "@/lib/lock/quarter-close";
import { addMonths, quarterLabel, quarterOf, taxableYearStart } from "@/lib/periods/quarter";
import { supabaseServer } from "@/lib/supabase/server";
import { MonthLock } from "../lock-bar";
import { loadLockContext, type LockContext } from "../lock-data";
import { CheckButtons, QuarterControl } from "./forms";

/** The quarter close of one taxable year (quarterly close, step 1): each quarter's checklist and its close. */
export default function BooksQuartersPage(props: PageProps<"/app/clients/[id]/books/quarters">) {
  return (
    <div data-wide>
      <Suspense fallback={<Skeleton rows={12} />}>
        <Quarters params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const dayFmt = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const day = (iso: string) => dayFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
const stampFmt = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });

const TONE: Record<QuarterStatus, "neutral" | "progress" | "done" | "waiting" | "blocked"> = {
  monthly: "neutral", open: "neutral", close_requested: "waiting", closed: "done", reopened: "waiting",
};

async function Quarters({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/books/quarters">, "params" | "searchParams">) {
  const { id } = await params;
  const sp = await searchParams;
  const today = manilaToday();

  const supabase = await supabaseServer();
  const [{ data: client }, { data: books }] = await Promise.all([
    supabase.from("clients").select("id, name, fiscal_year_end_month, quarterly_from").eq("id", id).maybeSingle(),
    supabase.from("client_books").select("books_start").eq("client_id", id).maybeSingle(),
  ]);
  if (!client) notFound();
  const fye = Number(client.fiscal_year_end_month ?? 12) || 12;
  const thisYear = taxableYearStart(today, fye);
  const asked = one(sp.year);
  const yearStart = /^\d{4}-\d{2}-01$/.test(asked) && asked === taxableYearStart(asked, fye) ? asked : thisYear;
  const yearEnd = addMonths(yearStart, 11);

  // The month locks of the calendar years the taxable year touches (to unlock a month of a closed quarter).
  const years = [...new Set([Number(yearStart.slice(0, 4)), Number(yearEnd.slice(0, 4))])];
  const [quarters, contexts, { data: checks }] = await Promise.all([
    booksQuarterStatus(id, yearStart),
    Promise.all(years.map((y) => loadLockContext(id, y))),
    supabase.from("quarter_close_checks").select("quarter_start, item, state, done_by, note").eq("client_id", id).gte("quarter_start", yearStart).lte("quarter_start", yearEnd),
  ]);
  const ctx: LockContext = { ...contexts[0], months: contexts.flatMap((c) => c.months) };
  const nav = (start: string, label: string) => (
    <Link href={`/app/clients/${id}/books/quarters?year=${start}`} className="rounded-full border border-border-button-default px-3 py-1 text-body-regular text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring">{label}</Link>
  );
  const yearLabel = (start: string) => (fye === 12 ? start.slice(0, 4) : `FY ending ${monthName(addMonths(start, 11))}`);

  return (
    <>
      <PageHeader
        title={`Quarter close · ${yearLabel(yearStart)}`}
        description={<>{client.name}: the client&rsquo;s documents of a quarter are due on the 10th of the month after it, and the books are closed by the 15th. Closing a quarter locks its three months.</>}
        actions={
          <>
            <LinkButton href={`/app/clients/${id}/books/months`} variant="ghost">Month locks</LinkButton>
            <LinkButton href={`/app/clients/${id}/books`} variant="ghost">Back to Books</LinkButton>
          </>
        }
      />
      {!books && (
        <div className="mb-6"><Notice tone="waiting">The books are not set up yet. Set them up on the <Link href={`/app/clients/${id}/books`} className="underline">Books</Link> page first.</Notice></div>
      )}
      <nav aria-label="Taxable year" className="mb-4 flex items-center gap-2">
        {nav(addMonths(yearStart, -12), yearLabel(addMonths(yearStart, -12)))}
        {yearStart < thisYear && nav(addMonths(yearStart, 12), yearLabel(addMonths(yearStart, 12)))}
      </nav>
      <div className="flex flex-col gap-4">
        {quarters.map((q) => (
          <QuarterCard
            key={q.quarter_start}
            clientId={id}
            q={{ ...q, quarter_start: q.quarter_start.slice(0, 10), quarter_end: q.quarter_end.slice(0, 10) }}
            fye={fye}
            today={today}
            ctx={ctx}
            checks={((checks ?? []) as { quarter_start: string; item: QuarterCheckItem; state: CheckState; done_by: string; note: string | null }[]).filter((c) => c.quarter_start.slice(0, 10) === q.quarter_start.slice(0, 10))}
          />
        ))}
      </div>
    </>
  );
}

function QuarterCard({ clientId, q, fye, today, ctx, checks }: {
  clientId: string;
  q: QuarterRow;
  fye: number;
  today: string;
  ctx: LockContext;
  checks: { item: QuarterCheckItem; state: CheckState; done_by: string; note: string | null }[];
}) {
  const quarter = quarterOf(q.quarter_start, fye);
  const action = quarterActionFor(q, ctx.viewer, today);
  const ticking = canTick(q, ctx.viewer);
  const nameOf = (uid: string | null) => (uid ? (ctx.names[uid] ?? "someone") : "someone");
  const months = ctx.months.filter((m) => m.month.slice(0, 10) >= q.quarter_start && m.month.slice(0, 10) <= q.quarter_end);
  const started = q.quarter_start <= today;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-headline-medium text-text-primary">{quarterLabel(quarter)}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={q.late ? "blocked" : TONE[q.status]}>{q.late ? "Late to close" : QUARTER_STATUS_LABELS[q.status]}</Badge>
            {q.status !== "monthly" && (
              <p className="text-caption-1-regular text-text-tertiary">Client cutoff {day(q.cutoff)} · close by {day(q.close_target)}</p>
            )}
          </div>
          {q.status === "closed" && q.closed_at && (
            <p className="text-caption-1-regular text-text-tertiary">Closed by {nameOf(q.closed_by)} on {stampFmt.format(new Date(q.closed_at))}{q.note ? `: ${q.note}` : ""}</p>
          )}
          {q.status === "close_requested" && <p className="text-caption-1-regular text-text-tertiary">Close requested by {nameOf(q.requested_by)}</p>}
          {q.status === "reopened" && <p className="text-caption-1-regular text-text-tertiary">A month was unlocked. Close the quarter again when the books are corrected.</p>}
          {q.status === "monthly" && (
            <p className="text-caption-1-regular text-text-tertiary">
              Before the quarterly close: these months are locked one by one on <Link href={`/app/clients/${clientId}/books/months?year=${q.quarter_start.slice(0, 4)}`} className="underline">Month locks</Link>.
            </p>
          )}
          {q.status !== "monthly" && q.waiting_documents > 0 && (
            <Link href={`/app/documents?client=${clientId}`} className="text-caption-1-regular text-button-ghost-foreground hover:underline">{q.waiting_documents} in the Inbox</Link>
          )}
        </div>
        {action && <QuarterControl clientId={clientId} quarter={q.quarter_start} action={action} reviewerName={ctx.reviewerName} />}
      </div>

      {q.status !== "monthly" && started && (
        <ul className="mt-4 divide-y divide-separator-border border-t border-separator-border">
          {(Object.keys(QUARTER_CHECK_ITEMS) as QuarterCheckItem[]).map((item) => {
            const tick = checks.find((c) => c.item === item) ?? null;
            return (
              <li key={item} className="flex flex-wrap items-center justify-between gap-3 py-3 last:pb-0">
                <div className="min-w-0">
                  <p className="text-body-regular text-text-primary">{QUARTER_CHECK_ITEMS[item]}</p>
                  {tick && (
                    <p className="text-caption-1-regular text-text-tertiary">
                      {tick.state === "done" ? "Done" : "Does not apply"} · {nameOf(tick.done_by)}{tick.note ? ` · ${tick.note}` : ""}
                    </p>
                  )}
                </div>
                {ticking ? <CheckButtons clientId={clientId} quarter={q.quarter_start} item={item} state={tick?.state ?? null} /> : tick ? <Badge tone="done">{tick.state === "done" ? "Done" : "N/A"}</Badge> : null}
              </li>
            );
          })}
        </ul>
      )}

      {(q.status === "closed" || q.status === "reopened") && (
        <ul className="mt-4 divide-y divide-separator-border border-t border-separator-border">
          {months.filter((m) => isLocked(m.status)).map((m) => (
            <li key={m.month} className="grid gap-2 py-3 last:pb-0 sm:grid-cols-[10rem_1fr] sm:items-start">
              <p className="text-body-medium text-text-primary">{monthName(m.month.slice(0, 10))}</p>
              <MonthLock clientId={clientId} month={m} ctx={ctx} compact />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
