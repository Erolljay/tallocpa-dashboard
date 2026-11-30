import type { ReactNode } from "react";
import { MarkdownView } from "@/components/audit/markdown-view";
import { Badge, Card, Notice } from "@/components/ui";
import type { CallScript, ProspectBrief } from "@/lib/scripts/load";
import { placeholders, questionCount, SCRIPT_KIND_LABEL, SCRIPT_STATUS_LABEL, TEMPLATES, type ScriptKind } from "@/lib/scripts/templates";
import { EditScriptForm, MarkBriefReviewedButton, MarkReadyButton, ScriptChecklist, StartScriptButton } from "./script-forms";

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(d));

/** A disclosure row: summary line, body below when opened. */
function Disclosure({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-separator-border">
      <summary className="cursor-pointer rounded-xl px-3 py-2 text-body-medium text-text-primary outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">{summary}</summary>
      <div className="border-t border-separator-border p-3">{children}</div>
    </details>
  );
}

/**
 * A call script on its lead or client (Q98): status, who prepared it, the bracketed parts
 * still to fill, its questions as a checklist, the whole script, and (for those who may)
 * edit and Mark ready. No script yet: start one from the template.
 */
export function ScriptCard({ kind, subjectId, script, canWork, footer }: { kind: ScriptKind; subjectId: string; script: CallScript | null; canWork: boolean; footer?: ReactNode }) {
  const title = SCRIPT_KIND_LABEL[kind];
  const author = kind === "discovery" ? "the Research Assistant" : "the Onboarding Officer";
  if (!script) {
    return (
      <Card title={title}>
        <div className="flex flex-col gap-3">
          <p className="text-body-regular text-text-secondary">
            {kind === "discovery"
              ? "None yet. When a discovery call is booked, the Research Assistant prepares the Prospect Brief and this script from the firm's template."
              : "None yet. The Onboarding Officer drafts it from the firm's template, the checklist and the discovery call minutes."}
          </p>
          {canWork && <StartScriptButton kind={kind} subjectId={subjectId} label={`Start from the template (${TEMPLATES[kind].version})`} />}
        </div>
      </Card>
    );
  }
  const left = placeholders(script.body_md);
  return (
    <Card title={title} actions={<Badge tone={script.status === "ready" ? "done" : "waiting"}>{SCRIPT_STATUS_LABEL[script.status]}</Badge>}>
      <div className="flex flex-col gap-4">
        <p className="text-caption-1-regular text-text-secondary">
          {script.prepared_by_ai ? `Drafted by ${author}` : `Started by ${script.prepared_by_name ?? "staff"}`} on {fmtDate(script.prepared_at)}
          {script.edited_at ? `, changed ${fmtDate(script.edited_at)}` : ""} · template {script.template_version} · {questionCount(script.questions)} questions
        </p>
        {script.status === "draft" && script.prepared_by_ai && (
          <Notice tone="waiting">A draft from {author}: read it before the {kind === "discovery" ? "call" : "meeting"}. Assumptions in it are to confirm, not facts.</Notice>
        )}
        {left.length > 0 && (
          <p className="text-body-regular text-text-secondary">
            Still to fill: <span className="text-text-primary">{left.join(", ")}</span>
          </p>
        )}
        <ScriptChecklist sections={script.questions} />
        <Disclosure summary="The whole script">
          <MarkdownView markdown={script.body_md} />
        </Disclosure>
        {canWork && (
          <Disclosure summary="Edit the script">
            <EditScriptForm kind={kind} subjectId={subjectId} body={script.body_md} />
          </Disclosure>
        )}
        {(canWork && script.status === "draft") || footer ? (
          <div className="flex flex-wrap items-center gap-3">
            {canWork && script.status === "draft" && <MarkReadyButton kind={kind} subjectId={subjectId} scriptId={script.id} />}
            {footer}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * A lead's Prospect Brief (Q98): public business information with a source for each fact,
 * the likely tax profile clearly labeled as assumptions to confirm, and Mark reviewed.
 */
export function ProspectBriefCard({ leadId, brief, canWork }: { leadId: string; brief: ProspectBrief | null; canWork: boolean }) {
  if (!brief) {
    return (
      <Card title="Prospect Brief">
        <p className="text-body-regular text-text-secondary">None yet. When a discovery call is booked, the Research Assistant researches the business from public information and drafts the brief here.</p>
      </Card>
    );
  }
  const line = brief.likely_benchmark_line;
  return (
    <Card title="Prospect Brief" actions={<Badge tone={brief.status === "reviewed" ? "done" : "waiting"}>{brief.status === "reviewed" ? "Reviewed" : "Draft"}</Badge>}>
      <div className="flex flex-col gap-4">
        <p className="text-caption-1-regular text-text-secondary">
          Prepared by {brief.prepared_by_name ?? "staff"} on {fmtDate(brief.prepared_at)} from public business information{brief.reviewed_at ? ` · reviewed ${fmtDate(brief.reviewed_at)}` : ""}.
        </p>
        <section className="flex flex-col gap-1">
          <h3 className="text-body-medium text-text-primary">The business</h3>
          <p className="whitespace-pre-wrap text-body-regular text-text-primary">{brief.business_summary}</p>
        </section>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-body-regular">
          <dt className="text-text-tertiary">Likely industry</dt>
          <dd>{brief.likely_industry ?? "—"}</dd>
          <dt className="text-text-tertiary">Benchmark line</dt>
          <dd>{line ? `${line.psic ? `${line.psic} · ` : ""}${line.industry}${line.taxpayer_kind ? ` (${line.taxpayer_kind})` : ""}` : "—"}</dd>
          {brief.services_fit && (
            <>
              <dt className="text-text-tertiary">Services fit</dt>
              <dd className="whitespace-pre-wrap">{brief.services_fit}</dd>
            </>
          )}
        </dl>
        <section className="flex flex-col gap-2 rounded-2xl bg-background-secondary-default p-3">
          <h3 className="text-body-medium text-text-primary">Likely tax profile: assumptions to confirm on the call</h3>
          <p className="whitespace-pre-wrap text-body-regular text-text-primary">{brief.likely_tax_profile || "None given."}</p>
          <p className="text-caption-1-regular text-text-secondary">Not facts: ask the prospect and check the COR before relying on any of it.</p>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-body-medium text-text-primary">Sources</h3>
          <ol className="flex list-decimal flex-col gap-1.5 ps-6 text-body-regular text-text-primary">
            {brief.sources.map((s, i) => (
              <li key={i}>
                {s.fact}{" "}
                <span className="text-caption-1-regular text-text-tertiary">
                  (<a href={s.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="break-all text-button-ghost-foreground hover:underline">{s.url.replace(/^https?:\/\//, "").slice(0, 60)}</a>, seen {s.seen_on})
                </span>
              </li>
            ))}
          </ol>
        </section>
        {canWork && brief.status === "draft" && <MarkBriefReviewedButton leadId={leadId} briefId={brief.id} />}
      </div>
    </Card>
  );
}
