import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { MarkdownView } from "@/components/audit/markdown-view";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { APPROVAL_LABEL, APPROVAL_TONE, VERIFICATION_LABEL } from "@/lib/audit/cards";
import { AUDIT_RULE_COLUMNS, sourceUrl, type AuditRuleRow } from "@/lib/audit/rules";
import { supabaseServer } from "@/lib/supabase/server";
import { ApprovalForm } from "../forms";

export default function AuditRulePage(props: PageProps<"/app/settings/audit-rules/[key]">) {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings/audit-rules" className="text-button-ghost-foreground hover:underline">BIR Audit Rules</Link>
      </p>
      <Suspense fallback={<Skeleton rows={10} />}>
        <AuditRule params={props.params} />
      </Suspense>
    </>
  );
}

const fmtDateTime = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(d));

async function AuditRule({ params }: { params: PageProps<"/app/settings/audit-rules/[key]">["params"] }) {
  const { key } = await params;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();
  const { data } = await supabase.from("audit_rules").select(`${AUDIT_RULE_COLUMNS}, approved_by, prepared_by_name, prepared_at`).eq("key", key).maybeSingle();
  if (!data) notFound();
  const r = data as unknown as AuditRuleRow & { approved_by: string | null; prepared_by_name: string | null; prepared_at: string | null };
  const { data: approver } = r.approved_by ? await supabase.from("staff_profiles").select("full_name").eq("user_id", r.approved_by).maybeSingle() : { data: null };
  const link = sourceUrl(r.official_source);

  const facts: [string, ReactNode][] = [
    ["Title", r.title],
    ["Date issued", r.date_issued],
    ["Effectivity", r.effectivity],
    ["Status", r.status],
    ["Supersedes or amends", r.supersedes.length ? r.supersedes.join("; ") : "—"],
    ["Official source", link ? <a href={link} target="_blank" rel="noopener noreferrer" dir="ltr" className="break-all text-button-ghost-foreground hover:underline">{r.official_source}</a> : r.official_source || "—"],
    ["Checked against", r.verified_against],
    ["Researched on", r.researched_on ?? "—"],
    ...(r.prepared_by_name ? ([["Prepared by", `${r.prepared_by_name}${r.prepared_at ? `, ${fmtDateTime(r.prepared_at)}` : ""}`]] as [string, ReactNode][]) : []),
  ];

  return (
    <>
      <PageHeader
        title={r.issuance}
        description={r.summary}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={r.verification === "official" ? "done" : "waiting"}>{VERIFICATION_LABEL[r.verification]}</Badge>
            <Badge tone={APPROVAL_TONE[r.approval]}>{APPROVAL_LABEL[r.approval]}</Badge>
            {r.prepared_by_name && <Badge>Prepared by {r.prepared_by_name}</Badge>}
          </div>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title="The card">
          {r.approval !== "approved" && (
            <div className="mb-4">
              <Notice tone="waiting">{APPROVAL_LABEL[r.approval]}: not approved by the Owner. Do not rely on this card until it is approved.</Notice>
            </div>
          )}
          <MarkdownView markdown={r.body_md} />
        </Card>
        <div className="flex flex-col gap-6">
          <Card title="Approval">
            <p className="mb-4 text-body-regular text-text-secondary">
              {APPROVAL_LABEL[r.approval]}
              {r.approved_at ? ` on ${fmtDateTime(r.approved_at)}${approver?.full_name ? ` by ${approver.full_name}` : ""}` : ""}
              {r.approval_note ? `. ${r.approval_note}` : "."}
            </p>
            {isOwner ? <ApprovalForm ruleKey={r.key} approval={r.approval} note={r.approval_note} /> : <p className="text-caption-1-regular text-text-tertiary">Only the Owner approves or holds a card.</p>}
          </Card>
          <Card title="Card details">
            <dl className="flex flex-col gap-3">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-caption-1-medium text-text-tertiary">{label}</dt>
                  <dd className="text-body-regular text-text-primary">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
