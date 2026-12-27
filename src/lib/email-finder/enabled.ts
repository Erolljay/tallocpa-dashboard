import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { emailFinderEnv, type EmailFinderEnv } from "@/lib/env";

/**
 * The clients the expense finder is on for, and how they can connect; null when it is not
 * set up or on for none of them. Asked on its own, so a page never breaks on it.
 */
export async function emailFinderFor(db: SupabaseClient, clientIds: string[]): Promise<{ env: EmailFinderEnv; ids: string[] } | null> {
  const env = emailFinderEnv();
  if (!env || clientIds.length === 0) return null;
  const { data } = await db.from("clients").select("id").in("id", clientIds).eq("email_finder_enabled", true);
  const ids = ((data ?? []) as { id: string }[]).map((c) => c.id);
  return ids.length ? { env, ids } : null;
}
