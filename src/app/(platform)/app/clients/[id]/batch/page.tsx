import Link from "next/link";
import { Suspense } from "react";
import { RiDownloadLine } from "@remixicon/react";
import { AnchorButton, Badge, Card, LinkButton, Notice, PageHeader, Skeleton } from "@/components/ui";
import { BATCH_KINDS, type BatchKind } from "@/lib/batch/register";
import { MAX_ROWS } from "@/lib/batch/xlsx";
import { payrollAccess } from "@/lib/payroll/data";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";
import { BatchUpload } from "./forms";
import { PayrollRegisterTab } from "./payroll-tab";

export default function BatchPage(props: PageProps<"/app/clients/[id]/batch">) {
  return (
    <Suspense fallback={<Skeleton rows={8} />}>
      <Batch params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const toCentavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);

/**
 * B1: a client's sales or purchases in bulk, in the register layout, at onboarding.
 * Download the template (with the client's chart in the dropdowns), fill one row per
 * invoice, check the rows, and post the file whole. The rows become approved
 * documents marked "Batch · no image", in the register and, from the books start,
 * in the ledger.
 */
async function Batch({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/batch">, "params" | "searchParams">) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, client } = await payrollAccess(id);
  const tabKind = one(sp.kind);
  const payroll = tabKind === "payroll";
  const kind: BatchKind = tabKind === "purchases" ? "purchases" : "sales";
  const [{ data: books }, { data: batches }, { data: staff }] = await Promise.all([
    supabase.from("client_books").select("books_start").eq("client_id", id).maybeSingle(),
    supabase.from("batch_uploads").select("id, kind, file_name, row_count, booked_count, total, first_date, last_date, uploaded_by, created_at, status, source").eq("client_id", id).order("created_at", { ascending: false }).limit(50),
    supabase.from("staff_profiles").select("user_id, full_name"),
  ]);
  const nameOf = new Map((staff ?? []).map((s) => [s.user_id, s.full_name as string]));
  const waiting = (batches ?? []).filter((b) => b.status === "waiting_review" || b.status === "posting");
  const done = (batches ?? []).filter((b) => b.status !== "waiting_review" && b.status !== "posting");
  const current = payroll ? "payroll" : kind;
  const tab = (k: BatchKind | "payroll") => (
    <Link
      key={k}
      href={`/app/clients/${id}/batch?kind=${k}`}
      aria-current={k === current ? "page" : undefined}
      className={cx(
        "rounded-full px-3 py-1.5 text-body-medium outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
        k === current ? "bg-accent-50 text-text-primary" : "text-text-secondary hover:bg-background-secondary-hover",
      )}
    >
      {k === "payroll" ? "Payroll register" : BATCH_KINDS[k]}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Excel upload"
        description={<><Link href={`/app/documents?client=${id}&tab=${kind}`} className="text-button-ghost-foreground hover:underline">{client.name} · Inbox</Link> · sales or purchases as one Excel file (up to 500 rows), or a month&apos;s payroll register, for busy months and backlogs.</>}
      />
      {!books && !payroll && <Notice tone="blocked">Set up the client&apos;s chart of accounts first (Books page): every row needs an account title from it.</Notice>}
      <nav className="flex flex-wrap gap-2" aria-label="Register">{(["sales", "purchases", "payroll"] as const).map(tab)}</nav>

      {waiting.length > 0 && (
        <Card title={`Waiting for review (${waiting.length})`}>
          <ul className="divide-y divide-separator-border">
            {waiting.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div>
                  <Link href={`/app/clients/${id}/batch/${b.id}`} className="text-body-medium text-text-primary hover:underline">{b.file_name}</Link>
                  <p className="text-caption-1-regular text-text-tertiary">
                    {BATCH_KINDS[b.kind as BatchKind]} · {b.row_count} rows · {formatAmount(toCentavos(b.total))} · {b.source === "portal" ? "from the client" : `by ${nameOf.get(b.uploaded_by) ?? "staff"}`} · {String(b.created_at).slice(0, 10)}
                  </p>
                </div>
                <LinkButton href={`/app/clients/${id}/batch/${b.id}`} variant="secondary" size="sm">Review</LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {payroll ? (
        <PayrollRegisterTab supabase={supabase} clientId={id} month={one(sp.month)} />
      ) : (
      <Card title={BATCH_KINDS[kind]}>
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 ps-5 text-body-regular text-text-secondary">
            <li>Download the template. It lists this client&apos;s {kind === "sales" ? "customers" : "suppliers"} on a Parties sheet and its chart in the account dropdowns; a non-VAT client gets one Amount column instead of the VAT columns.</li>
            <li>Fill one row per invoice. Pick the TIN and the name fills in; a new {kind === "sales" ? "customer" : "supplier"} is added once on the Parties sheet. The account title is optional. The Check column shows OK or the row&apos;s first problem.</li>
            <li>Check the rows here. Every problem is listed by row; nothing goes for review until all rows are clean. At most {MAX_ROWS} rows a file: a larger register goes in several files.</li>
            <li>Send it for review. The Batch Reviewer checks the totals, each party&apos;s TIN and name against the directory, and suggests the account titles; a reviewer chooses any title left blank and posts it from its review page.</li>
          </ol>
          <AnchorButton href={`/app/clients/${id}/batch/template?kind=${kind}`} variant="secondary" download>
            <RiDownloadLine aria-hidden className="size-4" /> Download the {kind} template
          </AnchorButton>
          {books && <BatchUpload key={kind} clientId={id} kind={kind} />}
        </div>
      </Card>
      )}

      <Card title="Uploaded files">
        {done.length === 0 ? (
          <p className="text-body-regular text-text-secondary">No batch uploads yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-body-regular">
              <thead className="text-body-medium text-text-tertiary">
                <tr><th className="pb-2 text-start">Uploaded</th><th className="pb-2 text-start">File</th><th className="pb-2 text-start">Status</th><th className="pb-2 text-start">Dates</th><th className="pb-2 text-end">Rows</th><th className="pb-2 text-end">In the ledger</th><th className="pb-2 text-end">Total</th></tr>
              </thead>
              <tbody>
                {done.map((b) => (
                  <tr key={b.id} className="border-t border-separator-border">
                    <td className="py-2 pe-3">{String(b.created_at).slice(0, 10)} · {nameOf.get(b.uploaded_by) ?? "—"}</td>
                    <td className="py-2 pe-3"><Link href={`/app/clients/${id}/batch/${b.id}`} className="hover:underline">{BATCH_KINDS[b.kind as BatchKind]} · {b.file_name}</Link></td>
                    <td className="py-2 pe-3">{b.status === "posted" ? <Badge tone="done">Posted</Badge> : <Badge tone="neutral">Set aside</Badge>}</td>
                    <td className="py-2 pe-3 tabular-nums">{b.first_date ? `${b.first_date} to ${b.last_date}` : "—"}</td>
                    <td className="py-2 text-end tabular-nums">{b.row_count}</td>
                    <td className="py-2 text-end tabular-nums">{b.booked_count}</td>
                    <td className="py-2 text-end tabular-nums">{formatAmount(toCentavos(b.total))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
