"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { RiSearchLine } from "@remixicon/react";
import { Badge, Card } from "@/components/ui";
import { cx } from "@/utils/cx";
import { amountText, ColumnPicker, TotalCards, useColumns, type RegisterColumn } from "./register-kit";

/** One employee's year so far, as the 1604-C alphalist (and their 2316) reads it. Amounts in centavos. */
export interface PayrollRegisterRow {
  id: string;
  /** 1: other than minimum wage earners; 2: MWEs. */
  schedule: 1 | 2;
  name: string;
  tin: string | null;
  nationality: string;
  status: string;
  from: string | null;
  to: string | null;
  reason: string | null;
  substituted: boolean;
  amounts: Record<AlphaKey, number>;
}

type AlphaKey = "c7a" | "c7b" | "c7c" | "c7d" | "c7e" | "c7f" | "c7g" | "c7h" | "c7i" | "c7j" | "c12j" | "c13" | "c14" | "c15a" | "c15b" | "c17a" | "c17b";

/** The columns of taxify's alphalist report (BIR 1604-C Schedules 1 and 2), with their BIR numbers. */
const COLS: RegisterColumn[] = [
  { key: "seq", label: "Seq", group: "Employee" },
  { key: "name", label: "Employee (last, first, middle)", group: "Employee", fixed: true },
  { key: "tin", label: "TIN", group: "Employee" },
  { key: "nationality", label: "Nationality", group: "Employee", optional: true },
  { key: "status", label: "Status", group: "Employee", hint: "(4)" },
  { key: "from", label: "From", group: "Employee", hint: "(5a)" },
  { key: "to", label: "To", group: "Employee", hint: "(5b)" },
  { key: "reason", label: "Reason of separation", group: "Employee", optional: true },
  { key: "c7a", label: "Gross compensation", group: "Present employer", amount: true, hint: "7a" },
  { key: "c7b", label: "13th month & other benefits", group: "Non-taxable", amount: true, hint: "7b" },
  { key: "c7c", label: "De minimis", group: "Non-taxable", amount: true, hint: "7c" },
  { key: "c7d", label: "SSS, PHIC & Pag-IBIG", group: "Non-taxable", amount: true, hint: "7d" },
  { key: "c7e", label: "Salaries & other forms", group: "Non-taxable", amount: true, hint: "7e" },
  { key: "c7f", label: "Total non-taxable", group: "Non-taxable", amount: true, hint: "7f" },
  { key: "c7g", label: "Basic salary", group: "Taxable", amount: true, hint: "7g", optional: true },
  { key: "c7h", label: "13th month & other benefits", group: "Taxable", amount: true, hint: "7h", optional: true },
  { key: "c7i", label: "Salaries & other forms", group: "Taxable", amount: true, hint: "7i", optional: true },
  { key: "c7j", label: "Total taxable (present)", group: "Taxable", amount: true, hint: "7j" },
  { key: "c12j", label: "Taxable, previous employer", group: "Previous employer", amount: true, hint: "12j", optional: true },
  { key: "c15a", label: "Tax withheld, previous employer", group: "Previous employer", amount: true, hint: "15a", optional: true },
  { key: "c13", label: "Total taxable compensation", group: "Tax", amount: true, hint: "13" },
  { key: "c14", label: "Tax due", group: "Tax", amount: true, hint: "14" },
  { key: "c15b", label: "Tax withheld, present employer", group: "Tax", amount: true, hint: "15b" },
  { key: "c17a", label: "Still to withhold", group: "Tax", amount: true, hint: "17a" },
  { key: "c17b", label: "Over-withheld, to refund", group: "Tax", amount: true, hint: "17b" },
  { key: "substituted", label: "Substituted filing", group: "Tax", hint: "(19)", optional: true },
];

const date = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : "—");

/**
 * The approved payroll of the year so far as taxify's alphalist report lays it out: one row
 * per employee with the BIR 2316 figures under their 1604-C column numbers, Schedule 1 and
 * Schedule 2 (MWEs) together or apart. Columns can be shown or hidden; the cards total each
 * amount column shown.
 */
