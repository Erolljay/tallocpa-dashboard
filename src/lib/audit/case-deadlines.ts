/**
 * Audit-case response due dates (docs/SECOND-MEMORY.md §12.3; build step 10), computed
 * by code from the date a notice was received, and **only from rule cards the Owner
 * approved** (public.audit_rules.approval = 'approved'):
 *
 *   authority (eLA)       10 calendar days to submit the records     RMO 22-2026 V(4)(a)
 *   first_notice_records  10 calendar days from receipt              RMO 22-2026 V(4)(b)
 *   pan                   15 days from receipt (reply before default) RMO 22-2026 V(6)(c); fresh 15 after consolidation, RMO 6-2026 III(B)(1)
 *   fan / fld             30 days from receipt (protest)              RMO 6-2026 III(B)(2) (fresh 30 after consolidation)
 *
 * Everything else has no computed date: the staff member enters the due date printed on
 * the notice (manual), and the reason is shown. NoD and FDDA periods are in the RR 12-99
 * due-process card, which the Owner put ON HOLD (Q94); a TVN or Mission Order, the Second
 * and Final Notice and the subpoena carry their own dates.
 *
 * A computed last day on a Saturday, Sunday or holiday moves by the single policy in
 * applyNonWorkingDayPolicy (below), and the basis says so. Pure.
 */
import { addDays, isWeekend, type IsoDate } from "@/lib/deadlines/dates";
import { nextWorkingDay } from "@/lib/deadlines/engine";

export const AUTHORITY_KINDS = ["eLA", "TVN", "MO"] as const;
export type AuthorityKind = (typeof AUTHORITY_KINDS)[number];

export const AUTHORITY_LABEL: Record<AuthorityKind, string> = {
  eLA: "eLA (electronic Letter of Authority)",
  TVN: "Tax Verification Notice",
  MO: "Mission Order",
};

