import Link from "next/link";
import { Suspense } from "react";
import { moduleForPath } from "@/lib/access/modules";
import { getIdentity, getModuleAccess } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { cx } from "@/utils/cx";

/*
 * The pages that sit under one sidebar place (rework, 25 November 2026): Home has
 * My work, tasks, the team calendar and the staff training (shown once the Owner opens it), Clients has contacts, customers and suppliers and requests (Registrations is its own place, without tabs),
 * Filings has Review, the SSS, PhilHealth and Pag-IBIG remittances, BIR mail, the Audit page (audit risk and audit cases, step 10) and the BIR audit rules (read by all staff; the Owner approves and sets thresholds). BoardUI underline tabs, as links so each page keeps its URL.
 */
export const SECTIONS = {
  home: [
    { key: "overview", label: "Overview", href: "/app" },
    { key: "work", label: "My work", href: "/app/work" },
    { key: "tasks", label: "Tasks", href: "/app/tasks" },
    { key: "calendar", label: "Team calendar", href: "/app/calendar" },
    { key: "training", label: "Training", href: "/app/training" },
  ],
  clients: [
    { key: "clients", label: "Clients", href: "/app/clients" },
    { key: "contacts", label: "Contacts", href: "/app/contacts" },
    { key: "parties", label: "Customers & suppliers", href: "/app/parties" },
    { key: "requests", label: "Requests", href: "/app/requests" },
  ],
  filings: [
    { key: "deadlines", label: "Deadlines", href: "/app/deadlines" },
    { key: "review", label: "To review", href: "/app/review" },
    { key: "remittances", label: "SSS · PhilHealth · Pag-IBIG", href: "/app/remittances" },
    { key: "bir_mail", label: "BIR mail", href: "/app/bir-mail" },
    { key: "audit", label: "Audit", href: "/app/audit" },
    { key: "audit_rules", label: "BIR audit rules", href: "/app/settings/audit-rules" },
  ],
  inbox: [
    { key: "documents", label: "Pending", href: "/app/documents" },
    { key: "cycle", label: "Month status", href: "/app/cycle" },
  ],
} as const;

type Section = keyof typeof SECTIONS;
type TabKey<S extends Section> = (typeof SECTIONS)[S][number]["key"];

/** Section tabs without the tabs of modules the person has No access to (Settings → Staff access). */
export function SectionTabs<S extends Section>(props: { section: S; active: TabKey<S>; hide?: TabKey<S>[] }) {
  return (
    <Suspense fallback={<Tabs {...props} />}>
      <TabsFor {...props} />
    </Suspense>
  );
}

async function TabsFor<S extends Section>({ section, active, hide = [] }: { section: S; active: TabKey<S>; hide?: TabKey<S>[] }) {
  return <Tabs section={section} active={active} hide={[...hide, ...(await closedTabs(section))]} />;
}

/** The tabs of a section whose module is set to No access for the signed-in person, and Training until it is open to them. */
async function closedTabs<S extends Section>(section: S): Promise<TabKey<S>[]> {
  const access = await getModuleAccess();
  const tabs = SECTIONS[section] as readonly { key: string; href: string }[];
  if (!access) return tabs.filter((t) => t.key === "training").map((t) => t.key as TabKey<S>);
  return tabs
    .filter((t) => {
      if (t.key === "training") return !access.training.open;
      const m = moduleForPath(t.href);
      return m !== null && access.levels[m] === "none";
    })
    .map((t) => t.key as TabKey<S>);
}

function Tabs<S extends Section>({ section, active, hide = [] }: { section: S; active: TabKey<S>; hide?: TabKey<S>[] }) {
  const all = SECTIONS[section] as readonly { key: string; label: string; href: string }[] | undefined;
  // A section or tab that no longer exists (a page left behind by a move) shows no tab row.
  if (!all?.some((t) => t.key === active)) return null;
  const tabs = all.filter((t) => !(hide as string[]).includes(t.key));
  return (
    <nav aria-label="Section" className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-separator-border">
      {tabs.map((t) => {
        const current = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={current ? "page" : undefined}
            className={cx(
              "-mb-px inline-flex items-center border-b-2 px-2.5 py-2 whitespace-nowrap transition-colors duration-150",
              "outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring",
              current ? "border-accent-600 text-body-medium text-accent-600" : "border-transparent text-body-regular text-text-secondary hover:text-text-primary",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Filings tabs: "To review" only for the Owner, reviewers, and staff who review a client. */
export function FilingsTabs({ active }: { active: TabKey<"filings"> }) {
  return (
    <Suspense fallback={<Tabs section="filings" active={active} hide={active === "review" ? [] : ["review"]} />}>
      <FilingsTabsFor active={active} />
    </Suspense>
  );
}

async function FilingsTabsFor({ active }: { active: TabKey<"filings"> }) {
  const id = await getIdentity();
  let reviews = id.staff?.role === "owner" || id.staff?.role === "reviewer";
  if (!reviews && id.staff) {
    const supabase = await supabaseServer();
    const { count } = await supabase.from("staff_assignments").select("client_id", { count: "exact", head: true }).eq("user_id", id.userId).eq("role", "reviewer");
    reviews = (count ?? 0) > 0;
  }
  return <Tabs section="filings" active={active} hide={[...(reviews ? [] : (["review"] as const)), ...(await closedTabs("filings"))]} />;
}
