"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOwner, requireStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { isTrack } from "@/lib/training/progress";

export type TrainingState = { ok?: string; error?: string };

export interface TestResult {
  correct: number;
  total: number;
  pass_mark: number;
  passed: boolean;
  finished: boolean;
  review: { question: string; right: boolean; why: string | null }[];
}
export type TestState = { error?: string; result?: TestResult };

const refresh = () => revalidatePath("/app/training", "layout");

/** Marks a lesson as read, then opens the next one (or the module's test). */
export async function markReadAction(lessonId: string, next: string) {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("training_mark_read", { p_lesson: lessonId });
  if (error) throw new Error(error.message);
  refresh();
  redirect(next.startsWith("/app/training/") ? next : "/app/training");
}

/** Hands in a module's test; the database grades it. `questions` are the ids in the order shown. */
export async function submitTestAction(moduleId: string, questions: string[], _: TestState, form: FormData): Promise<TestState> {
  await requireStaff();
  const answers = questions.map((q) => Number(form.get(q)));
  if (answers.some((a) => !Number.isInteger(a) || a < 1)) return { error: "Answer every question first." };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("training_submit_test", { p_module: moduleId, p_answers: answers });
  if (error) return { error: error.message };
  refresh();
  return { result: data as TestResult };
}

/** Makes the person's certificate (once), after every module is passed. */
export async function claimCertificateAction(): Promise<TrainingState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("training_claim_certificate");
  if (error) return { error: error.message };
  refresh();
  return { ok: "Your certificate is ready." };
}

/** Owner: opens the training, turns "training before work" on or off, one training for all, and the passing score. */
export async function saveTrainingSettingsAction(_: TrainingState, form: FormData): Promise<TrainingState> {
  await requireOwner();
  const mark = z.coerce.number().int().min(50).max(100).safeParse(form.get("pass_mark"));
  if (!mark.success) return { error: "Choose a passing score from 50 to 100." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("training_save_settings", {
    p_open: form.get("open") === "on",
    p_require: form.get("require") === "on",
    p_one_for_all: form.get("one_for_all") === "on",
    p_pass_mark: mark.data,
  });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}

/** Owner: saves the certificate's wording; the "approve" button also approves it. */
export async function saveCertificateAction(_: TrainingState, form: FormData): Promise<TrainingState> {
  await requireOwner();
  const approve = form.get("decision") === "approve";
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("training_save_certificate", { p_title: String(form.get("title") ?? ""), p_text: String(form.get("text") ?? ""), p_approve: approve });
  if (error) return { error: error.message };
  refresh();
  return { ok: approve ? "Approved. Staff who finish can now get their certificate." : "Saved as a draft. No certificate is made until you approve it." };
}

/** Owner: one person's track, finish-by date, and letting them through with a reason. */
export async function saveTrainingPersonAction(userId: string, _: TrainingState, form: FormData): Promise<TrainingState> {
  await requireOwner();
  const tracks = form.getAll("tracks").filter(isTrack);
  const finishBy = z.iso.date().safeParse(form.get("finish_by"));
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("training_set_person", {
    p_user: userId,
    p_tracks: tracks.length ? tracks : null,
    p_finish_by: finishBy.success ? finishBy.data : null,
    p_let_through_reason: String(form.get("reason") ?? "") || null,
  });
  if (error) return { error: error.message };
  refresh();
  return { ok: "Saved." };
}
