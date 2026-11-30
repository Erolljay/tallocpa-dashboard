import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { FilingsTabs } from "@/app/(platform)/app/nav/section-tabs";
import { requireStaff } from "@/lib/auth";
import { lastCompleteYear, taxableYear } from "@/lib/audit/benchmark-check";
import { auditDeadlineLabel, dueText } from "@/lib/audit/case-deadlines";
import { loadRiskCheck, STATUS_LABEL, STATUS_TONE, type RiskCheck } from "@/lib/audit/risk-check";
import { currentClientStatuses } from "@/lib/clients/labels";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";
import { cx } from "@/utils/cx";

export default function AuditPage(props: PageProps<"/app/audit">) {
  return (
    <>
      <PageHeader
        title="Filings"
        description="BIR audits: the notices still to answer on open audit cases, and the clients whose Audit Risk Check shows red or amber for their last complete taxable year."
      />
      <FilingsTabs active="audit" />
      <Suspense fallback={<Skeleton rows={8} />}>
        <Audit searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const SORTS = { risk: "Most red first", amber: "Most amber first", name: "Client", due: "Next audit deadline" } as const;
type Sort = keyof typeof SORTS;

const fmtDate = (d: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

interface Deadline {
  event_id: string;
  case_id: string;
  client_id: string;
  client_code: string;
  client_name: string;
  taxable_year: number;
  authority_kind: string;
  kind: string;
  received_on: string | null;
  due_on: string;
  manual_due: boolean;
}

/**
 * The firm's audit page (docs/SECOND-MEMORY.md §12.2, §12.3; staff). Row-level security
 * gives each person the clients they may see: the Owner all, staff their own.
 */
async function Audit({ searchParams }: Pick<PageProps<"/app/audit">, "searchParams">) {
  await requireStaff();
  const sp = await searchParams;
  const sort: Sort = typeof sp.sort === "string" && sp.sort in SORTS ? (sp.sort as Sort) : "risk";
  const supabase = await supabaseServer();
  const today = manilaToday();

  const [{ data: clientRows }, { data: deadlineRows }] = await Promise.all([
    supabase.from("clients").select("id, code, name, fiscal_year_end_month").in("status", currentClientStatuses).order("name"),
    supabase.from("audit_deadlines").select("event_id, case_id, client_id, client_code, client_name, taxable_year, authority_kind, kind, received_on, due_on, manual_due").order("due_on"),
  ]);
  const clients = (clientRows ?? []) as { id: string; code: string; name: string; fiscal_year_end_month: number }[];
  const deadlines = (deadlineRows ?? []) as Deadline[];

  // Each client's Audit Risk Check for its last complete taxable year (staff who may not read
  // a client's books totals get nothing for it).
  const checks = await Promise.all(
    clients.map(async (c) => {
      const year = lastCompleteYear(today, c.fiscal_year_end_month ?? 12);
      const check = await loadRiskCheck(supabase, c.id, year, today).catch(() => null);
      return { client: c, year, check };
    }),
  );
  const nextDue = new Map<string, string>();
  for (const d of deadlines) if (!nextDue.has(d.client_id)) nextDue.set(d.client_id, d.due_on);
  const flagged = checks.filter((x): x is { client: (typeof clients)[number]; year: number; check: RiskCheck } => Boolean(x.check && (x.check.counts.red || x.check.counts.amber)));
  const unread = checks.filter((x) => !x.check).length;
  flagged.sort((a, b) => {
    const byName = a.client.name.localeCompare(b.client.name);
    if (sort === "name") return byName;
    if (sort === "due") return (nextDue.get(a.client.id) ?? "9999").localeCompare(nextDue.get(b.client.id) ?? "9999") || byName;
    if (sort === "amber") return b.check.counts.amber - a.check.counts.amber || b.check.counts.red - a.check.counts.red || byName;
    return b.check.counts.red - a.check.counts.red || b.check.counts.amber - a.check.counts.amber || byName;
  });

  return (
    <div className="space-y-6">
      <Card title={`Audit deadlines (${deadlines.length})`} actions={<span className="text-caption-1-regular text-text-tertiary">Notices on open cases not yet answered</span>}>
        {deadlines.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No BIR audit notice is waiting for an answer.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-160 text-start text-body-regular">
              <thead>
                <tr className="border-b border-border-table text-caption-1-medium text-text-tertiary">
                  <th className="py-2 pe-4 text-start">Client</th>
                  <th className="py-2 pe-4 text-start">What is due</th>
                  <th className="py-2 pe-4 text-start">Received</th>
                  <th className="py-2 pe-4 text-start">Due</th>
                  <th className="py-2 text-start">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator-border">
                {deadlines.map((d) => (
                  <tr key={d.event_id}>
                    <td className="py-2 pe-4">
                      <Link href={`/app/clients/${d.client_id}/audit`} className="text-text-primary hover:underline">{d.client_name}</Link>
                      <span className="block text-caption-1-regular text-text-tertiary">{d.authority_kind}, TY {d.taxable_year}</span>
                    </td>
                    <td className="py-2 pe-4 text-text-primary">
                      {auditDeadlineLabel(d.kind, d.authority_kind)}
                      <span className="block text-caption-1-regular text-text-tertiary">{d.manual_due ? "Date from the notice" : "Computed from an approved rule"}</span>
                    </td>
                    <td className="py-2 pe-4 tabular-nums text-text-secondary">{d.received_on ? fmtDate(d.received_on) : "—"}</td>
                    <td className="py-2 pe-4 tabular-nums text-text-primary">{fmtDate(d.due_on)}</td>
                    <td className="py-2">
                      <Badge tone={d.due_on < today ? "blocked" : "waiting"}>{dueText(d.due_on, today)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Audit risk: red or amber (${flagged.length})`} actions={<span className="text-caption-1-regular text-text-tertiary">Each client&apos;s last complete taxable year</span>}>
        <nav aria-label="Sort" className="mb-4 flex flex-wrap gap-2 text-body-regular">
          {(Object.keys(SORTS) as Sort[]).map((s) => (
            <Link
              key={s}
              href={s === "risk" ? "/app/audit" : `/app/audit?sort=${s}`}
              aria-current={s === sort ? "page" : undefined}
              className={cx(
                "rounded-full border px-3 py-1 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
                s === sort ? "border-accent-600 bg-accent-50 text-text-primary" : "border-border-button-default text-text-secondary hover:border-border-button-hover",
              )}
            >
              {SORTS[s]}
            </Link>
          ))}
        </nav>
        {flagged.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No client shows red or amber for its last complete taxable year.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-separator-border">
            {flagged.map(({ client, year, check }) => (
              <li key={client.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/app/clients/${client.id}/brief?year=${year}#audit-readiness`} className="text-body-medium text-text-primary hover:underline">{client.name}</Link>
                  <span className="text-caption-1-regular text-text-tertiary tabular-nums">{client.code} · {taxableYear(year, client.fiscal_year_end_month ?? 12).label}</span>
                  {check.counts.red > 0 && <Badge tone="blocked">{check.counts.red} red</Badge>}
                  {check.counts.amber > 0 && <Badge tone="waiting">{check.counts.amber} amber</Badge>}
                  {nextDue.has(client.id) && <Badge tone="progress">Audit notice due {fmtDate(nextDue.get(client.id)!)}</Badge>}
                </div>
                <ul className="flex flex-wrap gap-2">
                  {check.rows.filter((r) => r.status === "red" || r.status === "amber").map((r) => (
                    <li key={r.key} className="flex items-center gap-1.5 text-caption-1-regular text-text-secondary">
                      <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                      {r.label}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        {unread > 0 && <p className="mt-4 text-caption-1-regular text-text-tertiary">{unread} client{unread === 1 ? "" : "s"} could not be checked.</p>}
        <p className="mt-4 text-caption-1-regular text-text-secondary">A risk signal, never a target: never change the client&apos;s figures to avoid one. Ask for the reason and the support, and record the explanation in the Client Brief.</p>
      </Card>
    </div>
  );
}
