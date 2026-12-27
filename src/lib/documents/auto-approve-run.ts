import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { manilaToday } from "@/lib/filings/run";
import { checkReading, type AutoApprovalFacts } from "./auto-approve";

export interface AutoApprovalRun {
  looked: number;
  passed: number;
  booked: number;
  failed: number;
}

/**
 * Runs the automatic approval rule on the documents with a suggestion it has not looked
 * at (public.auto_approval_queue: none while the Owner's switch is off). `db` is the
 * service client: neither an AI employee nor a signed-in person can call these functions.
 * `first` is looked at before the queue: the document just suggested on. One document's
 * failure never stops the rest; a missed one is picked up on the next run.
 */
export async function runAutoApproval(db: SupabaseClient, limit = 20, first?: string): Promise<AutoApprovalRun> {
  const run: AutoApprovalRun = { looked: 0, passed: 0, booked: 0, failed: 0 };
  const { data: ids, error } = await db.rpc("auto_approval_queue", { p_limit: limit });
  if (error) throw new Error(error.message);
  const today = manilaToday();
  const queue = (ids ?? []) as string[];
  // An empty queue also means the switch is off: nothing is read.
  if (queue.length === 0) return run;
  for (const id of first ? [first, ...queue.filter((x) => x !== first)] : queue) {
    const { data: facts, error: factsError } = await db.rpc("auto_approval_facts", { p_document: id });
    if (factsError || !facts) {
      run.failed += 1;
      continue;
    }
    const { fields, reasons } = checkReading(facts as AutoApprovalFacts, today);
    const { data, error: decideError } = await db.rpc("auto_approval_decide", { p_document: id, p_fields: fields, p_reasons: reasons });
    if (decideError) {
      console.error("Automatic approval:", id, decideError.message);
      run.failed += 1;
      continue;
    }
    const result = data as { verdict?: string; booked?: boolean; skipped?: string };
    if (result.skipped) continue;
    run.looked += 1;
    if (result.verdict === "pass") run.passed += 1;
    if (result.booked) run.booked += 1;
  }
  return run;
}
