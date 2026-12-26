import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { RiLogoutBoxRLine } from "@remixicon/react";
import { Bell, BellFallback } from "@/components/application/notifications/bell";
import { InstallApp } from "@/components/application/pwa/install-app";
import { IdleWatcher } from "@/components/application/session/idle-watcher";
import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { Lockup } from "@/components/brand/lockup";
import { Notice } from "@/components/ui";
import { canAct, roleOf } from "@/lib/contacts/access";
import { myRoles } from "@/lib/contacts/my-roles";
import { isDemoRequest } from "@/lib/demo/mode";
import { pushEnv } from "@/lib/env";
import { showDate } from "@/lib/filings/labels";
import { BusinessSwitcher } from "./business/business-switcher";
import { portalContext } from "./client-context";
import { PortalNav } from "./nav/portal-nav";

/* The portal installs as a phone app (Add to Home Screen): see src/components/application/pwa/install-app.tsx. */
export const metadata: Metadata = {
  manifest: "/portal.webmanifest",
  appleWebApp: { capable: true, title: "Tallo CPA", statusBarStyle: "default" },
  icons: { apple: "/app-icons/apple-touch-icon.png" },
};

/* Phone status bar and installed-app title bar match the portal header (BoardUI background-secondary, light and dark). */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f7" },
    { media: "(prefers-color-scheme: dark)", color: "#171717" },
  ],
  viewportFit: "cover",
};

/** Client portal (spec §3.4): mobile first, tabs at the bottom on phones. BoardUI surfaces: secondary-surface header and tab bar on the page ground. */
export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <div className="flex min-h-dvh flex-col bg-background-full">
      <header className="sticky top-0 z-10 border-b border-separator-border bg-background-secondary-default/90 backdrop-blur-xl print:hidden">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <Lockup />
          <div className="flex items-center gap-1 sm:gap-2">
            <Suspense fallback={<BellFallback variant="icon" />}>
              <Bell audience="client" variant="icon" />
            </Suspense>
            <ThemeToggle appearance="sidebar" collapsed />
            <form action="/auth/signout" method="post">
              <button className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-body-medium text-text-secondary transition-colors hover:bg-background-secondary-hover hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring pointer-coarse:min-h-11">
                <RiLogoutBoxRLine aria-hidden className="size-[18px]" />
                <span className="max-sm:sr-only">Sign out</span>
              </button>
            </form>
          </div>
        </div>
        <Suspense fallback={null}>
          <BusinessBar />
        </Suspense>
        <div className="mx-auto hidden w-full max-w-3xl px-4 sm:block">
          <Suspense fallback={null}>
            <Nav variant="top" />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-6 pb-28 sm:pb-10 print:max-w-none print:p-0">
        <Suspense fallback={null}>
          <InstallApp audience="client" alerts={pushEnv() !== null} />
        </Suspense>
        <Suspense fallback={null}>
          <DemoNotice />
        </Suspense>
        <Suspense fallback={null}>
          <ClosingNotice />
        </Suspense>
        {children}
      </main>
      <nav aria-label="Portal" className="fixed inset-x-0 bottom-0 z-10 border-t border-separator-border bg-background-secondary-default/90 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] sm:hidden print:hidden">
        <Suspense fallback={null}>
          <Nav variant="bottom" />
        </Suspense>
      </nav>
      <IdleWatcher audience="client" />
    </div>
  );
}

/** The tabs: Registration when we have registration work for them, and a count on Requests for what waits on them. */
async function Nav({ variant }: { variant: "top" | "bottom" }) {
  const { supabase, clients } = await portalContext();
  const ids = clients.map((c) => c.id);
  const [{ count: cases }, { count: pending }] = ids.length
    ? await Promise.all([
        supabase.from("registration_cases").select("id", { count: "exact", head: true }).in("client_id", ids).neq("status", "cancelled"),
        // Requests from us still waiting on the client.
        // Only where this contact may answer (view-only contacts cannot).
        supabase.from("client_requests").select("id", { count: "exact", head: true }).in("client_id", clients.filter((c) => canAct(c.access)).map((c) => c.id)).eq("direction", "to_client").eq("status", "open"),
      ])
    : [{ count: 0 }, { count: 0 }];
  return <PortalNav variant={variant} registration={(cases ?? 0) > 0} pending={pending ?? 0} />;
}

/**
 * For each business the firm no longer handles: access is view only, and ends on a
 * set day (two months after the client was marked inactive; see
 * supabase/migrations/20270106000001_inactive_client_portal.sql).
 */
/** The website's portal tour (src/lib/demo/constants.ts): say plainly that the business and figures are made up. */
async function DemoNotice() {
  if (!(await isDemoRequest())) return null;
  return (
    <div className="mb-6 print:hidden">
      <Notice tone="waiting">
        <p className="text-body-medium">This is a demo of the Tallo CPA client portal.</p>
        <p className="mt-1 text-text-secondary">
          Sample business, sample figures. Nothing you do here is saved.{" "}
          <a href="/demo/exit" className="text-body-medium text-text-primary underline underline-offset-4">
            Leave the demo
          </a>
        </p>
      </Notice>
    </div>
  );
}

async function ClosingNotice() {
  const { all } = await portalContext();
  const closing = all.filter((c) => c.accessEndsOn);
  if (closing.length === 0) return null;
  return (
    <div className="mb-6 flex flex-col gap-3 print:hidden">
      {closing.map((c) => (
        <Notice key={c.id} tone="waiting">
          <p className="text-body-medium">Tallo CPA no longer handles {c.name}.</p>
          <p className="mt-1 text-text-secondary">
            Your access is now view only. Please download your returns, reports and files by{" "}
            <span className="text-body-medium text-text-primary">{showDate(c.accessEndsOn!)}</span>. After that day you will no longer be able to see {c.name} here.
          </p>
        </Notice>
      ))}
    </div>
  );
}

/** Under the contact's name: the business the portal is showing, and the switch to another (several businesses only). */
async function BusinessBar() {
  const { id, all, active } = await portalContext();
  if (all.length < 2) return null;
  const name = id.clients[0]?.fullName;
  const roles = await myRoles(id.userId);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-3 sm:pb-1">
      {name && <p className="text-body-regular text-text-secondary">{name}</p>}
      <BusinessSwitcher businesses={all.map((c) => ({ id: c.id, name: c.name, role: c.accessEndsOn ? "viewer" : (roles.get(c.id) ?? roleOf(c)) }))} activeId={active?.id ?? null} />
    </div>
  );
}
