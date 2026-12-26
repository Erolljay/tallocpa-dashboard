import type { ContactRole } from "@/lib/contacts/access";

/**
 * The kinds of notification (migration 20261213000001_notifications.sql). Shared by the
 * bell, the settings switches and the email sender. Keep in step with the kind check
 * on public.notifications.
 */

export type NotificationGroup = "returns" | "remittances" | "payments" | "requests" | "leads";
export type NotificationAudience = "staff" | "client";

export interface NotificationKindInfo {
  group: NotificationGroup;
  /** Who receives it; the settings page shows each person only their own kinds. */
  audience: NotificationAudience;
  /** The switch's label in settings. */
  label: string;
  /** The email's button. */
  action: string;
  /** What a phone shows on its lock screen: fixed words, never a client's name or an amount. */
  alert: string;
  /** Client kinds: whose alert it is on the client's side (keep in step with private.client_alert_side). */
  side?: "approver" | "maker" | "both";
  /** Staff kinds only the Owner receives; with `approver`, a reviewer acting for the Owner too. */
  ownerOnly?: boolean;
  approver?: boolean;
}

export const NOTIFICATION_KINDS = {
  return_ready_for_review: { group: "returns", audience: "staff", label: "A return is ready for my review", action: "Review the return", alert: "A return is ready for your review" },
  return_ready_for_approval: { group: "returns", audience: "staff", label: "A return is ready for final approval", action: "Approve the return", alert: "A return is ready for your final approval", ownerOnly: true, approver: true },
  return_sent_back: { group: "returns", audience: "staff", label: "My return was sent back", action: "See what to fix", alert: "A return was sent back to you" },
  return_client_query: { group: "returns", audience: "staff", label: "A client asked a question on a return", action: "Answer the question", alert: "A client asked a question on a return" },
  return_approved: { group: "returns", audience: "staff", label: "A return is approved and ready to file", action: "File the return", alert: "A return is approved and ready to file" },
  esubmission_result: { group: "returns", audience: "staff", label: "eSubmission validated or came back with errors", action: "Open the return", alert: "An eSubmission result came in" },
  unlock_requested: { group: "returns", audience: "staff", label: "Someone asked to lock or unlock a month", action: "Decide the request", alert: "A lock or unlock request needs your decision", ownerOnly: true, approver: true },
  quarter_close_requested: { group: "returns", audience: "staff", label: "A preparer asked to close a quarter of a client's books", action: "Open the quarter", alert: "A preparer asked to close a quarter" },
  unlock_decided: { group: "returns", audience: "staff", label: "My lock or unlock request was decided", action: "Open the books", alert: "Your lock or unlock request was decided" },
  bir_notice_flagged: { group: "returns", audience: "staff", label: "The BIR Mail Clerk found an urgent BIR notice (LOA, PAN, FAN, FLD, subpoena)", action: "Open the notice", alert: "An urgent BIR notice came in", ownerOnly: true },
  return_filed: { group: "returns", audience: "client", label: "A return was filed", action: "See your returns", alert: "A return was filed for you", side: "approver" },
  return_for_client_approval: { group: "returns", audience: "client", label: "A return is ready for my approval", action: "Review and approve", alert: "A return needs your approval", side: "approver" },
  return_query_answered: { group: "returns", audience: "client", label: "My question on a return was answered", action: "Read the answer", alert: "Your question on a return was answered", side: "approver" },

  remittance_ready_for_approval: { group: "remittances", audience: "staff", label: "An SSS, PhilHealth or Pag-IBIG remittance is ready for approval", action: "Approve the remittance", alert: "A remittance is ready for your approval", ownerOnly: true },
  remittance_remitted: { group: "remittances", audience: "client", label: "An SSS, PhilHealth or Pag-IBIG remittance was paid", action: "See the proof of payment", alert: "Your SSS, PhilHealth or Pag-IBIG was paid", side: "approver" },

  payment_proof_submitted: { group: "payments", audience: "staff", label: "A client sent proof of payment", action: "Verify the payment", alert: "A client sent proof of payment", ownerOnly: true },
  payment_verified: { group: "payments", audience: "client", label: "My payment was verified", action: "See billing", alert: "Your payment was verified", side: "approver" },
  payment_rejected: { group: "payments", audience: "client", label: "My payment could not be verified", action: "See billing", alert: "Your payment could not be verified", side: "approver" },
  statement_issued: { group: "payments", audience: "client", label: "A new statement of account", action: "View the statement", alert: "You have a new statement of account", side: "approver" },
  tax_unbilled: { group: "payments", audience: "staff", label: "A return's tax is not billed a day before its BIR deadline, or after it is approved or filed", action: "Bill the client", alert: "A return's tax is not billed yet", ownerOnly: true },

  request_from_client: { group: "requests", audience: "staff", label: "A client opened a request or replied", action: "Open the request", alert: "A client sent a request or a reply" },
  document_withdrawn: { group: "requests", audience: "staff", label: "A client replaced or deleted a file we returned", action: "Open the document", alert: "A client changed a file we returned" },
  documents_requested: { group: "requests", audience: "client", label: "Time to send this month's documents (the 20th)", action: "Upload documents", alert: "Time to send your documents for the month", side: "maker" },
  documents_missing: { group: "requests", audience: "client", label: "The month's documents are still missing before the cutoff", action: "Check the documents", alert: "Your monthly documents may still be missing", side: "approver" },
  request_from_firm: { group: "requests", audience: "client", label: "Tallo CPA sent a request or replied", action: "Open the request", alert: "Tallo CPA sent you a request or a reply", side: "maker" },
  request_assigned: { group: "requests", audience: "staff", label: "A request or ticket was handed to me", action: "Open the request", alert: "A request was handed to you" },
  task_assigned: { group: "requests", audience: "staff", label: "Someone gave me a task", action: "Open the task", alert: "You have a new task" },

  lead_new: { group: "leads", audience: "staff", label: "A new inquiry from the website", action: "Open the lead", alert: "New inquiry from the website", ownerOnly: true },
  discovery_call_booked: { group: "leads", audience: "staff", label: "A discovery call was booked", action: "Open the lead", alert: "A discovery call was booked" },
  client_meeting_booked: { group: "leads", audience: "staff", label: "A client booked a meeting with me", action: "Open the calendar", alert: "A client booked a meeting with you" },
  discovery_call_cancelled: { group: "leads", audience: "staff", label: "A discovery call was cancelled", action: "Open the lead", alert: "A discovery call was cancelled" },
  client_meeting_cancelled: { group: "leads", audience: "staff", label: "A client meeting with me was cancelled", action: "Open the calendar", alert: "A client meeting with you was cancelled" },
  meeting_cancelled: { group: "leads", audience: "client", label: "A meeting with us was cancelled", action: "Book another time", alert: "Your meeting with us was cancelled", side: "both" },
} as const satisfies Record<string, NotificationKindInfo>;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

