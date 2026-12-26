import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEmailBrand } from "@/lib/email/brand";
import { settingsUrlFor } from "@/lib/email/layout";
import { sendBrandedEmail } from "./email";
import { lastReminderTo, makersOf, type ContactRow } from "./recipients";
import { cycleMessage, cycleQuarter, isNotification, type NoticeKind } from "./messages";

interface Due {
  cycle_id: string;
  client_id: string;
  kind: NoticeKind;
  period: string;
  cutoff_date: string;
}

/** The nightly monthly-cycle step (spec §3.10): opens, marks missed and closes cycles in the database. */
export async function runDocumentCycles(admin: SupabaseClient, today: string) {
  const { data, error } = await admin.rpc("run_document_cycles", { p_today: today });
  if (error) throw new Error(`Monthly cycle: ${error.message}`);
  return data as { opened: number; missed: number; closed: number };
}

/**
 * The day's document reminders to clients (migration 20270207000003), in the morning so no
 * phone rings at night: the maker's request on the 20th and the approver's reminder three
 * days before the cutoff go as notifications (bell, phone, email, each person's own switches);
 * the last reminder the day before the cutoff, and the payroll one, are emails to the makers.
 * For a client on the quarterly close (the month is on or after clients.quarterly_from) the
 * wording has two dates: see messages.ts. Each is marked sent, so it goes once; when email is
 * not set up it is marked anyway, since the portal shows the same request.
 */
export async function sendCycleNotices(admin: SupabaseClient, today: string, siteUrl: string) {
  const { data: due, error: dueError } = await admin.rpc("cycle_notices_due", { p_today: today });
  if (dueError) throw new Error(`Monthly cycle notices: ${dueError.message}`);
  // The approver's before the last email: whoever gets the first is left out of the second.
  const notices = ((due ?? []) as Due[]).sort((a, b) => Number(isNotification(b.kind)) - Number(isNotification(a.kind)));

  const origin = siteUrl.replace(/\/+$/, "");
  const portalUrl = `${origin}/portal/upload`;
  const emailCache = new Map<string, string | null>();
  const emailOf = async (userId: string) => {
    if (!emailCache.has(userId)) {
      const { data } = await admin.auth.admin.getUserById(userId);
      emailCache.set(userId, data.user?.email ?? null);
    }
    return emailCache.get(userId) ?? null;
  };

  let notified = 0;
  let emailed = 0;
  const failures: string[] = [];
  for (const n of notices) {
    try {
      const { data: client } = await admin.from("clients").select("name, brand_id, quarterly_from, fiscal_year_end_month").eq("id", n.client_id).single();
      const clientName = client?.name ?? "your business";
      // On the quarterly close the message carries two dates: the monthly one (payroll, purchases with withholding) and the quarter's.
      const quarter = cycleQuarter(n.period, client?.quarterly_from, client?.fiscal_year_end_month ?? 12);
      const m = cycleMessage(n.kind, { clientName, period: n.period, cutoff: n.cutoff_date, portalUrl, quarter, today });
      if (isNotification(n.kind)) {
        const { data: sent, error } = await admin.rpc("send_cycle_notice", {
          p_cycle: n.cycle_id, p_kind: n.kind === "request" ? "request" : "approver_reminder", p_title: m.subject, p_body: m.bodyText,
        });
        if (error) throw new Error(error.message);
        if (sent) notified += 1;
        continue;
      }
      const [{ data: users }, { data: cycle }] = await Promise.all([
        admin.from("client_users").select("user_id, access, also_maker").eq("client_id", n.client_id),
        admin.from("document_cycles").select("approver_reminded_at").eq("id", n.cycle_id).single(),
      ]);
      const contacts = (users ?? []) as ContactRow[];
      // A missing payroll is its own matter: every maker gets that one.
      const ids = n.kind === "reminder" ? lastReminderTo(contacts, !!cycle?.approver_reminded_at) : makersOf(contacts);
      const to = (await Promise.all(ids.map(emailOf))).filter((e): e is string => !!e);
      const sent = to.length === 0 ? "nobody" : await sendBrandedEmail(to, m, {
        brand: await loadEmailBrand(client?.brand_id ?? null, admin),
        footerNote: `you are a portal user for ${clientName}`,
        settingsUrl: settingsUrlFor(origin, "client"),
      });
      if (sent === "sent") emailed += 1;
      // The payroll reminder is the month's reminder: marked as one, so it goes once.
      const { error: markError } = await admin.rpc("mark_cycle_notice", { p_cycle: n.cycle_id, p_kind: "reminder" });
      if (markError) throw new Error(markError.message);
    } catch (e) {
      failures.push(`${n.kind} ${n.client_id}: ${(e as Error).message}`);
    }
  }
  return { notices: notices.length, notified, emailed, failures };
}
