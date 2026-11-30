import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { MarkdownView } from "@/components/audit/markdown-view";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import {
  citationChanges,
  citationsText,
  diffLines,
  hasPendingDraft,
  PLAYBOOK_COLUMNS,
  PLAYBOOK_SECTIONS,
  reviewState,
  SECTION_LABEL,
  type Citation,
  type PlaybookRow,
} from "@/lib/playbooks/sections";
import { supabaseServer } from "@/lib/supabase/server";
import { cx } from "@/utils/cx";
import { EditSectionForm, ReviewSectionForms } from "./forms";

export default function PlaybookPage(props: PageProps<"/app/settings/industries/[id]/playbook">) {
  return (
    <Suspense fallback={<Skeleton rows={10} />}>
      <Playbook params={props.params} />
    </Suspense>
  );
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(d.length === 10 ? `${d}T00:00:00+08:00` : d));

/**
 * An industry's playbook (docs/SECOND-MEMORY.md §10.2), read by all staff: six sections,
 * each with its status, citations and review date. The Owner and Reviewers edit; the
 * Owner approves or returns a draft. When a draft waits on an approved text, the
 * difference is shown.
 */
async function Playbook({ params }: { params: PageProps<"/app/settings/industries/[id]/playbook">["params"] }) {
  const { id } = await params;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const canEdit = me.staff.role === "owner" || me.staff.role === "reviewer";
  const supabase = await supabaseServer();
  const { data: industry } = await supabase.from("industries").select("id, name, active").eq("id", id).maybeSingle();
  if (!industry) notFound();
  const { data } = await supabase.from("industry_playbook_sections").select(PLAYBOOK_COLUMNS).eq("industry_id", id);
  const rows = (data ?? []) as unknown as PlaybookRow[];
  const approvers = [...new Set(rows.map((r) => r.approved_by).filter((v): v is string => Boolean(v)))];
  const { data: staff } = approvers.length ? await supabase.from("staff_profiles").select("user_id, full_name").in("user_id", approvers) : { data: [] };
  const nameOf = new Map(((staff ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name]));
  const today = manilaToday();
  const approvedCount = rows.filter((r) => r.approved_version !== null).length;

  return (
    <>
      {isOwner && (
        <p className="mb-3 text-body-regular">
          <Link href="/app/settings/industries" className="text-button-ghost-foreground hover:underline">Industries</Link>
        </p>
      )}
      <PageHeader
        title={`${industry.name} playbook`}
        description="How businesses in this industry run and what to check, drafted with citations and approved by the Owner section by section. It explains reasoning only: figures always come from the books and the app. Never shown in the portal."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!industry.active && <Badge>Not offered</Badge>}
            <Badge tone={approvedCount === PLAYBOOK_SECTIONS.length ? "done" : "neutral"}>{approvedCount} of {PLAYBOOK_SECTIONS.length} approved</Badge>
          </div>
        }
      />
      <div className="flex flex-col gap-6">
        {PLAYBOOK_SECTIONS.map((key) => {
          const r = rows.find((x) => x.section === key);
          return (
            <Card key={key} title={SECTION_LABEL[key]} actions={r ? <SectionBadges row={r} today={today} /> : <Badge>Not written</Badge>}>
              {r ? (
                <SectionBody row={r} approverName={r.approved_by ? nameOf.get(r.approved_by) ?? null : null} />
              ) : (
                <p className="mb-4 text-body-regular text-text-secondary">Not written yet.</p>
              )}
              {isOwner && r?.status === "draft" && (
                <div className="mt-6 border-t border-separator-border pt-4">
                  <ReviewSectionForms key={`${key}-${r.version}`} industryId={industry.id} section={key} version={r.version} />
                </div>
              )}
              {canEdit && (
                <details className="mt-6 border-t border-separator-border pt-4">
                  <summary className="cursor-pointer rounded-md text-body-medium text-button-ghost-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
                    Edit this section
                  </summary>
                  <div className="mt-4">
                    <EditSectionForm key={`${key}-${r?.version ?? 0}-${r?.status}`} industryId={industry.id} section={key} version={r?.version ?? 0} body={r?.body_md ?? ""} citations={citationsText(r?.citations)} isOwner={isOwner} />
                  </div>
                </details>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}

function SectionBadges({ row, today }: { row: PlaybookRow; today: string }) {
  const review = reviewState(row.review_due, today);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {row.status === "approved" ? <Badge tone="done">Approved</Badge> : hasPendingDraft(row) ? <Badge tone="waiting">Draft waiting</Badge> : <Badge>Draft</Badge>}
      {review === "overdue" && <Badge tone="blocked">Review overdue</Badge>}
      {review === "soon" && <Badge tone="waiting">Review due soon</Badge>}
    </div>
  );
}

function SectionBody({ row, approverName }: { row: PlaybookRow; approverName: string | null }) {
  const prepared = `Version ${row.version}, prepared by ${row.prepared_by_name ?? "someone"} on ${fmtDate(row.prepared_at)}.`;
  const approvedLine =
    row.approved_at && row.approved_version !== null
      ? `Version ${row.approved_version} approved on ${fmtDate(row.approved_at)}${approverName ? ` by ${approverName}` : ""}. Review by ${row.review_due ? fmtDate(row.review_due) : "—"}.`
      : null;
  return (
    <div className="flex flex-col gap-4">
      {row.return_note && (
        <Notice tone="blocked">
          Version {row.returned_version} returned by the Owner{row.returned_at ? ` on ${fmtDate(row.returned_at)}` : ""}: {row.return_note}
        </Notice>
      )}
      {row.status === "approved" ? (
        <>
          <MarkdownView markdown={row.body_md} />
          <Citations citations={row.citations} />
          <p className="text-caption-1-regular text-text-tertiary">{approvedLine}</p>
        </>
      ) : hasPendingDraft(row) ? (
        <>
          <Notice tone="waiting">A newer draft is waiting for the Owner. The approved text stays in force until then. {prepared}</Notice>
          <div>
            <h3 className="mb-2 text-body-medium text-text-primary">Changes from the approved version {row.approved_version}</h3>
            <DiffView before={row.approved_body_md ?? ""} after={row.body_md} />
          </div>
          <CitationDiff before={row.approved_citations ?? []} after={row.citations} />
          <details>
            <summary className="cursor-pointer rounded-md text-body-regular text-button-ghost-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Approved text in force</summary>
            <div className="mt-3 flex flex-col gap-4">
              <MarkdownView markdown={row.approved_body_md ?? ""} />
              <Citations citations={row.approved_citations ?? []} />
            </div>
          </details>
          <p className="text-caption-1-regular text-text-tertiary">{approvedLine}</p>
        </>
      ) : (
        <>
          <Notice tone="waiting">Draft: not approved by the Owner. Do not rely on it yet. {prepared}</Notice>
          <MarkdownView markdown={row.body_md} />
          <Citations citations={row.citations} />
        </>
      )}
    </div>
  );
}

function Citations({ citations }: { citations: readonly Citation[] }) {
  if (citations.length === 0) return <p className="text-caption-1-regular text-text-tertiary">No citations yet.</p>;
  return (
    <div>
      <h3 className="mb-2 text-caption-1-semibold text-text-tertiary">Sources</h3>
      <ul className="flex flex-col gap-1.5">
        {citations.map((c, i) => (
          <li key={i} className="text-body-regular text-text-primary">
            {c.url ? (
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-button-ghost-foreground hover:underline">{c.source}</a>
            ) : (
              c.source
            )}
            <span className="text-caption-1-regular text-text-tertiary"> · valid as of {fmtDate(c.valid_as_of)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DiffView({ before, after }: { before: string; after: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border-button-default">
      <pre className="min-w-full p-3 text-caption-1-regular whitespace-pre-wrap text-text-primary">
        {diffLines(before, after).map((l, i) => (
          <span
            key={i}
            className={cx("block px-2", l.kind === "added" && "bg-status-lime-background/50", l.kind === "removed" && "bg-status-rose-background/50 text-text-secondary line-through")}
          >
            <span aria-hidden className="me-2 select-none text-text-tertiary">{l.kind === "added" ? "+" : l.kind === "removed" ? "−" : " "}</span>
            <span className="sr-only">{l.kind === "added" ? "Added: " : l.kind === "removed" ? "Removed: " : ""}</span>
            {l.text || " "}
          </span>
        ))}
      </pre>
    </div>
  );
}

function CitationDiff({ before, after }: { before: readonly Citation[]; after: readonly Citation[] }) {
  const { added, removed } = citationChanges(before, after);
  if (added.length === 0 && removed.length === 0) return <p className="text-caption-1-regular text-text-tertiary">Citations unchanged.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-caption-1-semibold text-text-tertiary">Citation changes</h3>
      {added.map((c, i) => <p key={`a${i}`} className="text-body-regular text-text-primary">+ {c.source}{c.url ? ` (${c.url})` : ""} · valid as of {c.valid_as_of}</p>)}
      {removed.map((c, i) => <p key={`r${i}`} className="text-body-regular text-text-secondary line-through">− {c.source} · valid as of {c.valid_as_of}</p>)}
    </div>
  );
}
