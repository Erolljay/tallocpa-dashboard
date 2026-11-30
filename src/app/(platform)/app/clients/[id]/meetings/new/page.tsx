import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import { emptyMeeting, MINUTES_TEMPLATE } from "@/lib/meetings/minutes";
import { loadScript } from "@/lib/scripts/load";
import { prefillMinutes } from "@/lib/scripts/prefill";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../../client-tabs";
import { MeetingForm } from "../forms";
import { meetingStaff } from "../staff";

export default function AddMinutesPage(props: PageProps<"/app/clients/[id]/meetings/new">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <AddMinutes params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

/**
 * Add minutes (docs/SECOND-MEMORY.md §7, path B): the client is already chosen (this
 * page belongs to it), then Paste or Upload, then the template's fields. Saved as a draft.
 * When the client has a kick-off agenda not yet used (Q98), "Use kick-off agenda" pre-fills
 * the form with its questions (answers blank) and links the meeting to it.
 */
async function AddMinutes({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/meetings/new">, "params" | "searchParams">) {
  const { id } = await params;
  const useKickoff = (await searchParams).script === "kickoff";
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const { data: client } = await supabase.from("clients").select("id, name, code").eq("id", id).maybeSingle();
  if (!client) notFound();
  const { staff, canDecide } = await meetingStaff(supabase, id, { userId: me.userId, isOwner: me.staff.role === "owner" });
  const kickoff = await loadScript(supabase, "kickoff", id, new Map());
  const agenda = kickoff && !kickoff.meeting_id ? kickoff : null;
  const using = useKickoff && agenda ? agenda : null;

  return (
    <>
      <PageHeader
        title="Add minutes"
        description={<>For <Link href={`/app/clients/${id}/meetings`} className="underline">{client.name}</Link> <span className="tabular-nums">({client.code})</span>. Paste a TwinMind summary or typed minutes, or upload a PDF or a photo of handwritten notes.</>}
      />
      <ClientTabs clientId={id} active="meetings" work={canDecide} />
      {agenda && (
        <div className="mb-6">
          {using ? (
            <Notice tone="done">
              Following the kick-off agenda ({agenda.status === "ready" ? "ready" : "draft"}): its questions are in the text below, each with a blank answer, and the documents and decisions to note are in their fields. The meeting is linked to the agenda when you save. <Link href={`/app/clients/${id}/meetings/new`} className="underline">Start blank instead</Link>
            </Notice>
          ) : (
            <Notice tone="waiting">
              <span className="flex flex-wrap items-center gap-3">
                <span>This client has a kick-off agenda. Use it to pre-fill the minutes with its questions.</span>
                <LinkButton href={`/app/clients/${id}/meetings/new?script=kickoff`} variant="secondary" size="sm">Use kick-off agenda</LinkButton>
              </span>
            </Notice>
          )}
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card>
          <MeetingForm
            key={using ? "kickoff" : "blank"}
            clientId={id}
            staff={staff}
            initial={using ? prefillMinutes("kickoff", using.questions, manilaToday()) : emptyMeeting(manilaToday())}
            mode="add"
            scriptId={using?.id}
          />
        </Card>
        <Card title="Template for staff minutes">
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-background-secondary-default p-3 font-mono text-caption-1-regular text-text-primary" dir="ltr">{MINUTES_TEMPLATE}</pre>
          <p className="mt-3 text-caption-1-regular text-text-secondary">
            Type minutes with these headings and paste them in: &ldquo;Fill the fields from the template&rdquo; puts each part in its place. One action item per line, as who · what · by when.
          </p>
          <p className="mt-3 text-caption-1-regular text-text-secondary">
            Where a recording was used, record the client&apos;s consent (Data Privacy Act). Liquidation, rehabilitation and receivership stay outside TalloCPA OS: such a meeting is flagged for the Owner.
          </p>
        </Card>
      </div>
    </>
  );
}
