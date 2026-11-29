"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

/** Confirm a Z-reading's machine, date and figures (public.confirm_z_reading). It never posts to the books. */
export async function confirmZReadingAction(documentId: string, figures: Record<string, string>): Promise<{ error?: string; ok?: string }> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("confirm_z_reading", { p_document: documentId, p: figures });
  if (error) return { error: error.message };
  revalidatePath(`/app/documents/${documentId}`);
  return { ok: "Confirmed. The sales register of this machine and day is checked against it." };
}
