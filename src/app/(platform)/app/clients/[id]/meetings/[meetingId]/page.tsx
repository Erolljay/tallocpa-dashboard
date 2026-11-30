import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import {
  actionItemsFromRow,
  BECOMES_LABEL,
  CONSENT_LABEL,
  MINUTES_FIELDS,
  SOURCE_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  type Consent,
  type MeetingSource,
  type MeetingStatus,
  type Minutes,
} from "@/lib/meetings/minutes";
import { COURT_FLAG_BANNER } from "@/lib/meetings/scope";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../../client-tabs";
import { ClearFlagForm, DecideMeeting, MeetingForm, RereadButton, SourceText } from "../forms";
import { meetingStaff } from "../staff";

export default function MeetingPage(props: PageProps<"/app/clients/[id]/meetings/[meetingId]">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <Meeting params={props.params} />
    </Suspense>
  );
}

interface MeetingRow extends Omit<Minutes, "action_items"> {
  id: string;
  client_id: string;
  held_on: string;
  title: string;
  attendees: string;
  source: MeetingSource;
  source_text: string;
  source_document_id: string | null;
  source_read_status: "none" | "reading" | "read" | "failed";
  source_read_error: string | null;
  action_items: unknown;
  recording_consent: Consent;
  status: MeetingStatus;
  prepared_by_user: string | null;
  prepared_by_ai: string | null;
  prepared_at: string;
  edited_by: string | null;
  edited_at: string | null;
  accepted_by: string | null;
  accepted_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejected_reason: string | null;
  court_flag: boolean;
  court_flag_reason: string | null;
  cleared_by: string | null;
  cleared_at: string | null;
  cleared_note: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`));
const fmtStamp = (t: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(t));

/**
 * One meeting (docs/SECOND-MEMORY.md §7): the source text beside the structured minutes.
 * A draft is edited here and accepted or rejected by the Owner or the client's team;
 * after acceptance, its action items link to the tasks and requests they became.
 */
async function Meeting({ params }: Pick<PageProps<"/app/clients/[id]/meetings/[meetingId]">, "params">) {
  const { id, meetingId } = await params;
  if (!UUID.test(meetingId)) notFound();
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();
  const [{ data: client }, { data: row }] = await Promise.all([
    supabase.from("clients").select("id, name, code").eq("id", id).maybeSingle(),
    supabase.from("meetings").select("*").eq("id", meetingId).eq("client_id", id).maybeSingle(),
  ]);
  if (!client || !row) notFound();
  const m = row as MeetingRow;
  const items = actionItemsFromRow(m.action_items);
  const { staff, canDecide } = await meetingStaff(supabase, id, { userId: me.userId, isOwner });

  const people = [m.prepared_by_user, m.edited_by, m.accepted_by, m.rejected_by, m.cleared_by].filter((v): v is string => Boolean(v));
  const [{ data: staffRows }, { data: aiRow }] = await Promise.all([
    people.length ? supabase.from("staff_profiles").select("user_id, full_name").in("user_id", people) : Promise.resolve({ data: [] }),
    m.prepared_by_ai ? supabase.from("ai_employees").select("name").eq("user_id", m.prepared_by_ai).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const nameOf = new Map(((staffRows ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name]));
  const who = (u: string | null) => (u && nameOf.get(u)) || "someone";
  const preparedBy = m.prepared_by_ai ? `${(aiRow as { name: string } | null)?.name ?? "An AI employee"} (AI draft)` : who(m.prepared_by_user);
  const isDraft = m.status === "draft";
  const flagged = m.court_flag && !m.cleared_at;
  const blocked = flagged ? "The Owner clears the scope flag before this meeting can be accepted." : m.source_read_status === "reading" ? "The upload is still being read." : null;

  return (
    <>
      <PageHeader
        title={m.title}
        description={
          <>
            <Link href={`/app/clients/${id}/meetings`} className="underline">{client.name}</Link> · {fmtDate(m.held_on)} · {SOURCE_LABEL[m.source]} · prepared by {preparedBy}, {fmtStamp(m.prepared_at)}
            {m.edited_at ? ` · edited by ${who(m.edited_by)}, ${fmtStamp(m.edited_at)}` : ""}
          </>
        }
        actions={<Badge tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Badge>}
      />
      <ClientTabs clientId={id} active="meetings" work={canDecide} />

      <div className="mb-6 flex flex-col gap-3">
        {m.court_flag && (
          <Notice tone={flagged ? "blocked" : "waiting"}>
            <p>{COURT_FLAG_BANNER}</p>
            <p className="mt-1 text-text-secondary">{m.court_flag_reason}.</p>
            {m.cleared_at && <p className="mt-1">Cleared by {who(m.cleared_by)} on {fmtStamp(m.cleared_at)}{m.cleared_note ? `: ${m.cleared_note}` : "."}</p>}
            {flagged && isDraft && isOwner && <ClearFlagForm clientId={id} meetingId={m.id} />}
            {flagged && isDraft && !isOwner && <p className="mt-1">The Owner has been asked to check it; you can still reject it.</p>}
          </Notice>
        )}
        {m.status === "accepted" && m.accepted_at && <Notice tone="done">Accepted by {who(m.accepted_by)} on {fmtStamp(m.accepted_at)}.</Notice>}
        {m.status === "rejected" && m.rejected_at && <Notice tone="waiting">Rejected by {who(m.rejected_by)} on {fmtStamp(m.rejected_at)}: {m.rejected_reason}</Notice>}
        {m.source === "upload" && m.source_read_status === "reading" && <Notice tone="waiting">Reading the upload. Reload in a moment to see the text.</Notice>}
        {m.source === "upload" && m.source_read_status === "failed" && (
          <Notice tone="blocked">
            The upload could not be read: {m.source_read_error}
            {isDraft && <RereadButton clientId={id} meetingId={m.id} />}
          </Notice>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card
          title="Source text"
          actions={m.source_document_id ? <Link href={`/app/documents/${m.source_document_id}`} className="rounded-md text-body-medium text-button-ghost-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring">Open the upload</Link> : undefined}
        >
          {m.attendees && <p className="mb-3 text-body-regular text-text-secondary">Attendees: {m.attendees}</p>}
          {m.source_text ? (
            <SourceText text={m.source_text} />
          ) : (
            <p className="text-body-regular text-text-secondary">{m.source === "upload" ? "No text yet." : "No source text."}</p>
          )}
        </Card>

        <Card title="Minutes">
          {isDraft ? (
            <MeetingForm
              clientId={id}
              meetingId={m.id}
              staff={staff}
              mode="edit"
              canEditSource
              initial={{
                held_on: m.held_on,
                title: m.title,
                attendees: m.attendees,
                source_text: m.source_text,
                recording_consent: m.recording_consent,
                minutes: { purpose: m.purpose, client_asked: m.client_asked, decisions: m.decisions, new_information: m.new_information, documents_noted: m.documents_noted, action_items: items },
              }}
            />
          ) : (
            <div className="flex flex-col gap-5">
              {MINUTES_FIELDS.map((f) => (
                <section key={f.key}>
                  <h3 className="text-body-medium text-text-primary">{f.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap break-words text-body-regular text-text-secondary">{m[f.key] || "—"}</p>
                </section>
              ))}
              <section>
                <h3 className="text-body-medium text-text-primary">Action items</h3>
                {items.length === 0 ? (
                  <p className="mt-1 text-body-regular text-text-secondary">—</p>
                ) : (
                  <ul className="mt-1 flex flex-col divide-y divide-separator-border">
                    {items.map((a, i) => (
                      <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                        <span className="min-w-0 text-body-regular text-text-primary">
                          {a.who ? `${a.who} · ` : ""}{a.what}{a.due_on ? ` · by ${fmtDate(a.due_on)}` : ""}
                        </span>
                        {a.created_id ? (
                          <Link
                            href={a.becomes === "task" ? `/app/tasks/${a.created_id}` : `/app/requests/${a.created_id}`}
                            className="rounded-md text-body-medium text-button-ghost-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                          >
                            Open the {a.becomes === "task" ? "task" : "request"}
                          </Link>
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">{a.becomes === "none" ? "No follow-up" : BECOMES_LABEL[a.becomes]}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <p className="text-body-regular text-text-secondary">Recording consent: {CONSENT_LABEL[m.recording_consent]}</p>
            </div>
          )}
        </Card>

        {isDraft && (
          <Card title="Accept or reject" className="xl:col-span-2">
            {canDecide ? (
              <DecideMeeting clientId={id} meetingId={m.id} blocked={blocked} />
            ) : (
              <p className="text-body-regular text-text-secondary">The Owner or staff assigned to this client accept or reject it.</p>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
