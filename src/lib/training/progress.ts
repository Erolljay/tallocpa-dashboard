/** Staff training, as the screens show it. Grading, tracks and the lock are the database's. Pure. */

export const TRACKS = ["staff", "reviewer", "admin"] as const;
export type Track = (typeof TRACKS)[number];

export const TRACK_LABEL: Record<Track, string> = { staff: "Staff", reviewer: "Reviewer", admin: "Admin" };

export const isTrack = (v: unknown): v is Track => (TRACKS as readonly unknown[]).includes(v);

/** "Staff and Reviewer" */
export function tracksLabel(tracks: readonly string[]): string {
  const names = TRACKS.filter((t) => tracks.includes(t)).map((t) => TRACK_LABEL[t]);
  if (names.length === TRACKS.length) return "All tracks";
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : (names[0] ?? "Core");
}

export interface LessonRef {
  id: string;
  key: string;
  title: string;
  minutes: number;
  needs_check: boolean;
}

export interface TrainingModule {
  id: string;
  key: string;
  title: string;
  summary: string;
  tracks: string[];
  lessons: LessonRef[];
}

/** public.my_training_status() */
export interface TrainingStatus {
  /** Whether this person may read it: staff once it is open, the Owner always. */
  open: boolean;
  open_to_staff: boolean;
  blocked: boolean;
  required_on: boolean;
  tracks: string[];
  finish_by: string | null;
  let_through: boolean;
  pass_mark: number;
  finished: boolean;
  certificate_ready: boolean;
  required: string[];
  passed: string[];
}

export interface ModuleProgress {
  read: number;
  lessons: number;
  minutes: number;
  passed: boolean;
  /** Every lesson read, so the test is open. */
  testOpen: boolean;
}

export function moduleProgress(m: TrainingModule, reads: ReadonlySet<string>, passed: readonly string[]): ModuleProgress {
  const read = m.lessons.filter((l) => reads.has(l.id)).length;
  return {
    read,
    lessons: m.lessons.length,
    minutes: m.lessons.reduce((s, l) => s + l.minutes, 0),
    passed: passed.includes(m.id),
    testOpen: read === m.lessons.length,
  };
}

/** Where "Continue" goes: the first unread lesson, or the test, of the first module not passed yet; null when all are passed. */
export function nextStep(required: readonly TrainingModule[], reads: ReadonlySet<string>, passed: readonly string[]): { href: string; label: string } | null {
  for (const m of required) {
    if (passed.includes(m.id)) continue;
    const lesson = m.lessons.find((l) => !reads.has(l.id));
    return lesson
      ? { href: `/app/training/${m.key}/${lesson.key}`, label: lesson.title }
      : { href: `/app/training/${m.key}/test`, label: `Test: ${m.title}` };
  }
  return null;
}

/** The lesson after this one, or the module's test after the last. */
export function afterLesson(m: TrainingModule, lessonKey: string): { href: string; label: string } {
  const next = m.lessons[m.lessons.findIndex((l) => l.key === lessonKey) + 1];
  return next ? { href: `/app/training/${m.key}/${next.key}`, label: next.title } : { href: `/app/training/${m.key}/test`, label: "Take the test" };
}

/** Lessons that hold every word searched for, in the title or the text. */
export function searchLessons<T extends { title: string; body_md: string }>(lessons: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = lessons.filter((l) => {
    const text = `${l.title} ${l.body_md}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const inTitle = (l: T) => words.every((w) => l.title.toLowerCase().includes(w));
  return [...hits.filter(inTitle), ...hits.filter((l) => !inTitle(l))];
}
