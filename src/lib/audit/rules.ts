/** Reading public.audit_rules (migration 20270116000002) for the app and the Firm Wiki. */
import type { WikiAuditRule } from "@/lib/wiki/firm-wiki";
import type { Approval, Verification } from "./cards";

export const AUDIT_RULE_COLUMNS =
  "key, issuance, title, date_issued, date_label, effectivity, status, status_label, supersedes, official_source, verified_against, verification, approval, approved_at, approval_note, summary, body_md, researched_on";

export interface AuditRuleRow {
  key: string;
  issuance: string;
  title: string;
  date_issued: string;
  date_label: string;
  effectivity: string;
  status: string;
  status_label: string;
  supersedes: string[];
  official_source: string;
  verified_against: string;
  verification: Verification;
  approval: Approval;
  approved_at: string | null;
  approval_note: string | null;
  summary: string;
  body_md: string;
  researched_on: string | null;
}

export const toWikiAuditRule = (r: AuditRuleRow): WikiAuditRule => ({
  key: r.key,
  issuance: r.issuance,
  title: r.title,
  dateIssued: r.date_issued,
  dateLabel: r.date_label,
  effectivity: r.effectivity,
  status: r.status,
  statusLabel: r.status_label,
  supersedes: r.supersedes ?? [],
  officialSource: r.official_source,
  verifiedAgainst: r.verified_against,
  verification: r.verification,
  approval: r.approval,
  approvedAt: r.approved_at,
  approvalNote: r.approval_note,
  summary: r.summary,
  bodyMd: r.body_md,
  researchedOn: r.researched_on,
});

/** An http(s) address from a card's official_source text (it may carry notes after the address), or null. */
export function sourceUrl(text: string): string | null {
  const m = /https?:\/\/[^\s<>"')]+/.exec(text);
  return m ? m[0].replace(/[.,;:]+$/, "") : null;
}
