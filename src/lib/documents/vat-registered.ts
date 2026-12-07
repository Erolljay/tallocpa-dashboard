import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Whether the client was VAT-registered on a date: it had a 2550Q obligation then
 * (as private.document_tax_suggestion decides, migration 20261126000004). A VAT
 * client's sales and purchases show the VAT lines; a non-VAT client's one gross line.
 * A read that fails counts as VAT-registered (the fuller form).
 */
export async function vatRegisteredOn(db: SupabaseClient, clientId: string, date: string | null | undefined): Promise<boolean> {
  const day = /^\d{4}-\d{2}-\d{2}/.test(date ?? "") ? String(date).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const { data, error } = await db
    .from("obligations")
    .select("id")
    .eq("client_id", clientId)
    .eq("form", "2550Q")
    .lte("start_date", day)
    .or(`end_date.is.null,end_date.gte.${day}`)
    .limit(1);
  if (error) return true;
  return (data ?? []).length > 0;
}
