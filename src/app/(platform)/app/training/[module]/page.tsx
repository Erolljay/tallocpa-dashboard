import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RiCheckLine } from "@remixicon/react";
import { Badge, Card, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import { loadTraining } from "@/lib/training/load";
import { moduleProgress } from "@/lib/training/progress";

export default function TrainingModulePage(props: PageProps<"/app/training/[module]">) {
  return (
    <Suspense fallback={<Skeleton rows={6} />}>
      <Module params={props.params} />
    </Suspense>
  );
}

async function Module({ params }: Pick<PageProps<"/app/training/[module]">, "params">) {
  const { module: key } = await params;
  const { status, modules, reads } = await loadTraining();
  const m = modules.find((x) => x.key === key);
  if (!m) notFound();
  const p = moduleProgress(m, reads, status.passed);
  return (
    <>
      <p className="mb-3 text-body-regular"><Link href="/app/training" className="text-button-ghost-foreground hover:underline">Training</Link></p>
      <PageHeader title={m.title} description={m.summary} actions={p.passed && <Badge tone="done">Passed</Badge>} />
      <Card title="Lessons">
        <ol className="divide-y divide-separator-border">
          {m.lessons.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 py-3 first:pt-0">
              <span className="min-w-0">
                <Link href={`/app/training/${m.key}/${l.key}`} className="text-body-medium text-button-ghost-foreground hover:underline">{l.title}</Link>
                <span className="block text-caption-1-regular text-text-tertiary">{l.minutes} minutes{l.needs_check ? " · to be checked" : ""}</span>
              </span>
              {reads.has(l.id) && <span className="flex shrink-0 items-center gap-1 text-caption-1-medium text-text-secondary"><RiCheckLine aria-hidden className="size-4" /> Read</span>}
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-separator-border pt-4">
          {p.testOpen ? (
            <LinkButton href={`/app/training/${m.key}/test`} variant={p.passed ? "secondary" : "primary"}>{p.passed ? "Take the test again" : "Take the test"}</LinkButton>
          ) : (
            <p className="text-body-regular text-text-secondary">The test opens after you read every lesson: {p.read} of {p.lessons} read.</p>
          )}
        </div>
      </Card>
    </>
  );
}