export function PayrollAlphalist({
  rows,
  totals,
  year,
  asOf,
  counts,
  schedules,
  search,
  yearHref,
}: {
  rows: PayrollRegisterRow[];
  totals: Record<string, number>;
  year: number;
  asOf: string;
  counts: { all: number; s1: number; s2: number };
  schedules: { key: string; label: string; href: string; current: boolean }[];
  search: { q: string; hidden: Record<string, string>; clear: string | null };
  yearHref: string;
}) {
  const { visible, isShown, toggle, reset } = useColumns("inbox-register-columns:payroll", COLS);
  const cell = (r: PayrollRegisterRow, i: number, key: string): ReactNode => {
    switch (key) {
      case "seq":
        return i + 1;
      case "name":
        return (
          <>
            <span className="font-medium text-text-primary">{r.name}</span>
            {r.schedule === 2 && <span className="ms-2 inline-block align-middle"><Badge tone="neutral">MWE</Badge></span>}
          </>
        );
      case "tin":
        return r.tin ?? "—";
      case "nationality":
        return r.nationality;
      case "status":
        return r.status;
      case "from":
        return date(r.from);
      case "to":
        return date(r.to);
      case "reason":
        return r.reason ?? "—";
      case "substituted":
        return r.substituted ? "Yes" : "No";
      default:
        return amountText(r.amounts[key as AlphaKey] ?? 0);
    }
  };
  const chip = (current: boolean) =>
    cx(
      "inline-flex min-h-9 items-center rounded-full border px-3 text-caption-1-medium whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
      current ? "border-accent-600 bg-accent-50 text-accent-700" : "border-border-button-default bg-background-primary-default text-text-secondary hover:bg-background-secondary-hover",
    );

  return (
    <div className="space-y-4">
      {counts.all > 0 && <TotalCards cols={visible} totals={totals} count={rows.length} countLabel="Employees" />}
      <Card
        title={`Payroll register · 2316 / alphalist, ${year} (${rows.length})`}
        actions={counts.all > 0 ? <ColumnPicker cols={COLS} isShown={isShown} toggle={toggle} reset={reset} /> : null}
      >
        <p className="mb-4 text-body-regular text-text-secondary">
          Year to date through {asOf}, from the payroll loaded and posted. The full year, the DAT file and each employee&apos;s 2316 are on the{" "}
          <Link href={yearHref} className="text-button-ghost-foreground hover:underline">payroll year page</Link>.
        </p>
        {counts.all > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <form role="search" className="flex min-w-60 flex-1 items-center gap-2 sm:max-w-sm">
              {Object.entries(search.hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <label className="flex min-h-9 flex-1 items-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 focus-within:ring-2 focus-within:ring-border-focus-ring">
                <RiSearchLine aria-hidden className="size-4 shrink-0 text-foreground-icon-tertiary" />
                <span className="sr-only">Search by name, TIN or employee number</span>
                <input name="q" defaultValue={search.q} placeholder="Name, TIN or employee no." className="w-full bg-transparent text-body-regular text-text-primary outline-none placeholder:text-text-placeholder" />
              </label>
              {search.clear && <Link href={search.clear} className="text-caption-1-medium text-button-ghost-foreground hover:underline">Clear</Link>}
            </form>
            <nav aria-label="Schedule" className="flex flex-wrap gap-1.5">
              {schedules.map((s) => (
                <Link key={s.key} href={s.href} aria-current={s.current ? "page" : undefined} className={chip(s.current)}>{s.label}</Link>
              ))}
            </nav>
          </div>
        )}
        {counts.all === 0 ? (
          <p className="text-body-regular text-text-secondary">No payroll posted for {year} yet.</p>
        ) : rows.length === 0 ? (
          <p className="text-body-regular text-text-secondary">Nothing matches these filters.</p>
        ) : (
          <div className="-mx-2 overflow-x-auto px-2">
            <table className="w-full text-body-regular">
              <thead className="text-body-medium text-text-tertiary">
                <tr>
                  {visible.map((c) => (
                    <th key={c.key} scope="col" className={cx("px-2 pb-2 align-bottom", c.amount ? "text-end" : "text-start")}>
                      {c.label}
                      {c.hint && <span className="block text-caption-1-regular text-text-tertiary">{c.hint}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} className="border-t border-separator-border align-top transition-colors duration-150 hover:bg-background-secondary-hover">
                    {visible.map((c) => (
                      <td
                        key={c.key}
                        className={cx(
                          "px-2 py-2",
                          c.amount ? "text-end whitespace-nowrap tabular-nums text-text-primary" : "whitespace-nowrap text-text-secondary",
                          c.key === "name" && "min-w-48 whitespace-normal",
                          (c.key === "tin" || c.key === "from" || c.key === "to" || c.key === "seq") && "tabular-nums",
                        )}
                      >
                        {cell(r, i, c.key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-separator-border text-body-medium text-text-primary">
                  {visible.map((c, j) => (
                    <td key={c.key} className={cx("px-2 py-2", c.amount && "text-end whitespace-nowrap tabular-nums")}>
                      {c.amount ? amountText(totals[c.key] ?? 0) : j === 0 ? "Grand total" : null}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
