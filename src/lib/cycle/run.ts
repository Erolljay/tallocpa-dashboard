import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEmailBrand } from "@/lib/email/brand";
import { settingsUrlFor } from "@/lib/email/layout";
import { sendBrandedEmail } from "./email";
import { makersOf, type ContactRow } from "./recipients";
import { cycleMessage, cycleQuarter, type NoticeKind } from "./messages";

interface Due {
  cycle_id: string;
  client_id: string;
  kind: NoticeKind;
  period: string;
  cutoff_date: string;
}

/**
 * The nightly monthly-cycle step (spec §3.10): opens, marks missed and closes cycles
 * in the database, then emails the day's document requests and reminders to each
 * client's makers (makersOf). For a client on the quarterly close (the month is on or after
 * clients.quarterly_from) the wording has two dates: see messages.ts. A notice is marked sent once emailed; when email is not set
 * up it is marked anyway, since the portal shows the same request.
 */
export async function runDocumentCycles(admin: SupabaseClient, today: string, siteUrl: string) {
  const { data: counts, error } = await admin.rpc("run_document_cycles", { p_today: today });
  if (error) throw new Error(`Monthly cycle: ${error.message}`);

  const { data: due, error: dueError } = await admin.rpc("cycle_notices_due", { p_today: today });
  if (dueError) throw new Error(`Monthly cycle notices: ${dueError.message}`);
  const notices = (due ?? []) as Due[];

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

  let emailed = 0;
  const failures: string[] = [];
  for (const n of notices) {
    try {
      const [{ data: client }, { data: users }] = await Promise.all([
        admin.from("clients").select("name, brand_id, quarterly_from, fiscal_year_end_month").eq("id", n.client_id).single(),
        admin.from("client_users").select("user_id, access, also_maker").eq("client_id", n.client_id),
      ]);
      const to = (await Promise.all(makersOf((users ?? []) as ContactRow[]).map(emailOf))).filter((e): e is string => !!e);
      const clientName = client?.name ?? "your business";
      // On the quarterly close the message carries two dates: the monthly one (payroll, purchases with withholding) and the quarter's.
      const quarter = cycleQuarter(n.period, client?.quarterly_from, client?.fiscal_year_end_month ?? 12);
      const m = cycleMessage(n.kind, { clientName, period: n.period, cutoff: n.cutoff_date, portalUrl, quarter });
      const sent = await sendBrandedEmail(to, m, {
        brand: await loadEmailBrand(client?.brand_id ?? null, admin),
        footerNote: `you are a portal user for ${clientName}`,
        settingsUrl: settingsUrlFor(origin, "client"),
      });
      if (sent === "sent") emailed += 1;
      // The payroll reminder is the month's reminder: marked as one, so it goes once.
      const { error: markError } = await admin.rpc("mark_cycle_notice", { p_cycle: n.cycle_id, p_kind: n.kind === "payroll_reminder" ? "reminder" : n.kind });
      if (markError) throw new Error(markError.message);
    } catch (e) {
      failures.push(`${n.kind} ${n.client_id}: ${(e as Error).message}`);
    }
  }
  return { ...(counts as { opened: number; missed: number; closed: number }), notices: notices.length, emailed, failures };
}
