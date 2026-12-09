import Link from "next/link";
import { Suspense } from "react";
import { RiDownloadLine } from "@remixicon/react";
import { AnchorButton, Badge, Card, Skeleton } from "@/components/ui";
import { canAct, accessNote } from "@/lib/contacts/access";
import { BATCH_KINDS, type BatchKind } from "@/lib/batch/register";
import { MAX_ROWS } from "@/lib/batch/xlsx";
import { formatAmount } from "@/lib/returns/money";
import { cx } from "@/utils/cx";
import { portalContext } from "../../client-context";
import { PortalBatchUpload } from "./forms";

/**
 * A client's sales or purchases register in bulk (Owner, 29 November 2026): for
 * businesses with many transactions, the month's invoices as one Excel file in the
 * register template instead of a photo each. The file is checked here, then waits for
 * Tallo CPA: the Batch Reviewer (AI) checks totals, names and TINs and account titles,
 * and staff record it in the books.
 */
export default function PortalBatchPage(props: PageProps<"/portal/upload/batch">) {
  return (
    <Suspense fallback={<Skeleton rows={6} />}>
      <PortalBatch searchParams={props.searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const toCentavos = (v: unknown) => Math.round(Number(v ?? 0) * 100);

async function PortalBatch({ searchParams }: Pick<PageProps<"/portal/upload/batch">, "searchParams">) {
  const sp = await searchParams;
  const kind: BatchKind = one(sp.kind) === "purchases" ? "purchases" : "sales";
  const { supabase, clients: linked } = await portalContext();
  const clients = linked.filter((c) => canAct(c.access));
  const client = clients.find((c) => c.id === one(sp.client)) ?? clients[0];
  if (!client) {
    return (
      <div className="space-y-4">
        <h1 className="text-title-1-medium text-text-primary">Send a register</h1>
        <p className="rounded-3xl border border-border-button-default bg-background-primary-default p-6 text-body-regular text-text-secondary">{accessNote("viewer", "act")}</p>
      </div>
    );
  }
  const { data: files } = await supabase
    .from("batch_uploads")
    .select("id, kind, file_name, row_count, total, first_date, last_date, status, discard_reason, created_at")
    .eq("client_id", client.id)
    .order("created_at", { ascending: false })
    .limit(30);
  const href = (k: BatchKind, c = client.id) => `/portal/upload/batch?kind=${k}&client=${c}`;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-title-1-medium text-text-primary">Send a register</h1>
        <p className="text-body-regular text-text-secondary">
          Many sales or purchases in a month? Send them as one Excel file instead of a photo each. <Link href="/portal/upload" className="text-button-ghost-foreground hover:underline">Back to Upload</Link>
        </p>
      </div>
      {clients.length > 1 && (
        <nav className="flex flex-wrap gap-2" aria-label="Business">
          {clients.map((c) => (
            <Link key={c.id} href={href(kind, c.id)} aria-current={c.id === client.id ? "page" : undefined} className={cx("rounded-full px-3 py-1.5 text-body-medium outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring", c.id === client.id ? "bg-accent-50 text-text-primary" : "text-text-secondary hover:bg-background-secondary-hover")}>
              {c.name}
            </Link>
          ))}
        </nav>
      )}
      <nav className="flex flex-wrap gap-2" aria-label="Register">
        {(["sales", "purchases"] as const).map((k) => (
          <Link key={k} href={href(k)} aria-current={k === kind ? "page" : undefined} className={cx("rounded-full px-3 py-1.5 text-body-medium outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring", k === kind ? "bg-accent-50 text-text-primary" : "text-text-secondary hover:bg-background-secondary-hover")}>
            {BATCH_KINDS[k]}
          </Link>
        ))}
      </nav>

      <Card title={`${BATCH_KINDS[kind]} · ${client.name}`}>
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 ps-5 text-body-regular text-text-secondary">
            <li>Download the template and fill one row per {kind === "sales" ? "sales invoice" : "purchase invoice or official receipt"}. Pick your {kind === "sales" ? "customer" : "supplier"}&apos;s TIN and the name fills in. A new one: add it once on the Parties sheet (TIN, name and address), then pick it.</li>
            <li>The Check column on each row shows OK, or what to fix, before you upload.</li>
            <li>The account title is optional: leave it blank if you are not sure, and we will choose it.</li>
            <li>Check the file here. Fix any row it lists, then send it. At most {MAX_ROWS} rows a file: send a big month in several files.</li>
            <li>We check the totals, the names and TINs and the account titles, then record the file in your books.</li>
          </ol>
          <AnchorButton href={`/portal/upload/batch/template?client=${client.id}&kind=${kind}`} variant="secondary">
            <RiDownloadLine aria-hidden className="size-4" /> Download the template
          </AnchorButton>
          <PortalBatchUpload key={`${client.id}-${kind}`} clientId={client.id} kind={kind} />
        </div>
      </Card>

      <Card title="Files you sent">
        {(files ?? []).length === 0 ? (
          <p className="text-body-regular text-text-secondary">No files yet.</p>
        ) : (
          <ul className="divide-y divide-separator-border">
            {(files ?? []).map((f) => (
              <li key={f.id} className="flex flex-wrap items-start justify-between gap-3 py-2">
                <div>
                  <p className="text-body-medium text-text-primary">{f.file_name}</p>
                  <p className="text-caption-1-regular text-text-tertiary">
                    {BATCH_KINDS[f.kind as BatchKind]} · {f.row_count} rows · {formatAmount(toCentavos(f.total))}{f.first_date ? ` · ${f.first_date} to ${f.last_date}` : ""} · sent {String(f.created_at).slice(0, 10)}
                  </p>
                  {f.status === "discarded" && f.discard_reason && <p className="text-caption-1-regular text-text-error-primary">Not recorded: {f.discard_reason}</p>}
                </div>
                {f.status === "posted" ? <Badge tone="done">In your books</Badge> : f.status === "waiting_review" ? <Badge tone="waiting">Being checked</Badge> : f.status === "posting" ? <Badge tone="waiting">Being recorded</Badge> : <Badge tone="blocked">Not recorded</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
