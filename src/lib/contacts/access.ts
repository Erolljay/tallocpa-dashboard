/**
 * What a contact (a person on the client's side) may do for one business.
 * Mirrors client_users.access and private.client_guard() in
 * supabase/migrations/20270102000001_contact_access.sql: the database enforces it,
 * these helpers only decide what the portal shows.
 */
export const CONTACT_ACCESS = ["full", "uploader", "viewer"] as const;
export type ContactAccess = (typeof CONTACT_ACCESS)[number];

/**
 * A contact's role for one business, as staff choose it and as everyone sees it (Owner,
 * 26 December 2026): what they may do and whose alerts they get, in one choice.
 * Stored as client_users.access + also_maker (rowOf, roleOf). Who gets which alert:
 * private.client_alert_side() in 20270207000002_client_alert_roles.sql.
 */
export const CONTACT_ROLES = ["both", "approver", "maker", "viewer"] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const ROLE_LABEL: Record<ContactRole, string> = {
  both: "Maker and approver",
  approver: "Approver",
  maker: "Maker",
  viewer: "Viewer",
};

export const ROLE_HINT: Record<ContactRole, string> = {
  both: "One person who does everything: uploads, approves and pays. Gets every alert.",
  approver: "Approves returns, pays statements and decides on missing 2307s; may also upload. Gets the return, billing and payment alerts, and a reminder when the month's documents are still missing.",
  maker: "Uploads documents, answers requests, confirms the month and books meetings. Cannot approve or pay. Gets the document request alerts and the monthly reminder on the 20th.",
  viewer: "Sees status, returns, reports and statements. Cannot upload, approve or pay. Gets no alerts.",
};

/** Badge tone per role on staff screens. */
export const ROLE_TONE: Record<ContactRole, "done" | "progress" | "neutral"> = { both: "done", approver: "done", maker: "progress", viewer: "neutral" };

/** What is stored for a role. */
export function rowOf(role: ContactRole): { access: ContactAccess; also_maker: boolean } {
  switch (role) {
    case "approver": return { access: "full", also_maker: false };
    case "maker": return { access: "uploader", also_maker: true };
    case "viewer": return { access: "viewer", also_maker: true };
    default: return { access: "full", also_maker: true };
  }
}

/** The role a stored row means. Without one (contacts linked before roles existed) it is both. */
export function roleOf(row: { access?: string | null; also_maker?: boolean | null } | null | undefined): ContactRole {
  if (row?.access === "uploader") return "maker";
  if (row?.access === "viewer") return "viewer";
  return row?.also_maker === false ? "approver" : "both";
}

/** Contacts are linked but none may approve: return and billing alerts would reach nobody. */
export function noApprover(roles: readonly ContactRole[]): boolean {
  return roles.length > 0 && !roles.some((r) => r === "both" || r === "approver");
}

/** Contacts are linked but none is the maker: document requests go to the approvers. */
export function noMaker(roles: readonly ContactRole[]): boolean {
  return roles.length > 0 && !roles.some((r) => r === "both" || r === "maker");
}

export function isContactAccess(v: unknown): v is ContactAccess {
  return typeof v === "string" && (CONTACT_ACCESS as readonly string[]).includes(v);
}

export function isContactRole(v: unknown): v is ContactRole {
  return typeof v === "string" && (CONTACT_ROLES as readonly string[]).includes(v);
}

/** Upload, reply, confirm the month, book a meeting. */
export function canAct(access: ContactAccess | null | undefined): boolean {
  return access === "full" || access === "uploader";
}

/** Approve or query a return, pay a statement, keep or stop a 2307 claim. */
export function canApprove(access: ContactAccess | null | undefined): boolean {
  return access === "full";
}

/** The note a portal page shows in place of an action the contact may not take. */
export function accessNote(access: ContactAccess | null | undefined, what: "act" | "approve"): string {
  if (access === "viewer") return "Your access to this business is view only. Ask us if you need to upload or approve.";
  if (what === "approve") return "Your access to this business lets you upload and answer requests. Approving returns and paying are for this business's approver.";
  return "";
}
