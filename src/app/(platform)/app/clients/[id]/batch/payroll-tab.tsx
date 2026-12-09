import Link from "next/link";
import { RiDownloadLine } from "@remixicon/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, Field, Input, LinkButton, Notice } from "@/components/ui";
import { showMonth } from "@/lib/documents/labels";
import { loadItems, monthLocked } from "@/lib/payroll/data";
import { carryChoices } from "@/lib/payroll/periods";
import { manilaToday } from "@/lib/filings/run";
import { RegisterUpload } from "../payroll/forms";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month a payroll is usually loaded for: last month, in Manila. */
function lastMonth(): string {
  const [y, m] = manilaToday().slice(0, 7).split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * The payroll register on the Excel upload page: the same monthly register as the
 * payroll month page (download, check the rows, save into the month), chosen by month
 * here so payroll sits beside the sales and purchases registers.
 */
export async function PayrollRegisterTab({ supabase, clientId, month: asked }: { supabase: SupabaseClient; clientId: string; month: string }) {
  const ym = MONTH_RE.test(asked) ? asked : lastMonth();
  const month = `${ym}-01`;
  const [items, locked, pending] = await Promise.all([
    loadItems(supabase, clientId, true),
    monthLocked(supabase, clientId, month),
    supabase.from("payroll_submissions").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("pay_month", month).eq("status", "pending"),
  ]);
  // Earlier months of the year whose 1601-C is filed: their late payroll is loaded here as its own run.
  const filedBefore = locked ? [] : await Promise.all(carryChoices(month).slice(0, 3).map(async (m) => ((await monthLocked(supabase, clientId, m)) ? m : null)));
  const lateMonths = filedBefore.filter((m): m is string => m != null).map((m) => ({ month: m, label: showMonth(m) }));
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
          <li>Check the rows. You see a preview of each employee&apos;s pay and withholding before anything is saved.</li>
          <li>Save it into the month. The figures feed the 1601-C, the 1604-C and the alphalist; new names are added as employees whose details you complete on the Payroll page.</li>
        </ol>

        {(pending.count ?? 0) > 0 && (
          <Notice tone="waiting">
            The client sent {pending.count} register{pending.count === 1 ? "" : "s"} for {showMonth(month)} from the portal.{" "}
            <Link href={monthPage} className="text-button-ghost-foreground underline">Review on the month page</Link>
          </Notice>
        )}

        <div className="flex flex-wrap gap-3">
          <LinkButton href={`/app/clients/${clientId}/payroll/export?kind=template&month=${ym}`} variant="secondary" prefetch={false}>
            <RiDownloadLine aria-hidden className="size-4" /> Download the {showMonth(month)} register
          </LinkButton>
          <LinkButton href={monthPage} variant="ghost">Open the month</LinkButton>
        </div>

        {locked ? (
          <Notice tone="done">
            The 1601-C for {showMonth(month)} is filed: this month&rsquo;s payroll is locked. Load a late payroll of {showMonth(month)} in a later month of the same year, or amend the 1601-C.
          </Notice>
        ) : (
          <RegisterUpload key={ym} clientId={clientId} month={month} lateMonths={lateMonths} />
        )}
      </div>
    </Card>
  );
}
