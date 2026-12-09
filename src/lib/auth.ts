import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { parseModuleAccess, type ModuleAccess } from "@/lib/access/modules";
import type { ContactAccess } from "@/lib/contacts/access";
import { supabaseServer } from "@/lib/supabase/server";

export type StaffRole = "owner" | "reviewer" | "staff";

export interface Identity {
  userId: string;
  email: string | null;
  staff: { fullName: string; role: StaffRole; brandId: string } | null;
  /**
   * For a client contact: each business they are linked to and what they may do there.
   * `accessEndsOn` (YYYY-MM-DD) is set when the firm no longer handles the business: the
   * contact has view-only access until that day, then the business drops off.
   */
  clients: { clientId: string; fullName: string; clientName: string; access: ContactAccess; accessEndsOn: string | null }[];
}

interface IdentityRow {
  user_id: string;
  staff: { full_name: string; role: StaffRole; brand_id: string } | null;
  clients: { client_id: string; full_name: string; client_name: string; access?: ContactAccess; access_ends_on?: string | null }[];
}

/**
 * The signed-in person, or a redirect to sign-in. Wrapped in React's cache() so one
 * request looks it up once: the staff layout (bell, Firm link, user menu) and the page
 * all ask, and each lookup is two calls to Supabase.
 */
export const getIdentity = cache(async (): Promise<Identity> => {
  const supabase = await supabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");
  const { data, error } = await supabase.rpc("current_identity");
  if (error) throw error;
  const row = data as IdentityRow;
  return {
    userId: row.user_id,
    email: (claims.claims.email as string | undefined) ?? null,
    staff: row.staff ? { fullName: row.staff.full_name, role: row.staff.role, brandId: row.staff.brand_id } : null,
    clients: row.clients.map((c) => ({ clientId: c.client_id, fullName: c.full_name, clientName: c.client_name, access: c.access ?? "full", accessEndsOn: c.access_ends_on ?? null })),
  };
});

/** Staff only; client users go to their portal. */
export async function requireStaff(): Promise<Identity & { staff: NonNullable<Identity["staff"]> }> {
  const id = await getIdentity();
  if (!id.staff) redirect(id.clients.length ? "/portal" : "/login?error=no_access");
  return id as Identity & { staff: NonNullable<Identity["staff"]> };
}

export async function requireOwner() {
  const id = await requireStaff();
  if (id.staff.role !== "owner") redirect("/app?error=owner_only");
  return id;
}

/** The Owner or a reviewer: Firm → Leads (reviewers see the leads assigned to them). */
export async function requireOwnerOrReviewer() {
  const id = await requireStaff();
  if (id.staff.role === "staff") redirect("/app?error=owner_only");
  return id;
}

/**
 * The signed-in staff member's level in each module (Settings → Staff access), or null for
 * anyone who is not active staff. The proxy enforces it per request; screens use it to
 * hide what the person cannot open.
 */
export const getModuleAccess = cache(async (): Promise<ModuleAccess | null> => {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("my_module_access");
  if (error) {
    // Before the migration is applied, everyone keeps the access they had.
    console.error("my_module_access failed", error);
    return null;
  }
  return parseModuleAccess(data);
});

/**
 * Collections (migration 20270130000001_staff_billing.sql): the Owner, or a Reviewer or
 * Staff member whose Billing level allows `need`. Staff bill only the clients assigned to
 * them (`clientIds`); the database refuses any other. Payments, waivers and billing all
 * clients stay with the Owner (requireOwner).
 */
export async function requireBilling(need: "view" | "edit" = "view") {
  const id = await requireStaff();
  if (id.staff.role === "owner") return { ...id, owner: true as const, canBill: true, clientIds: null };
  const level = (await getModuleAccess())?.levels.billing ?? "none";
  if (level === "none" || (need === "edit" && level !== "edit")) redirect("/app?denied=billing");
  const supabase = await supabaseServer();
  const { data } = await supabase.from("staff_assignments").select("client_id").eq("user_id", id.userId);
  const clientIds = new Set((data ?? []).map((r) => r.client_id as string));
  return { ...id, owner: false as const, canBill: level === "edit", clientIds };
}

/** Where a person lands after signing in. */
export function homeFor(id: Identity): string {
  if (id.staff) return "/app";
  if (id.clients.length) return "/portal";
  return "/login?error=no_access";
}
