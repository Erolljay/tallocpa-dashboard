"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { industryName } from "@/lib/clients/industries";
import { supabaseServer } from "@/lib/supabase/server";

export type IndustryState = { ok?: string; error?: string };

function refresh() {
  revalidatePath("/app/settings/industries");
  revalidatePath("/app/clients", "layout");
}

/** The Owner adds an industry to the list clients are classified from (docs/SECOND-MEMORY.md §10.1). */
export async function addIndustryAction(_: IndustryState, form: FormData): Promise<IndustryState> {
  await requireOwner();
  const name = industryName(form.get("name"));
  if ("error" in name) return { error: name.error };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("industries").insert({ name: name.value });
  if (error) return { error: error.code === "23505" ? `${name.value} is already on the list.` : `Could not add the industry: ${error.message}` };
  refresh();
  return { ok: `${name.value} added.` };
}

/** Renames an industry, or takes it off / puts it back on the list. Clients keep it either way. */
export async function updateIndustryAction(id: string, _: IndustryState, form: FormData): Promise<IndustryState> {
  await requireOwner();
  const name = industryName(form.get("name"));
  if ("error" in name) return { error: name.error };
  const supabase = await supabaseServer();
  const { error } = await supabase.from("industries").update({ name: name.value, active: form.get("active") === "on" }).eq("id", id);
  if (error) return { error: error.code === "23505" ? `${name.value} is already on the list.` : `Could not save: ${error.message}` };
  refresh();
  return { ok: "Saved." };
}
