import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge, Card, Notice, PageHeader, Skeleton } from "@/components/ui";
import { BATCH_KINDS, type BatchKind } from "@/lib/batch/register";
import { reviewBatch, type ReviewData } from "@/lib/batch/review";
import { COA_RULE_COLUMNS, ruleFromRow } from "@/lib/ledger/coa-rules";
import { payrollAccess } from "@/lib/payroll/data";
import { formatAmount } from "@/lib/returns/money";
import { BatchReviewForm, DiscardBatch, type ReviewRow } from "./review-form";

export default function BatchReviewPage(props: PageProps<"/app/clients/[id]/batch/[batchId]">) {
  return (
    <Suspense fallback={<Skeleton rows={10} />}>
      <Review params={props.params} />
    </Suspense>
  );
}

const monthLabel = (m: string) => new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m.slice(0, 7)}-01T00:00:00Z`));

/**
 * A staged batch file (migration 20270113000005): the app's findings, the Batch
 * Reviewer's memo and suggestions, and a choice of account title (and the directory's
 * name) per row. Staff who keep the books post it; nothing posts before the AI review
 * except by the Owner with a reason.
 */
async function Review({ params }: Pick<PageProps<"/app/clients/[id]/batch/[batchId]">, "params">) {
  const { id, batchId } = await params;
  const { supabase, client, me } = await payrollAccess(id);
  const { data, error } = await supabase.rpc("batch_review_data", { p_batch: batchId });
  if (error || !data) notFound();
  const d = data as ReviewData;
  if (d.batch.client_id !== id) notFound();
  // The client's active mapping rules come before its history (docs/SECOND-MEMORY.md §9).
  const { data: ruleRows } = d.books ? await supabase.from("coa_mapping_rules").select(COA_RULE_COLUMNS).eq("client_id", id).eq("status", "active") : { data: [] };
  const f = reviewBatch({ ...d, rules: (ruleRows ?? []).map((r) => ruleFromRow(r)) });

  const [{ data: drafts }, { data: people }] = await Promise.all([
    supabase
      .from("ai_drafts")
      .select("id, status, note, payload, created_at, decision_note, ai_employees(name)")
      .eq("subject_table", "batch_uploads")
      .eq("subject_id", batchId)
      .eq("kind", "batch_review")
      .in("status", ["open", "accepted"])
      .order("created_at", { ascending: false })
      .limit(1),
    supabase.from("batch_uploads").select("status, posted_at, override_reason, discard_reason, discarded_at, posted_by, discarded_by, uploaded_by").eq("id", batchId).maybeSingle(),
  ]);
  const draft = drafts?.[0] as { id: string; status: string; note: string; payload: { rows?: { row: number; account_id?: string; account_code?: string; account?: string; note?: string }[] }; created_at: string; decision_note: string | null; ai_employees: { name: string } | { name: string }[] | null } | undefined;
  const aiName = draft ? ((Array.isArray(draft.ai_employees) ? draft.ai_employees[0] : draft.ai_employees)?.name ?? "The Batch Reviewer") : null;
  const ai = new Map((draft?.payload.rows ?? []).map((r) => [r.row, r]));
  const status = d.batch.status;
  // A file part posted (status "posting") is finished from here too.
  const waiting = status === "waiting_review" || status === "posting";
  const alreadyPosted = status === "posting" ? ((await supabase.from("documents").select("id", { count: "exact", head: true }).eq("batch_id", batchId)).count ?? 0) : 0;
  const isOwner = me.staff.role === "owner";

  const chart = (d.chart ?? []).filter((a) => !a.control && (d.batch.kind === "sales" ? ["revenue", "other_income"].includes(a.type) : ["cost", "expense", "asset"].includes(a.type)));
  const rows: ReviewRow[] = f.rows.map((r) => {
    const s = ai.get(r.row);
    return {
      row: r.row,
      date: r.date,
      number: r.number,
      party: r.party,
      tin: r.tin,
      total: r.total,
      partyStatus: r.party_status,
      directoryName: r.directory_name,
      flags: r.flags,
      fileAccount: r.file_account,
      usualAccount: r.usual_account,
      rule: r.rule,
      aiAccountId: s?.account_id ?? null,
      aiNote: s?.note ?? null,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={d.batch.file_name}
        description={
          <>
            <Link href={`/app/documents?client=${id}&tab=${d.batch.kind}`} className="text-button-ghost-foreground hover:underline">{client.name}</Link> · {BATCH_KINDS[d.batch.kind as BatchKind]} · {d.batch.row_count} rows ·{" "}
            {d.batch.source === "portal" ? "uploaded by the client" : "uploaded by staff"} on {String(d.batch.created_at).slice(0, 10)}
          </>
        }
        actions={status === "posting" ? <Badge tone="waiting">Part posted</Badge> : waiting ? <Badge tone="waiting">Waiting for review</Badge> : status === "posted" ? <Badge tone="done">Posted</Badge> : <Badge tone="neutral">Set aside</Badge>}
      />
      {status === "posted" && people?.override_reason && <Notice tone="waiting">Posted by the Owner without the AI review: {people.override_reason}</Notice>}
      {status === "discarded" && <Notice tone="blocked">Set aside: {people?.discard_reason}</Notice>}

      <Card title="Totals">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-body-regular">
            <thead className="text-body-medium text-text-tertiary">
              <tr><th className="pb-2 text-start">Month</th><th className="pb-2 text-end">Rows</th><th className="pb-2 text-end">Total</th><th className="pb-2 text-end">Average month before</th><th className="pb-2 text-end">Against it</th></tr>
            </thead>
            <tbody>
              {f.months.map((m) => (
                <tr key={m.month} className="border-t border-separator-border">
                  <td className="py-2 pe-3">{monthLabel(m.month)}</td>
                  <td className="py-2 text-end tabular-nums">{m.count}</td>
                  <td className="py-2 text-end tabular-nums">{formatAmount(m.total)}</td>
                  <td className="py-2 text-end tabular-nums">{m.prior_average == null ? "—" : formatAmount(m.prior_average)}</td>
                  <td className="py-2 text-end tabular-nums">{m.ratio == null ? "—" : `${Math.round(m.ratio * 100)} %`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {f.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 ps-5 text-body-regular text-text-secondary">{f.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      </Card>

      <Card title="Parties and account titles">
        <dl className="grid grid-cols-2 gap-3 text-body-regular sm:grid-cols-4">
          {[
            ["Rows with a finding", f.counts.flagged],
            ["Name differs from the directory", f.counts.name_differs],
            ["New TINs", f.counts.new_parties],
            ["Same name, another TIN", f.counts.other_tins],
            ["TIN or name varies in the file", f.counts.varies_in_file],
            ["Spelled differently", f.counts.similar_names],
            ["Account differs from usual", f.counts.account_differs],
            ["No account title", f.counts.account_missing],
          ].map(([label, n]) => (
            <div key={label as string}>
              <dt className="text-caption-1-regular text-text-tertiary">{label}</dt>
              <dd className="text-title-3-semibold tabular-nums text-text-primary">{n}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title={draft ? `Review by ${aiName}` : "AI review"}>
        {draft ? (
          <div className="space-y-2">
            <p className="whitespace-pre-line text-body-regular text-text-primary">{draft.note}</p>
            <p className="text-caption-1-regular text-text-tertiary">
              Saved {String(draft.created_at).slice(0, 16).replace("T", " ")} · {ai.size} row{ai.size === 1 ? "" : "s"} with a suggestion or note{draft.decision_note ? ` · ${draft.decision_note}` : ""}
            </p>
          </div>
        ) : waiting ? (
          <Notice tone="waiting">The Batch Reviewer has not reviewed this file yet. It checks waiting files every hour on workdays. Only the Owner can post without its review, with a reason.</Notice>
        ) : (
          <p className="text-body-regular text-text-secondary">No AI review was saved for this file.</p>
        )}
      </Card>

      <BatchReviewForm clientId={id} batchId={batchId} rows={rows} chart={chart.map((a) => ({ id: a.id, code: a.code, name: a.name }))} editable={waiting && d.books} reviewed={Boolean(draft)} isOwner={isOwner} aiName={aiName} alreadyPosted={alreadyPosted} />
      {status === "waiting_review" && <DiscardBatch clientId={id} batchId={batchId} />}
    </div>
  );
}
