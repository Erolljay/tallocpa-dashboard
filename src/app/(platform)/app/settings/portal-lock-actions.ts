"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

/** The Owner's two switches for the portal payment lock. */
export async function setPortalLockAction(filedReturns: boolean, statements: boolean): Promise<{ error?: string }> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_portal_payment_lock", { p_filed_returns: Boolean(filedReturns), p_statements: Boolean(statements) });
  if (error) return { error: error.message };
  revalidatePath("/app/settings");
  revalidatePath("/app/collections", "layout");
  revalidatePath("/portal", "layout");
  return {};
}
