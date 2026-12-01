import "server-only";
/**
 * The quarter a client works in (quarterly close, step 3): public.client_open_quarter.
 * Null before the quarterly close applies to the client, when the portal stays monthly.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface OpenQuarter {
  start: string;
  end: string;
  /** The client's documents of the quarter are due (the 10th of the month after it). */
  cutoff: string;
  /** The firm aims to close the books of the quarter (the 15th). */
  closeTarget: string;
  /** First day of the first quarter closed by the quarter. */
  quarterlyFrom: string | null;
}

export async function loadOpenQuarter(supabase: SupabaseClient, clientId: string): Promise<OpenQuarter | null> {
  const { data } = await supabase.rpc("client_open_quarter", { p_client: clientId });
  const row = ((data ?? []) as { quarter_start: string; quarter_end: string; cutoff: string; close_target: string; quarterly_from: string | null }[])[0];
  if (!row) return null;
  return {
    start: row.quarter_start.slice(0, 10), end: row.quarter_end.slice(0, 10), cutoff: row.cutoff.slice(0, 10),
    closeTarget: row.close_target.slice(0, 10), quarterlyFrom: row.quarterly_from?.slice(0, 10) ?? null,
  };
}
