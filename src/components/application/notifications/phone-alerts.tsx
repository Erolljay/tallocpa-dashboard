"use client";

import { useEffect, useState, useTransition } from "react";
import { RiNotification3Line } from "@remixicon/react";
import { isAppleMobile, isStandalone } from "@/components/application/pwa/device";
import { registerWorker } from "@/components/application/pwa/install-app";
import { Badge, Button, Notice } from "@/components/ui";
import { phoneDeviceIsMine, removePhoneDevice, savePhoneDevice, sendTestAlert } from "@/lib/push/actions";
import type { BellAudience } from "./paths";
import { PhoneStepsList } from "./phone-steps";

type State = "checking" | "install" | "unsupported" | "blocked" | "off" | "on";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The browser wants the alert key as bytes. */
function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const raw = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

async function readState(audience: BellAudience): Promise<State> {
  // An iPhone or iPad offers alerts only inside the app opened from its Home Screen icon.
  if (isAppleMobile() && !isStandalone()) return "install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await registerWorker(audience);
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" && (await phoneDeviceIsMine(sub.endpoint)) ? "on" : "off";
}

/**
 * Notification settings → Phone alerts: turns alerts on or off for the device in hand, and
 * sends a test to it. The steps to put the app on a phone are always at hand below.
 */
export function PhoneAlerts({ audience, appName, publicKey }: { audience: BellAudience; appName: string; publicKey: string }) {
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState<{ tone: "done" | "blocked"; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    readState(audience)
      .catch((): State => "unsupported")
      .then((s) => {
        if (live) setState(s);
      });
    return () => {
      live = false;
    };
  }, [audience]);

  const failed = (text: string) => setMessage({ tone: "blocked", text });

  const turnOn = () =>
    start(async () => {
      setMessage(null);
      try {
        // Asked first: an iPhone shows the question only as the direct answer to a tap.
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "blocked" : "off");
          return;
        }
        await registerWorker(audience);
        const { pushManager } = await navigator.serviceWorker.ready;
        const key = keyBytes(publicKey);
        const existing = await pushManager.getSubscription();
        if (existing && !sameKey(existing.options.applicationServerKey, key)) await existing.unsubscribe();
        const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const { keys } = sub.toJSON();
        const r = await savePhoneDevice({ endpoint: sub.endpoint, p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" });
        if (!r.ok) return failed(r.error);
        setState("on");
        setMessage({ tone: "done", text: "Alerts are on for this device. Send a test to see one." });
      } catch {
        failed("Alerts could not be turned on here. Check your connection and try again.");
      }
    });

  const withDevice = (act: (sub: PushSubscription) => Promise<void>) =>
    start(async () => {
      setMessage(null);
      try {
        const reg = await registerWorker(audience);
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return setState("off");
        await act(sub);
      } catch {
        failed("That did not work. Check your connection and try again.");
      }
    });

  const turnOff = () =>
    withDevice(async (sub) => {
      const r = await removePhoneDevice(sub.endpoint);
      if (!r.ok) return failed(r.error);
      await sub.unsubscribe();
      setState("off");
      setMessage({ tone: "done", text: "Alerts are off for this device." });
    });

  const test = () =>
    withDevice(async (sub) => {
      const r = await sendTestAlert(sub.endpoint);
      if (!r.ok) return failed(r.error);
      setMessage({ tone: "done", text: "Test sent. It should show on this device within a few seconds." });
    });

  return (
    <section aria-labelledby="phone-alerts" className="flex flex-col gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <RiNotification3Line aria-hidden className="mt-0.5 size-5 shrink-0 text-foreground-icon-secondary" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="phone-alerts" className="text-headline-medium text-text-primary">
              Phone alerts
            </h2>
            {state === "on" && <Badge tone="done">On for this device</Badge>}
          </div>
          <p className="text-body-regular text-text-secondary">
            Your phone tells you when something new comes in, even when the app is closed. An alert never shows names or amounts; tap it to open the page and
            sign in.
          </p>
        </div>
      </div>

      {state === "checking" && <p className="text-body-regular text-text-tertiary">Checking this device…</p>}
      {state === "off" && (
        <div>
          <Button onClick={turnOn} disabled={pending} className="pointer-coarse:min-h-11">
            {pending ? "Turning on…" : "Turn on phone alerts"}
          </Button>
        </div>
      )}
      {state === "on" && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={test} disabled={pending} className="pointer-coarse:min-h-11">
            Send a test alert
          </Button>
          <Button variant="ghost" onClick={turnOff} disabled={pending} className="pointer-coarse:min-h-11">
            Turn off on this device
          </Button>
        </div>
      )}
      {state === "blocked" && (
        <Notice tone="blocked">
          Alerts are blocked for {appName} on this device. Open your phone&apos;s Settings, find {appName} (or Chrome) under Notifications, allow them, then come
          back here.
        </Notice>
      )}
      {state === "install" && <Notice tone="waiting">On an iPhone or iPad, alerts work only in the app on your Home Screen. Follow the steps below, then open this page there.</Notice>}
      {state === "unsupported" && <Notice tone="waiting">This browser cannot receive alerts. Use the steps below on your phone.</Notice>}
      {message && (
        <div role={message.tone === "blocked" ? "alert" : "status"}>
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      )}

      <details className="group" open={state === "install" || state === "unsupported"}>
        <summary className="cursor-pointer text-body-medium text-button-ghost-foreground pointer-coarse:py-2.5">How to get alerts on your phone</summary>
        <div className="mt-3">
          <PhoneStepsList appName={appName} />
        </div>
      </details>
    </section>
  );
}
