import type { ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RiCheckboxCircleLine, RiCircleLine, RiTimeLine } from "@remixicon/react";
import { Badge, Card, LinkButton } from "@/components/ui";
import { showMonth } from "@/lib/documents/labels";
import { showDate } from "@/lib/filings/labels";
import { missingRanges, type MissingNumber } from "@/lib/cycle/month";
import { addMonths, quarterName } from "@/lib/periods/quarter";
import { loadOpenQuarter } from "@/lib/portal/quarter";
import { quarterMonths, type MonthLine, type StreamConfirmation } from "@/lib/portal/quarter-progress";
import { cx } from "@/utils/cx";
import { StreamConfirm } from "./stream-confirm";

/**
 * The quarter the client works in (quarterly close, step 3): its three months as a
 * checklist of what was sent, what is still missing and what was filed, with the
 * quarter's cutoff. Nothing before the quarterly close applies to the client.
 */
export async function QuarterCard({ supabase, client, several, today, canUpload }: {
  supabase: SupabaseClient;
  client: { id: string; name: string; submission_cutoff_day: number };
  several: boolean;
  today: string;
  canUpload: boolean;
}) {
  const quarter = await loadOpenQuarter(supabase, client.id);
  if (!quarter) return null;
  const [{ data: docs }, { data: payroll }, { data: filings }, { data: streams }, { data: cycles }] = await Promise.all([
    supabase.from("documents").select("document_month, doc_type, status").eq("client_id", client.id).gte("document_month", quarter.start).lte("document_month", quarter.end)
      .not("status", "in", "(uploading,split,withdrawn)").not("doc_type", "in", "(filed_return,payment_proof,cor)").limit(5000),
    supabase.from("payroll_submissions").select("pay_month, status").eq("client_id", client.id).gte("pay_month", quarter.start).lte("pay_month", quarter.end),
    supabase.from("filing_instances").select("form, period_end, status").eq("client_id", client.id).in("form", ["0619-E", "1601-C"]).gte("period_end", quarter.start).lte("period_end", quarter.end),
    // What the client confirmed, kind by kind; a month confirmed whole counts for every kind sent.
    supabase.from("document_cycle_streams").select("period, stream, no_documents").eq("client_id", client.id).gte("period", quarter.start).lte("period", quarter.end),
    supabase.from("document_cycles").select("period").eq("client_id", client.id).gte("period", quarter.start).lte("period", quarter.end).not("client_confirmed_at", "is", null),
  ]);
  // For the confirm steps: each started month's kinds (needed, sent, until when) and its missing sales invoice numbers.
  const started = [0, 1, 2].map((i) => addMonths(quarter.start, i)).filter((m) => m <= today);
  const [statuses, checks] = canUpload
    ? await Promise.all([
        Promise.all(started.map((m) => supabase.rpc("month_stream_status", { p_client: client.id, p_period: m }))),
        Promise.all(started.map((m) => supabase.rpc("month_check", { p_client: client.id, p_period: m }))),
      ])
    : [[], []];
  const statusOf = (month: string, stream: string) => {
    const i = started.indexOf(month);
    return i < 0 ? undefined : ((statuses[i]?.data ?? []) as StreamStatus[]).find((r) => r.stream === stream);
  };
  const rangesOf = (month: string) => {
    const i = started.indexOf(month);
    return i < 0 ? [] : missingRanges(((checks[i]?.data ?? null) as { missing?: MissingNumber[] } | null)?.missing ?? []);
  };
  const confirmations: StreamConfirmation[] = ((streams ?? []) as { period: string; stream: StreamConfirmation["stream"]; no_documents: boolean }[])
    .map((r) => ({ period: r.period, stream: r.stream, none: r.no_documents }));
  for (const y of (cycles ?? []) as { period: string }[]) {
    for (const stream of ["sales", "purchases", "payroll"] as const) {
      if (!confirmations.some((c) => c.period === y.period && c.stream === stream)) confirmations.push({ period: y.period, stream, none: false });
    }
  }
  const months = quarterMonths({
    quarter, today, cutoffDay: client.submission_cutoff_day,
    documents: (docs ?? []) as { document_month: string; doc_type: string; status: string }[],
    payroll: (payroll ?? []) as { pay_month: string; status: string }[],
    filings: (filings ?? []) as { form: string; period_end: string; status: string }[],
    confirmations,
  });
  const daysLeft = Math.round((Date.parse(`${quarter.cutoff}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const ended = quarter.end < today;

  return (
    <Card
      title={`${several ? `${client.name}: ` : ""}${quarterName(quarter.start, quarter.end)}`}
      actions={<Badge tone={ended && daysLeft < 0 ? "waiting" : "neutral"}>{ended && daysLeft < 0 ? "Being closed" : "Books open"}</Badge>}
    >
      <p className="mb-4 text-body-regular text-text-secondary">
        This is the quarter you are working on. Its documents are due by <span className="text-body-medium text-text-primary">{showDate(quarter.cutoff)}</span>
        {daysLeft > 0 ? ` — ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.` : daysLeft === 0 ? " — today is the last day." : "."}{" "}
        Payroll and purchases with withholding tax are needed every month, by the {ordinal(client.submission_cutoff_day)} of the next month.
        {canUpload ? " For each month, tell us when you've sent all of a kind, or that there was none. Sales and purchases can wait until the quarter's date." : ""}
      </p>
      <ol className="divide-y divide-separator-border border-t border-separator-border">
        {months.map((m) => (
          <li key={m.month} className="grid gap-2 py-3 last:pb-0 sm:grid-cols-[9rem_1fr]">
            <div>
              <p className={cx("text-body-medium", m.started ? "text-text-primary" : "text-text-tertiary")}>{showMonth(m.month)}</p>
              {m.started && <p className="text-caption-1-regular text-text-tertiary">Monthly date: {showDate(m.monthlyCutoff)}</p>}
            </div>
            {m.started ? (
              <ul className="space-y-1.5">
                {m.lines.map((l) => {
                  const st = l.key === "sales" || l.key === "purchases" || l.key === "payroll" ? statusOf(m.month, l.key) : undefined;
                  const confirmedHere = !!st?.confirmed_at || confirmations.some((c) => c.period.slice(0, 7) === m.month.slice(0, 7) && c.stream === l.key);
                  const action = st && (st.needed || st.sent > 0 || confirmedHere) ? (
                    <StreamConfirm
                      clientId={client.id}
                      period={m.month}
                      month={showMonth(m.month)}
                      stream={st.stream}
                      count={st.sent}
                      confirmed={confirmedHere}
                      until={st.until && st.until >= today ? showDate(st.until) : null}
                      ranges={st.stream === "sales" ? rangesOf(m.month) : []}
                    />
                  ) : null;
                  return <Line key={l.key} line={l} action={action} />;
                })}
              </ul>
            ) : (
              <p className="text-body-regular text-text-tertiary">Not started yet</p>
            )}
          </li>
        ))}
      </ol>
      {canUpload && <LinkButton href="/portal/upload" className="mt-4 w-full justify-center">Upload documents</LinkButton>}
    </Card>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

const ICON = { done: RiCheckboxCircleLine, waiting: RiTimeLine, missing: RiCircleLine } as const;
const ICON_TONE = { done: "text-status-lime-text", waiting: "text-status-yellow-text", missing: "text-foreground-icon-tertiary" } as const;

interface StreamStatus {
  stream: "sales" | "purchases" | "payroll";
  needed: boolean;
  sent: number;
  confirmed_at: string | null;
  until: string | null;
}

function Line({ line, action }: { line: MonthLine; action?: ReactNode }) {
  const Icon = ICON[line.state];
  return (
    <li className="flex items-start gap-2 text-body-regular">
      <Icon aria-hidden className={cx("mt-0.5 size-4 shrink-0", ICON_TONE[line.state])} />
      <div className="min-w-0 flex-1">
        <span className="text-text-primary">{line.label}</span>
        {line.required && line.state === "missing" && <span className="ms-1.5 text-caption-1-semibold text-status-yellow-text">needed monthly</span>}
        {line.detail && <span className="block text-caption-1-regular text-text-secondary">{line.detail}</span>}
        {action}
      </div>
    </li>
  );
}