export const NOTIFICATION_GROUPS: Record<NotificationGroup, string> = {
  returns: "Returns",
  remittances: "SSS, PhilHealth and Pag-IBIG",
  payments: "Payments and billing",
  requests: "Requests and tasks",
  leads: "Leads and calendar",
};

export function isNotificationKind(v: string): v is NotificationKind {
  return Object.hasOwn(NOTIFICATION_KINDS, v);
}

/**
 * The kinds a person can receive, for their settings page. Reviewers also get the
 * approver kinds: whoever the Owner names acting approver receives those.
 */
export function kindsFor(audience: NotificationAudience, role: "owner" | "reviewer" | "staff" | null): NotificationKind[] {
  return (Object.keys(NOTIFICATION_KINDS) as NotificationKind[]).filter((k) => {
    const info: NotificationKindInfo = NOTIFICATION_KINDS[k];
    if (info.audience !== audience) return false;
    if (audience === "client" || !info.ownerOnly) return true;
    return role === "owner" || (role === "reviewer" && info.approver === true);
  });
}

/**
 * The kinds a client's contact can receive, given their role in each of their businesses.
 * An approver gets the maker's too: they reach the approver when a business has no maker.
 */
export function clientKindsFor(roles: readonly ContactRole[]): NotificationKind[] {
  const all = kindsFor("client", null);
  if (roles.some((r) => r === "both" || r === "approver")) return all;
  if (!roles.includes("maker")) return [];
  return all.filter((k) => {
    const { side }: NotificationKindInfo = NOTIFICATION_KINDS[k];
    return side === "maker" || side === "both";
  });
}
