"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Pick } from "@/components/books/pick";
import { Button, Input, Select } from "@/components/ui";
import { PERIODS, type PeriodKey } from "./period";

/**
 * Header client picker: type part of a name and the list narrows to the matching
 * clients; "All clients" is the first row. Picking one opens the Inbox for that
 * client only, keeping the stream tab, view, period and sort; the page number goes.
 *
 * It follows the URL (`value` comes from ?client), so opening a client from the
 * client list shows that client here too. The old dropdown kept its first value, so
 * after such a click it still read "All clients", and the period filter then sent
 * an empty client and showed every client's documents again.
 *
 * The hidden input keeps the client in the period filter form (by `form` id).
 */
export function ClientSelect({ form, value, clients }: { form: string; value: string; clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams();
  const open = (id: string | null) => {
    if ((id ?? "") === value) return;
    const p = new URLSearchParams(search.toString());
    for (const k of ["client", "page", "show"]) p.delete(k);
    if (id) p.set("client", id);
    const q = p.toString();
    router.push(q ? `${path}?${q}` : path);
  };
  return (
    <div className="w-72 max-w-full">
      <Pick
        id="doc-client"
        ariaLabel="Client"
        value={value || null}
        onChange={open}
        options={clients.map((c) => ({ id: c.id, label: c.name }))}
        noneLabel="All clients"
        placeholder="Search clients…"
      />
      <input type="hidden" name="client" form={form} value={value} />
    </div>
  );
}

/** Period filter: a preset applies at once; Custom shows a month range and an Apply button. */
export function PeriodFilter({ period, from, to }: { period: PeriodKey; from: string; to: string }) {
  const [custom, setCustom] = useState(period === "custom");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-48">
        <label htmlFor="doc-period" className="mb-1.5 block text-body-medium text-text-primary">Filter by period</label>
        <Select
          id="doc-period"
          name="period"
          defaultValue={period}
          onChange={(e) => {
            const isCustom = e.currentTarget.value === "custom";
            setCustom(isCustom);
            if (!isCustom) e.currentTarget.form?.requestSubmit();
          }}
        >
          {Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </div>
      {custom && (
        <>
          <div className="w-44">
            <label htmlFor="doc-from" className="mb-1.5 block text-body-medium text-text-primary">From</label>
            <Input id="doc-from" name="from" type="month" defaultValue={from} required />
          </div>
          <div className="w-44">
            <label htmlFor="doc-to" className="mb-1.5 block text-body-medium text-text-primary">To</label>
            <Input id="doc-to" name="to" type="month" defaultValue={to} required />
          </div>
          <Button type="submit" variant="secondary">Apply</Button>
        </>
      )}
    </div>
  );
}
