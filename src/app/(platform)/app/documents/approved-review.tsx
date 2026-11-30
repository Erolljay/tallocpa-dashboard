"use client";

import Link from "next/link";
import { useState } from "react";
import { RiLockLine } from "@remixicon/react";
import { Badge, Card } from "@/components/ui";
import { BOOKS_STATUS, statusCounts, type BooksStatus } from "@/lib/documents/books-status";
import { cx } from "@/utils/cx";
import { MoveBar } from "./move-bar";

export interface ApprovedRow {
  id: string;
  approved: string;
  label: string;
  party: string;
  /** The review month shown, and its flags. */
  month: string;
  flags: { label: string; title?: string; tone: "warn" | "bad" }[];
  /** The month it is reported in ("YYYY-MM-01"). */
  documentMonth: string;
  total: string;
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
  vat: string;
  withheld: string;
  /** Its place in the Books (document_books_status); null when it could not be read. */
  inBooks: { status: BooksStatus; detail: string } | null;
}

type Filter = "all" | "attention" | "agrees";

/**
 * Approved documents of one stream, newest first: what each document says and whether the
 * Books carry the same figures. "Differs" and "Not in the Books" block the month's lock;
 * they are fixed from the document. The client's reviewer or the Owner can tick open sales
 * and purchases to move them to a later period or put them back to unapproved.
 */
export function ApprovedReview({ clientId, rows, canMove = false, fyeMonth = 12 }: { clientId: string; rows: ApprovedRow[]; canMove?: boolean; fyeMonth?: number }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const counts = statusCounts(rows.map((r) => r.inBooks?.status ?? null));
  const shown = rows.filter((r) => {
    const s = r.inBooks?.status;
    if (filter === "attention") return Boolean(s && BOOKS_STATUS[s].attention);
    if (filter === "agrees") return s === "agrees" || s === "matched" || s === "in_books";
    return true;
  });
  const tickable = (r: ApprovedRow) => canMove && r.titled && !r.lock;
  const all = shown.filter(tickable);
  const picked = rows.filter((r) => selected.has(r.id) && tickable(r));
  const allOn = all.length > 0 && all.every((r) => selected.has(r.id));
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const tiles: [string, number, string][] = [
    ["Approved", counts.total, "text-text-primary"],
    ["Agree with the Books", counts.agrees, "text-status-lime-text"],
    ["Differ", counts.differs, counts.differs ? "text-status-rose-text" : "text-text-primary"],
    ["Not in the Books", counts.notInBooks, counts.notInBooks ? "text-status-yellow-text" : "text-text-primary"],
  ];
  const filters: [Filter, string][] = [["all", "All"], ["attention", `Needs attention · ${counts.attention}`], ["agrees", "Agrees"]];

  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tiles.map(([label, n, tone]) => (
            <div key={label} className="rounded-2xl border border-border-button-default bg-background-primary-default px-4 py-3">
              <p className="text-caption-1-regular text-text-secondary">{label}</p>
              <p className={cx("mt-1 text-title-3-semibold tabular-nums", tone)}>{n}</p>
            </div>
          ))}
        </div>
      )}
      <Card
        title={`Approved documents (${rows.length})`}
        actions={
          rows.length > 0 ? (
            <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
              {filters.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={cx(
                    "min-h-9 rounded-full border px-3 text-caption-1-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                    filter === k ? "border-accent-600 bg-accent-50 text-accent-700" : "border-border-button-default bg-background-primary-default text-text-secondary hover:bg-background-secondary-hover",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        {rows.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No approved documents for this period.</p>
        ) : shown.length === 0 ? (
          <p className="text-body-regular text-text-secondary">
            {filter === "attention" ? "Nothing needs attention: every approved document here is in the Books with the same figures." : "None to show."}
          </p>
        ) : (
          <>
            {canMove && <MoveBar clientId={clientId} selected={picked.map((r) => ({ id: r.id, month: r.documentMonth, label: r.label, books: r.books }))} approved fyeMonth={fyeMonth} />}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-body-regular">
                <thead className="text-start text-body-medium text-text-tertiary">
                  <tr>
                    {canMove && (
                      <th scope="col" className="w-8 pb-2 text-start">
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
                    <th scope="col" className="pb-2 text-start">Date</th>
                    <th scope="col" className="pb-2 text-start">Document</th>
                    <th scope="col" className="pb-2 text-end">Amount</th>
                    <th scope="col" className="pb-2 text-end">VAT</th>
                    <th scope="col" className="pb-2 text-end">Withheld</th>
                    <th scope="col" className="pb-2 ps-4 text-start">In the Books</th>
                    <th scope="col" className="pb-2 ps-4 text-end"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const s = r.inBooks ? BOOKS_STATUS[r.inBooks.status] : null;
                    return (
                      <tr key={r.id} className="border-t border-separator-border transition-colors duration-150 hover:bg-background-secondary-hover">
                        {canMove && (
                          <td className="py-2 pe-2">
                            <input
                              type="checkbox"
                              aria-label={`Select ${r.label}`}
                              checked={selected.has(r.id) && tickable(r)}
                              disabled={!tickable(r)}
                              onChange={(e) => toggle(r.id, e.target.checked)}
                              className="size-4 accent-accent-600"
                            />
                          </td>
                        )}
                        <td className="py-2 pe-4 whitespace-nowrap tabular-nums text-text-secondary">{r.date ?? "—"}</td>
                        <td className="py-2 pe-4">
                          <Link href={`/app/documents/${r.id}`} className="font-medium text-button-ghost-foreground hover:underline">{r.label}</Link>
                          <p className="max-w-64 truncate text-caption-1-regular text-text-secondary">{r.party}</p>
                          <p className="text-caption-1-regular text-text-tertiary">
                            {r.via} · {r.month}
                            {r.flags.map((f) => (
                              <span key={f.label} title={f.title} className={cx("ms-1", f.tone === "bad" ? "text-text-error-primary" : "text-status-yellow-text")}>{f.label}</span>
                            ))}
                          </p>
                        </td>
                        <td className="amount py-2 pe-4 text-end tabular-nums text-text-primary">{r.total}</td>
                        <td className="py-2 pe-4 text-end tabular-nums text-text-secondary">{r.vat}</td>
                        <td className="py-2 pe-4 text-end tabular-nums text-text-secondary">{r.withheld}</td>
                        <td className="py-2 ps-4">
                          {s && r.inBooks ? (
                            <>
                              <Badge tone={s.tone}>{s.label}</Badge>
                              {r.inBooks.detail && <p className="mt-0.5 text-caption-1-regular text-text-tertiary">{r.inBooks.detail}</p>}
                            </>
                          ) : (
                            <span className="text-text-tertiary">—</span>
                          )}
                        </td>
                        <td className="py-2 ps-4 text-end">
                          {r.lock ? (
                            <span className="inline-flex items-center gap-1.5 text-caption-1-regular text-text-secondary" title={`${r.lock} has been filed`}>
                              <RiLockLine aria-hidden className="size-3.5" /> {r.lock} filed
                            </span>
                          ) : (
                            <Link href={`/app/documents/${r.id}`} className="text-caption-1-medium text-button-ghost-foreground hover:underline">Open</Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-caption-1-regular text-text-tertiary">
              &ldquo;Differs&rdquo; and &ldquo;Not in the Books&rdquo; keep the month from being locked: open the document and approve it again, or take it back.
            </p>
          </>
        )}
      </Card>
    </div>
  );
}
