import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireOwner } from "@/lib/auth";
import { showDate } from "@/lib/filings/labels";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { ApproveScheduleButton, ScheduleForm } from "./forms";

export default function SecSchedulePage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/settings" className="text-button-ghost-foreground hover:underline">Settings</Link>
      </p>
      <PageHeader
        title="SEC filing schedule"
        description="The SEC's schedule for filing the annual financial statements, by the last digit of the SEC registration number. Enter each year's ten dates and the source, then approve them: until the year's schedule is approved, no client's AFS due date is computed (Owner decision Q100). A changed schedule needs approving again."
      />
      <Suspense fallback={<Skeleton rows={6} />}>
        <Schedules />
      </Suspense>
    </>
  );
}

interface Row {
  year: number;
  due_dates: string[];
  source: string;
  notes: string;
  entered_at: string;
  approved_at: string | null;
}

async function Schedules() {
  await requireOwner();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("sec_afs_schedules").select("year, due_dates, source, notes, entered_at, approved_at").order("year", { ascending: false });
  const rows = (data ?? []) as Row[];
  const year = Number(manilaToday().slice(0, 4));
  const next = rows.some((r) => r.year === year) ? (rows.some((r) => r.year === year + 1) ? null : year + 1) : year;
  return (
    <div className="space-y-6">
      {next != null && (
        <Card title={`Enter the ${next} schedule`}>
          <ScheduleForm values={{ year: next, dueDates: [], source: "", notes: "" }} />
        </Card>
      )}
      {rows.map((r) => (
        <Card
          key={r.year}
          title={`${r.year} schedule`}
          actions={r.approved_at ? <Badge tone="done">Approved {showDate(manilaToday(new Date(r.approved_at)))}</Badge> : <Badge tone="waiting">Not approved: no AFS dates computed</Badge>}
        >
          <div className="flex flex-col gap-4">
            <ul className="grid gap-2 text-body-regular sm:grid-cols-5">
              {r.due_dates.map((d, i) => (
                <li key={i} className="rounded-xl border border-separator-border px-3 py-2">
                  <p className="text-caption-1-regular text-text-tertiary">Ends in {i}</p>
                  <p className="tabular-nums text-text-primary">{showDate(String(d).slice(0, 10))}</p>
                </li>
              ))}
            </ul>
            <p className="text-body-regular text-text-secondary">Source: {r.source}{r.notes ? ` · ${r.notes}` : ""}</p>
            {!r.approved_at && <ApproveScheduleButton year={r.year} />}
            <details className="rounded-xl border border-separator-border px-3 py-2">
              <summary className="cursor-pointer text-body-regular text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Correct the {r.year} schedule</summary>
              <div className="pt-3">
                <ScheduleForm values={{ year: r.year, dueDates: r.due_dates.map((d) => String(d).slice(0, 10)), source: r.source, notes: r.notes }} />
              </div>
            </details>
          </div>
        </Card>
      ))}
      {rows.length === 0 && <p className="text-body-regular text-text-secondary">No schedule entered yet.</p>}
    </div>
  );
}
