import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import {
  AUTHORITY_KINDS,
  AUTHORITY_LABEL,
  dueSummary,
  dueText,
  EVENT_KINDS,
  EVENT_LABEL,
  eventKindForNotice,
  type AuthorityKind,
  type EventKind,
} from "@/lib/audit/case-deadlines";
import { statusLabel, statusTone } from "@/lib/clients/labels";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientTabs } from "../client-tabs";
import { AddEventForm, CaseStatusForm, EventDoneForm, OpenCaseForm, type Computed } from "./forms";

export default function ClientAuditPage(props: PageProps<"/app/clients/[id]/audit">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <ClientAudit params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

interface CaseRow {
  id: string;
  taxable_year: number;
  authority_kind: AuthorityKind;
  authority_no: string;
  issued_on: string | null;
  received_on: string | null;
  taxes_covered: string[];
  periods: string;
  status: "open" | "closed";
  notes: string;
  closed_at: string | null;
}

interface EventRow {
  id: string;
  case_id: string;
  kind: EventKind;
  received_on: string | null;
  due_on: string | null;
  due_basis: string;
  due_rule_key: string | null;
  manual_due: boolean;
  done_on: string | null;
  notes: string;
  bir_mail_id: string | null;
}

const fmtDate = (d: string | null) => (d ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`)) : "—");
const manilaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A client's BIR audit cases (docs/SECOND-MEMORY.md §12.3): each authority with its
 * notices, the date received and the due date (computed from approved rule cards, or
 * entered from the notice, with the reason). Opened from here, or from a BIR email the
 * BIR Mail Clerk matched (?mail=). Internal: staff only.
 */
async function ClientAudit({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/audit">, "params" | "searchParams">) {
  const { id } = await params;
  const q = await searchParams;
  const me = await requireStaff();
  const isOwner = me.staff.role === "owner";
  const supabase = await supabaseServer();
  const today = manilaToday();

  const { data: client } = await supabase.from("clients").select("id, name, code, status").eq("id", id).maybeSingle();
  if (!client) notFound();

  const mailParam = typeof q.mail === "string" && UUID.test(q.mail) ? q.mail : null;
  const [cases, events, team, rules, mail] = await Promise.all([
    supabase.from("audit_cases").select("id, taxable_year, authority_kind, authority_no, issued_on, received_on, taxes_covered, periods, status, notes, closed_at").eq("client_id", id).order("taxable_year", { ascending: false }).order("received_on", { ascending: false }),
    supabase.from("audit_case_events").select("id, case_id, kind, received_on, due_on, due_basis, due_rule_key, manual_due, done_on, notes, bir_mail_id").eq("client_id", id).order("received_on", { ascending: true, nullsFirst: false }).order("created_at"),
    supabase.from("staff_assignments").select("user_id").eq("client_id", id),
    supabase.from("audit_rules").select("key").eq("approval", "approved"),
    mailParam ? supabase.from("bir_mail").select("id, subject, received_at, notice_type, client_id").eq("id", mailParam).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const canWork = isOwner || (team.data ?? []).some((a) => a.user_id === me.userId);
  const caseRows = (cases.data ?? []) as CaseRow[];
  const eventRows = (events.data ?? []) as EventRow[];
  const approved = new Set(((rules.data ?? []) as { key: string }[]).map((r) => r.key));
  const computed: Computed = {};
  for (const k of EVENT_KINDS) if (k !== "authority") computed[k] = dueSummary(k, "eLA", approved);
  for (const a of AUTHORITY_KINDS) computed[`authority:${a}`] = dueSummary("authority", a, approved);

  // From a BIR email (BIR Mail Clerk link): only one linked to this client.
  const m = mail.data as { id: string; subject: string; received_at: string; notice_type: string | null; client_id: string | null } | null;
  const fromMail = m && m.client_id === id ? { ...m, kind: eventKindForNotice(m.notice_type), receivedOn: manilaDay(m.received_at) } : null;
  const mailId = fromMail?.id ?? null;

  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 11 }, (_, i) => thisYear - i);
  const openCases = caseRows.filter((c) => c.status === "open");
  const closedCases = caseRows.filter((c) => c.status === "closed");
  const openElaYears = openCases.filter((c) => c.authority_kind === "eLA").map((c) => c.taxable_year);
  const opensCase = fromMail?.kind?.kind === "authority";

  const caseCard = (c: CaseRow) => {
    const evs = eventRows.filter((e) => e.case_id === c.id);
    return (
      <Card
        key={c.id}
        title={`${c.authority_kind} for taxable year ${c.taxable_year}`}
        actions={<Badge tone={c.status === "open" ? "progress" : "neutral"}>{c.status === "open" ? "Open" : "Closed"}</Badge>}
      >
        <dl className="mb-4 grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2 text-body-regular">
          <dt className="text-text-tertiary">Authority</dt>
          <dd className="min-w-0 text-text-primary">{AUTHORITY_LABEL[c.authority_kind]}{c.authority_no ? <> · <bdi dir="ltr">{c.authority_no}</bdi></> : ""}</dd>
          <dt className="text-text-tertiary">Issued · received</dt>
          <dd className="text-text-primary">{fmtDate(c.issued_on)} · {fmtDate(c.received_on)}</dd>
          <dt className="text-text-tertiary">Taxes covered</dt>
          <dd className="min-w-0 text-text-primary">{c.taxes_covered.length ? c.taxes_covered.join(", ") : "—"}</dd>
          <dt className="text-text-tertiary">Periods</dt>
          <dd className="min-w-0 text-text-primary">{c.periods || "—"}</dd>
          {c.notes && (
            <>
              <dt className="text-text-tertiary">Notes</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words text-text-primary">{c.notes}</dd>
            </>
          )}
        </dl>
        <h3 className="mb-2 text-body-medium text-text-primary">Notices and due dates</h3>
        <ul className="mb-4 flex flex-col divide-y divide-separator-border">
          {evs.map((e) => {
            const overdue = c.status === "open" && !e.done_on && e.due_on !== null && e.due_on < today;
            return (
              <li key={e.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body-medium text-text-primary">{EVENT_LABEL[e.kind]}</p>
                  {e.done_on ? (
                    <Badge tone="done">Answered {fmtDate(e.done_on)}</Badge>
                  ) : e.due_on ? (
                    <Badge tone={overdue ? "blocked" : "waiting"}>{dueText(e.due_on, today)}</Badge>
                  ) : (
                    <Badge tone="neutral">No due date</Badge>
                  )}
                  {e.bir_mail_id && (
                    <Link href={`/app/bir-mail/${e.bir_mail_id}`} className="text-caption-1-regular text-button-ghost-foreground hover:underline">BIR email</Link>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-body-regular sm:grid-cols-3">
                  <div>
                    <dt className="text-caption-1-medium text-text-tertiary">Received</dt>
                    <dd className="tabular-nums text-text-primary">{fmtDate(e.received_on)}</dd>
                  </div>
                  <div>
                    <dt className="text-caption-1-medium text-text-tertiary">Due</dt>
                    <dd className="tabular-nums text-text-primary">{fmtDate(e.due_on)}</dd>
                  </div>
                  <div>
                    <dt className="text-caption-1-medium text-text-tertiary">How</dt>
                    <dd className="text-text-primary">
                      {e.manual_due ? "From the notice" : e.due_rule_key ? <Link href={`/app/settings/audit-rules/${e.due_rule_key}`} className="text-button-ghost-foreground hover:underline">Computed, {e.due_rule_key.toUpperCase()}</Link> : "Computed"}
                    </dd>
                  </div>
                </dl>
                {e.due_basis && !e.manual_due && <p className="text-caption-1-regular text-text-secondary">{e.due_basis}</p>}
                {e.manual_due && !e.done_on && dueSummary(e.kind, c.authority_kind, approved).computed === false && (
                  <p className="text-caption-1-regular text-text-tertiary">{dueSummary(e.kind, c.authority_kind, approved).text}</p>
                )}
                {e.notes && <p className="whitespace-pre-wrap break-words text-body-regular text-text-secondary">{e.notes}</p>}
                {canWork && c.status === "open" && <EventDoneForm clientId={id} eventId={e.id} answered={Boolean(e.done_on)} today={today} />}
              </li>
            );
          })}
        </ul>
        {canWork && c.status === "open" && (
          <details className="mb-4" open={Boolean(fromMail && !opensCase && fromMail.kind)}>
            <summary className="cursor-pointer rounded-md text-body-medium text-button-ghost-foreground outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Add a notice</summary>
            <div className="mt-3">
              <AddEventForm
                clientId={id}
                caseId={c.id}
                authorityKind={c.authority_kind}
                mailId={mailId}
                computed={computed}
                initial={fromMail?.kind && !opensCase ? { kind: fromMail.kind.kind, receivedOn: fromMail.receivedOn } : undefined}
              />
            </div>
          </details>
        )}
        {canWork && <CaseStatusForm clientId={id} caseId={c.id} status={c.status} />}
      </Card>
    );
  };

  return (
    <>
      <PageHeader
        title={client.name}
        description={<span className="tabular-nums">{client.code} · BIR audit cases: each authority, its notices and the days to answer. Internal; never shown in the portal.</span>}
        actions={<Badge tone={statusTone[client.status as keyof typeof statusTone]}>{statusLabel[client.status]}</Badge>}
      />
      <ClientTabs clientId={id} active="audit" work={canWork} />

      {fromMail && (
        <div className="mb-6">
          <Notice tone="waiting">
            From the BIR email <Link href={`/app/bir-mail/${fromMail.id}`} className="font-medium underline">{fromMail.subject || "(no subject)"}</Link>, received {fmtDate(fromMail.receivedOn)}.{" "}
            {opensCase ? "Open the case below; the form is filled from the email. Check the dates against the notice." : openCases.length ? "Add it to its case below; the form is filled from the email. Check the dates against the notice." : "There is no open case yet: open one for the authority first."}
          </Notice>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {openCases.length === 0 && (
            <Card title="Open cases">
              <p className="text-body-regular text-text-secondary">No open audit case.</p>
            </Card>
          )}
          {openCases.map(caseCard)}
          {closedCases.length > 0 && (
            <details>
              <summary className="cursor-pointer rounded-md text-body-medium text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Closed cases ({closedCases.length})</summary>
              <div className="mt-4 flex flex-col gap-6">{closedCases.map(caseCard)}</div>
            </details>
          )}
        </div>
        <div className="flex flex-col gap-6">
          {canWork ? (
            <Card title="Open a case">
              <OpenCaseForm
                clientId={id}
                mailId={opensCase ? mailId : null}
                years={years}
                openElaYears={openElaYears}
                computed={computed}
                initial={{ authorityKind: (opensCase && fromMail?.kind?.authorityKind) || "eLA", receivedOn: opensCase && fromMail ? fromMail.receivedOn : "" }}
              />
            </Card>
          ) : (
            <Card title="Open a case">
              <p className="text-body-regular text-text-secondary">The Owner and the staff assigned to this client record audit cases.</p>
            </Card>
          )}
          <Card title="How due dates are found">
            <p className="text-body-regular text-text-secondary">
              Computed from the date received, only from BIR audit rule cards the Owner approved: the eLA records request 10 calendar days (RMO 22-2026 V(4)), the First Notice 10 days, a PAN reply 15 days (RMO 22-2026 V(6)(c)), a FAN or FLD protest 30 days (RMO 6-2026). A last day on a Saturday, Sunday or holiday moves to the next working day.
              The NoD and FDDA periods are in a card on hold, so their dates are entered from the notice. Always check the date against the notice itself.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
