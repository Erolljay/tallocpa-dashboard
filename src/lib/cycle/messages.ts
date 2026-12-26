/**
 * Wording of the monthly document request and reminder (spec §3.10, §3.13).
 *
 * A client on the quarterly close has two dates (Owner, 1 December 2026): payroll and
 * purchases with withholding tax are needed every month by the monthly cutoff, because the
 * monthly 0619-E and 1601-C depend on them; every other document is due by the quarter's
 * cutoff, and the monthly message is only a reminder for those.
 */
import { showMonth } from "@/lib/documents/labels";
import type { EmailContent } from "@/lib/email/layout";
import { quarterDates, quarterName, quarterOf } from "@/lib/periods/quarter";

const dayFmt = new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const showDay = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));

/**
 * "request": the maker's, on the 20th of the month itself. "approver_missing" and
 * "approver_rest": the approver's, three days before the cutoff, when nothing or only the
 * first weeks came in (migration 20270207000003). "reminder": the last email, the day before
 * the cutoff. "payroll_reminder": other documents of the month came in, the payroll did not
 * (quarterly close; migration 20270122000012).
 */
export type NoticeKind = "request" | "approver_missing" | "approver_rest" | "reminder" | "payroll_reminder";

/** Sent as a notification (bell, phone and email), so without a greeting; the others are emails only. */
export const isNotification = (kind: NoticeKind): kind is "request" | "approver_missing" | "approver_rest" =>
  kind === "request" || kind === "approver_missing" || kind === "approver_rest";

/** The quarter a cycle month belongs to, for the two-date wording. */
export interface CycleQuarter {
  /** "October to December 2026". */
  name: string;
  /** The day the quarter's other documents are due (the 10th of the month after it). */
  cutoff: string;
}

/**
 * The quarter of a cycle month when the client closes by the quarter in that month (the
 * month is on or after clients.quarterly_from); null while the client is still monthly.
 */
export function cycleQuarter(period: string, quarterlyFrom: string | null | undefined, fyeMonth: number): CycleQuarter | null {
  if (!quarterlyFrom || period.slice(0, 10) < quarterlyFrom.slice(0, 10)) return null;
  const q = quarterOf(period.slice(0, 10), fyeMonth);
  return { name: quarterName(q.start, q.end), cutoff: quarterDates(q).cutoff };
}

/** The sentence with the two dates, shared by the email and the portal month card. */
export function twoDates(month: string, due: string, quarter: CycleQuarter, tomorrow = false): string {
  return `Payroll and purchases with withholding tax for ${month} are needed by ${tomorrow ? "tomorrow, " : ""}${due}. Other documents of the quarter (${quarter.name}) are due by ${showDay(quarter.cutoff)}.`;
}

const hello = (kind: NoticeKind) => (isNotification(kind) ? [] : ["Hello,", ""]);
const thanks = (kind: NoticeKind) => (isNotification(kind) ? [] : ["", "Thank you,", "Tallo CPA"]);

export function cycleMessage(
  kind: NoticeKind,
  p: { clientName: string; period: string; cutoff: string; portalUrl: string; quarter?: CycleQuarter | null; today?: string },
): EmailContent {
  const month = showMonth(p.period);
  const due = showDay(p.cutoff);
  if (kind === "payroll_reminder") return payrollMessage(p, month, due);
  if (kind === "approver_missing" || kind === "approver_rest") return approverMessage(kind, p, month, due);
  if (kind === "request" && p.today && p.today.slice(0, 7) === p.period.slice(0, 7)) return earlyRequest(p, month, due);
  if (p.quarter) return quarterlyMessage(kind, { ...p, quarter: p.quarter }, month, due);
  const subject = kind === "request" ? `${month} documents for ${p.clientName} — due ${due}` : `Reminder: ${month} documents are due tomorrow`;
  const lead =
    kind === "request"
      ? `Please send ${p.clientName}'s ${month} documents by ${due}.`
      : `We have not received ${p.clientName}'s ${month} documents yet. They are due tomorrow, ${due}.`;
  const bodyText = [
    ...hello(kind),
    lead,
    "",
    "Upload sales invoices, purchase and expense receipts, and BIR 2307s from your phone or computer.",
    "",
    "If there were no transactions this month, open the portal and tap \"Nothing to submit\".",
    "Documents sent after the cutoff are counted in the next month and may carry a late-submission fee.",
    ...thanks(kind),
  ].join("\n");
  return {
    subject,
    heading: kind === "request" ? `${month} documents are due ${due}` : `${month} documents are due tomorrow`,
    preheader: lead,
    bodyText,
    action: { label: "Upload documents", url: p.portalUrl },
  };
}

