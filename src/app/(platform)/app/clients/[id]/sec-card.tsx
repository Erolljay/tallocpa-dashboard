import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { showDate } from "@/lib/filings/labels";
import { manilaToday } from "@/lib/filings/run";
import { dueText } from "@/lib/audit/case-deadlines";
import {
  computeAfs,
  computeGis,
  describeMeetingRule,
  meetingRuleOf,
  nationalHolidays,
  opensOn,
  SEC_DEADLINE_LABEL,
  SEC_STEP_OF,
  type AfsSchedule,
  type SecDeadlineKind,
  type SecDue,
  type SecProfileRow,
} from "@/lib/sec/deadlines";
import { supabaseServer } from "@/lib/supabase/server";
import { MeetingRecordForm, SecProfileForm } from "./sec-forms";

/**
 * The client's annual meeting and SEC annual filings (Owner decision Q100): the by-laws
 * meeting and SEC registration number, this year's meeting and GIS due date, the AFS due
 * date, whether the year's SEC filings case filed them, and the actual meeting. The dates
 * are worked out by src/lib/sec/deadlines.ts, as the deadline lists store them.
 */
export async function SecCard({ clientId, canWork }: { clientId: string; canWork: boolean }) {
  const supabase = await supabaseServer();
  const today = manilaToday();
  const year = Number(today.slice(0, 4));
  const [{ data: profile }, { data: meetings }, { data: schedules }, { data: holidays }, { data: cases }] = await Promise.all([
    supabase.from("client_sec_profiles").select("client_id, sec_registration_no, meeting_kind, meeting_month, meeting_day, meeting_nth, meeting_weekday, bylaws_reference").eq("client_id", clientId).maybeSingle(),
    supabase.from("client_annual_meetings").select("year, held, actual_meeting_on, note").eq("client_id", clientId).in("year", [year, year + 1]),
    supabase.from("sec_afs_schedules").select("year, due_dates, source, approved_at").in("year", [year, year + 1]),
    supabase.from("holidays").select("date, kind").gte("date", `${year}-01-01`).lte("date", `${year + 1}-12-31`),
    supabase.from("registration_cases").select("id, period_year, status, registration_steps(code, status, reference_no, done_on)").eq("client_id", clientId).eq("kind", "sec_filing").neq("status", "cancelled").in("period_year", [year, year + 1]),
  ]);
  const p = profile as SecProfileRow | null;
  const rule = meetingRuleOf(p);
  const hol = nationalHolidays((holidays ?? []) as { date: string; kind: string }[]);
  const meetingOf = (y: number) => ((meetings ?? []) as { year: number; held: boolean; actual_meeting_on: string | null; note: string }[]).find((m) => m.year === y) ?? null;
  const scheduleOf = (y: number): AfsSchedule | null => {
    const s = ((schedules ?? []) as { year: number; due_dates: string[]; source: string; approved_at: string | null }[]).find((x) => x.year === y);
    return s ? { year: s.year, dueDates: s.due_dates.map((d) => String(d).slice(0, 10)), approved: s.approved_at != null, source: s.source } : null;
  };
  type CaseRow = { id: string; period_year: number; status: string; registration_steps: { code: string; status: string; reference_no: string | null; done_on: string | null }[] };
  const caseOf = (y: number) => ((cases ?? []) as CaseRow[]).find((c) => c.period_year === y) ?? null;

  const years = [year, year + 1].map((y) => {
    const m = meetingOf(y);
    const gis = computeGis(rule, m ? { held: m.held, actualOn: m.actual_meeting_on } : null, y, hol);
    const afs = computeAfs(p?.sec_registration_no ?? null, scheduleOf(y), y, hol);
    return { year: y, meeting: m, gis, afs, case: caseOf(y) };
  });
  // Next year shows only once this year's GIS is past, or nothing is computed yet for this year.
  const shown = years.filter((y, i) => i === 0 || (years[0].gis.dueOn != null && years[0].gis.dueOn < today));

  return (
    <Card title="Annual meeting and SEC filings" actions={rule ? <Badge tone="done">By-laws: {describeMeetingRule(rule)}</Badge> : <Badge tone="waiting">Annual meeting not set</Badge>}>
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-body-regular">
          <dt className="text-text-tertiary">SEC registration no.</dt>
          <dd className="min-w-0 break-words tabular-nums text-text-primary">{p?.sec_registration_no || "—"}</dd>
          <dt className="text-text-tertiary">Annual meeting</dt>
          <dd className="text-text-primary">{rule ? describeMeetingRule(rule) : "Not set"}</dd>
          {p?.bylaws_reference ? (
            <>
              <dt className="text-text-tertiary">By-laws reference</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words text-text-secondary">{p.bylaws_reference}</dd>
            </>
          ) : null}
        </dl>

        {shown.map((y) => (
          <section key={y.year} className="flex flex-col gap-3 border-t border-separator-border pt-4">
            <h3 className="text-body-medium text-text-primary">
              {y.year}
              {y.case ? (
                <>
                  {" · "}
                  <Link href={`/app/registrations/${y.case.id}`} className="text-button-ghost-foreground hover:underline">SEC annual filings case</Link>
                </>
              ) : y.gis.dueOn ? (
                <span className="text-caption-1-regular text-text-tertiary"> · the SEC annual filings case opens by itself on {showDate(opensOn(y.gis.dueOn))}</span>
              ) : null}
            </h3>
            <p className="text-body-regular text-text-secondary">
              Meeting: {y.gis.meetingOn ? showDate(y.gis.meetingOn) : "—"}
              {y.meeting ? (y.meeting.held ? " (actual date recorded)" : " (recorded as not held)") : rule ? " (by-laws)" : ""}
            </p>
            <ul className="flex flex-col gap-3">
              {(["gis", "afs"] as const).map((k) => (
                <DueLine key={k} kind={k} due={k === "gis" ? y.gis : y.afs} step={y.case?.registration_steps.find((s) => s.code === SEC_STEP_OF[k]) ?? null} today={today} />
              ))}
            </ul>
            {canWork && (
              <details className="rounded-xl border border-separator-border px-3 py-2">
                <summary className="cursor-pointer text-body-regular text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Record the {y.year} meeting</summary>
                <div className="pt-3">
                  <MeetingRecordForm clientId={clientId} year={y.year} held={y.meeting?.held ?? null} actualOn={y.meeting?.actual_meeting_on ?? null} note={y.meeting?.note ?? ""} />
                </div>
              </details>
            )}
          </section>
        ))}

        {canWork && (
          <details className="rounded-xl border border-separator-border px-3 py-2" open={!rule}>
            <summary className="cursor-pointer text-body-regular text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Edit the SEC details</summary>
            <div className="pt-3">
              <SecProfileForm
                clientId={clientId}
                values={{
                  sec_registration_no: p?.sec_registration_no ?? "",
                  meeting_kind: p?.meeting_kind ?? "",
                  meeting_month: p?.meeting_month ?? null,
                  meeting_day: p?.meeting_day ?? null,
                  meeting_nth: p?.meeting_nth ?? null,
                  meeting_weekday: p?.meeting_weekday ?? null,
                  bylaws_reference: p?.bylaws_reference ?? "",
                }}
              />
            </div>
          </details>
        )}
      </div>
    </Card>
  );
}

function DueLine({ kind, due, step, today }: { kind: SecDeadlineKind; due: SecDue; step: { status: string; reference_no: string | null; done_on: string | null } | null; today: string }) {
  const filed = step?.status === "done";
  return (
    <li className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2 text-body-regular text-text-primary">
        <span className="text-body-medium">{SEC_DEADLINE_LABEL[kind]}</span>
        {due.dueOn ? <span className="tabular-nums">due {showDate(due.dueOn)}</span> : <span className="text-text-tertiary">no computed date</span>}
        {filed ? (
          <Badge tone="done">Filed{step?.done_on ? ` ${showDate(step.done_on)}` : ""}{step?.reference_no ? ` · ${step.reference_no}` : ""}</Badge>
        ) : due.dueOn ? (
          <Badge tone={due.dueOn < today ? "blocked" : "waiting"}>{dueText(due.dueOn, today)}</Badge>
        ) : null}
        {due.flag && <Badge tone="blocked">{due.flag}</Badge>}
      </p>
      <p className="text-caption-1-regular text-text-tertiary">{due.dueOn ? due.basis : due.missing}</p>
    </li>
  );
}
