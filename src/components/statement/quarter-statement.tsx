"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { RiArrowRightSLine } from "@remixicon/react";
import { Button } from "@/components/ui";
import type { QuarterStatement } from "@/lib/ledger/quarter-view";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";

/**
 * One statement in fixed quarter columns (Q1 | Q2 | Q3 | Q4, and the year to date on the
 * profit and loss). Staff (`drill`) open each FS line down to the accounts behind it;
 * the client's copy has no accounts, so it shows the FS lines only. `links`: FS line
 * label → where it leads in the Books (staff).
 */
export function QuarterStatementCard({ statement, subtitle, drill = false, links }: { statement: QuarterStatement; subtitle?: string; drill?: boolean; links?: Record<string, string> }) {
  const openable = drill ? statement.lines.map((l, i) => (l.accounts?.length ? i : -1)).filter((i) => i >= 0) : [];
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const allOpen = openable.length > 0 && openable.every((i) => open.has(i));
  const toggle = (i: number) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    return next;
  });
  const cols = statement.columns.length;
  const last = cols - 1;
  // The year to date column on the profit and loss stands apart from the quarters.
  const ytd = statement.columns[last] === "Year to date" || statement.columns[last] === "Total";
  const amountCell = (a: number | null, j: number, strong: boolean) => (
    <td key={j} className={cx("w-32 py-1.5 ps-3 text-end tabular-nums", a == null ? "text-text-placeholder" : "text-text-primary", strong && "text-body-medium", ytd && j === last && "border-s border-separator-border")}>
      {a == null ? "–" : formatAmount(a)}
    </td>
  );

  return (
    <section className="min-w-0 rounded-3xl border border-border-button-default bg-background-primary-default p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-title-3-semibold text-text-primary">{statement.title}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {subtitle && <span className="text-caption-1-regular text-text-tertiary">{subtitle}</span>}
          {openable.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setOpen(allOpen ? new Set() : new Set(openable))} className="print:hidden">
              {allOpen ? "Hide accounts" : "Show accounts"}
            </Button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className={cx("w-full text-body-regular", cols > 4 ? "min-w-[44rem]" : "min-w-[38rem]")}>
          <thead className="text-caption-1-medium text-text-tertiary">
            <tr>
              <th scope="col"><span className="sr-only">Line</span></th>
              {statement.columns.map((c, j) => (
                <th key={c} scope="col" className={cx("w-32 py-1 ps-3 text-end", ytd && j === last && "border-s border-separator-border")}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {statement.lines.map((l, i) => {
              const canOpen = drill && !!l.accounts?.length;
              const isOpen = canOpen && open.has(i);
              const href = l.kind === "line" ? links?.[l.label] : undefined;
              const strong = l.kind !== "line" && l.kind !== "heading";
              return (
                <Fragment key={`${l.label}-${i}`}>
                  <tr className={cx(l.kind === "total" && "border-t-2 border-separator-border", l.kind === "subtotal" && "border-t border-separator-border")}>
                    <td className={cx("py-1.5 pe-3", l.kind === "heading" ? "pt-3 text-body-medium text-text-secondary" : l.kind === "line" ? "ps-3 text-text-primary" : "text-body-medium text-text-primary")}>
                      <span className="flex items-center gap-1">
                        {canOpen ? (
                          <button
                            type="button"
                            onClick={() => toggle(i)}
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? "Hide" : "Show"} the accounts in ${l.label}`}
                            className="-ms-1.5 rounded-md p-0.5 text-foreground-icon-tertiary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring print:hidden"
                          >
                            <RiArrowRightSLine aria-hidden className={cx("size-4 transition-transform duration-150 rtl:-scale-x-100", isOpen && "rotate-90 rtl:rotate-90")} />
                          </button>
                        ) : drill && l.kind === "line" ? (
                          <span aria-hidden className="-ms-1.5 inline-block size-5" />
                        ) : null}
                        {href ? <Link href={href} className="hover:underline">{l.label}</Link> : l.label}
                      </span>
                    </td>
                    {l.amounts.map((a, j) => (l.kind === "heading" ? <td key={j} className={cx(ytd && j === last && "border-s border-separator-border")} /> : amountCell(a, j, strong)))}
                  </tr>
                  {isOpen &&
                    l.accounts!.map((acc) => (
                      <tr key={acc.label} className="bg-background-secondary-default">
                        <td className="py-1 ps-10 pe-3 text-body-2-regular text-text-secondary">{acc.label}</td>
                        {acc.amounts.map((a, j) => (
                          <td key={j} className={cx("w-32 py-1 ps-3 text-end text-body-2-regular tabular-nums", a == null ? "text-text-placeholder" : "text-text-secondary", ytd && j === last && "border-s border-separator-border")}>
                            {a == null ? "–" : formatAmount(a)}
                          </td>
                        ))}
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
