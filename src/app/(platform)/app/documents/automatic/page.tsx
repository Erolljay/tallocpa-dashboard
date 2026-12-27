import Link from "next/link";
import { Suspense } from "react";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { DIFFERENCE_LABELS, modeLine, recordLine, type AutoApprovalSummary } from "@/lib/documents/auto-approve";
import { supabaseServer } from "@/lib/supabase/server";

export default function AutomaticApprovalPage() {
  return (
    <>
      <p className="mb-3 text-body-regular">
        <Link href="/app/documents" className="text-button-ghost-foreground hover:underline">Inbox</Link>
      </p>
      <PageHeader title="Automatic approval" description="What the rule booked, or would have booked, and whether it was right." />
      <Suspense fallback={<Skeleton rows={8} />}>
        <Results />
      </Suspense>
    </>
  );
}

interface Row {
  id: string;
  client_id: string;
  document_id: string;
  created_at: string;
  booked_at: string | null;
  sampled: boolean;
  outcome: "right" | "wrong" | "waiting" | "dropped";
  differences: string[];
}

const when = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" });

function outcome(r: Row): { tone: "done" | "blocked" | "waiting" | "neutral"; label: string } {
  if (r.outcome === "right") return { tone: "done", label: "Right" };
  if (r.outcome === "wrong") return { tone: "blocked", label: r.differences.length ? `Staff changed: ${r.differences.map((d) => DIFFERENCE_LABELS[d] ?? d).join(", ")}` : "Taken back or returned" };
  if (r.outcome === "dropped") return { tone: "neutral", label: "Withdrawn" };
  return r.booked_at ? { tone: r.sampled ? "waiting" : "neutral", label: r.sampled ? "Check this one" : "Booked" } : { tone: "neutral", label: "Waiting for staff" };
}

async function Results() {
  await requireStaff();
  const supabase = await supabaseServer();
  const [{ data: summary, error }, { data: list }] = await Promise.all([supabase.rpc("auto_approval_summary"), supabase.rpc("auto_approval_list", { p_limit: 100 })]);
  if (error || !summary) return <Card><p className="text-body-regular text-text-secondary">Not available.</p></Card>;
  const s = summary as AutoApprovalSummary;
  const rows = (list ?? []) as Row[];
  const { data: docs } = rows.length
    ? await supabase.from("documents").select("id, file_name, clients(name)").in("id", rows.map((r) => r.document_id))
    : { data: [] };
  const names = new Map(((docs ?? []) as unknown as { id: string; file_name: string; clients: { name: string } | null }[]).map((d) => [d.id, d]));
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <p className="text-body-regular text-text-primary">{modeLine(s)}</p>
        <p className="mt-1 text-body-medium text-text-primary">{recordLine(s)}</p>
      </Card>
      <Card title={`Passed (${rows.length}${rows.length === 100 ? ", newest" : ""})`}>
        {rows.length === 0 ? (
          <p className="text-body-regular text-text-secondary">Nothing has passed the rule yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-separator-border">
            {rows.map((r) => {
              const o = outcome(r);
              const d = names.get(r.document_id);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <Link href={`/app/documents/${r.document_id}`} className="text-body-medium text-button-ghost-foreground hover:underline">{d?.file_name ?? "Document"}</Link>
                    <p className="text-caption-1-regular text-text-tertiary">
                      {d?.clients?.name ?? ""} · {r.booked_at ? `booked ${when.format(new Date(r.booked_at))}` : `watched ${when.format(new Date(r.created_at))}`}
                    </p>
                  </div>
                  <Badge tone={o.tone}>{o.label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
