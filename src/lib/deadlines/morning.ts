/**
 * The 7:00 am morning email (Owner's decision 5; docs/UX-REVIEW.md, safeguard 4).
 *   - The Owner: every overdue and critical filing, how many are at risk, and the coverage gaps.
 *   - Each preparer and reviewer: their own filings that are overdue, critical or at risk.
 * Nobody gets an email on a morning with nothing for them. Pure, so it can be tested.
 */
import type { EmailContent } from "@/lib/email/layout";
import type { Gap } from "./coverage";
import { RISK_LABELS, type RiskState } from "./safeguards";
import type { BoardRow } from "./safeguards-load";

const longDay = (day: string) => new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const shortDay = (day: string) => new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
const NEEDS: readonly RiskState[] = ["overdue", "critical", "at_risk"];

function line(r: BoardRow, origin: string): string {
  const next = r.risk.next;
  const step = next ? ` · next: ${next.label} (${next.who}, ${r.risk.late.some((s) => s.key === next.key) ? "was due" : "by"} ${shortDay(next.target)})` : "";
  const cause = r.risk.cause ? ` · waiting on ${r.risk.cause === "client" ? "the client" : "us"}` : "";
  return `- ${RISK_LABELS[r.risk.state]} · ${r.clientName} · ${r.form} ${r.periodLabel} · due ${shortDay(r.dueDate)}${step}${cause}\n  ${origin}/app/filings/${r.id}`;
}

export interface Email extends EmailContent {
  to: string;
}

/** An audit-case notice still to answer (public.audit_deadlines; docs/SECOND-MEMORY.md §12.3). */
export interface AuditDeadline {
  caseId: string;
  clientId: string;
  clientName: string;
  taxableYear: number;
  label: string;
  dueOn: string;
}

/** Days ahead an audit deadline shows in the Owner's morning email. */
export const AUDIT_EMAIL_DAYS = 7;

function auditLine(a: AuditDeadline, day: string, origin: string): string {
  return `- ${a.dueOn < day ? "Overdue since" : "Due"} ${shortDay(a.dueOn)} · ${a.clientName} · ${a.label} (TY ${a.taxableYear})\n  ${origin}/app/clients/${a.clientId}/audit`;
}

/** An SEC GIS or AFS not yet filed (public.sec_deadlines; Owner decision Q100). */
export interface SecDeadline {
  clientId: string;
  clientName: string;
  year: number;
  /** "SEC – GIS" or "SEC – AFS". */
  label: string;
  dueOn: string;
  flag: string | null;
}

/** Days ahead an SEC deadline shows in the Owner's morning email. */
export const SEC_EMAIL_DAYS = 14;

function secLine(s: SecDeadline, day: string, origin: string): string {
  return `- ${s.dueOn < day ? "Overdue since" : "Due"} ${shortDay(s.dueOn)} · ${s.clientName} · ${s.label} ${s.year}${s.flag ? ` (${s.flag})` : ""}\n  ${origin}/app/clients/${s.clientId}`;
}

export function ownerEmail(day: string, board: BoardRow[], gaps: Gap[], origin: string, to: string, audit: AuditDeadline[] = [], sec: SecDeadline[] = []): Email | null {
  const urgent = board.filter((r) => r.risk.state === "overdue" || r.risk.state === "critical");
  const atRisk = board.filter((r) => r.risk.state === "at_risk").length;
  const limit = new Date(Date.parse(`${day}T00:00:00Z`) + AUDIT_EMAIL_DAYS * 86_400_000).toISOString().slice(0, 10);
  const auditSoon = audit.filter((a) => a.dueOn <= limit).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const secLimit = new Date(Date.parse(`${day}T00:00:00Z`) + SEC_EMAIL_DAYS * 86_400_000).toISOString().slice(0, 10);
  const secSoon = sec.filter((s) => s.dueOn <= secLimit).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  if (urgent.length === 0 && gaps.length === 0 && auditSoon.length === 0 && secSoon.length === 0) return null;
  const text = [
    urgent.length ? `Overdue and critical (${urgent.length}):` : "Nothing overdue or critical.",
    ...urgent.map((r) => line(r, origin)),
    "",
    atRisk ? `${atRisk} more at risk: the preparers and reviewers have them in their own email.` : "",
    gaps.length ? `Coverage gaps (${gaps.length}): a filing that is never created never turns red.` : "",
    ...gaps.map((g) => `- ${g.clientName}: ${g.text}`),
    "",
    auditSoon.length ? `BIR audit deadlines, overdue or in the next ${AUDIT_EMAIL_DAYS} days (${auditSoon.length}):` : "",
    ...auditSoon.map((a) => auditLine(a, day, origin)),
    "",
    secSoon.length ? `SEC GIS and AFS, overdue or in the next ${SEC_EMAIL_DAYS} days (${secSoon.length}):` : "",
    ...secSoon.map((s) => secLine(s, day, origin)),
  ].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  return {
    to,
    subject: `Deadlines: ${urgent.length} critical or overdue${gaps.length ? `, ${gaps.length} coverage gap${gaps.length === 1 ? "" : "s"}` : ""}${auditSoon.length ? `, ${auditSoon.length} BIR audit deadline${auditSoon.length === 1 ? "" : "s"}` : ""}${secSoon.length ? `, ${secSoon.length} SEC deadline${secSoon.length === 1 ? "" : "s"}` : ""}`,
    heading: `Deadlines for ${longDay(day)}`,
    bodyText: text.join("\n").trim(),
    action: { label: "All deadlines", url: `${origin}/app/deadlines?show=all` },
  };
}

/** One email per person who is preparer or reviewer on a filing that needs attention. */
export function staffEmails(day: string, board: BoardRow[], emailOf: Map<string, string>, origin: string): Email[] {
  const byPerson = new Map<string, BoardRow[]>();
  for (const r of board) {
    if (!NEEDS.includes(r.risk.state)) continue;
    for (const p of [r.preparer, r.reviewer]) {
      if (!p) continue;
      const list = byPerson.get(p.userId) ?? [];
      if (!list.includes(r)) list.push(r);
      byPerson.set(p.userId, list);
    }
  }
  const out: Email[] = [];
  for (const [userId, rows] of byPerson) {
    const to = emailOf.get(userId);
    if (!to) continue;
    out.push({
      to,
      subject: `Your deadlines: ${rows.length} filing${rows.length === 1 ? "" : "s"} need${rows.length === 1 ? "s" : ""} you`,
      heading: "Your deadlines",
      bodyText: [`Filings on your clients that need attention, ${longDay(day)}:`, "", ...rows.map((r) => line(r, origin))].join("\n"),
      action: { label: "Your deadlines", url: `${origin}/app/deadlines` },
    });
  }
  return out;
}
