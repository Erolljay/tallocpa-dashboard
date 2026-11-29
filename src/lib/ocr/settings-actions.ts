"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireOwner } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { submitQueued } from "./batch";

/** Owner: read client uploads in the night's batch, or at once. Switching it off reads what is waiting now. */
export async function setNightlyBatchAction(on: boolean): Promise<{ ok?: true; error?: string }> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("ocr_settings").update({ nightly_batch: on }).eq("id", true).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Only the Owner can change this." };
  if (!on) after(() => submitQueued(supabaseAdmin()).then(() => undefined, () => undefined));
  revalidatePath("/app/settings");
  return { ok: true };
}
