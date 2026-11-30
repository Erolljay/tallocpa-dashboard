import Link from "next/link";
import { Suspense } from "react";
import { MarkdownView } from "@/components/audit/markdown-view";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { questionCount, TEMPLATES, type ScriptTemplate } from "@/lib/scripts/templates";

export default function CallScriptTemplatesPage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings" className="text-button-ghost-foreground hover:underline">Settings</Link>
      </p>
      <Suspense fallback={<Skeleton rows={10} />}>
        <Templates />
      </Suspense>
    </>
  );
}

/**
 * The firm's call script templates, read-only (Q98): what the Research Assistant starts a
 * discovery call script from, and the Onboarding Officer a kick-off agenda. The text is
 * docs/templates/ in the code; a change to a template is a change to that file.
 */
async function Templates() {
  await requireStaff();
  return (
    <>
      <PageHeader
        title="Call script templates"
        description="What the AI employees start from. The Research Assistant fills the discovery call script from a lead's Prospect Brief and the industry playbook; the Onboarding Officer fills the kick-off agenda from the client's records. Each script's questions pre-fill the minutes. To change a template, change its file in docs/templates."
      />
      <div className="grid gap-6 xl:grid-cols-2">
        {Object.values(TEMPLATES).map((t) => <TemplateCard key={t.kind} t={t} />)}
      </div>
    </>
  );
}

function TemplateCard({ t }: { t: ScriptTemplate }) {
  return (
    <Card title={`${t.title} (${t.version})`}>
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-body-regular">
          <dt className="text-text-tertiary">Used for</dt>
          <dd>{t.usedFor}</dd>
          <dt className="text-text-tertiary">File</dt>
          <dd><bdi dir="ltr" className="break-all">{t.file}</bdi></dd>
          <dt className="text-text-tertiary">Questions</dt>
          <dd className="tabular-nums">{questionCount(t.sections)} in {t.sections.length} sections</dd>
          <dt className="text-text-tertiary">To fill</dt>
          <dd>{t.placeholders.join(", ")}</dd>
        </dl>
        <div className="rounded-xl border border-separator-border p-4">
          <MarkdownView markdown={t.markdown} />
        </div>
      </div>
    </Card>
  );
}
