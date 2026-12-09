import "server-only";
import { cache } from "react";
import { requireStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

export interface WorkClient {
  id: string;
  name: string;
  code: string;
  status: string;
}

/**
 * The clients a staff member works on (Books, Returns, Year-end): every client for the
 * Owner, the clients assigned to them for anyone else (the client tabs' rule). Archived
 * clients are left out. Read once per request, for the client picker and the entry pages.
 */
export const workClients = cache(async (): Promise<WorkClient[]> => {
  const me = await requireStaff();
  const supabase = await supabaseServer();
  let query = supabase.from("clients").select("id, name, code, status").neq("status", "archived").order("name");
  if (me.staff.role !== "owner") {
    const { data: assigned } = await supabase.from("staff_assignments").select("client_id").eq("user_id", me.userId);
    const ids = [...new Set((assigned ?? []).map((a) => a.client_id as string))];
    if (ids.length === 0) return [];
    query = query.in("id", ids);
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as WorkClient[];
});

/** Whether the signed-in staff member works on any client (the Owner always does). */
export const worksOnClients = cache(async (): Promise<boolean> => {
  const me = await requireStaff();
  if (me.staff.role === "owner") return true;
  const supabase = await supabaseServer();
  const { count } = await supabase.from("staff_assignments").select("client_id", { count: "exact", head: true }).eq("user_id", me.userId);
  return (count ?? 0) > 0;
});
