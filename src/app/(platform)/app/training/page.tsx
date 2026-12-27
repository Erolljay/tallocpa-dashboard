import Link from "next/link";
import { Suspense } from "react";
import { RiSearchLine } from "@remixicon/react";
import { SectionTabs } from "@/app/(platform)/app/nav/section-tabs";
import { ProgressBar } from "@/components/training/progress-bar";
import { Badge, Button, Card, Input, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { showDate } from "@/lib/filings/labels";
import { supabaseServer } from "@/lib/supabase/server";
import { loadTraining } from "@/lib/training/load";
import { moduleProgress, nextStep, searchLessons, tracksLabel, type TrainingModule } from "@/lib/training/progress";

export default function TrainingPage(props: PageProps<"/app/training">) {
  return (
    <Suspense fallback={<><PageHeader title="Training" /><Skeleton rows={8} /></>}>
      <Training searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * Self-help training and the knowledge base in one place: the person's own modules with
 * their progress, and every other lesson to read any time. Search looks in all of them.
 */
async function Training({ searchParams }: Pick<PageProps<"/app/training">, "searchParams">) {
  const { me, status, modules, reads } = await loadTraining();
  const sp = await searchParams;
  const query = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const owner = me.staff.role === "owner";
  const mine = modules.filter((m) => status.required.includes(m.id));
  const others = modules.filter((m) => !status.required.includes(m.id));
  const passed = mine.filter((m) => status.passed.includes(m.id)).length;
  const next = nextStep(mine, reads, status.passed);

  return (
    <>
      <PageHeader
        title="Training"
        description="Short lessons on how we work in TalloCPA OS, at your own pace. They stay open to you afterwards."
        actions={owner && <LinkButton href="/app/training/manage" variant="secondary">Manage training</LinkButton>}
      />
      <SectionTabs section="home" active="training" />
      <div className="flex flex-col gap-6">
        {status.blocked && <Notice tone="waiting">Finish your training to open the rest of TalloCPA OS. Your progress is saved as you go.</Notice>}
        {!status.blocked && status.finish_by && !status.finished && <Notice tone="waiting">Please finish your training by {showDate(status.finish_by)}. You can keep working until then.</Notice>}
        {owner && !status.open_to_staff && <Notice>The training is not open to staff yet.</Notice>}
        {modules.length === 0 && <Card><p className="text-body-regular text-text-secondary">{status.open ? "No lessons yet." : "The training is not open yet. The Owner opens it when the lessons are ready."}</p></Card>}

        {modules.length > 0 && (
          <>
            {mine.length > 0 && (
              <Card title={status.finished ? "You finished your training" : "Your progress"}>
                <div className="flex flex-col gap-4">
                  <ProgressBar done={passed} total={mine.length} label={`${passed} of ${mine.length} modules passed · ${tracksLabel(status.tracks)}`} />
                  <div className="flex flex-wrap items-center gap-3">
                    {next && <LinkButton href={next.href}>{passed === 0 && reads.size === 0 ? "Start" : "Continue"}</LinkButton>}
                    {next && <span className="text-body-regular text-text-secondary">Next: {next.label}</span>}
                    {status.finished && !owner && <LinkButton href="/app/training/certificate">See your certificate</LinkButton>}
                  </div>
                </div>
              </Card>
            )}

            <form action="/app/training" role="search" className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor="q" className="sr-only">Search the lessons</label>
                <Input id="q" name="q" type="search" defaultValue={query} placeholder="Search the lessons, e.g. 2307 or payroll" maxLength={100} />
              </div>
              <Button type="submit" variant="secondary"><RiSearchLine aria-hidden className="size-4" /> Search</Button>
            </form>
            {query ? (
              <SearchResults query={query} modules={modules} />
            ) : (
              <>
                {mine.length > 0 && <ModuleList title="Your modules" modules={mine} reads={reads} passed={status.passed} />}
                {others.length > 0 && <ModuleList title="Other lessons" modules={others} reads={reads} passed={status.passed} />}
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

function ModuleList({ title, modules, reads, passed }: { title: string; modules: TrainingModule[]; reads: ReadonlySet<string>; passed: string[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-title-3-semibold text-text-primary">{title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {modules.map((m) => {
          const p = moduleProgress(m, reads, passed);
          return (
            <li key={m.id}>
              <Link
                href={`/app/training/${m.key}`}
                className="flex h-full flex-col gap-2 rounded-3xl border border-border-button-default bg-background-primary-default p-5 outline-none transition-colors duration-150 hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="text-headline-medium text-text-primary">{m.title}</span>
                  {p.passed ? <Badge tone="done">Passed</Badge> : p.read > 0 ? <Badge tone="progress">{p.read} of {p.lessons} read</Badge> : null}
                </span>
                <span className="text-body-regular text-text-secondary">{m.summary}</span>
                <span className="mt-auto text-caption-1-regular text-text-tertiary">{p.lessons} lessons · about {p.minutes} minutes</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function SearchResults({ query, modules }: { query: string; modules: TrainingModule[] }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("training_lessons").select("id, key, title, body_md, module_id");
  const byId = new Map(modules.map((m) => [m.id, m]));
  const hits = searchLessons((data ?? []) as { id: string; key: string; title: string; body_md: string; module_id: string }[], query).filter((l) => byId.has(l.module_id));
  return (
    <Card title={`${hits.length} lesson${hits.length === 1 ? "" : "s"} for “${query}”`} actions={<Link href="/app/training" className="text-body-regular text-button-ghost-foreground hover:underline">Clear</Link>}>
      {hits.length === 0 ? (
        <p className="text-body-regular text-text-secondary">Nothing found. Try one word, such as a form number or a button name.</p>
      ) : (
        <ul className="divide-y divide-separator-border">
          {hits.map((l) => (
            <li key={l.id} className="py-2.5">
              <Link href={`/app/training/${byId.get(l.module_id)!.key}/${l.key}`} className="text-body-medium text-button-ghost-foreground hover:underline">{l.title}</Link>
              <p className="text-caption-1-regular text-text-tertiary">{byId.get(l.module_id)!.title}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
