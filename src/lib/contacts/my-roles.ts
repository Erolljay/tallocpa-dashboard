import "server-only";
import { cache } from "react";
import { roleOf, type ContactRole } from "@/lib/contacts/access";
import { supabaseServer } from "@/lib/supabase/server";

/** The signed-in contact's role in each of their businesses, by client id (RLS: their own links). */
export const myRoles = cache(async (userId: string): Promise<Map<string, ContactRole>> => {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("client_users").select("client_id, access, also_maker").eq("user_id", userId);
  return new Map(((data ?? []) as { client_id: string; access: string; also_maker: boolean }[]).map((r) => [r.client_id, roleOf(r)]));
});
