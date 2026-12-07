"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RiLockLine, RiSearchLine } from "@remixicon/react";
import { Badge, Card } from "@/components/ui";
import { BOOKS_STATUS, type BooksStatus } from "@/lib/documents/books-status";
import type { RegisterFigures, RegisterSide } from "@/lib/documents/register-figures";
import { cx } from "@/utils/cx";
import { MoveBar } from "./move-bar";
import { amountText, ColumnPicker, TotalCards, useColumns, type RegisterColumn } from "./register-kit";

export interface ApprovedRow {
  id: string;
  approved: string;
  label: string;
  /** The customer or supplier (with its bundle, when it came in one). */
  party: string;
  tin: string | null;
  address: string | null;
  /** The review month shown, and its flags. */
  month: string;
  flags: { label: string; title?: string; tone: "warn" | "bad" }[];
  /** The month it is reported in ("YYYY-MM-01"). */
  documentMonth: string;
  /** The filed return that locks it, as "2550Q Q3 2026". */
  lock: string | null;
  /** A sale or purchase (can be moved or taken back). */
  titled: boolean;
  /** Its month in the Books: locked by the reviewer, an unlock requested, or open (null). */
  books: "locked" | "requested" | null;
  /** The document's own date, as approved. */
  date: string | null;
  /** How it came in, and cash or charge ("Portal · cash"). */
  via: string;
  /** Its register columns: SLS + SAWT for a sale, SLP + QAP for a purchase. */
  figures: RegisterFigures;
  /** Its place in the Books (document_books_status); null when it could not be read. */
  inBooks: { status: BooksStatus; detail: string } | null;
  /** Moved to a later period (deferred): the month it is now reported in, and why. */
  movedTo: { month: string; reason: string | null } | null;
}

type Filter = "all" | "attention" | "agrees";
type Counts = { total: number; agrees: number; differs: number; notInBooks: number; attention: number };
type FilterLink = { key: string; label: string; href: string; current: boolean };

const DOC_COLS = (party: string): RegisterColumn[] => [
  { key: "date", label: "Date", group: "Document" },
  { key: "doc", label: "Document", group: "Document", fixed: true },
  { key: "tin", label: "TIN", group: "Document" },
  { key: "party", label: party, group: "Document" },
  { key: "address", label: "Address", group: "Document", optional: true },
  { key: "via", label: "Received · terms", group: "Document", optional: true },
  { key: "approved", label: "Approved on", group: "Document", optional: true },
];
const BOOKS_COLS: RegisterColumn[] = [
  { key: "inBooks", label: "In the Books", group: "Books" },
  { key: "open", label: "Open", group: "Books", fixed: true },
];

/** Sales as the Summary List of Sales, with the SAWT's columns for the tax withheld by customers. */
const SALES_COLS: RegisterColumn[] = [
  ...DOC_COLS("Customer"),
  { key: "gross", label: "Gross sales", group: "SLS", amount: true },
  { key: "exempt", label: "Exempt sales", group: "SLS", amount: true },
  { key: "zero", label: "Zero-rated sales", group: "SLS", amount: true },
  { key: "taxable", label: "Taxable sales", group: "SLS", amount: true },
  { key: "vat", label: "Output VAT", group: "SLS", amount: true },
  { key: "grossTaxable", label: "Gross taxable sales", group: "SLS", amount: true, optional: true },
  { key: "discount", label: "SC/PWD discount", group: "SLS", amount: true, optional: true },
  { key: "atc", label: "ATC", group: "SAWT" },
  { key: "nature", label: "Nature of income payment", group: "SAWT", optional: true },
  { key: "base", label: "Tax base", group: "SAWT", amount: true },
  { key: "rate", label: "Rate", group: "SAWT" },
  { key: "withheld", label: "Tax withheld", group: "SAWT", amount: true },
  { key: "vatWithheld", label: "VAT withheld", group: "SAWT", amount: true, optional: true },
  ...BOOKS_COLS,
];

