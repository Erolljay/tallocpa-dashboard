import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RiArrowRightSLine } from "@remixicon/react";
import { ListToolbar } from "@/components/application/search/list-search";
import { Badge, PageHeader, Skeleton } from "@/components/ui";
import { statusLabel, statusTone } from "@/lib/clients/labels";
import { AREA_LABEL, isClientId, LAST_CLIENT_COOKIE, type ClientArea } from "@/lib/clients/switch";
import { workClients } from "@/lib/clients/work-clients";
import { matchesSearch, searchParam } from "@/lib/search/match";

type SearchParams = Record<string, string | string[] | undefined>;

const DESCRIPTION: Record<ClientArea, string> = {
  books: "Pick a client to open their Books.",
  returns: "Pick a client to open their returns.",
  "year-end": "Pick a client to open their year-end.",
};

/**
 * Clients → Books, Returns and Year-end in the sidebar (Owner, 9 December 2026): open the
 * client last worked on (LAST_CLIENT_COOKIE) when the person still works on that client,
 * else list their clients (all for the Owner, the assigned ones for staff) to pick from.
 * A search (?q=) always shows the list.
 */
export function ClientAreaEntry({ area, searchParams }: { area: ClientArea; searchParams: Promise<SearchParams> }) {
  return (
    <Suspense fallback={<><PageHeader title={AREA_LABEL[area]} /><Skeleton rows={6} /></>}>
      <Entry area={area} searchParams={searchParams} />
    </Suspense>
  );
}

async function Entry({ area, searchParams }: { area: ClientArea; searchParams: Promise<SearchParams> }) {
  const [sp, store, clients] = await Promise.all([searchParams, cookies(), workClients()]);
  const q = searchParam(sp.q);
  const last = store.get(LAST_CLIENT_COOKIE)?.value;
  const href = (id: string) => `/app/clients/${id}/${area}`;
  if (!q && isClientId(last) && clients.some((c) => c.id === last)) redirect(href(last));

  const shown = clients.filter((c) => matchesSearch(q, [c.name, c.code]));
  return (
    <>
      <PageHeader title={AREA_LABEL[area]} description={DESCRIPTION[area]} />
      {clients.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border-button-default bg-background-primary-default p-10 text-center">
          <p className="text-body-medium text-text-primary">No clients yet</p>
          <p className="mt-1 text-body-regular text-text-secondary">Clients you work on show here once they are assigned to you.</p>
        </div>
      ) : (
        <>
          <ListToolbar label="Search clients" placeholder="Search name or code" />
          {shown.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-border-button-default bg-background-primary-default p-10 text-center">
              <p className="text-body-medium text-text-primary">No client matches</p>
              <p className="mt-1 text-body-regular text-text-secondary">Try another name or client code.</p>
            </div>
          ) : (
            <ul aria-label="Clients" className="overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-xs">
              {shown.map((c) => (
                <li key={c.id} className="border-t border-separator-border first:border-t-0">
                  <Link
                    href={href(c.id)}
                    className="flex items-center gap-3 px-4 py-3 transition-colors duration-150 outline-none hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-inset"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body-medium text-text-primary">{c.name}</span>
                      <span className="block text-caption-1-regular tabular-nums text-text-tertiary">{c.code}</span>
                    </span>
                    {c.status !== "active" && c.status in statusTone && <Badge tone={statusTone[c.status as keyof typeof statusTone]}>{statusLabel[c.status] ?? c.status}</Badge>}
                    <RiArrowRightSLine aria-hidden className="size-5 shrink-0 text-foreground-icon-tertiary rtl:-scale-x-100" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
