import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { loadBills, loadChoices, loadReturns } from "@/lib/approvals/load";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { BillsByPod } from "../bills-by-pod";
import { Choices } from "../choices";
import { ApprovalTabs } from "../tabs";

/** Owner → Approvals: the bills waiting for the Owner, by pod (migration 20270209000002). */
export default function BillsApprovalsPage() {
  return (
    <>
      <PageHeader title="Approvals" description="By pod: open the exceptions, then approve the rest together." />
      <Suspense fallback={<Skeleton rows={8} />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const me = await requireOwner();
  const supabase = await supabaseServer();
  const [returns, bills, choices] = await Promise.all([loadReturns(supabase), loadBills(supabase), loadChoices(supabase)]);
  return (
    <>
      <ApprovalTabs active="bills" returns={returns.rows.length} bills={bills.rows.filter((b) => !b.returned_at).length} />
      <div className="space-y-6">
        {bills.error && <Notice tone="blocked">Could not load the bills: {bills.error}</Notice>}
        <Choices key={String(choices.bills.saved)} kind="bills" rules={choices.bills} keyClients={choices.keyClients} otherClients={choices.otherClients} />
        <BillsByPod rows={bills.rows} ownerId={me.userId} ready={choices.bills.saved} />
      </div>
    </>
  );
}
