import { RiAddLine } from "@remixicon/react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { statusLabel, statusTone } from "@/lib/clients/labels";
import { SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, type MeetingSource, type MeetingStatus } from "@/lib/meetings/minutes";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../client-tabs";

export default function ClientMeetingsPage(props: PageProps<"/app/clients/[id]/meetings">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <ClientMeetings params={props.params} />
    </Suspense>
  );
}

interface Row {
  id: string;
  held_on: string;
  title: string;
  source: MeetingSource;
  status: MeetingStatus;
  court_flag: boolean;
  cleared_at: string | null;
  prepared_by_user: string | null;
  prepared_by_ai: string | null;
  source_read_status: string;
}

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));

/**
 * The client's meetings (docs/SECOND-MEMORY.md §7): drafts waiting for acceptance first,
 * then the rest by date. Staff who can open the client see them; internal, never the portal.
 */
async function ClientMeetings({ params }: Pick<PageProps<"/app/clients/[id]/meetings">, "params">) {
  const { id } = await params;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();
  const { data: client } = await supabase.from("clients").select("id, name, code, status").eq("id", id).maybeSingle();
  if (!client) notFound();
  const [{ data: meetings }, { data: team }, { data: staff }, { data: ais }] = await Promise.all([
    supabase.from("meetings").select("id, held_on, title, source, status, court_flag, cleared_at, prepared_by_user, prepared_by_ai, source_read_status").eq("client_id", id).order("held_on", { ascending: false }).order("created_at", { ascending: false }).limit(500),
    supabase.from("staff_assignments").select("user_id").eq("client_id", id),
    supabase.from("staff_profiles").select("user_id, full_name"),
    supabase.from("ai_employees").select("user_id, name"),
  ]);
  const canWork = isOwner || (team ?? []).some((a) => a.user_id === me.userId);
  const nameOf = new Map([...(staff ?? []).map((s) => [s.user_id as string, s.full_name as string] as const), ...(ais ?? []).map((a) => [a.user_id as string, `${a.name} (AI)`] as const)]);
  const rows = (meetings ?? []) as Row[];
  const drafts = rows.filter((r) => r.status === "draft");
  const others = rows.filter((r) => r.status !== "draft");

  const table = (list: Row[]) => (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[36rem] text-start text-body-regular">
        <thead>
          <tr className="border-b border-border-table text-caption-1-semibold text-text-secondary">
            <th scope="col" className="px-5 py-2 text-start sm:ps-6">Date</th>
            <th scope="col" className="px-3 py-2 text-start">Title</th>
            <th scope="col" className="px-3 py-2 text-start">Source</th>
            <th scope="col" className="px-3 py-2 text-start">Prepared by</th>
            <th scope="col" className="px-5 py-2 text-start sm:pe-6">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-separator-border">
          {list.map((r) => {
            const by = r.prepared_by_user ?? r.prepared_by_ai;
            return (
              <tr key={r.id}>
                <td className="whitespace-nowrap px-5 py-3 tabular-nums text-text-secondary sm:ps-6">{fmtDate(r.held_on)}</td>
                <td className="px-3 py-3">
                  <Link href={`/app/clients/${id}/meetings/${r.id}`} className="rounded-md text-text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">{r.title}</Link>
                </td>
                <td className="px-3 py-3 text-text-secondary">{SOURCE_LABEL[r.source]}{r.source_read_status === "reading" ? " · reading…" : r.source_read_status === "failed" ? " · not read" : ""}</td>
                <td className="px-3 py-3 text-text-secondary">{(by && nameOf.get(by)) || "—"}</td>
                <td className="px-5 py-3 sm:pe-6">
                  <span className="flex flex-wrap gap-1.5">
                    <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                    {r.court_flag && <Badge tone={r.cleared_at ? "neutral" : "blocked"}>{r.cleared_at ? "Flag cleared" : "Scope flag"}</Badge>}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <PageHeader
        title={client.name}
        description={<span className="tabular-nums">{client.code} · Meetings: minutes from a pasted TwinMind summary, typed minutes or an upload, accepted by the Owner or the client&apos;s team. Internal; never shown in the portal.</span>}
        actions={
          <>
            <Badge tone={statusTone[client.status as keyof typeof statusTone]}>{statusLabel[client.status]}</Badge>
            <LinkButton href={`/app/clients/${id}/meetings/new`}><RiAddLine aria-hidden className="size-4" /> Add minutes</LinkButton>
          </>
        }
      />
      <ClientTabs clientId={id} active="meetings" work={canWork} />
      <div className="flex flex-col gap-6">
        <Card title="Drafts waiting for acceptance">
          {drafts.length ? table(drafts) : <p className="text-body-regular text-text-secondary">No drafts waiting.</p>}
        </Card>
        <Card title="Accepted and rejected">
          {others.length ? table(others) : <p className="text-body-regular text-text-secondary">No meetings yet. Add the minutes of the next meeting, or paste past ones, starting with the largest clients.</p>}
        </Card>
      </div>
    </>
  );
}
