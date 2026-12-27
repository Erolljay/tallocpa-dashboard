"use client";

import { RiBriefcase4Line, RiCalendarScheduleLine, RiFileList3Line, RiGroupLine, RiHomeLine, RiInboxArchiveLine } from "@remixicon/react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { CLIENT_SUB_HREF, CLIENT_SUB_LABEL, clientAreaOf, type ClientSub } from "@/lib/clients/switch";
import { cx } from "@/utils/cx";

/*
 * Six places: Home, Clients, Inbox, Filings, Registrations, Firm (rework, 25 November
 * 2026; Registrations became its own place, like Filings, on the Owner's decision of
 * 9 December 2026). Each owns the older pages that now sit under it as section tabs,
 * so the row stays selected on any of them.
 */
const items = {
  home: { href: "/app", label: "Home", icon: RiHomeLine, also: ["/app/work", "/app/tasks", "/app/calendar"] },
  clients: { href: "/app/clients", label: "Clients", icon: RiGroupLine, also: ["/app/contacts", "/app/parties", "/app/requests", "/app/collections", "/app/books", "/app/returns", "/app/year-end"] },
  inbox: { href: "/app/documents", label: "Inbox", icon: RiInboxArchiveLine, also: ["/app/cycle"] },
  filings: { href: "/app/deadlines", label: "Filings", icon: RiCalendarScheduleLine, also: ["/app/review", "/app/approvals", "/app/filings", "/app/remittances", "/app/bir-mail", "/app/audit", "/app/settings/audit-rules"] },
  registrations: { href: "/app/registrations", label: "Registrations", icon: RiFileList3Line, also: [] },
  firm: { href: "/app/firm", label: "Firm", icon: RiBriefcase4Line, also: ["/app/leads", "/app/scores", "/app/staff", "/app/settings"] },
} as const;

export type NavKey = keyof typeof items;

const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/**
 * Sidebar rows in BoardUI's sidebar style: the current page is the filled accent row.
 * On the collapsed icon rail (md and up) the label becomes visually hidden, so the
 * link keeps its accessible name, and the title gives sighted users a tooltip.
 */
export function NavLinks({ keys, hrefs, inboxCount, clientSubs }: { keys: readonly NavKey[]; hrefs?: Partial<Record<NavKey, string>>; inboxCount?: ReactNode; /** The sub-items shown under Clients. */ clientSubs?: readonly ClientSub[] }) {
  return <Links keys={keys} hrefs={hrefs} path={usePathname()} search={useSearchParams()} inboxCount={inboxCount} clientSubs={clientSubs} />;
}

/** Same rows with nothing selected: the Suspense fallback while the URL is read. */
export function NavLinksFallback({ keys }: { keys: readonly NavKey[] }) {
  return <Links keys={keys} path={null} search={null} />;
}

function Links({ keys, hrefs, path, search, inboxCount, clientSubs }: { keys: readonly NavKey[]; hrefs?: Partial<Record<NavKey, string>>; path: string | null; search: URLSearchParams | null; inboxCount?: ReactNode; clientSubs?: readonly ClientSub[] }) {
  const active = (key: NavKey) => {
    if (path === null) return false;
    const { href, also } = items[key];
    // Personal notification settings sit under /app/settings for every staff member; they are not Firm's.
    if (under(path, "/app/settings/notifications")) return false;
    // The BIR audit rules sit under /app/settings but are a Filings tab, read by all staff.
    if (under(path, "/app/settings/audit-rules")) return key === "filings";
    return (href === "/app" ? path === "/app" : under(path, href)) || also.some((a) => under(path, a));
  };
  return keys.map((key) => {
    const { label, icon: Icon } = items[key];
    // A place whose first page is closed to the person opens on its first page they may see.
    const href = hrefs?.[key] ?? items[key].href;
    const current = active(key);
    return (
      <Fragment key={href}>
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        title={label}
        className={cx(
          "flex shrink-0 items-center gap-2 rounded-2lg p-2 transition-colors duration-150 pointer-coarse:min-h-11",
          "md:sidebar-collapsed:justify-center",
          "outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
          current ? "bg-linear-to-b from-accent-500 to-accent-600 shadow-nav-selected" : "hover:bg-background-secondary-hover",
        )}
      >
        <Icon aria-hidden className={cx("size-5 shrink-0", current ? "text-text-white" : "text-foreground-icon-secondary")} />
        <span className={cx("text-body-medium whitespace-nowrap md:sidebar-collapsed:sr-only", current ? "text-text-white" : "text-text-secondary")}>{label}</span>
      </Link>
      {key === "inbox" && <InboxSubLinks path={path} search={search} count={inboxCount} />}
      {key === "clients" && clientSubs && clientSubs.length > 0 && <ClientSubLinks path={path} subs={clientSubs} />}
      </Fragment>
    );
  });
}

