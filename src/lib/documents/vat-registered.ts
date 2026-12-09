import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayOf, vatRegisteredIn, type VatWindow } from "./vat-windows";

/**
 * The client's 2550Q obligations as date ranges (./vat-windows), or null when they
 * cannot be read.
 */
export async function vatWindowsFor(db: SupabaseClient, clientId: string): Promise<VatWindow[] | null> {
  const { data, error } = await db.from("obligations").select("start_date, end_date").eq("client_id", clientId).eq("form", "2550Q");
  if (error) return null;
  return (data ?? []).map((o) => ({ start: String(o.start_date), end: o.end_date == null ? null : String(o.end_date) }));
}

/**
 * Whether the client was VAT-registered on a date: it had a 2550Q obligation then
 * (as private.document_tax_suggestion decides, migration 20261126000004). A VAT
 * client's sales and purchases show the VAT lines; a non-VAT client's one gross line.
 * A read that fails counts as VAT-registered (the fuller form).
 */
export async function vatRegisteredOn(db: SupabaseClient, clientId: string, date: string | null | undefined): Promise<boolean> {
  const windows = await vatWindowsFor(db, clientId);
  if (!windows) return true;
  return vatRegisteredIn(windows, dayOf(date) ?? new Date().toISOString().slice(0, 10));
}
