"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { RiArrowRightSLine } from "@remixicon/react";
import { Button } from "@/components/base/buttons/button";
import type { Statement } from "@/lib/ledger/statements";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";

/**
 * One financial statement as a table. Staff (`expandable`) can open each FS line down
 * to the accounts behind it, one line at a time or all at once; the accounts add up to
 * the line. Clients get the statement at the FS line level, with nothing to open (the
 * server strips the accounts before they reach this component: clientLevel).
 *
 * "report": the full statement card (Note column, print friendly).
 * "summary": the compact card of the Books Summary, each line linking to its module (`hrefs`).
 *
 * `slots` lines statements up one under another (Owner, December 2026): every amount
 * column takes the same width, and a statement with fewer columns leaves blank slots
 * before its last one, so the balance sheet's "Balance for the year" sits under the
 * profit and loss's "Total" and Q1 to Q3 sit under Q1 to Q3.
 */
export function StatementTable({
  s,
  layout = "report",
  expandable = false,
  title,
  subtitle,
  hrefs,
  slots,
}: {
  s: Statement;
  layout?: "report" | "summary";
  expandable?: boolean;
  /** The card's title; the statement's own when omitted. */
  title?: string;
  subtitle?: string;
  /** Summary: where each line leads, by index (null: no link). */
  hrefs?: (string | null)[];
  /** Amount columns to lay out (at least the statement's own); see above. */
  slots?: number;
}) {
  const openable = expandable ? s.lines.flatMap((l, i) => (l.kind === "line" && l.accounts?.length ? [i] : [])) : [];
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const allOpen = openable.length > 0 && openable.every((i) => open.has(i));
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const report = layout === "report";
  const multi = s.columns.length > 1;
  const width = Math.max(slots ?? 0, s.columns.length);
  const blanks = width - s.columns.length;
  const fixed = slots != null;
  // Amount cells of a statement in line with others: the same width in every table.
  const amountWidth = fixed ? "w-32" : report ? "w-36" : "";
  // Blank slots go just before the last column (an empty cell each).
  const spread = <T,>(cells: T[], blank: (k: number) => T): T[] => (blanks > 0 && cells.length > 0 ? [...cells.slice(0, -1), ...Array.from({ length: blanks }, (_, k) => blank(k)), cells[cells.length - 1]] : cells);

  return (
    <section
      className={cx(
        "min-w-0 rounded-3xl border border-border-button-default bg-background-primary-default p-5",
        report && "break-inside-avoid sm:p-6 print:border-0 print:shadow-none",
      )}
    >
      <div className={cx("flex flex-wrap items-center justify-between gap-x-4 gap-y-1", report ? "mb-4" : "mb-3")}>
        <h2 className="text-title-3-semibold text-text-primary">{title ?? s.title}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {subtitle && <span className="text-caption-1-regular text-text-tertiary">{subtitle}</span>}
          {openable.length > 0 && (
            <Button variant="ghost" size="xs" className="px-2 print:hidden" onClick={() => setOpen(allOpen ? new Set() : new Set(openable))} aria-pressed={allOpen}>
              {allOpen ? "Hide accounts" : "Show accounts"}
            </Button>
          )}
        </div>
      </div>
      <div className={cx("overflow-x-auto", report && "-mx-2")}>
        <table className={cx("w-full text-body-regular", fixed && "table-fixed", report ? (width > 3 ? "min-w-[56rem]" : "min-w-[30rem]") : width > 3 ? "min-w-[44rem]" : "min-w-[24rem]")}>
          {(report || multi) && (
            <thead className={cx("text-caption-1-medium text-text-tertiary", report && "border-b border-separator-border")}>
              <tr>
                <th scope="col" className={cx("text-start", report ? "px-2 py-1.5" : "")}><span className="sr-only">Line</span></th>
                {report && <th scope="col" className="w-12 px-2 py-1.5 text-center">Note</th>}
                {spread(
                  s.columns.map((c, i) => <th key={`${c}-${i}`} scope="col" className={cx("text-end", amountWidth, report ? "px-2 py-1.5" : "py-1 ps-3")}>{c}</th>),
                  (k) => <th key={`blank-${k}`} aria-hidden className={amountWidth} />,
                )}
              </tr>
            </thead>
          )}
          <tbody>
            {s.lines.map((l, i) => {
              const canOpen = openable.includes(i);
              const isOpen = canOpen && open.has(i);
              const href = hrefs?.[i] ?? null;
              const label = href ? <Link href={href} className="text-text-primary hover:underline">{l.label}</Link> : l.label;
              return (
                <Fragment key={`${l.label}-${i}`}>
                  <tr className={cx(l.kind === "subtotal" && "border-t border-separator-border", l.kind === "total" && "border-t-2 border-separator-border")}>
                    <td
                      className={cx(
                        report ? "px-2 py-1" : "py-1.5 pe-3",
                        l.kind === "heading" && (report ? "pt-4 text-body-semibold text-text-primary" : "pt-3 text-body-medium text-text-secondary"),
                        l.kind === "line" && (report ? "ps-6 text-text-secondary" : "ps-3"),
                        l.kind === "subtotal" && "text-body-medium text-text-primary",
                        l.kind === "total" && (report ? "text-body-semibold text-text-primary" : "text-body-medium text-text-primary"),
                      )}
                    >
                      {canOpen ? (
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => toggle(i)}
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} the accounts in ${l.label}`}
                            className="flex size-5 shrink-0 items-center justify-center rounded-md text-foreground-icon-tertiary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring print:hidden"
                          >
                            <RiArrowRightSLine aria-hidden className={cx("size-4 transition-transform duration-150 rtl:-scale-x-100", isOpen && "rotate-90 rtl:rotate-90")} />
                          </button>
                          <span className="min-w-0">{label}</span>
                        </span>
                      ) : (
                        label
                      )}
                    </td>
                    {report && <td className="w-12 px-2 py-1 text-center text-caption-1-regular text-text-tertiary">{l.note ?? ""}</td>}
                    {spread(l.amounts.map((a, j) => (
                      <td
                        key={j}
                        className={cx(
                          "text-end tabular-nums text-text-primary",
                          amountWidth,
                          report ? "px-2 py-1" : "py-1.5 ps-3",
                          l.kind === "total" && (report ? "text-body-semibold" : "text-body-medium"),
                          l.kind === "subtotal" && "text-body-medium",
                        )}
                      >
                        {a == null ? "" : formatAmount(a)}
                      </td>
                    )), (k) => <td key={`blank-${k}`} aria-hidden />)}
                  </tr>
                  {isOpen &&
                    l.accounts!.map((acc) => (
                      <tr key={`${i}-${acc.label}`} className="text-body-2-regular text-text-tertiary">
                        <td className={cx(report ? "px-2 py-0.5 ps-10" : "py-1 ps-7 pe-3")}>{acc.label}</td>
                        {report && <td className="w-12 px-2 py-0.5" />}
                        {spread(acc.amounts.map((a, j) => (
                          <td key={j} className={cx("text-end tabular-nums", amountWidth, report ? "px-2 py-0.5" : "py-1 ps-3")}>{l.amounts[j] == null ? "" : formatAmount(a)}</td>
                        )), (k) => <td key={`blank-${k}`} aria-hidden />)}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
