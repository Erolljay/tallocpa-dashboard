"use server";

import { getIdentity } from "@/lib/auth";
import { pushEnv } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";
import { ALERT_BODY } from "./dispatch";
import { isPushEndpoint } from "./endpoint";
import { sendPush, type PushDevice } from "./webpush";

export type PhoneAlertResult = { ok: true } | { ok: false; error: string };

const NOT_SET_UP: PhoneAlertResult = { ok: false, error: "Phone alerts are not set up in the app yet." };

/** Turns phone alerts on for this device, for the signed-in person (public.save_push_subscription). */
export async function savePhoneDevice(device: PushDevice): Promise<PhoneAlertResult> {
  if (!pushEnv()) return NOT_SET_UP;
  if (typeof device?.endpoint !== "string" || typeof device.p256dh !== "string" || typeof device.auth !== "string" || !isPushEndpoint(device.endpoint)) {
    return { ok: false, error: "This browser cannot receive alerts. Try Chrome on Android, or the app added to the Home Screen on an iPhone." };
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_push_subscription", { p_endpoint: device.endpoint, p_p256dh: device.p256dh, p_auth: device.auth });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Turns phone alerts off for this device. */
export async function removePhoneDevice(endpoint: string): Promise<PhoneAlertResult> {
  if (typeof endpoint !== "string") return { ok: false, error: "Unknown device." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("remove_push_subscription", { p_endpoint: endpoint });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Whether this device's alerts are on for the signed-in person (a shared phone may be on for someone else). */
export async function phoneDeviceIsMine(endpoint: string): Promise<boolean> {
  if (typeof endpoint !== "string") return false;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("push_subscriptions").select("id").eq("endpoint", endpoint).maybeSingle();
  return Boolean(data);
}

/** Sends one test alert to this device, asked for by the person holding it. It goes nowhere else. */
export async function sendTestAlert(endpoint: string): Promise<PhoneAlertResult> {
  const keys = pushEnv();
  if (!keys) return NOT_SET_UP;
  if (typeof endpoint !== "string") return { ok: false, error: "Unknown device." };
  const id = await getIdentity();
  const supabase = await supabaseServer();
  // RLS: a person reads only their own devices.
  const { data: device } = await supabase.from("push_subscriptions").select("endpoint, p256dh, auth").eq("endpoint", endpoint).maybeSingle();
  if (!device) return { ok: false, error: "Alerts are not on for this device. Turn them on first." };
  const url = id.staff ? "/app/notifications" : "/portal/notifications";
  const r = await sendPush(device as PushDevice, JSON.stringify({ title: "Alerts work on this device", body: ALERT_BODY, url, tag: "test" }), keys);
  if (r.status === "sent") return { ok: true };
  if (r.status === "gone") {
    await supabase.rpc("remove_push_subscription", { p_endpoint: endpoint });
    return { ok: false, error: "This device stopped taking alerts. Turn them on again." };
  }
  console.error(`Test alert: ${r.error}`);
  return { ok: false, error: "The alert could not be sent just now. Try again in a minute." };
}
