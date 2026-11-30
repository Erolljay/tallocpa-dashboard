"use server";

import { revalidatePath } from "next/cache";
import { parseLineCorrection } from "@/lib/audit/benchmark-lines";
import { requireOwner } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

export type BenchmarkState = { ok?: string; error?: string };

function refresh() {
  revalidatePath("/app/settings/benchmarks");
  revalidatePath("/app/clients", "layout");
}

/**
 * The Owner marks a benchmark set as checked against the scan by a second person (open
 * item B2). The database records who and when, and refuses anyone but the Owner.
 */
export async function verifyBenchmarkSetAction(setId: string, _: BenchmarkState, form: FormData): Promise<BenchmarkState> {
  await requireOwner();
  if (form.get("confirm") !== "on") return { error: "Tick the box to confirm every row was checked against the scan." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("verify_benchmark_set", { p_set: setId });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Marked as checked against the scan." };
}

/** The Owner corrects a line's figures while its set is unverified; the reason is kept, and the audit log keeps the row before and after. */
export async function correctBenchmarkLineAction(lineId: string, _: BenchmarkState, form: FormData): Promise<BenchmarkState> {
  await requireOwner();
  const parsed = parseLineCorrection(form);
  if ("error" in parsed) return { error: parsed.error };
  const c = parsed.correction;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("correct_benchmark_line", {
    p_line: lineId,
    p_respondents: c.respondents,
    p_model_pct: c.modelPct,
    p_gpr: c.gpr,
    p_it_rate: c.itRate,
    p_vat_rate: c.vatRate,
    p_confidence: c.confidence,
    p_reason: c.reason,
  });
  if (error) return { error: error.message };
  refresh();
  return { ok: data === false ? "No changes to save." : "Corrected." };
}
