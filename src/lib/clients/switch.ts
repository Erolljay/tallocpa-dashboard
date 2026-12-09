/**
 * Switching between clients on their work screens (Owner, 9 December 2026): staff move
 * from one business client's Books, Returns or Year-end to another's many times a day.
 * The sidebar has Clients → Books, Returns and Year-end, which open the last client
 * worked on (a cookie); the work screens carry a client picker that opens the same
 * screen for the client picked. Pure helpers: no I/O.
 */
import type { AccessLevel, ModuleKey } from "@/lib/access/modules";

/** The client last opened on Books, Returns or Year-end, for the sidebar's entry pages. */
export const LAST_CLIENT_COOKIE = "tallo_last_client";

export const CLIENT_AREAS = ["books", "returns", "year-end"] as const;
export type ClientArea = (typeof CLIENT_AREAS)[number];

export const AREA_LABEL: Record<ClientArea, string> = { books: "Books", returns: "Returns", "year-end": "Year-end" };

/** The Settings → Staff access module each area belongs to (src/lib/access/modules.ts). */
export const AREA_MODULE: Record<ClientArea, ModuleKey> = { books: "books", returns: "filings", "year-end": "books" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isClientId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** Sub-path segments that open one record (or a new one), not a screen every client has. */
const RECORD_SEGMENTS = new Set(["new", "edit", "print"]);
/** Query that names something of one client's (a search, a party, an invoice, a 2307). */
const RECORD_PARAMS = new Set(["q", "party", "supplier", "invoice", "form"]);

const CLIENT_PATH = /^\/app\/clients\/([^/?#]+)(\/[^?#]*)?$/;

/** The client a path under /app/clients/<id> is about, or null. */
export function clientIdOfPath(pathname: string): string | null {
  const m = CLIENT_PATH.exec(pathname);
  return m && m[1] !== "new" ? decodeURIComponent(m[1]) : null;
}

/** Books, Returns or Year-end for a path: the entry page or any client's page of it. */
export function clientAreaOf(pathname: string): ClientArea | null {
  for (const a of CLIENT_AREAS) {
    if (pathname === `/app/${a}` || pathname.startsWith(`/app/${a}/`)) return a;
  }
  const m = CLIENT_PATH.exec(pathname);
  if (!m || m[1] === "new") return null;
  const first = (m[2] ?? "").split("/").filter(Boolean)[0];
  return CLIENT_AREAS.find((a) => a === first) ?? null;
}

/**
 * The same screen for another client: the path after /app/clients/<id> up to the first
 * segment that opens one record (a uuid, /new, /edit, /print), and the query without
 * what names one client's records (?month, ?view, ?year and the like stay).
 * `/app/clients/A/books/sales-invoices/<uuid>?month=2026-11` → `/app/clients/B/books/sales-invoices?month=2026-11`.
 */
export function switchClientHref(pathname: string, search: string | URLSearchParams | null, toId: string): string {
  const base = `/app/clients/${encodeURIComponent(toId)}`;
  const m = CLIENT_PATH.exec(pathname);
  if (!m || m[1] === "new") return base;
  const kept: string[] = [];
  for (const seg of (m[2] ?? "").split("/").filter(Boolean)) {
    if (UUID.test(seg) || RECORD_SEGMENTS.has(seg)) break;
    kept.push(seg);
  }
  const q = new URLSearchParams(search ?? undefined);
  const out = new URLSearchParams();
  for (const [k, v] of q) {
    if (RECORD_PARAMS.has(k) || UUID.test(v) || !v) continue;
    out.append(k, v);
  }
  const path = kept.length ? `${base}/${kept.join("/")}` : base;
  const qs = out.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Sub-items under Clients in the sidebar, in their order. */
export const CLIENT_SUBS = ["books", "returns", "year-end", "registrations", "billing"] as const;
export type ClientSub = (typeof CLIENT_SUBS)[number];

export const CLIENT_SUB_HREF: Record<ClientSub, string> = {
  books: "/app/books",
  returns: "/app/returns",
  "year-end": "/app/year-end",
  registrations: "/app/registrations",
  billing: "/app/collections",
};

export const CLIENT_SUB_LABEL: Record<ClientSub, string> = { ...AREA_LABEL, registrations: "Registrations", billing: "Billing" };

/**
 * Which sub-items under Clients a staff member sees. Books, Returns and Year-end: the
 * Owner, and staff assigned to at least one client (the client tabs' rule), unless
 * Settings → Staff access closes their module. Registrations: everyone whose access
 * leaves it open. Billing: the Owner and staff given Billing. `levels` is null when the
 * access cannot be read (before its migration): everything but Billing stays open.
 */
export function clientSubsFor({ owner, assigned, levels }: { owner: boolean; assigned: boolean; levels: Partial<Record<ModuleKey, AccessLevel>> | null }): ClientSub[] {
  const open = (m: ModuleKey) => owner || (levels ? (levels[m] ?? "edit") !== "none" : true);
  const work = owner || assigned;
  return CLIENT_SUBS.filter((s) => {
    if (s === "billing") return owner || (levels?.billing ?? "none") !== "none";
    if (s === "registrations") return open("registrations");
    return work && open(AREA_MODULE[s]);
  });
}
