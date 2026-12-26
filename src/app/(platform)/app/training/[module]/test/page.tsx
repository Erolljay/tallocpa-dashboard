import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import { supabaseServer } from "@/lib/supabase/server";
import { loadTraining } from "@/lib/training/load";
import { moduleProgress, nextStep } from "@/lib/training/progress";
import { TestForm } from "./test-form";

export default function TrainingTestPage(props: PageProps<"/app/training/[module]/test">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <Test params={props.params} />
    </Suspense>
  );
}

async function Test({ params }: Pick<PageProps<"/app/training/[module]/test">, "params">) {
  const { module: key } = await params;
  const { me, status, modules, reads } = await loadTraining();
  const m = modules.find((x) => x.key === key);
  if (!m) notFound();
  const p = moduleProgress(m, reads, status.passed);
  const supabase = await supabaseServer();
  // Same order as training_submit_test() grades them in.
  const { data: questions } = await supabase.from("training_questions").select("id, prompt, options").eq("module_id", m.id).order("sort").order("id");
  const next = nextStep(modules.filter((x) => status.required.includes(x.id)), reads, [...status.passed, m.id]);
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/training" className="text-button-ghost-foreground hover:underline">Training</Link> <span className="text-text-tertiary">/</span>{" "}
        <Link href={`/app/training/${m.key}`} className="text-button-ghost-foreground hover:underline">{m.title}</Link>
      </p>
      <PageHeader title={`Test: ${m.title}`} description={`${questions?.length ?? 0} questions. You pass with ${status.pass_mark}%, and you can take it as many times as you need.`} />
      <div className="max-w-3xl">
        {!p.testOpen ? (
          <Card>
            <p className="mb-4 text-body-regular text-text-secondary">Read every lesson of this module first: {p.read} of {p.lessons} read.</p>
            <LinkButton href={`/app/training/${m.key}`}>Back to the lessons</LinkButton>
          </Card>
        ) : !questions?.length ? (
          <Card><p className="text-body-regular text-text-secondary">This module has no test yet.</p></Card>
        ) : (
          <TestForm moduleId={m.id} moduleHref={`/app/training/${m.key}`} questions={questions as { id: string; prompt: string; options: string[] }[]} next={next} certificate={me.staff.role !== "owner"} />
        )}
      </div>
    </>
  );
}
