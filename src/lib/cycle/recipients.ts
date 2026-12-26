import { roleOf } from "@/lib/contacts/access";

export interface ContactRow {
  user_id: string;
  access: string;
  also_maker: boolean;
}

/**
 * The client's makers, or its approvers when it has no maker. The same rule as private.alert_recipients() for a
 * maker's notification (20270207000002_client_alert_roles.sql).
 */
export function makersOf(contacts: readonly ContactRow[]): string[] {
  const makers = contacts.filter((c) => ["both", "maker"].includes(roleOf(c)));
  return (makers.length ? makers : contacts.filter((c) => roleOf(c) === "approver")).map((c) => c.user_id);
}

/**
 * Who gets the last email, the day before the cutoff: the makers, except anyone who got the
 * approver's reminder for the same documents two days earlier (one person doing both, or an
 * approver standing in for a missing maker). So nobody is reminded twice of one thing.
 */
export function lastReminderTo(contacts: readonly ContactRow[], approverReminded: boolean): string[] {
  const makers = makersOf(contacts);
  if (!approverReminded) return makers;
  const told = new Set(contacts.filter((c) => ["both", "approver"].includes(roleOf(c))).map((c) => c.user_id));
  return makers.filter((id) => !told.has(id));
}
