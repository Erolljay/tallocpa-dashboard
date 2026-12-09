import Link from "next/link";
import { RiDownloadLine } from "@remixicon/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AnchorButton, Button, Card, Field, Input, LinkButton, Notice } from "@/components/ui";
import { showMonth } from "@/lib/documents/labels";
import { loadItems, monthLocked } from "@/lib/payroll/data";
import { manilaToday } from "@/lib/filings/run";
import { RegisterSubmit } from "./payroll-forms";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month a payroll is usually loaded for: last month, in Manila. */
function lastMonth(): string {
  const [y, m] = manilaToday().slice(0, 7).split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * The payroll register on the Excel upload page, chosen by month, beside the sales and
 * purchases registers. Like every document from a client it is reviewed before it counts:
 * the upload is checked and sent for review as a pending submission, and a reviewer posts
 * it into the month (or returns it) from the payroll month page.
 */
export async function PayrollRegisterTab({ supabase, clientId, month: asked }: { supabase: SupabaseClient; clientId: string; month: string }) {
  const ym = MONTH_RE.test(asked) ? asked : lastMonth();
  const month = `${ym}-01`;
  const [items, locked, pending] = await Promise.all([
    loadItems(supabase, clientId, true),
    monthLocked(supabase, clientId, month),
    supabase.from("payroll_submissions").select("id, file_name, row_count, created_at").eq("client_id", clientId).eq("pay_month", month).eq("status", "pending").order("created_at"),
  ]);
  const waiting = pending.data ?? [];
  const activeItems = items.filter((i) => i.active).length;
  const monthPage = `/app/clients/${clientId}/payroll/month/${ym}`;

  return (
    <Card title={`Payroll register · ${showMonth(month)}`}>
      <div className="space-y-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="kind" value="payroll" />
          <Field label="Payroll month" htmlFor="payroll_month">
            <Input id="payroll_month" name="month" type="month" required defaultValue={ym} className="w-44" />
          </Field>
          <Button type="submit" variant="secondary">Show the month</Button>
        </form>

        <ol className="list-decimal space-y-1 ps-5 text-body-regular text-text-secondary">
          <li>Download the register. It lists this client&apos;s employees by Employee No., with one column for each of the {activeItems} active payslip items.</li>
          <li>Fill one row per employee per payday; several rows for one employee in the month are added together. Columns are matched by header.</li>
          <li>Check the rows. You see a preview of each employee&apos;s pay and withholding; nothing is saved yet.</li>
          <li>Send it for review. A reviewer opens it on the payroll month page and posts it into the month (or returns it). Only then do the figures feed the 1601-C, the 1604-C and the alphalist.</li>
        </ol>

        {waiting.length > 0 && (
          <Notice tone="waiting">
            {waiting.length} register{waiting.length === 1 ? " is" : "s are"} waiting for review for {showMonth(month)}: {waiting.map((w) => `${w.file_name} (${w.row_count} rows)`).join(", ")}.{" "}
            <Link href={monthPage} className="text-button-ghost-foreground underline">Review on the month page</Link>
          </Notice>
        )}

        <div className="flex flex-wrap gap-3">
          <AnchorButton href={`/app/clients/${clientId}/payroll/export?kind=template&month=${ym}`} variant="secondary" download>
            <RiDownloadLine aria-hidden className="size-4" /> Download the {showMonth(month)} register
          </AnchorButton>
          <LinkButton href={monthPage} variant="ghost">Open the month</LinkButton>
        </div>

        {locked && (
          <Notice tone="waiting">
            The 1601-C for {showMonth(month)} is filed. You can still send this register: the reviewer loads it as a late payroll of {showMonth(month)} in the next open month of the year.
          </Notice>
        )}
        <RegisterSubmit key={ym} clientId={clientId} month={month} />
      </div>
    </Card>
  );
}
