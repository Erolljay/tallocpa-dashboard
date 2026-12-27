import Link from "next/link";
import { Suspense } from "react";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { currentClientStatuses } from "@/lib/clients/labels";
import { monthChoices, nextCutoff } from "@/lib/documents/cutoff";
import { isForeignSupplier } from "@/lib/foreign-services/suppliers";
import { showDate } from "@/lib/filings/labels";
import { manilaToday } from "@/lib/filings/run";
import type { OcrFields } from "@/lib/ocr/fields";
import type { Receipt } from "@/lib/receipts/match";
import { toCentavos } from "@/lib/returns/money";
import { supabaseServer } from "@/lib/supabase/server";
import { ClientSelect } from "../filters";
import { MissingReceipts } from "./missing-receipts";

/**
 * Missing receipts (docs/EXPENSE-FINDER.md): a client's bank or card statement against its
 * purchase receipts, so staff see only the payments with none, and the email that asks for
 * them. The statement is read in the browser: this page never receives it.
 */
export default function MissingReceiptsPage(props: PageProps<"/app/documents/missing">) {
  return (
    <Suspense fallback={<><PageHeader title="Missing receipts" /><Skeleton rows={6} /></>}>
      <Missing searchParams={props.searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const LIMIT = 1000;

async function Missing({ searchParams }: Pick<PageProps<"/app/documents/missing">, "searchParams">) {
  const me = await requireStaff();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: list } = await supabase.from("clients").select("id, name, submission_cutoff_day").in("status", currentClientStatuses).order("name");
  const clients = (list ?? []) as { id: string; name: string; submission_cutoff_day: number }[];
  const client = clients.find((c) => c.id === one(sp.client));
  const header = (
    <PageHeader
      title="Missing receipts"
      description="Match a bank or card statement to the receipts on file, and see only the payments with no receipt."
      actions={<ClientSelect form="missing-client" value={client?.id ?? ""} clients={clients} />}
    />
  );
  if (!client) return <>{header}<Card><p className="text-body-regular text-text-secondary">Choose the client first.</p></Card></>;

  const today = manilaToday();
  // Receipts of the last seven months: a statement is for a recent month, and an invoice can be paid 60 days later.
  const months = monthChoices(today, 7);
  const { data } = await supabase
    .from("documents")
    .select("id, file_name, extractions(fields, approved_fields)")
    .eq("client_id", client.id)
    .eq("doc_type", "purchase_receipt")
    .not("status", "in", "(uploading,split,withdrawn,returned)")
    .gte("document_month", months[months.length - 1])
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  const docs = (data ?? []) as unknown as { id: string; file_name: string; extractions: { fields: OcrFields | null; approved_fields: OcrFields | null } | null }[];
  // The pesos of an invoice in dollars, once foreign digital services are in the Books (docs/FOREIGN-SERVICES.md); none before that.
  const { data: foreign } = await supabase.from("foreign_services").select("document_id, peso_paid").eq("client_id", client.id).not("peso_paid", "is", null);
  const pesos = new Map(((foreign ?? []) as { document_id: string; peso_paid: string | number }[]).map((f) => [f.document_id, toCentavos(f.peso_paid)]));
  const receipts: Receipt[] = docs.map((d) => {
    const f = (d.extractions?.approved_fields ?? d.extractions?.fields ?? {}) as OcrFields;
    const paid = pesos.get(d.id);
    return {
      id: d.id,
      supplier: f.party_name || d.file_name,
      number: f.number ?? null,
      date: f.date ?? null,
      total: paid ?? toCentavos(f.total),
      withheld: paid ? 0 : (toCentavos(f.withholding) ?? 0),
      foreign: !paid && !d.extractions?.approved_fields && isForeignSupplier(f.party_name),
    };
  });
  const { cutoff } = nextCutoff(today, client.submission_cutoff_day);
  return (
    <>
      {header}
      <p className="mb-4 text-body-regular text-text-secondary"><Link href={`/app/documents?client=${client.id}&tab=purchases`} className="text-button-ghost-foreground hover:underline">Back to the Inbox</Link></p>
      <MissingReceipts
        key={client.id}
        client={client.name}
        from={me.staff.fullName}
        due={showDate(cutoff)}
        months={months}
        receipts={receipts}
        cut={docs.length === LIMIT}
      />
    </>
  );
}
