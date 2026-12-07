import { currentClientStatuses } from "@/lib/clients/labels";
import { STREAMS } from "@/lib/documents/labels";
import { supabaseServer } from "@/lib/supabase/server";
import { getIdentity } from "@/lib/auth";

/** Every document type the Inbox lists, across its four streams. */
const INBOX_TYPES = Object.values(STREAMS).flatMap((s) => [...s.types]);

/**
 * How much waits in the Inbox for the signed-in staff member, counted as the Inbox
 * page counts it with no client or period picked: documents waiting for approval,
 * payroll registers sent in the Tallo template, and Excel files waiting for review,
 * for current clients (every one for the Owner, the assigned ones for staff).
 * Shown beside Inbox → Pending in the sidebar. Null when it cannot be read.
 */
export async function inboxPendingCount(): Promise<number | null> {
  const me = await getIdentity();
  if (!me.staff) return null;
  const supabase = await supabaseServer();
  const owner = me.staff.role === "owner";
  const [{ data: clientRows, error }, { data: assignments }] = await Promise.all([
    supabase.from("clients").select("id").in("status", currentClientStatuses),
    owner ? Promise.resolve({ data: null }) : supabase.from("staff_assignments").select("client_id").eq("user_id", me.userId),
  ]);
  if (error) return null;
  const mine = new Set((assignments ?? []).map((a) => a.client_id));
  const ids = (clientRows ?? []).map((c) => c.id).filter((id) => owner || mine.has(id));
  if (ids.length === 0) return 0;

  const [docs, subs, files] = await Promise.all([
    supabase.from("documents").select("id", { count: "exact", head: true }).in("client_id", ids).in("doc_type", INBOX_TYPES).in("status", ["received", "under_review"]),
    supabase.from("payroll_submissions").select("id", { count: "exact", head: true }).in("client_id", ids).eq("status", "pending"),
    supabase.from("batch_uploads").select("id", { count: "exact", head: true }).in("client_id", ids).in("status", ["waiting_review", "posting"]),
  ]);
  if (docs.error || subs.error || files.error) return null;
  return (docs.count ?? 0) + (subs.count ?? 0) + (files.count ?? 0);
}
