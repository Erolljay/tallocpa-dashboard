"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { RiDownloadLine, RiNotification3Line, RiShareBoxLine } from "@remixicon/react";
import { CloseButton } from "@/components/base/buttons/close-button";
import { notificationSettingsHref, type BellAudience } from "@/components/application/notifications/paths";
import { Mark } from "@/components/brand/mark";
import { Button, LinkButton } from "@/components/ui";
import { cx } from "@/utils/cx";
import { isAppleMobile, isStandalone } from "./device";

/*
 * The client portal and the staff app as phone apps (PWA). The manifests are
 * /portal.webmanifest and /app.webmanifest (route handlers in src/app/(platform)). The
 * portal's service worker, public/portal-sw.js, shows an offline page and never caches
 * client data; the staff one, public/staff-sw.js, does nothing to page loads. Both
 * receive phone alerts (public/push-alerts.js).
 *
 * InstallApp registers the service worker and, on Home on a phone or tablet, offers to
 * install: Android/Chrome gets an Install button (the browser's own prompt); iPhone/iPad,
 * which has no prompt, gets the Share → Add to Home Screen steps. Opened from the home
 * screen, it offers phone alerts instead, until they are answered. Each card stays away
 * once dismissed.
 */

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const APPS = {
  client: { home: "/portal", worker: "/portal-sw.js", name: "the Tallo CPA app", open: "Open your portal from your home screen, like any other app.", keys: { install: "tallo:portal-install-dismissed", alerts: "tallo:portal-alerts-dismissed" } },
  staff: { home: "/app", worker: "/staff-sw.js", name: "TalloCPA OS on your phone", open: "Open TalloCPA OS from your home screen, like any other app.", keys: { install: "tallo:staff-install-dismissed", alerts: "tallo:staff-alerts-dismissed" } },
} as const satisfies Record<BellAudience, unknown>;

/** The service worker for the app a page belongs to; registering it again returns the one already there. */
export function registerWorker(audience: BellAudience): Promise<ServiceWorkerRegistration> {
  const app = APPS[audience];
  return navigator.serviceWorker.register(app.worker, { scope: app.home, updateViaCache: "none" });
}

/* One store for the browser's deferred install prompt, the dismissals and the installed state. */
let deferred: InstallPromptEvent | null = null;
let installed = false;
/** Dismissals of this visit, for browsers that refuse localStorage. */
const dismissedNow = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    emit();
  });
}

function isDismissed(key: string): boolean {
  if (dismissedNow.has(key)) return true;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function dismiss(key: string) {
  dismissedNow.add(key);
  try {
    window.localStorage.setItem(key, "1");
  } catch {}
  emit();
}

type Mode = "hidden" | "prompt" | "ios" | "alerts";

function currentMode(audience: BellAudience, alerts: boolean): Mode {
  const { keys } = APPS[audience];
  if (isStandalone()) {
    return alerts && "Notification" in window && Notification.permission === "default" && !isDismissed(keys.alerts) ? "alerts" : "hidden";
  }
  if (installed || isDismissed(keys.install)) return "hidden";
  if (deferred) return "prompt";
  // Since iOS 16.4 every iPhone/iPad browser (Safari, Chrome, Edge, Firefox) can add to the home screen from Share.
  return isAppleMobile() ? "ios" : "hidden";
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

async function install(key: string) {
  const e = deferred;
  if (!e) return;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === "dismissed") dismiss(key);
  else emit();
}

/** `alerts`: phone alerts are set up in the app (pushEnv), so the cards may offer them. */
export function InstallApp({ audience, alerts }: { audience: BellAudience; alerts: boolean }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    registerWorker(audience).catch(() => {});
  }, [audience]);

  const mode = useSyncExternalStore(subscribe, () => currentMode(audience, alerts), () => "hidden" as const);
  const pathname = usePathname();
  const app = APPS[audience];
  if (mode === "hidden" || pathname !== app.home) return null;

  return (
    <section
      aria-label={mode === "alerts" ? "Turn on phone alerts" : `Install ${app.name}`}
      // iPhone/iPad: always. Elsewhere: touch screens only (phones and tablets), not desktop computers.
      className={cx("mb-6 items-start gap-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 print:hidden", mode === "ios" ? "flex" : "hidden pointer-coarse:flex")}
    >
      <Mark className="mt-0.5 size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-headline-medium text-text-primary">{mode === "alerts" ? "Get alerts on this phone" : `Get ${app.name}`}</p>
        {mode === "alerts" ? (
          <>
            <p className="mt-1 text-body-regular text-text-secondary">Your phone tells you when something new needs you, even when the app is closed.</p>
            <LinkButton href={notificationSettingsHref(audience)} size="sm" className="mt-3 pointer-coarse:min-h-11">
              <RiNotification3Line aria-hidden className="size-4" />
              Turn on phone alerts
            </LinkButton>
          </>
        ) : mode === "prompt" ? (
          <>
            <p className="mt-1 text-body-regular text-text-secondary">{app.open}</p>
            <Button size="sm" className="mt-3 pointer-coarse:min-h-11" onClick={() => install(app.keys.install)}>
              <RiDownloadLine aria-hidden className="size-4" />
              Install app
            </Button>
          </>
        ) : (
          <ol className="mt-1 flex flex-col gap-1 text-body-regular text-text-secondary">
            <li>
              1. Tap the Share button <RiShareBoxLine aria-label="(the Share icon)" className="inline size-4 align-[-3px] text-foreground-icon-secondary" />.
            </li>
            <li>
              2. Choose <span className="text-body-medium text-text-primary">Add to Home Screen</span>
            </li>
            {alerts && <li>3. Open it from the new icon, sign in, and turn on phone alerts.</li>}
          </ol>
        )}
      </div>
      <CloseButton size="sm" aria-label="Dismiss" onClick={() => dismiss(mode === "alerts" ? app.keys.alerts : app.keys.install)} className="pointer-coarse:size-11" />
    </section>
  );
}
