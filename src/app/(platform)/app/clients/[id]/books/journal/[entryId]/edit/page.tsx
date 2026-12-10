import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import { loadCorrection } from "@/lib/books/corrections";
import { loadEntryLines } from "@/lib/books/data";
import { booksAccess, loadAccounts } from "@/lib/ledger/data";
import { toDecimalString } from "@/lib/returns/money";
import { EntryForm } from "../../../forms";

export default function EditEntryPage(props: PageProps<"/app/clients/[id]/books/journal/[entryId]/edit">) {
  return (
    <div data-wide>
      <Suspense fallback={<Skeleton rows={8} />}>
        <EditEntry params={props.params} />
      </Suspense>
    </div>
  );
}

/** Edit a manual journal entry while its month is open; a closed month's entry goes back to its page (Request reversal). */
async function EditEntry({ params }: Pick<PageProps<"/app/clients/[id]/books/journal/[entryId]/edit">, "params">) {
  const { id, entryId } = await params;
  const { supabase, client, books } = await booksAccess(id);
  if (!books) notFound();
  const { data: e } = await supabase.from("journal_entries").select("id, entry_date, source, status, reference, memo").eq("client_id", id).eq("id", entryId).maybeSingle();
  if (!e) notFound();
  const back = `/app/clients/${id}/books/journal/${e.id}`;
  const correction = await loadCorrection(supabase, e.id);
  if (e.status !== "posted" || e.source !== "manual" || correction.closed || correction.request) redirect(back);
  const [accounts, lines] = await Promise.all([loadAccounts(supabase, id), loadEntryLines(supabase, e.id)]);
  return (
    <>
      <PageHeader
        title="Edit journal entry"
        description={<>{client.name}: the corrected entry replaces this one, which leaves the books and stays in the entry&apos;s history with your reason.</>}
        actions={<LinkButton href={back} variant="ghost">Back to the entry</LinkButton>}
      />
      <Card>
        <EntryForm
          clientId={id}
          accounts={accounts}
          minDate={books.booksStart}
          editing={{
            id: e.id,
            date: e.entry_date,
            memo: e.memo,
            reference: e.reference,
            lines: lines.map((l) => ({ account_id: l.accountId, description: l.description, debit: toDecimalString(l.debit), credit: toDecimalString(l.credit) })),
          }}
        />
      </Card>
    </>
  );
}