/** Purchases as the Summary List of Purchases, with the QAP's columns for the tax withheld from suppliers. */
const PURCHASE_COLS: RegisterColumn[] = [
  ...DOC_COLS("Supplier"),
  { key: "gross", label: "Gross purchases", group: "SLP", amount: true },
  { key: "exempt", label: "Exempt purchases", group: "SLP", amount: true },
  { key: "zero", label: "Zero-rated purchases", group: "SLP", amount: true },
  { key: "taxable", label: "Taxable purchases", group: "SLP", amount: true },
  { key: "services", label: "Services", group: "SLP", amount: true },
  { key: "capital", label: "Capital goods", group: "SLP", amount: true },
  { key: "goods", label: "Goods other than capital", group: "SLP", amount: true },
  { key: "vat", label: "Input VAT", group: "SLP", amount: true },
  { key: "grossTaxable", label: "Gross taxable purchases", group: "SLP", amount: true, optional: true },
  { key: "atc", label: "ATC", group: "QAP" },
  { key: "nature", label: "Nature of income payment", group: "QAP", optional: true },
  { key: "base", label: "Income payment", group: "QAP", amount: true },
  { key: "rate", label: "Rate", group: "QAP" },
  { key: "withheld", label: "Tax withheld", group: "QAP", amount: true },
  ...BOOKS_COLS,
];

/**
 * Approved documents of one stream as a register: a sale reads like a line of the SLS with
 * its SAWT columns, a purchase like a line of the SLP with its QAP columns. Columns can be
 * shown or hidden (remembered on this browser); the cards on top total each amount column
 * for everything the filters keep. "Differs" and "Not in the Books" block the month's lock;
 * they are fixed from the document. The client's reviewer or the Owner can tick open sales
 * and purchases to move them to a later period or put them back to unapproved.
 */