/*
 * Inbox → Pending and Approved, always listed under Inbox (Owner's decision, 7 December
 * 2026). They switch the Inbox page's ?view and keep the client, stream tab and period
 * already picked there. On phones they sit in the pill row beside Inbox; on the
 * collapsed icon rail they are hidden (Inbox opens on Pending).
 */
const INBOX = "/app/documents";
const KEEP = ["client", "tab", "period", "from", "to"] as const;

function InboxSubLinks({ path, search, count }: { path: string | null; search: URLSearchParams | null; count?: ReactNode }) {
  const onInbox = path === INBOX;
  const approved = onInbox && (search?.get("view") === "approved" || search?.get("tab") === "approved");
  const href = (view: "pending" | "approved") => {
    const p = new URLSearchParams();
    if (onInbox && search) for (const k of KEEP) {
      const v = search.get(k);
      // The old ?tab=approved is a view, not a stream tab.
      if (v && !(k === "tab" && v === "approved")) p.set(k, v);
    }
    if (view === "approved") p.set("view", "approved");
    const q = p.toString();
    return q ? `${INBOX}?${q}` : INBOX;
  };
  return (
    <SubLinks
      label="Inbox"
      rows={[
        { key: "pending", href: href("pending"), label: "Pending", current: onInbox && !approved, badge: count },
        { key: "approved", href: href("approved"), label: "Approved", current: approved, badge: null },
      ]}
    />
  );
}

/*
 * Clients → Books, Returns, Year-end and Billing (Owner, 9 December 2026; Registrations
 * moved out to its own place in the sidebar the same day).
 * Books, Returns and Year-end open the client last worked on (or the list of the person's
 * clients) and stay current on any client's page of theirs. Billing and collections show
 * to the Owner and to staff given Billing in Settings → Staff access. Which rows show is
 * decided on the server (clientSubsFor in src/lib/clients/switch.ts).
 */
function ClientSubLinks({ path, subs }: { path: string | null; subs: readonly ClientSub[] }) {
  const area = path === null ? null : clientAreaOf(path);
  const current = (s: ClientSub) => {
    if (path === null) return false;
    if (s === "books" || s === "returns" || s === "year-end") return area === s;
    return under(path, CLIENT_SUB_HREF[s]);
  };
  return <SubLinks label="Clients" rows={subs.map((s) => ({ key: s, href: CLIENT_SUB_HREF[s], label: CLIENT_SUB_LABEL[s], current: current(s), badge: null }))} />;
}

/** Sub-items under a sidebar place, indented with a rule, as Inbox → Pending and Approved. */
function SubLinks({ label, rows }: { label: string; rows: readonly { key: string; href: string; label: string; current: boolean; badge: ReactNode }[] }) {
  return (
    <ul aria-label={label} className="flex shrink-0 gap-1 md:ms-[18px] md:flex-col md:gap-0.5 md:border-s md:border-separator-border md:ps-2 md:sidebar-collapsed:hidden">
      {rows.map((r) => (
        <li key={r.key}>
          <Link
            href={r.href}
            aria-current={r.current ? "page" : undefined}
            className={cx(
              "flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors duration-150 pointer-coarse:min-h-11",
              "outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
              r.current ? "bg-background-primary-default text-body-2-medium text-accent-600 shadow-2xs" : "text-body-2-regular text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary",
            )}
          >
            <span className="whitespace-nowrap">{r.label}</span>
            {r.badge}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The Pending count beside Inbox → Pending; nothing when there is none or it cannot be read. */
export function InboxCountBadge({ count }: { count: number | null }) {
  if (!count) return null;
  return (
    <span className="rounded-sm bg-tab-count-selected-background px-1 py-px text-caption-1-medium tabular-nums text-accent-600">
      {count > 999 ? "999+" : count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}
