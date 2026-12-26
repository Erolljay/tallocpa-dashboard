import type { Metadata } from "next";
import { Suspense } from "react";
import { RiLogoutBoxRLine } from "@remixicon/react";
import { Bell, BellFallback } from "@/components/application/notifications/bell";
import { InstallApp } from "@/components/application/pwa/install-app";
import { IdleWatcher } from "@/components/application/session/idle-watcher";
import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { Avatar } from "@/components/base/avatar/avatar";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Lockup } from "@/components/brand/lockup";
import { moduleForPath } from "@/lib/access/modules";
import { getIdentity, getModuleAccess } from "@/lib/auth";
import { CLIENT_SUB_HREF, clientSubsFor } from "@/lib/clients/switch";
import { worksOnClients } from "@/lib/clients/work-clients";
import { inboxPendingCount } from "@/lib/documents/pending-count";
import { pushEnv } from "@/lib/env";
import { InboxCountBadge, NavLinks, NavLinksFallback, type NavKey } from "./nav/app-nav";
import { SECTIONS } from "./nav/section-tabs";
import { SidebarToggle } from "./nav/sidebar-toggle";
import { CommandSearch } from "@/components/application/search/command-search";

/* The staff app installs as a phone app too (Add to Home Screen): see src/components/application/pwa/install-app.tsx. */
export const metadata: Metadata = {
  manifest: "/app.webmanifest",
  appleWebApp: { capable: true, title: "TalloCPA OS", statusBarStyle: "default" },
  icons: { apple: "/app-icons/apple-touch-icon.png" },
};

const nav = ["home", "clients", "inbox", "filings", "registrations"] as const satisfies readonly NavKey[];
/** A place without section tabs, and its one page (Registrations is its own place: Owner, 9 December 2026). */
const PLACE_PAGE: Partial<Record<NavKey, string>> = { registrations: "/app/registrations" };
/** Leads, scores, staff and settings: the Owner's; reviewers see Firm for their leads. Billing sits under Clients. */
const ownerNav = ["firm"] as const satisfies readonly NavKey[];

const roleLabel = { owner: "Owner", reviewer: "Reviewer", staff: "Staff" } as const;

/*
 * BoardUI dashboard shell: a floating sidebar panel (rounded-3xl, secondary
 * surface, sidebar shadow) on the page ground, content beside it. On phones the
 * panel becomes a top bar with a scrolling row of nav pills.
 *
 * From md up the panel collapses to a 72px icon rail (SidebarToggle). The
 * state is CSS-only here: `md:sidebar-collapsed:*` classes follow
 * <html data-sidebar>, which the root layout sets from a cookie before paint,
 * so this layout reads no request data and its shell stays prerendered.
 */
export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <div className="flex flex-1 flex-col bg-background-full md:flex-row md:gap-2 md:p-2">
      <aside
        id="app-sidebar"
        className="z-20 print:hidden md:sticky md:top-2 md:h-[calc(100dvh-16px)] md:w-[260px] md:shrink-0 md:sidebar-collapsed:w-18 motion-safe:md:transition-[width] motion-safe:md:duration-200 motion-safe:md:ease-out"
      >
        <div className="flex h-full flex-col gap-4 border-b border-separator-border bg-background-secondary-default px-4 py-3 md:gap-6 md:overflow-x-clip md:rounded-3xl md:border md:border-border-button-white md:p-3 md:shadow-sidebar">
          <div className="flex items-center justify-between gap-3 md:px-1 md:pt-1 md:sidebar-collapsed:flex-col md:sidebar-collapsed:px-0">
            <Lockup wordmarkClassName="md:sidebar-collapsed:sr-only" taglineClassName="whitespace-normal text-balance" />
            <div className="flex items-center gap-1 md:hidden">
              <Suspense fallback={<BellFallback variant="icon" />}>
                <Bell audience="staff" variant="icon" />
              </Suspense>
              <ThemeToggle appearance="sidebar" collapsed />
            </div>
            <SidebarToggle controls="app-sidebar" className="max-md:hidden" />
          </div>
          <CommandSearch />
          <nav aria-label="Main" className="-mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] max-md:mask-r-from-85% md:mx-0 md:flex-1 md:flex-col md:overflow-y-auto md:px-0">
            <Suspense fallback={<NavLinksFallback keys={nav} />}>
              <StaffNavLinks />
            </Suspense>
            <Suspense fallback={null}>
              <OwnerNavLinks />
            </Suspense>
          </nav>
          <div className="hidden flex-col gap-3 md:flex">
            <Suspense fallback={<BellFallback variant="row" />}>
              <Bell audience="staff" variant="row" />
            </Suspense>
            <ThemeToggle appearance="sidebar" className="md:sidebar-collapsed:hidden" />
            <ThemeToggle appearance="sidebar" collapsed className="hidden md:sidebar-collapsed:flex md:sidebar-collapsed:self-center" />
            <Suspense fallback={<Skeleton className="h-12 w-full" />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </aside>
      {/* A page that needs the room (the Inbox registers) marks a part of it data-wide: the page then uses the full width. */}
      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-6 sm:px-8 md:py-8 has-[[data-wide]]:max-w-none print:max-w-none print:p-0">
        <Suspense fallback={null}>
          <InstallApp audience="staff" alerts={pushEnv() !== null} />
        </Suspense>
        {children}
      </main>
      <div className="border-t border-separator-border px-4 py-3 md:hidden print:hidden">
        <Suspense fallback={null}>
          <UserMenu />
        </Suspense>
      </div>
      <IdleWatcher audience="staff" />
    </div>
  );
}

