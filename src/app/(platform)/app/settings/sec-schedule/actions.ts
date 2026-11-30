"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { refreshSecDeadlines } from "@/lib/sec/refresh";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type ScheduleState = { ok?: string; error?: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Stores every client's SEC dates again (the AFS dates follow the schedule). */
async function refreshAll(): Promise<string | null> {
  try {
    await refreshSecDeadlines(supabaseAdmin());
    revalidatePath("/app/deadlines");
    return null;
  } catch (e) {
    return ` The clients' AFS dates were not recomputed (${(e as Error).message}); tonight's run will.`;
  }
}

/**
 * The Owner enters a year's SEC AFS filing schedule: a due date for each last digit (0–9)
 * of the SEC registration number, and its source. A change needs approving again
 * (Owner decision Q100).
 */
export async function saveScheduleAction(_: ScheduleState, form: FormData): Promise<ScheduleState> {
  await requireOwner();
  const year = Number(form.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: "Enter the year." };
  const dates = Array.from({ length: 10 }, (_, d) => String(form.get(`digit_${d}`) ?? ""));
  const blank = dates.findIndex((d) => !ISO.test(d));
  if (blank >= 0) return { error: `Enter the date for last digit ${blank}.` };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_sec_afs_schedule", {
    p_year: year,
    p_due_dates: dates,
    p_source: String(form.get("source") ?? ""),
    p_notes: String(form.get("notes") ?? ""),
  });
  if (error) return { error: error.message };
  const warn = await refreshAll();
  revalidatePath("/app/settings/sec-schedule");
  return { ok: `The ${year} schedule is saved. Approve it to compute the AFS dates.${warn ?? ""}` };
}

export async function approveScheduleAction(year: number): Promise<ScheduleState> {
  await requireOwner();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("approve_sec_afs_schedule", { p_year: year });
  if (error) return { error: error.message };
  const warn = await refreshAll();
  revalidatePath("/app/settings/sec-schedule");
  return { ok: `Approved. The clients' ${year} AFS dates are computed from it.${warn ?? ""}` };
}
