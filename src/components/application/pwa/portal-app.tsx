"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { RiDownloadLine, RiShareBoxLine } from "@remixicon/react";
import { CloseButton } from "@/components/base/buttons/close-button";
import { Mark } from "@/components/brand/mark";
import { Button } from "@/components/ui";
import { cx } from "@/utils/cx";

/*
 * The client portal as a phone app (PWA). The manifest is /portal.webmanifest
 * (src/app/(platform)/portal.webmanifest/route.ts); the service worker,
 * public/portal-sw.js, only shows an offline page and never caches client data.
 *
 * PortalApp registers the service worker and, on portal Home on a phone or tablet, offers
 * to install: Android/Chrome gets an Install button (the browser's own prompt);
 * iPhone/iPad, which has no prompt, gets the Share → Add to Home Screen
 * steps. Hidden once installed, opened from the home screen, or dismissed.
 */

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "tallo:portal-install-dismissed";

/* One store for the browser's deferred install prompt, the dismissal and the installed state. */
let deferred: InstallPromptEvent | null = null;
let dismissed = false;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  try {
    dismissed = window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {}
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

type Mode = "hidden" | "prompt" | "ios";
let snapshot: Mode = "hidden";

function computeMode(): Mode {
  if (dismissed || installed) return "hidden";
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return "hidden";
  if (deferred) return "prompt";
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch points tell them apart. Since iOS 16.4 every
  // iPhone/iPad browser (Safari, Chrome, Edge, Firefox) can add to the home screen from Share.
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return ios ? "ios" : "hidden";
}

function subscribe(onChange: () => void) {
  const update = () => {
    snapshot = computeMode();
    onChange();
  };
  listeners.add(update);
  update();
  return () => {
    listeners.delete(update);
  };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = (): Mode => "hidden";

function dismiss() {
  dismissed = true;
  try {
    window.localStorage.setItem(DISMISS_KEY, "1");
  } catch {}
  emit();
}

async function install() {
  const e = deferred;
  if (!e) return;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === "dismissed") dismiss();
  else emit();
}

export function PortalApp() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/portal-sw.js", { scope: "/portal", updateViaCache: "none" }).catch(() => {});
  }, []);

  const mode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const pathname = usePathname();
  if (mode === "hidden" || pathname !== "/portal") return null;

  return (
    <section
      aria-label="Install the Tallo CPA app"
      // iPhone/iPad: always. The Install button: touch screens only (phones and tablets), not desktop computers.
      className={cx("mb-6 items-start gap-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 print:hidden", mode === "ios" ? "flex" : "hidden pointer-coarse:flex")}
    >
      <Mark className="mt-0.5 size-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-headline-medium text-text-primary">Get the Tallo CPA app</p>
        {mode === "prompt" ? (
          <>
            <p className="mt-1 text-body-regular text-text-secondary">Open your portal from your home screen, like any other app.</p>
            <Button size="sm" className="mt-3" onClick={install}>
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
          </ol>
        )}
      </div>
      <CloseButton size="sm" aria-label="Dismiss" onClick={dismiss} className="pointer-coarse:size-11" />
    </section>
  );
}