export const EVENT_KINDS = ["authority", "first_notice_records", "second_final_notice", "subpoena", "nod", "pan", "fan", "fld", "fdda", "other"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_LABEL: Record<EventKind, string> = {
  authority: "Authority received (records requested)",
  first_notice_records: "First Notice (records)",
  second_final_notice: "Second and Final Notice",
  subpoena: "Subpoena duces tecum",
  nod: "Notice of Discrepancy",
  pan: "Preliminary Assessment Notice (PAN)",
  fan: "Final Assessment Notice (FAN)",
  fld: "Formal Letter of Demand (FLD)",
  fdda: "Final Decision on Disputed Assessment (FDDA)",
  other: "Other",
};

export interface DueRule {
  ruleKey: string;
  days: number;
  /** What is due and from when, quoting the card. */
  basis: string;
}

/** The computed rules. The authority rule applies to an eLA only. */
export const DUE_RULES: Partial<Record<EventKind, DueRule>> = {
  authority: {
    ruleKey: "rmo-22-2026",
    days: 10,
    basis:
      'Records requested with the eLA: 10 calendar days from receipt. RMO 22-2026 V(4)(a): "Failure of the taxpayer to submit required documents within ten (10) calendar days shall warrant the issuance of a First Notice" (the start point is not stated; counted from receipt of the eLA).',
  },
  first_notice_records: {
    ruleKey: "rmo-22-2026",
    days: 10,
    basis: 'Comply with the First Notice: 10 calendar days from receipt. RMO 22-2026 V(4)(b): a Second and Final Notice follows if not complied with "within ten (10) calendar days from its receipt".',
  },
  pan: {
    ruleKey: "rmo-22-2026",
    days: 15,
    basis:
      'Reply to the PAN: 15 days from receipt. RMO 22-2026 V(6)(c): the FLD/FAN issues "after the lapse of fifteen (15) days from the taxpayer\'s receipt of the PAN, at which point the taxpayer shall be considered in default". After a consolidation, RMO 6-2026 III(B)(1): "A fresh fifteen (15)-day response period shall run from receipt of the Consolidated PAN".',
  },
  fan: {
    ruleKey: "rmo-06-2026",
    days: 30,
    basis: 'Protest the FAN: 30 days from receipt. RMO 6-2026 III(B)(2): "A fresh thirty (30)-day protest period shall run from receipt of the Consolidated FAN".',
  },
  fld: {
    ruleKey: "rmo-06-2026",
    days: 30,
    basis: 'Protest the FLD/FAN: 30 days from receipt. RMO 6-2026 III(B)(2): "A fresh thirty (30)-day protest period shall run from receipt of the Consolidated FAN".',
  },
};

/** Why there is no computed date for a kind: shown to staff, who enter the notice's date. */
export const MANUAL_REASON: Record<EventKind, string> = {
  authority: "A TVN or Mission Order sets its own dates: enter the due date printed on it.",
  first_notice_records: "",
  second_final_notice: "No period for the Second and Final Notice is in an approved rule card: enter the due date printed on the notice.",
  subpoena: "Enter the date and time the subpoena gives.",
  nod: "The NoD period is in the RR 12-99 due-process card, which the Owner put ON HOLD: enter the due date printed on the notice.",
  pan: "",
  fan: "",
  fld: "",
  fdda: "The FDDA appeal periods are in the RR 12-99 due-process card (and NIRC Sec. 228), which the Owner put ON HOLD: enter the due date yourself.",
  other: "Enter the due date given in the notice, if any.",
};

// ── The non-working-day policy (one place, so the Owner can change it) ──────

/**
 * What happens when a computed last day falls on a Saturday, Sunday or holiday.
 * "next_working_day": move to the next working day (as the filing deadlines do, and as
 * the Rules of Court count a period ending on a non-working day). "keep": leave it.
 * The Owner's policy: change it here.
 */
export const NON_WORKING_DAY_POLICY: "next_working_day" | "keep" = "next_working_day";

export function applyNonWorkingDayPolicy(date: IsoDate, holidays: ReadonlySet<IsoDate>, policy = NON_WORKING_DAY_POLICY): { date: IsoDate; note: string | null } {
  const nonWorking = isWeekend(date) || holidays.has(date);
  if (!nonWorking || policy === "keep") return { date, note: nonWorking ? `The last day, ${date}, is not a working day; kept as is (firm policy).` : null };
  const moved = nextWorkingDay(date, holidays);
  const why = holidays.has(date) ? "a holiday" : "a Saturday or Sunday";
  return { date: moved, note: `The last day, ${date}, falls on ${why}; moved to the next working day, ${moved} (firm policy).` };
}

// ── Computing an event's due date ───────────────────────────────

export type DueResult =
  | { manual: false; dueOn: IsoDate; dueBasis: string; ruleKey: string }
  | { manual: true; reason: string };

/**
 * The due date of an event from its receipt, or manual with the reason. `approved` is the
 * set of rule-card keys the Owner approved: a rule whose card is not approved computes
 * nothing.
 */
export function computeEventDue(
  e: { kind: EventKind; authorityKind: AuthorityKind; receivedOn: IsoDate | null },
  holidays: ReadonlySet<IsoDate>,
  approved: ReadonlySet<string>,
): DueResult {
  const rule = e.kind === "authority" && e.authorityKind !== "eLA" ? undefined : DUE_RULES[e.kind];
  if (!rule) return { manual: true, reason: MANUAL_REASON[e.kind] || "Enter the due date given in the notice." };
  if (!approved.has(rule.ruleKey)) return { manual: true, reason: `The rule card ${rule.ruleKey} is not approved by the Owner, so no date is computed: enter the due date printed on the notice.` };
  if (!e.receivedOn) return { manual: true, reason: "Enter the date the notice was received to compute the due date." };
  const last = addDays(e.receivedOn, rule.days);
  const rolled = applyNonWorkingDayPolicy(last, holidays);
  return {
    manual: false,
    dueOn: rolled.date,
    dueBasis: `${rule.basis} Received ${e.receivedOn} + ${rule.days} days = ${last}.${rolled.note ? ` ${rolled.note}` : ""}`,
    ruleKey: rule.ruleKey,
  };
}

/** In a line, for a form: whether a kind's due date is computed (and how), or why not. */
export function dueSummary(kind: EventKind, authorityKind: AuthorityKind, approved: ReadonlySet<string>): { computed: boolean; text: string } {
  const r = computeEventDue({ kind, authorityKind, receivedOn: "2026-01-05" }, new Set(), approved);
  if (r.manual) return { computed: false, text: r.reason };
  const rule = DUE_RULES[kind]!;
  const policy = NON_WORKING_DAY_POLICY === "next_working_day" ? " A last day on a Saturday, Sunday or holiday moves to the next working day." : "";
  return { computed: true, text: `${rule.basis.split(":")[0]}: ${rule.days} days from the date received (${rule.ruleKey.toUpperCase()}).${policy}` };
}

/** The non-working days for a client: national days plus local ones of its RDO. */
export function holidaysFor(rows: { date: string; kind: string; rdo_codes?: string[] | null }[], rdo: string | null): Set<IsoDate> {
  const code = (rdo ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return new Set(
    rows
      .filter((h) => h.kind !== "local" || (code !== "" && (h.rdo_codes ?? []).some((c) => c.replace(/\D/g, "").replace(/^0+/, "") === code)))
      .map((h) => String(h.date).slice(0, 10)),
  );
}

/** The kind of audit event a BIR-mail notice type opens, if any (BIR Mail Clerk link). */
export function eventKindForNotice(notice: string | null): { kind: EventKind; authorityKind?: AuthorityKind } | null {
  switch (notice) {
    case "loa":
      return { kind: "authority", authorityKind: "eLA" };
    case "tvn":
      return { kind: "authority", authorityKind: "TVN" };
    case "pan":
      return { kind: "pan" };
    case "fan":
      return { kind: "fan" };
    case "fld":
      return { kind: "fld" };
    case "subpoena":
      return { kind: "subpoena" };
    default:
      return null;
  }
}

/** "Due in 3 days", "Due today", "4 days overdue". */
export function dueText(dueOn: IsoDate, today: IsoDate): string {
  const days = Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return "Due today";
  if (days > 0) return `Due in ${days} day${days === 1 ? "" : "s"}`;
  return `${-days} day${days === -1 ? "" : "s"} overdue`;
}

/** "Records for the eLA", "Reply to the PAN"…: what is due, for deadline lists. */
export function auditDeadlineLabel(kind: string, authorityKind: string): string {
  switch (kind) {
    case "authority":
      return `Records for the ${authorityKind}`;
    case "first_notice_records":
      return "Records: First Notice";
    case "second_final_notice":
      return "Second and Final Notice";
    case "subpoena":
      return "Subpoena";
    case "nod":
      return "Notice of Discrepancy";
    case "pan":
      return "Reply to the PAN";
    case "fan":
      return "Protest the FAN";
    case "fld":
      return "Protest the FLD";
    case "fdda":
      return "FDDA";
    default:
      return "BIR audit notice";
  }
}

/** The single-instance warning (RMO 1-2026 Sec. IV), shown when a second eLA is added for an open year. */
export const SECOND_ELA_WARNING =
  "This client already has an open eLA case for this taxable year. RMO 1-2026 Sec. IV: \"The issuance of multiple or overlapping eLAs covering the same taxpayer and taxable year is prohibited\" (single-instance audit). RMO 22-2026 IV(1)(b) still allows a subsequent eLA \"for purposes of continuity of audit\" (e.g. a Replacement eLA). Check which it is before answering.";