export function ApprovedReview({
  clientId,
  side,
  rows,
  canMove = false,
  fyeMonth = 12,
  counts,
  totals,
  deferred = [],
  deferredTotals = {},
  filters,
  kinds,
  search,
  paging,
}: {
  clientId: string;
  side: RegisterSide;
  /** The page shown, already filtered. */
  rows: ApprovedRow[];
  canMove?: boolean;
  fyeMonth?: number;
  /** Books status counts for the period, before the filters. */
  counts: Counts;
  /** Each amount column's total, for everything the filters keep (every page). */
  totals: Record<string, number>;
  /** Moved out of this period to a later one: listed below the register, out of its totals. */
  deferred?: ApprovedRow[];
  deferredTotals?: Record<string, number>;
  /** The Books-status filters as links, the current one marked. */
  filters: { key: Filter; href: string; current: boolean }[];
  /** The document kinds of the stream as links (all, Sales Invoices, 2307s…). */
  kinds: FilterLink[];
  /** The search box: what was typed, and the other filters it keeps. */
  search: { q: string; hidden: Record<string, string>; clear: string | null };
  paging: { page: number; pages: number; shown: number; prev: string | null; next: string | null };
}) {
  const cols = side === "sales" ? SALES_COLS : PURCHASE_COLS;
  const { visible, isShown, toggle, reset } = useColumns(`inbox-register-columns:${side}`, cols);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filter: Filter = filters.find((f) => f.current)?.key ?? "all";
  const tickable = (r: ApprovedRow) => canMove && r.titled && !r.lock;
  const all = rows.filter(tickable);
  const picked = rows.filter((r) => selected.has(r.id) && tickable(r));
  const allOn = all.length > 0 && all.every((r) => selected.has(r.id));
  const toggleRow = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const label: Record<Filter, string> = { all: "All", attention: `Needs attention · ${counts.attention}`, agrees: "Agrees" };
  const cell = (r: ApprovedRow, key: string): ReactNode => {
    const f = r.figures;
    switch (key) {
      case "date":
        return r.date ?? "—";
      case "doc":
        return (
          <>
            <Link href={`/app/documents/${r.id}`} className="font-medium text-button-ghost-foreground hover:underline">{r.label}</Link>
            <p className="text-caption-1-regular text-text-tertiary">
              {r.movedTo ? `Moved to ${r.movedTo.month}${r.movedTo.reason ? `: ${r.movedTo.reason}` : ""}` : r.month}
              {!r.movedTo && r.flags.map((x) => (
                <span key={x.label} title={x.title} className={cx("ms-1", x.tone === "bad" ? "text-text-error-primary" : "text-status-yellow-text")}>{x.label}</span>
              ))}
            </p>
          </>
        );
      case "tin":
        return r.tin ?? "—";
      case "party":
        return <span className="line-clamp-2 min-w-40">{r.party || "—"}</span>;
      case "address":
        return <span className="line-clamp-2 min-w-48 text-text-secondary">{r.address ?? "—"}</span>;
      case "via":
        return r.via;
      case "approved":
        return r.approved;
      case "atc":
        return f.atc ?? "—";
      case "nature":
        return <span className="line-clamp-2 min-w-48">{f.nature ?? "—"}</span>;
      case "rate":
        return f.rate == null ? "—" : `${f.rate}%`;
      case "inBooks": {
        const s = r.inBooks ? BOOKS_STATUS[r.inBooks.status] : null;
        return s && r.inBooks ? (
          <>
            <Badge tone={s.tone}>{s.label}</Badge>
            {r.inBooks.detail && <p className="mt-0.5 min-w-40 text-caption-1-regular text-text-tertiary">{r.inBooks.detail}</p>}
          </>
        ) : (
          <span className="text-text-tertiary">—</span>
        );
      }
      case "open":
        return r.lock ? (
          <span className="inline-flex items-center gap-1.5 text-caption-1-regular text-text-secondary" title={`${r.lock} has been filed`}>
            <RiLockLine aria-hidden className="size-3.5" /> {r.lock} filed
          </span>
        ) : (
          <Link href={`/app/documents/${r.id}`} className="text-caption-1-medium text-button-ghost-foreground hover:underline">Open</Link>
        );
      default:
        return amountText((f as unknown as Record<string, number>)[key] ?? 0);
    }
  };
  const table = (list: ApprovedRow[], ticks: boolean, foot?: Record<string, number>) => (
            <div className="-mx-2 overflow-x-auto px-2">
              <table className="w-full text-body-regular">
                <thead className="text-body-medium text-text-tertiary">
                  <tr>
                    {ticks && (
                      <th scope="col" className="w-8 pb-2 text-start align-bottom">
                        <input
                          type="checkbox"
                          aria-label="Select every open sale and purchase shown"
                          checked={allOn}
                          disabled={all.length === 0}
                          onChange={(e) => setSelected(e.target.checked ? new Set(all.map((r) => r.id)) : new Set())}
                          className="size-4 accent-accent-600"
                        />
                      </th>
                    )}
                    {visible.map((c) => (
                      <th key={c.key} scope="col" className={cx("px-2 pb-2 align-bottom", c.amount || c.key === "open" ? "text-end" : "text-start", c.amount && "whitespace-nowrap")}>
                        {c.key === "open" ? <span className="sr-only">Open</span> : c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t border-separator-border align-top transition-colors duration-150 hover:bg-background-secondary-hover">
                      {ticks && (
                        <td className="py-2 pe-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${r.label}`}
                            checked={selected.has(r.id) && tickable(r)}
                            disabled={!tickable(r)}
                            onChange={(e) => toggleRow(r.id, e.target.checked)}
                            className="size-4 accent-accent-600"
                          />
                        </td>
                      )}
                      {visible.map((c) => (
                        <td
                          key={c.key}
                          className={cx(
                            "px-2 py-2",
                            c.amount ? "text-end whitespace-nowrap tabular-nums text-text-primary" : "text-text-secondary",
                            (c.key === "date" || c.key === "tin" || c.key === "approved" || c.key === "atc" || c.key === "rate") && "whitespace-nowrap tabular-nums",
                            c.key === "doc" && "min-w-40 text-text-primary",
                            c.key === "open" && "text-end whitespace-nowrap",
                          )}
                        >
                          {cell(r, c.key)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                {foot && (
                  <tfoot>
                    <tr className="border-t-2 border-separator-border text-body-medium text-text-primary">
                      {ticks && <td />}
                      {visible.map((c) => (
                        <td key={c.key} className={cx("px-2 py-2", c.amount && "text-end whitespace-nowrap tabular-nums")}>
                          {c.amount ? amountText(foot[c.key] ?? 0) : c.key === "doc" ? "Total" : null}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
  );
  const chip = (current: boolean) =>
    cx(
      "inline-flex min-h-9 items-center rounded-full border px-3 text-caption-1-medium whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
      current ? "border-accent-600 bg-accent-50 text-accent-700" : "border-border-button-default bg-background-primary-default text-text-secondary hover:bg-background-secondary-hover",
    );

  return (
    <div className="space-y-4">
      {counts.total > 0 && <TotalCards cols={visible} totals={totals} count={paging.shown} countLabel={paging.shown === counts.total ? "Approved documents" : `Shown of ${counts.total} approved`} />}
      <Card
        title={side === "sales" ? `Sales register · SLS + SAWT (${paging.shown})` : `Purchases register · SLP + QAP (${paging.shown})`}
        actions={counts.total > 0 ? <ColumnPicker cols={cols} isShown={isShown} toggle={toggle} reset={reset} /> : null}
      >
        {counts.total > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <form role="search" className="flex min-w-60 flex-1 items-center gap-2 sm:max-w-sm">
              {Object.entries(search.hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <label className="flex min-h-9 flex-1 items-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 focus-within:ring-2 focus-within:ring-border-focus-ring">
                <RiSearchLine aria-hidden className="size-4 shrink-0 text-foreground-icon-tertiary" />
                <span className="sr-only">Search by number, name or TIN</span>
                <input name="q" defaultValue={search.q} placeholder="Number, name or TIN" className="w-full bg-transparent text-body-regular text-text-primary outline-none placeholder:text-text-placeholder" />
              </label>
              {search.clear && <Link href={search.clear} className="text-caption-1-medium text-button-ghost-foreground hover:underline">Clear</Link>}
            </form>
            {kinds.length > 2 && (
              <nav aria-label="Kind" className="flex flex-wrap gap-1.5">
                {kinds.map((k) => (
                  <Link key={k.key} href={k.href} aria-current={k.current ? "page" : undefined} className={chip(k.current)}>{k.label}</Link>
                ))}
              </nav>
            )}
            <nav aria-label="In the Books" className="flex flex-wrap gap-1.5">
              {filters.map((f) => (
                <Link key={f.key} href={f.href} aria-current={f.current ? "page" : undefined} className={chip(f.current)}>{label[f.key]}</Link>
              ))}
            </nav>
          </div>
        )}
        {counts.total === 0 ? (
          <p className="text-body-regular text-text-secondary">No approved documents for this period.</p>
        ) : rows.length === 0 ? (
          <p className="text-body-regular text-text-secondary">
            {filter === "attention" && !search.q ? "Nothing needs attention: every approved document here is in the Books with the same figures." : "Nothing matches these filters."}
          </p>
        ) : (
          <>
            {canMove && <MoveBar clientId={clientId} selected={picked.map((r) => ({ id: r.id, month: r.documentMonth, label: r.label, books: r.books }))} approved fyeMonth={fyeMonth} />}
            {table(rows, canMove)}
            {paging.pages > 1 && (
              <nav aria-label="Pages" className="mt-3 flex flex-wrap items-center gap-3">
                {paging.prev ? <Link href={paging.prev} className="text-body-medium text-button-ghost-foreground hover:underline">Previous</Link> : <span className="text-body-regular text-text-tertiary">Previous</span>}
                <span className="text-body-regular text-text-secondary tabular-nums">Page {paging.page} of {paging.pages} · {paging.shown} documents</span>
                {paging.next ? <Link href={paging.next} className="text-body-medium text-button-ghost-foreground hover:underline">Next</Link> : <span className="text-body-regular text-text-tertiary">Next</span>}
              </nav>
            )}
            <p className="mt-3 text-caption-1-regular text-text-tertiary">
              Amounts are net of VAT, as the {side === "sales" ? "SLS reads them; the tax base is the income payment the customer withheld on" : "SLP reads them; the income payment is what the tax was withheld on"}. &ldquo;Differs&rdquo; and &ldquo;Not in the Books&rdquo; keep the month from being locked: open the document and approve it again, or take it back.
            </p>
          </>
        )}
      </Card>
      {deferred.length > 0 && (
        <Card title={`Deferred to a later period (${deferred.length})`}>
          <p className="mb-3 text-body-regular text-text-secondary">
            Moved out of this period as the client asked. They are not in the totals above: each is reported in the month it moved to.
          </p>
          {table(deferred, false, deferredTotals)}
        </Card>
      )}
    </div>
  );
}
