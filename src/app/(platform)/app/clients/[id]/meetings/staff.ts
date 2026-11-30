import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StaffOption } from "./forms";

/**
 * Who a meeting's task can be given to: active staff who work on the client (assigned to
 * it) and the Owner, as public.create_staff_task requires. Also says whether the signed-in
 * person may accept the client's meetings (the Owner or assigned staff).
 */
export async function meetingStaff(supabase: SupabaseClient, clientId: string, me: { userId: string; isOwner: boolean }): Promise<{ staff: StaffOption[]; canDecide: boolean }> {
  const [{ data: team }, { data: owners }] = await Promise.all([
    supabase.from("staff_assignments").select("user_id, staff_profiles(full_name, active)").eq("client_id", clientId),
    supabase.from("staff_profiles").select("user_id, full_name").eq("role", "owner").eq("active", true),
  ]);
  const rows = (team ?? []) as unknown as { user_id: string; staff_profiles: { full_name: string; active: boolean } | null }[];
  const byId = new Map<string, string>();
  for (const o of (owners ?? []) as { user_id: string; full_name: string }[]) byId.set(o.user_id, o.full_name);
  for (const r of rows) if (r.staff_profiles?.active) byId.set(r.user_id, r.staff_profiles.full_name);
  return {
    staff: [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    canDecide: me.isOwner || rows.some((r) => r.user_id === me.userId),
  };
}
