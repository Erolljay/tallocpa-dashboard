import { roleOf } from "@/lib/contacts/access";

export interface ContactRow {
  user_id: string;
  access: string;
  also_maker: boolean;
}

/**
 * Who gets the monthly document request and reminder emails: the client's makers, or its
 * approvers when it has no maker. The same rule as private.alert_recipients() for a
 * maker's notification (20270207000002_client_alert_roles.sql).
 */
export function makersOf(contacts: readonly ContactRow[]): string[] {
  const makers = contacts.filter((c) => ["both", "maker"].includes(roleOf(c)));
  return (makers.length ? makers : contacts.filter((c) => roleOf(c) === "approver")).map((c) => c.user_id);
}
