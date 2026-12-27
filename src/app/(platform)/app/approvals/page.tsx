import { Suspense } from "react";
import { Notice, PageHeader, Skeleton } from "@/components/ui";
import { loadBills, loadChoices, loadReturns } from "@/lib/approvals/load";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { ReturnsByPod } from "./returns-by-pod";
import { Choices } from "./choices";
import { ApprovalTabs } from "./tabs";

/** Owner → Approvals: the returns waiting for the Owner, by pod (migration 20270209000002). */
export default function ReturnsApprovalsPage() {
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
      <ApprovalTabs active="returns" returns={returns.rows.length} bills={bills.rows.filter((b) => !b.returned_at).length} />
      <div className="space-y-6">
        {returns.error && <Notice tone="blocked">Could not load the returns: {returns.error}</Notice>}
        <Choices key={String(choices.returns.saved)} kind="returns" rules={choices.returns} keyClients={choices.keyClients} otherClients={choices.otherClients} />
        <ReturnsByPod rows={returns.rows} ownerId={me.userId} ready={choices.returns.saved} />
      </div>
    </>
  );
}
