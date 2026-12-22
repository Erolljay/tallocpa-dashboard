"use client";

import { useState } from "react";
import type { Key } from "react-aria-components";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { CATEGORIES, MONTHS, dayOf, deadlinesInMonth, weekday, type Category } from "@/lib/site/tax-calendar-2027";

type Filter = Category | "all";

/**
 * The 2027 deadlines month by month, with a filter by kind of tax. Every month and
 * every deadline is in the server-rendered HTML (the filter starts on "All"), so search
 * engines and visitors without JavaScript see the whole year.
 */
export function TaxCalendar2027() {
  const [filter, setFilter] = useState<Filter>("all");
  const categories = Object.keys(CATEGORIES) as Category[];
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3">
        <p id="filter-label" className="text-body-2-semibold text-text-primary">
          Show
        </p>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <SegmentedControl
            aria-labelledby="filter-label"
            selectedKeys={[filter]}
            onSelectionChange={(keys: Set<Key>) => {
              const next = [...keys][0];
              if (next) setFilter(next as Filter);
            }}
          >
            <SegmentedControlItem id="all">All deadlines</SegmentedControlItem>
            {categories.map((c) => (
              <SegmentedControlItem key={c} id={c}>
                {CATEGORIES[c].label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        {filter !== "all" && <p className="max-w-[68ch] text-body-2-regular text-text-secondary">{CATEGORIES[filter].blurb}</p>}
      </div>

      <nav aria-label="Jump to a month">
        <ul className="flex flex-wrap gap-2">
          {MONTHS.map((m) => (
            <li key={m}>
              <a
                href={`#${m.toLowerCase()}`}
                className="inline-flex rounded-full border border-border-button-default px-3 py-1 text-body-2-medium text-text-secondary outline-none hover:border-border-button-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                {m.slice(0, 3)}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <ol className="flex flex-col gap-12">
        {MONTHS.map((m, i) => {
          const items = deadlinesInMonth(i + 1).filter((d) => filter === "all" || d.category === filter);
          return (
            <li key={m} id={m.toLowerCase()} className="flex scroll-mt-24 flex-col gap-4 border-t border-separator-border pt-6">
              <h3 className="text-title-1-semibold text-text-primary">{m} 2027</h3>
              {items.length === 0 ? (
                <p className="text-body-regular text-text-tertiary">Nothing of this kind is due this month.</p>
              ) : (
                <ul className="flex flex-col divide-y divide-separator-border">
                  {items.map((d) => (
                    <li key={d.key} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-4 py-4 md:grid-cols-[4.5rem_minmax(0,1fr)]">
                      <div className="flex flex-col items-start">
                        <span className="figure text-title-1-semibold text-text-primary">{dayOf(d.date)}</span>
                        <span className="text-caption-1-medium text-text-tertiary">{weekday(d.date).slice(0, 3)}</span>
                      </div>
                      <div className="flex min-w-0 flex-col gap-1">
                        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                          <span className="figure text-body-semibold text-text-primary">{d.code}</span>
                          <span className="text-body-medium text-text-primary">{d.title}</span>
                        </p>
                        <p className="text-body-2-regular text-text-secondary">
                          For {d.period.charAt(0).toLowerCase() + d.period.slice(1)} · {d.who}
                        </p>
                        {d.moved && <p className="text-body-2-medium text-accent-600">{d.moved}.</p>}
                        <details className="group">
                          <summary className="w-fit cursor-pointer rounded-sm text-body-2-medium text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                            Rule and legal basis
                          </summary>
                          <div className="mt-2 flex max-w-[68ch] flex-col gap-1 text-body-2-regular text-text-secondary">
                            <p>{d.rule}</p>
                            <p>
                              <span className="text-text-primary">Basis:</span> {d.basis}
                            </p>
                            {d.note && <p>{d.note}</p>}
                          </div>
                        </details>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
