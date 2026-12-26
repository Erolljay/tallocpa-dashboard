import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import type { LessonRef, TrainingModule, TrainingStatus } from "./progress";

/** The signed-in person's training: where they stand, every module, and the lessons they have read. */
export const loadTraining = cache(async () => {
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const [{ data: status, error }, { data: rows }, { data: reads }] = await Promise.all([
    supabase.rpc("my_training_status"),
    supabase.from("training_modules").select("id, key, title, summary, tracks, training_lessons(id, key, title, minutes, needs_check, sort)").eq("active", true).order("sort"),
    supabase.from("training_reads").select("lesson_id").eq("user_id", me.userId),
  ]);
  if (error) throw new Error(`Could not load the training: ${error.message}`);
  if (!status) redirect("/app");
  const modules: TrainingModule[] = ((rows ?? []) as unknown as (Omit<TrainingModule, "lessons"> & { training_lessons: (LessonRef & { sort: number })[] })[]).map(({ training_lessons, ...m }) => ({
    ...m,
    lessons: [...training_lessons].sort((a, b) => a.sort - b.sort),
  }));
  return { me, status: status as TrainingStatus, modules, reads: new Set<string>((reads ?? []).map((r) => r.lesson_id as string)) };
});
