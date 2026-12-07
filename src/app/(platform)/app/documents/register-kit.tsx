"use client";

import { useEffect, useState } from "react";
import { RiLayoutColumnLine } from "@remixicon/react";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import { Dropdown, DropdownDivider, DropdownGroup, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/base/dropdown/dropdown";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";

/**
 * The pieces every Approved register shares (sales SLS + SAWT, purchases SLP + QAP,
 * payroll 2316 / alphalist): columns staff can show or hide, remembered on this
 * browser, and a card on top with the total of each amount column shown.
 */
export interface RegisterColumn {
  key: string;
  label: string;
  /** The heading the column sits under in the chooser ("SLS", "SAWT", "Books"). */
  group: string;
  /** An amount: right-aligned, totalled in the cards. */
  amount?: boolean;
  /** Hidden until picked. */
  optional?: boolean;
  /** Always shown (the document itself); not in the chooser. */
  fixed?: boolean;
  /** A short note under the heading (the BIR column number, "7a = 7f + 7j"). */
  hint?: string;
}

const defaults = (cols: RegisterColumn[]) => cols.filter((c) => !c.optional).map((c) => c.key);

/** The columns shown: the defaults, then this browser's own pick once it has loaded. */
export function useColumns(storageKey: string, cols: RegisterColumn[]) {
  const [shown, setShown] = useState<string[]>(() => defaults(cols));
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as string[] | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's saved pick, read after hydration
      if (Array.isArray(saved)) setShown(saved.filter((k) => cols.some((c) => c.key === k)));
    } catch {
      // A bad saved value: keep the defaults.
    }
    // The column list is fixed per register; only the key matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  const save = (next: string[]) => {
    setShown(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Private mode: the pick lasts for the visit.
    }
  };
  const visible = cols.filter((c) => c.fixed || shown.includes(c.key));
  return {
    visible,
    isShown: (key: string) => shown.includes(key),
    toggle: (key: string, on: boolean) => save(on ? [...shown.filter((k) => k !== key), key] : shown.filter((k) => k !== key)),
    reset: () => {
      setShown(defaults(cols));
      try {
        window.localStorage.removeItem(storageKey);
      } catch {}
    },
  };
}

/** The "Columns" menu: a checkbox per column, grouped as the BIR lists group them. */
export function ColumnPicker({ cols, isShown, toggle, reset }: { cols: RegisterColumn[]; isShown: (k: string) => boolean; toggle: (k: string, on: boolean) => void; reset: () => void }) {
  const groups = [...new Set(cols.filter((c) => !c.fixed).map((c) => c.group))];
  return (
    <Dropdown>
      <DropdownTrigger className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border-button-default bg-background-primary-default px-3 text-caption-1-medium text-text-secondary transition-colors duration-150 hover:bg-background-secondary-hover">
        <RiLayoutColumnLine aria-hidden className="size-4 text-foreground-icon-tertiary" />
        Columns
      </DropdownTrigger>
      <DropdownPopover aria-label="Columns to show" placement="bottom end" className="max-h-[70vh] w-72 overflow-y-auto">
        {groups.map((g, i) => (
          <div key={g} className="contents">
            {i > 0 && <DropdownDivider />}
            <DropdownGroup label={g}>
              {cols
                .filter((c) => !c.fixed && c.group === g)
                .map((c) => (
                  <Checkbox key={c.key} size="sm" isSelected={isShown(c.key)} onChange={(on) => toggle(c.key, on)} className="rounded-lg px-2 py-1.5 hover:bg-background-secondary-hover">
                    {c.label}
                    {c.hint && <span className="ms-1 text-text-tertiary">{c.hint}</span>}
                  </Checkbox>
                ))}
            </DropdownGroup>
          </div>
        ))}
        <DropdownDivider />
        <DropdownItem onSelect={reset}>Reset to the default columns</DropdownItem>
      </DropdownPopover>
    </Dropdown>
  );
}

/** A card per amount column shown, with its total for everything the filters keep (every page). */
export function TotalCards({ cols, totals, count, countLabel }: { cols: RegisterColumn[]; totals: Record<string, number>; count: number; countLabel: string }) {
  const amounts = cols.filter((c) => c.amount);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
      <div className="rounded-2xl border border-border-button-default bg-background-primary-default px-4 py-3">
        <p className="text-caption-1-regular text-text-secondary">{countLabel}</p>
        <p className="mt-1 text-title-3-semibold tabular-nums text-text-primary">{count}</p>
      </div>
      {amounts.map((c) => (
        <div key={c.key} className="rounded-2xl border border-border-button-default bg-background-primary-default px-4 py-3">
          <p className="truncate text-caption-1-regular text-text-secondary" title={c.label}>
            {c.label}
            {c.hint && <span className="ms-1 text-text-tertiary">{c.hint}</span>}
          </p>
          <p className={cx("mt-1 truncate text-headline-medium tabular-nums", (totals[c.key] ?? 0) < 0 ? "text-text-error-primary" : "text-text-primary")}>{formatAmount(totals[c.key] ?? 0)}</p>
        </div>
      ))}
    </div>
  );
}

/** An amount cell's text: blank-looking dash for zero. */
export const amountText = (c: number) => (c === 0 ? "—" : formatAmount(c));
