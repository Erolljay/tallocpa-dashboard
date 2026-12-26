import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pushEnv } from "@/lib/env";
import { isNotificationKind, NOTIFICATION_KINDS } from "@/lib/notifications/kinds";
import { sendPush, type PushDevice } from "./webpush";

/** A row from public.claim_phone_alerts (migration 20270207000001_phone_alerts.sql). */
export interface ClaimedAlert {
  id: number;
  kind: string;
  href: string | null;
  is_staff: boolean;
  devices: (PushDevice & { id: string })[];
}

export interface PhoneDispatchResult {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  error?: string;
}

export const ALERT_BODY = "Tap to open it. You may be asked to sign in.";

/**
 * What the phone shows. A lock screen is seen by anyone near it, so the wording is fixed
 * per kind: never the notification's own title or text, which name clients and amounts.
 */
export function alertPayload(alert: Pick<ClaimedAlert, "id" | "kind" | "href" | "is_staff">): string {
  return JSON.stringify({
    title: isNotificationKind(alert.kind) ? NOTIFICATION_KINDS[alert.kind].alert : "You have a new notification",
    body: ALERT_BODY,
    url: alert.href ?? (alert.is_staff ? "/app/notifications" : "/portal/notifications"),
    tag: `n-${alert.id}`,
  });
}

/**
 * Claims up to `limit` waiting phone alerts and sends each to all the person's devices.
 * One device reached counts as sent. Without the alert keys (pushEnv) it does nothing.
 * Never throws: the emails sent after it must go out whatever happens here.
 */
export async function dispatchPhoneAlerts(admin: SupabaseClient, limit = 50): Promise<PhoneDispatchResult> {
  const result: PhoneDispatchResult = { claimed: 0, sent: 0, failed: 0, skipped: 0 };
  const keys = pushEnv();
  if (!keys) return result;
  try {
    const { data, error } = await admin.rpc("claim_phone_alerts", { p_limit: limit });
    if (error) return { ...result, error: error.message };
    const rows = (data ?? []) as ClaimedAlert[];
    result.claimed = rows.length;
    for (const alert of rows) {
      const payload = alertPayload(alert);
      const answers = await Promise.all(alert.devices.map((d) => sendPush(d, payload, keys)));
      const gone = alert.devices.filter((_, i) => answers[i].status === "gone").map((d) => d.id);
      const failure = answers.find((a) => a.status === "failed");
      const status = answers.some((a) => a.status === "sent") ? "sent" : failure ? "failed" : "skipped";
      const { error: e } = await admin.rpc("finish_phone_alert", {
        p_id: alert.id,
        p_status: status,
        p_error: status === "sent" ? null : failure?.status === "failed" ? failure.error : "no device",
        p_gone: gone,
      });
      if (e) console.error(`Phone alert ${alert.id}: could not record ${status}: ${e.message}`);
      result[status] += 1;
    }
  } catch (e) {
    return { ...result, error: e instanceof Error ? e.message : String(e) };
  }
  return result;
}
