import Link from "next/link";
import { Suspense } from "react";
import { FilingsTabs } from "@/app/(platform)/app/nav/section-tabs";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { APPROVAL_LABEL, APPROVAL_TONE, VERIFICATION_LABEL, type Approval, type Verification } from "@/lib/audit/cards";
import { describeLimit, THRESHOLD_COLUMNS, toThreshold, type ThresholdRow } from "@/lib/audit/thresholds";
import { supabaseServer } from "@/lib/supabase/server";
import { ThresholdEditor } from "./forms";

export default function AuditRulesPage() {
  return (
    <>
      <PageHeader
        title="BIR Audit Rules"
        description="One card per BIR issuance: how the BIR selects, authorizes and assesses, checked against the official text where it could be. Rely only on cards you approved. The thresholds below are the firm's lines for the Audit Risk Check; they keep the books correct and the explanations ready, never a target."
      />
      <FilingsTabs active="audit_rules" />
      <Suspense fallback={<Skeleton rows={8} />}>
        <AuditRules />
      </Suspense>
    </>
  );
}

interface CardRow {
  key: string;
  issuance: string;
  date_label: string;
  status_label: string;
  verification: Verification;
  approval: Approval;
  summary: string;
  prepared_by_name: string | null;
}

async function AuditRules() {
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();
  const [{ data: cards }, { data: thresholds }] = await Promise.all([
    supabase.from("audit_rules").select("key, issuance, date_label, status_label, verification, approval, summary, prepared_by_name").order("sort_order").order("key"),
    supabase.from("audit_risk_thresholds").select(THRESHOLD_COLUMNS).order("sort_order").order("key"),
  ]);
  const rules = (cards ?? []) as CardRow[];
  const issuanceOf = new Map(rules.map((r) => [r.key, r.issuance]));

  return (
    <div className="space-y-6">
      <Card title="Rule cards">
        {rules.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No cards yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-body-regular">
              <thead className="text-body-medium text-text-tertiary">
                <tr>
                  <th scope="col" className="pb-2 text-start">Issuance</th>
                  <th scope="col" className="pb-2 text-start">Date</th>
                  <th scope="col" className="pb-2 text-start">Status</th>
                  <th scope="col" className="pb-2 text-start">Verified</th>
                  <th scope="col" className="pb-2 text-start">Approval</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.key} className="border-t border-separator-border align-top transition-colors duration-150 hover:bg-background-secondary-hover">
                    <td className="py-3 pe-4">
                      <Link href={`/app/settings/audit-rules/${r.key}`} className="text-body-medium text-text-primary hover:underline">{r.issuance}</Link>
                      <p className="text-caption-1-regular text-text-tertiary">{r.summary}</p>
                      {r.prepared_by_name && <p className="text-caption-1-regular text-text-secondary">Prepared by {r.prepared_by_name}</p>}
                    </td>
                    <td className="py-3 pe-4 whitespace-nowrap text-text-secondary">{r.date_label}</td>
                    <td className="py-3 pe-4 text-text-secondary">{r.status_label}</td>
                    <td className="py-3 pe-4">{r.verification === "official" ? <Badge tone="done">{VERIFICATION_LABEL.official}</Badge> : <Badge tone="waiting">{VERIFICATION_LABEL.secondary}</Badge>}</td>
                    <td className="py-3"><Badge tone={APPROVAL_TONE[r.approval]}>{APPROVAL_LABEL[r.approval]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Audit risk thresholds">
        <p className="mb-4 text-body-regular text-text-secondary">
          Red is checked first, then amber; anything else is green. A blank limit switches that level off.{isOwner ? " Only you change these." : " Only the Owner changes these."}
        </p>
        <ul className="flex flex-col divide-y divide-separator-border">
          {((thresholds ?? []) as ThresholdRow[]).map((t) => {
            const th = toThreshold(t);
            return (
              <li key={t.key} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="text-body-medium text-text-primary">{t.label}</p>
                  <span className="text-caption-1-regular text-text-tertiary">
                    Amber {describeLimit(th.amber, th.amberInclusive, th.direction, t.unit)} · Red {describeLimit(th.red, th.redInclusive, th.direction, t.unit)} ·{" "}
                    <Link href={`/app/settings/audit-rules/${t.rule_key}`} className="text-button-ghost-foreground hover:underline">{issuanceOf.get(t.rule_key) ?? t.rule_key}</Link>
                  </span>
                </div>
                {isOwner ? (
                  <ThresholdEditor thresholdKey={t.key} direction={th.direction} unit={t.unit} amber={th.amber} red={th.red} amberInclusive={th.amberInclusive} redInclusive={th.redInclusive} notes={t.notes} />
                ) : (
                  t.notes && <p className="text-caption-1-regular text-text-secondary">{t.notes}</p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
