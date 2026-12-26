/**
 * Staff access by module (migration 20270123000001_staff_module_access.sql).
 *
 * The Owner sets, per module, what Reviewers and Staff may do: No access (the module is
 * hidden and its pages refuse), View (pages open, nothing can be changed), or Edit (as
 * before). Each role has defaults; one person can be given another level. The Owner always
 * has Edit everywhere. Client contacts are not affected.
 *
 * Keep MODULES in step with private.access_modules() in the migration
 * (src/lib/access/modules.test.ts checks it).
 */

export const ACCESS_LEVELS = ["none", "view", "edit"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export const LEVEL_LABEL: Record<AccessLevel, string> = { none: "No access", view: "View", edit: "Edit" };

export const CLIENT_SCOPES = ["assigned", "all"] as const;
export type ClientScope = (typeof CLIENT_SCOPES)[number];

export const SCOPE_LABEL: Record<ClientScope, string> = {
  assigned: "Assigned clients",
  all: "All clients: view and attach files",
};

export interface AccessModule {
  key: string;
  label: string;
  description: string;
  /** URL prefixes under /app that belong to the module; `[id]` stands for one path segment. */
  paths: readonly string[];
  /** Starts at No access for Reviewers and Staff until the Owner opens it (private.closed_modules()). */
  closed?: boolean;
}

export interface AccessGroup {
  key: string;
  label: string;
  modules: readonly AccessModule[];
}

/** The modules, grouped by the firm's workflows. */
export const ACCESS_GROUPS = [
  {
    key: "home",
    label: "Home",
    modules: [
      { key: "tasks", label: "Tasks", description: "Staff tasks: create, assign and close.", paths: ["/app/tasks"] },
      { key: "calendar", label: "Team calendar", description: "Meetings and the team's schedule.", paths: ["/app/calendar"] },
    ],
  },
  {
    key: "clients",
    label: "Clients",
    modules: [
      {
        key: "clients",
        label: "Client profiles",
        description: "Client list, profile, brief, onboarding, notes, meetings and the documents card where files are attached.",
        paths: ["/app/clients"],
      },
      { key: "contacts", label: "Contacts", description: "Client contacts and their portal access.", paths: ["/app/contacts"] },
      { key: "parties", label: "Customers & suppliers", description: "Each client's customers and suppliers.", paths: ["/app/parties"] },
      { key: "requests", label: "Client requests", description: "Requests to and from clients.", paths: ["/app/requests"] },
      { key: "registrations", label: "Business registration", description: "Registration cases, their steps and attached papers.", paths: ["/app/registrations"] },
    ],
  },
  {
    key: "bookkeeping",
    label: "Bookkeeping",
    modules: [
      {
        key: "documents",
        label: "Document inbox",
        description: "Reading and approving uploaded documents, batch uploads and month status.",
        paths: ["/app/documents", "/app/cycle", "/app/clients/[id]/batch"],
      },
      {
        key: "books",
        label: "Books & journal",
        description: "Ledger, journal entries, fixed assets, workpapers and year-end.",
        paths: ["/app/clients/[id]/books", "/app/clients/[id]/fixed-assets", "/app/clients/[id]/workpapers", "/app/clients/[id]/year-end", "/app/books", "/app/year-end"],
      },
      { key: "payroll", label: "Payroll", description: "Employees, payroll months and their posting.", paths: ["/app/clients/[id]/payroll"] },
    ],
  },
  {
    key: "tax",
    label: "Tax compliance",
    modules: [
      {
        key: "filings",
        label: "Returns & deadlines",
        description: "Deadlines, return worksheets, filed copies and proof of payment.",
        paths: ["/app/deadlines", "/app/filings", "/app/clients/[id]/returns", "/app/returns"],
      },
      { key: "review", label: "Review queue", description: "Returns waiting for review. Reviewing still needs the Reviewer role or a reviewer assignment.", paths: ["/app/review"] },
      { key: "remittances", label: "SSS · PhilHealth · Pag-IBIG", description: "Contribution remittances and their files.", paths: ["/app/remittances"] },
      { key: "bir_mail", label: "BIR mail", description: "BIR emails matched to clients and returns.", paths: ["/app/bir-mail"] },
      { key: "audit", label: "Audit & LOA", description: "Audit risk, audit cases and the BIR audit rules.", paths: ["/app/audit", "/app/clients/[id]/audit", "/app/settings/audit-rules"] },
    ],
  },
  {
    key: "firm",
    label: "Firm",
    modules: [
      { key: "leads", label: "Leads", description: "New business leads and proposals.", paths: ["/app/leads"] },
      {
        key: "billing",
        label: "Billing",
        description:
          "View: see the assigned clients' statements and payments and send them the statement link. Edit: also create their bills and run billing for them. Recording payments, waivers and billing all clients stay with you.",
        paths: ["/app/collections"],
        closed: true,
      },
    ],
  },
] as const satisfies readonly AccessGroup[];

export type ModuleKey = (typeof ACCESS_GROUPS)[number]["modules"][number]["key"];

export const MODULES: readonly AccessModule[] = ACCESS_GROUPS.flatMap((g) => g.modules as readonly AccessModule[]);
export const MODULE_KEYS = MODULES.map((m) => m.key) as ModuleKey[];

/** What stays with the Owner whatever the levels say. */
export const OWNER_ONLY = [
  "Recording payments and waivers in Collections",
  "Scores",
  "Staff",
  "Settings",
  "Staff access",
] as const;

/** Modules that start at No access (Billing); every other module starts at Edit, as before. */
export const CLOSED_MODULES = MODULES.filter((m) => m.closed).map((m) => m.key as ModuleKey);

/** A module's level when nothing is set for it: No access for a closed module, else Edit. */
export function defaultLevel(key: ModuleKey): AccessLevel {
  return CLOSED_MODULES.includes(key) ? "none" : "edit";
}

export function isModuleKey(v: unknown): v is ModuleKey {
  return typeof v === "string" && (MODULE_KEYS as string[]).includes(v);
}

export function isLevel(v: unknown): v is AccessLevel {
  return typeof v === "string" && (ACCESS_LEVELS as readonly string[]).includes(v);
}

/** True when `level` allows at least `need`. */
export function allows(level: AccessLevel, need: AccessLevel): boolean {
  return ACCESS_LEVELS.indexOf(level) >= ACCESS_LEVELS.indexOf(need);
}

const prefixes = MODULES.flatMap((m) => m.paths.map((p) => ({ key: m.key as ModuleKey, parts: p.split("/").filter(Boolean) })))
  // The longest prefix wins: /app/clients/[id]/books is Books, not Client profiles.
  .sort((a, b) => b.parts.length - a.parts.length);

/** The module a path under /app belongs to, or null for pages every staff member opens. */
export function moduleForPath(pathname: string): ModuleKey | null {
  const parts = pathname.split("?")[0].split("/").filter(Boolean);
  for (const p of prefixes) {
    if (parts.length < p.parts.length) continue;
    if (p.parts.every((seg, i) => seg === "[id]" || seg === parts[i])) return p.key;
  }
  return null;
}

/** The signed-in staff member's access, as public.my_module_access() returns it. */
export interface ModuleAccess {
  role: "owner" | "reviewer" | "staff";
  clientScope: ClientScope;
  levels: Record<ModuleKey, AccessLevel>;
  /**
   * The staff training (migration 20270208000001_staff_training.sql): whether the person may
   * open it, and whether "training before work" holds them back from the working pages.
   */
  training: { open: boolean; blocked: boolean };
}

/** Reads public.my_module_access(); a module the database does not list keeps its default (Edit, or No access for Billing). */
export function parseModuleAccess(raw: unknown): ModuleAccess | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { role?: unknown; client_scope?: unknown; levels?: unknown; training?: { open?: unknown; blocked?: unknown } | null };
  if (r.role !== "owner" && r.role !== "reviewer" && r.role !== "staff") return null;
  const given = (r.levels && typeof r.levels === "object" ? r.levels : {}) as Record<string, unknown>;
  const levels = Object.fromEntries(MODULE_KEYS.map((k) => [k, r.role === "owner" ? "edit" : isLevel(given[k]) ? given[k] : defaultLevel(k)])) as Record<ModuleKey, AccessLevel>;
  // The Owner is never held back, whatever the database says; no answer means the rule is off.
  const training = { open: r.role === "owner" || r.training?.open === true, blocked: r.role !== "owner" && r.training?.blocked === true };
  return { role: r.role, clientScope: r.client_scope === "all" ? "all" : "assigned", levels, training };
}

/**
 * Whether a request may go ahead: reading a page needs View; anything that changes data
 * (a server action or any non-GET request) needs Edit.
 */
export function requestAllowed(access: ModuleAccess, pathname: string, changes: boolean): { module: ModuleKey; need: AccessLevel } | null {
  const key = moduleForPath(pathname);
  if (!key) return null;
  const need: AccessLevel = changes ? "edit" : "view";
  return allows(access.levels[key], need) ? null : { module: key, need };
}

export function moduleLabel(key: string): string {
  return MODULES.find((m) => m.key === key)?.label ?? key;
}
