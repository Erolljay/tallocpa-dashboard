"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Input, LinkButton } from "@/components/ui";
import { BOOKS_VIEW_COOKIE, type BooksView, type PeriodChoice } from "@/lib/books/ui";

/**
 * The period in the Books header: Month, Q1 to Q4 of the taxable year, YTD or Total
 * (the whole taxable year), kept for every Books page, then previous / next or pick a
 * month. In a quarter the arrows move a quarter, in Total a year; the month picked
 * chooses the quarter or the year, or where the year to date ends. Moves to the same
 * module with ?month=YYYY-MM&view= (other query kept as given in `query`).
 */
export function MonthSelect({
  path, month, min, query, prevHref, nextHref, view, label, choices = [], selected = "month",
}: { path: string; month: string; min: string; query: string; prevHref: string | null; nextHref: string; view: BooksView; label: string; choices?: PeriodChoice[]; selected?: PeriodChoice["key"] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (m: string, v: BooksView = view) => {
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    const q = new URLSearchParams(query);
    q.set("month", m);
    q.set("view", v);
    start(() => router.push(`${path}?${q.toString()}`));
  };
  const choose = (c: PeriodChoice) => {
    try {
      document.cookie = `${BOOKS_VIEW_COOKIE}=${c.view}; path=/app/clients; max-age=31536000; samesite=lax`;
    } catch {
      // The URL still carries the view.
    }
    go(c.month, c.view);
  };
  const unit = view === "quarter" ? "quarter" : view === "total" ? "year" : "month";
  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pending || undefined}>
      <SegmentedControl
        aria-label="Period"
        selectedKeys={[selected]}
        onSelectionChange={(keys) => {
          const c = choices.find((x) => x.key === [...keys][0]);
          if (c && c.key !== selected) choose(c);
        }}
      >
        {choices.map((c) => <SegmentedControlItem key={c.key} id={c.key} isDisabled={c.disabled}>{c.label}</SegmentedControlItem>)}
      </SegmentedControl>
      <div className="flex items-center gap-1.5">
        {prevHref ? (
          <LinkButton href={prevHref} variant="secondary" size="sm" aria-label={`Previous ${unit}`} className="px-1.5">
            <RiArrowLeftSLine aria-hidden className="size-4 rtl:-scale-x-100" />
          </LinkButton>
        ) : null}
        <label htmlFor="books-month" className="sr-only">{view === "ytd" ? "Year to date, up to the end of" : view === "quarter" ? "A month in the quarter" : view === "total" ? "A month in the year" : "Month"}</label>
        <Input id="books-month" type="month" value={month} min={min} onChange={(e) => go(e.target.value)} className="w-40 tabular-nums" />
        <LinkButton href={nextHref} variant="secondary" size="sm" aria-label={`Next ${unit}`} className="px-1.5">
          <RiArrowRightSLine aria-hidden className="size-4 rtl:-scale-x-100" />
        </LinkButton>
      </div>
      {view !== "month" && <span className="text-caption-1-regular text-text-tertiary">{label}</span>}
    </div>
  );
}
