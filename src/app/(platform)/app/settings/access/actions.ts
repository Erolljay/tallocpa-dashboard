"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CLIENT_SCOPES, isLevel, MODULE_KEYS, type AccessLevel } from "@/lib/access/modules";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

export type AccessState = { error?: string; ok?: string };

/** {module: level} from fields named `<prefix><module>`; an empty value is left out (or null when `keepEmpty`). */
function levelsFrom(form: FormData, prefix: string, keepEmpty: boolean): Record<string, AccessLevel | null> | null {
  const out: Record<string, AccessLevel | null> = {};
  for (const key of MODULE_KEYS) {
    const v = form.get(`${prefix}${key}`);
    if (v === null || v === "") {
      if (keepEmpty) out[key] = null;
      continue;
    }
    if (!isLevel(v)) return null;
    out[key] = v;
  }
  return out;
}

/** Saves both roles' defaults. */
export async function saveRoleDefaultsAction(_: AccessState, form: FormData): Promise<AccessState> {
  await requireOwner();
  const supabase = await supabaseServer();
  for (const role of ["reviewer", "staff"] as const) {
    const levels = levelsFrom(form, `${role}.`, false);
    if (!levels) return { error: "Choose a level for each module." };
    const { error } = await supabase.rpc("set_role_module_access", { p_role: role, p_levels: levels });
    if (error) return { error: `Could not save: ${error.message}` };
  }
  revalidatePath("/app/settings/access");
  return { ok: "Saved. Each person without their own level follows these from their next page." };
}

const userId = z.uuid();
const scope = z.enum(CLIENT_SCOPES);

/** Saves one person's client scope and levels; "Role default" clears their own level. */
export async function savePersonAccessAction(user: string, _: AccessState, form: FormData): Promise<AccessState> {
  const owner = await requireOwner();
  if (!userId.safeParse(user).success) return { error: "Staff member not found." };
  if (user === owner.userId) return { error: "The Owner always has full access." };
  const s = scope.safeParse(form.get("client_scope"));
  if (!s.success) return { error: "Choose which clients." };
  const levels = levelsFrom(form, "level.", true);
  if (!levels) return { error: "Choose a level for each module." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_staff_module_access", { p_user: user, p_client_scope: s.data, p_levels: levels });
  if (error) return { error: `Could not save: ${error.message}` };
  revalidatePath("/app/settings/access");
  revalidatePath("/app/staff");
  return { ok: "Saved. It applies from their next page." };
}
