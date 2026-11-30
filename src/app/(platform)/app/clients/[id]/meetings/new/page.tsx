import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { manilaToday } from "@/lib/filings/run";
import { emptyMeeting, MINUTES_TEMPLATE } from "@/lib/meetings/minutes";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../../client-tabs";
import { MeetingForm } from "../forms";
import { meetingStaff } from "../staff";

export default function AddMinutesPage(props: PageProps<"/app/clients/[id]/meetings/new">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <AddMinutes params={props.params} />
    </Suspense>
  );
}

/**
 * Add minutes (docs/SECOND-MEMORY.md §7, path B): the client is already chosen (this
 * page belongs to it), then Paste or Upload, then the template's fields. Saved as a draft.
 */
async function AddMinutes({ params }: Pick<PageProps<"/app/clients/[id]/meetings/new">, "params">) {
  const { id } = await params;
  const me = await requireStaff();
  const supabase = await supabaseServer();
  const { data: client } = await supabase.from("clients").select("id, name, code").eq("id", id).maybeSingle();
  if (!client) notFound();
  const { staff, canDecide } = await meetingStaff(supabase, id, { userId: me.userId, isOwner: me.staff.role === "owner" });

  return (
    <>
      <PageHeader
        title="Add minutes"
        description={<>For <Link href={`/app/clients/${id}/meetings`} className="underline">{client.name}</Link> <span className="tabular-nums">({client.code})</span>. Paste a TwinMind summary or typed minutes, or upload a PDF or a photo of handwritten notes.</>}
      />
      <ClientTabs clientId={id} active="meetings" work={canDecide} />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card>
          <MeetingForm clientId={id} staff={staff} initial={emptyMeeting(manilaToday())} mode="add" />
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