/**
 * The main places, without those whose every page is closed to the person (Settings →
 * Staff access); a place whose first page is closed opens on the first one they may see.
 */
async function StaffNavLinks() {
  const [access, id] = await Promise.all([getModuleAccess(), getIdentity()]);
  // Clients → Books, Returns, Year-end (the Owner and staff on a client) and Billing.
  const owner = id.staff?.role === "owner";
  const assigned = !owner && id.staff ? await worksOnClients() : false;
  const clientSubs = clientSubsFor({ owner, assigned, levels: access?.levels ?? null });
  // Inbox → Pending's count loads on its own, so the menu never waits for it.
  const inboxCount = (
    <Suspense fallback={null}>
      <InboxCount />
    </Suspense>
  );
  if (!access) return <NavLinks keys={nav} inboxCount={inboxCount} clientSubs={clientSubs} />;
  const keys: NavKey[] = [];
  const hrefs: Partial<Record<NavKey, string>> = {};
  for (const key of nav) {
    const page = PLACE_PAGE[key];
    const tabs = key in SECTIONS ? SECTIONS[key as keyof typeof SECTIONS] : page ? [{ href: page }] : null;
    if (!tabs) {
      keys.push(key);
      continue;
    }
    const open = (tabs as readonly { href: string }[]).filter((t) => {
      const m = moduleForPath(t.href);
      return m === null || access.levels[m] !== "none";
    });
    if (open.length === 0) {
      // Clients' own pages closed, a sub-item open (Billing, Books…): Clients opens on the first.
      const sub = key === "clients" ? clientSubs[0] : undefined;
      if (sub) {
        keys.push(key);
        hrefs[key] = CLIENT_SUB_HREF[sub];
      }
      continue;
    }
    keys.push(key);
    if (open[0] !== tabs[0]) hrefs[key] = open[0].href;
  }
  return <NavLinks keys={keys} hrefs={hrefs} inboxCount={inboxCount} clientSubs={keys.includes("clients") ? clientSubs : []} />;
}

async function InboxCount() {
  return <InboxCountBadge count={await inboxPendingCount()} />;
}

async function OwnerNavLinks() {
  const id = await getIdentity();
  return id.staff?.role === "owner" || id.staff?.role === "reviewer" ? <NavLinks keys={ownerNav} /> : null;
}

async function UserMenu() {
  const id = await getIdentity();
  const name = id.staff?.fullName ?? id.email;
  return (
    <div className="flex items-center gap-2.5 rounded-2xl bg-background-primary-default p-2 shadow-xs md:sidebar-collapsed:flex-col md:sidebar-collapsed:gap-1">
      <span title={name ?? undefined} className="flex shrink-0">
        <Avatar size="md" color="blue" initials={(name ?? "?").trim().charAt(0).toUpperCase()} />
      </span>
      <div className="min-w-0 flex-1 md:sidebar-collapsed:sr-only">
        <p className="truncate text-body-medium text-text-primary">{name}</p>
        {id.staff && <p className="text-caption-1-medium text-text-tertiary">{roleLabel[id.staff.role]}</p>}
      </div>
      <form action="/auth/signout" method="post">
        <button
          aria-label="Sign out"
          title="Sign out"
          className="grid size-8 place-items-center rounded-lg text-foreground-icon-secondary transition-colors hover:bg-background-secondary-hover hover:text-foreground-icon-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring pointer-coarse:size-11"
        >
          <RiLogoutBoxRLine aria-hidden className="size-[18px]" />
        </button>
      </form>
    </div>
  );
}