/** The maker's request while the month is still running (the 20th): the first and second week now, the rest by the cutoff. */
function earlyRequest(p: { clientName: string; portalUrl: string; quarter?: CycleQuarter | null }, month: string, due: string): EmailContent {
  const now = `Please send ${p.clientName}'s ${month} documents from the first and second week now.`;
  const lead = p.quarter ? now : `${now} The rest are due by ${due}.`;
  const bodyText = [
    lead,
    ...(p.quarter ? ["", twoDates(month, due, p.quarter)] : []),
    "",
    "Upload sales invoices, purchase and expense receipts, and BIR 2307s from your phone or computer. You do not need to wait for the month to end.",
    "",
    "If the month ends with no transactions, open the portal and tap \"Nothing to submit\".",
  ].join("\n");
  return { subject: `Time to send ${p.clientName}'s ${month} documents`, heading: `Time to send your ${month} documents`, preheader: lead, bodyText, action: { label: "Upload documents", url: p.portalUrl } };
}

/** The approver's reminder three days before the cutoff: nothing came in, or only the first weeks did. */
function approverMessage(
  kind: "approver_missing" | "approver_rest",
  p: { clientName: string; portalUrl: string; quarter?: CycleQuarter | null },
  month: string,
  due: string,
): EmailContent {
  const what = `${p.clientName}'s ${month} documents`;
  const missing = kind === "approver_missing";
  const lead = missing ? `We have not received ${what} yet.` : `We have some of ${what}, and nothing since the month ended.`;
  const first = p.quarter ? lead : `${lead} ${missing ? "They are" : "The rest are"} due by ${due}.`;
  const bodyText = [
    first,
    ...(p.quarter ? ["", twoDates(month, due, p.quarter)] : []),
    "",
    "Please check with the person who sends them, or send them yourself from your phone or computer.",
    "",
    missing
      ? "If there were no transactions this month, open the portal and tap \"Nothing to submit\"."
      : `If everything is in, open the portal and confirm that you have sent everything for ${month}.`,
  ].join("\n");
  const subject = missing ? `${what} have not come in yet` : `Some of ${what} may still be missing`;
  return { subject, heading: subject, preheader: first, bodyText, action: { label: "Check the documents", url: p.portalUrl } };
}

/** The payroll is the one thing missing: the client sent other documents of the month. */
function payrollMessage(p: { clientName: string; portalUrl: string }, month: string, due: string): EmailContent {
  const lead = `We have ${p.clientName}'s other ${month} documents. The payroll for ${month} is still needed by ${due}.`;
  const bodyText = [
    "Hello,",
    "",
    lead,
    "",
    "We need the payroll each month for your withholding tax return on compensation (1601-C) and for the SSS, PhilHealth and Pag-IBIG contributions.",
    "",
    "Send the payroll register from your phone or computer, as you have it.",
    "",
    "If nobody was paid this month, reply to this email so we can note it.",
    "",
    "Thank you,",
    "Tallo CPA",
  ].join("\n");
  return {
    subject: `Reminder: ${month} payroll for ${p.clientName} is needed by ${due}`,
    heading: `${month} payroll is needed by ${due}`,
    preheader: lead,
    bodyText,
    action: { label: "Send the payroll", url: p.portalUrl },
  };
}

/** The same request and reminder for a client on the quarterly close: two dates, and the month as a reminder only. */
function quarterlyMessage(
  kind: NoticeKind,
  p: { clientName: string; portalUrl: string; quarter: CycleQuarter },
  month: string,
  due: string,
): EmailContent {
  const dates = twoDates(month, due, p.quarter, kind === "reminder");
  const lead = kind === "request" ? dates : `We have not received ${p.clientName}'s ${month} documents yet. ${dates}`;
  const bodyText = [
    ...hello(kind),
    lead,
    "",
    "We need the payroll and those purchases each month for your monthly withholding tax returns (0619-E and 1601-C).",
    `For ${p.clientName}'s other ${month} documents (sales invoices, receipts and BIR 2307s) this is a reminder, not a deadline. Sending them now keeps your books up to date.`,
    "",
    "Upload them from your phone or computer.",
    "",
    "If there were no transactions this month, open the portal and tap \"Nothing to submit\".",
    ...thanks(kind),
  ].join("\n");
  return {
    subject:
      kind === "request"
        ? `${month} documents for ${p.clientName}: payroll and withholding tax purchases by ${due}`
        : `Reminder: ${month} payroll and withholding tax purchases are needed tomorrow`,
    heading: kind === "request" ? `${month}: payroll and withholding tax purchases by ${due}` : `${month} payroll and withholding tax purchases are needed tomorrow`,
    preheader: lead,
    bodyText,
    action: { label: "Upload documents", url: p.portalUrl },
  };
}
