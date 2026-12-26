import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MarkdownView } from "@/components/audit/markdown-view";
import { Button, Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { supabaseServer } from "@/lib/supabase/server";
import { loadTraining } from "@/lib/training/load";
import { afterLesson } from "@/lib/training/progress";
import { markReadAction } from "../../actions";

export default function TrainingLessonPage(props: PageProps<"/app/training/[module]/[lesson]">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <Lesson params={props.params} />
    </Suspense>
  );
}

async function Lesson({ params }: Pick<PageProps<"/app/training/[module]/[lesson]">, "params">) {
  const { module: moduleKey, lesson: lessonKey } = await params;
  const { modules, reads } = await loadTraining();
  const m = modules.find((x) => x.key === moduleKey);
  const index = m?.lessons.findIndex((l) => l.key === lessonKey) ?? -1;
  if (!m || index < 0) notFound();
  const lesson = m.lessons[index];
  const supabase = await supabaseServer();
  const { data } = await supabase.from("training_lessons").select("body_md").eq("id", lesson.id).maybeSingle();
  if (!data) notFound();
  const next = afterLesson(m, lesson.key);
  const read = reads.has(lesson.id);
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/training" className="text-button-ghost-foreground hover:underline">Training</Link> <span className="text-text-tertiary">/</span>{" "}
        <Link href={`/app/training/${m.key}`} className="text-button-ghost-foreground hover:underline">{m.title}</Link>
      </p>
      <PageHeader title={lesson.title} description={`Lesson ${index + 1} of ${m.lessons.length} · ${lesson.minutes} minutes`} />
      <div className="flex max-w-3xl flex-col gap-4">
        {lesson.needs_check && <Notice tone="waiting">This part of TalloCPA OS is not live yet. The lesson will be checked again once it is.</Notice>}
        <Card><MarkdownView markdown={data.body_md as string} /></Card>
        <div className="flex flex-wrap items-center gap-3">
          {read ? (
            <LinkButton href={next.href}>Next: {next.label}</LinkButton>
          ) : (
            <form action={markReadAction.bind(null, lesson.id, next.href)}><Button type="submit">I have read this</Button></form>
          )}
          {index > 0 && <LinkButton href={`/app/training/${m.key}/${m.lessons[index - 1].key}`} variant="ghost">Previous</LinkButton>}
        </div>
      </div>
    </>
  );
}
