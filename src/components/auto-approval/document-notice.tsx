import { Notice, peso } from "@/components/ui";
import { reasonLabel } from "@/lib/documents/auto-approve";
import type { supabaseServer } from "@/lib/supabase/server";
import { AutoApprovalCheck } from "./forms";

type Supabase = Awaited<ReturnType<typeof supabaseServer>>;

const when = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });

/**
 * On a document's page: that it was approved and booked automatically, why, and the undo;
 * or, while it waits, why the rule left it for staff. Nothing when the rule never looked at it.
 */
export async function AutoApprovalNotice({ supabase, documentId, status, canAct, locked }: { supabase: Supabase; documentId: string; status: string; canAct: boolean; locked: boolean }) {
  const { data: a } = await supabase
    .from("auto_approvals")
    .select("verdict, reasons, plan, booked_at, sampled, checked_at, taken_back_at, taken_back_reason")
    .eq("document_id", documentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ verdict: string; reasons: string[]; plan: { history?: number; low?: number; high?: number }; booked_at: string | null; sampled: boolean; checked_at: string | null; taken_back_at: string | null; taken_back_reason: string | null }>();
  if (!a) return null;
  if (a.taken_back_at) return <Notice tone="waiting">Booked automatically, then taken back on {when.format(new Date(a.taken_back_at))}: {a.taken_back_reason}</Notice>;
  if (a.booked_at && status === "posted") {
    return (
      <Notice tone={a.checked_at ? "done" : "waiting"}>
        <p>
          Approved and booked automatically on {when.format(new Date(a.booked_at))}. No person approved it.
          {a.checked_at ? " Staff checked it since." : a.sampled ? " It is one of the samples to check against its image." : ""}
        </p>
        <p className="mt-1">
          Why: read clearly, not a duplicate, and staff booked the last {a.plan.history ?? 3} from this supplier or customer the same way
          {a.plan.low != null && a.plan.high != null ? `, for amounts that put the usual range at ${peso.format(a.plan.low)} to ${peso.format(a.plan.high)}` : ""}.
        </p>
        {canAct && !locked && <AutoApprovalCheck documentId={documentId} checked={Boolean(a.checked_at)} />}
      </Notice>
    );
  }
  if (["received", "under_review"].includes(status) && a.verdict === "staff") {
    return <Notice tone="waiting">For you to review: {a.reasons.map(reasonLabel).join("; ")}.</Notice>;
  }
  return null;
}
