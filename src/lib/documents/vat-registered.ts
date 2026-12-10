import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayOf, vatRegisteredIn, vatWindowsFrom, type VatWindow } from "./vat-windows";

/**
 * The ranges the client is VAT-registered in (./vat-windows): from its VAT-registered-since
 * date, else its 2550Q obligations. Null when they cannot be read.
 */
export async function vatWindowsFor(db: SupabaseClient, clientId: string): Promise<VatWindow[] | null> {
  const [client, obligations] = await Promise.all([
    db.from("clients").select("vat_registered_since").eq("id", clientId).maybeSingle(),
    db.from("obligations").select("start_date, end_date").eq("client_id", clientId).eq("form", "2550Q"),
  ]);
  if (client.error || obligations.error) return null;
  return vatWindowsFrom(client.data?.vat_registered_since ?? null, obligations.data ?? []);
}

/**
 * Whether the client was VAT-registered on a date (as private.vat_registered_on decides,
 * migration 20270201000001). A VAT
 * client's sales and purchases show the VAT lines; a non-VAT client's one gross line.
 * A read that fails counts as VAT-registered (the fuller form).
 */
export async function vatRegisteredOn(db: SupabaseClient, clientId: string, date: string | null | undefined): Promise<boolean> {
  const windows = await vatWindowsFor(db, clientId);
  if (!windows) return true;
  return vatRegisteredIn(windows, dayOf(date) ?? new Date().toISOString().slice(0, 10));
}
