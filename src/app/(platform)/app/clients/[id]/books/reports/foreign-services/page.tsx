import Link from "next/link";
import { Suspense } from "react";
import { Notice, Skeleton } from "@/components/ui";
import { booksHref } from "@/lib/books/ui";
import { showDate } from "@/lib/filings/labels";
import { listForeignServices, type ForeignServiceItem } from "@/lib/foreign-services/list";
import { VAT_BY_LABEL } from "@/lib/foreign-services/pesos";
import { formatAmount, formatPeso, sum } from "@/lib/returns/money";
import { BooksFrame } from "../../books-frame";
import { BooksList, type ListRow } from "../../books-list";
import { booksContext } from "../../books-context";

export default function ForeignServicesPage(props: PageProps<"/app/clients/[id]/books/reports/foreign-services">) {
  return (
    <div data-wide>
      <Suspense fallback={<Skeleton rows={10} />}>
        <ForeignServices params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

/**
 * Foreign digital services of the taxable year to the Books month (docs/FOREIGN-SERVICES.md):
 * each invoice with its currency, rate, pesos and VAT, and the 1600-VT it goes on. An entry
 * is made on the invoice's own page in the Inbox, however the invoice came in.
 */
async function ForeignServices({ params, searchParams }: Pick<PageProps<"/app/clients/[id]/books/reports/foreign-services">, "params" | "searchParams">) {
  const c = await booksContext(params, searchParams);
  const { from, to } = c.range;
  const { items, toEnter, returns } = await listForeignServices(c.supabase, c.id, from, to);
  const withheld = items.filter((i) => i.vatBy === "client" && i.vat > 0);
  const months = [...new Set(withheld.map((i) => i.paidOn!.slice(0, 7)))].sort();
  const open = months.filter((m) => returns.get(m)?.status !== "filed");

  return (
    <BooksFrame range={c.range} supabase={c.supabase} clientId={c.id} clientName={c.client.name} booksStart={c.books.booksStart} month={c.month} active="reports" sub="/foreign-services">
      {open.length > 0 && (
        <Notice tone="waiting">
          Check if the 1600-VT was filed for {open.map((m, n) => {
            const r = returns.get(m);
            const label = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
            return <span key={m}>{n > 0 && ", "}{r ? <Link href={`/app/filings/${r.id}`} className="underline">{label} (due {showDate(r.due)})</Link> : label}</span>;
          })}. The app does not assume it was.
        </Notice>
      )}
      {toEnter.length > 0 && (
        <Notice tone="waiting">
          {toEnter.length} invoice{toEnter.length === 1 ? "" : "s"} in the Inbox look{toEnter.length === 1 ? "s" : ""} foreign and {toEnter.length === 1 ? "has" : "have"} no peso amount yet: {toEnter.slice(0, 8).map((d, n) => (
            <span key={d.id}>{n > 0 && ", "}<Link href={`/app/documents/${d.id}`} className="underline">{d.name}</Link></span>
          ))}{toEnter.length > 8 ? " and more" : ""}.
        </Notice>
      )}
      <BooksList
        title={`Foreign digital services · ${c.range.label}`}
        newHref={`/app/clients/${c.id}#documents`}
        newLabel="Upload an invoice"
        minWidth="64rem"
        columns={[
          { label: "Date paid" }, { label: "Supplier" }, { label: "TIN" }, { label: "Amount paid", align: "end" }, { label: "Peso rate", align: "end" },
          { label: "Net of VAT (₱)", align: "end" }, { label: "VAT (₱)", align: "end" }, { label: "VAT by" }, { label: "1600-VT" }, { label: "Books" },
        ]}
        rows={items.map((i): ListRow => ({
          key: i.documentId,
          sourceHref: `/app/documents/${i.documentId}`,
          cells: [
            i.paidOn ? showDate(i.paidOn) : "Not entered",
            <span key="s">{i.supplier}{i.number ? <span className="text-text-tertiary"> {i.number}</span> : null}</span>,
            i.tin ?? "None",
            `${i.currency} ${formatAmount(i.foreign)}`,
            i.rate == null ? "" : i.rate.toFixed(4),
            i.base == null ? "" : formatAmount(i.base),
            i.base == null ? "" : formatAmount(i.vat),
            VAT_BY_LABEL[i.vatBy],
            returnCell(i, returns),
            i.posted ? "Posted" : "In the Inbox",
          ],
        }))}
        totals={items.length ? ["Total", null, null, null, null, formatAmount(sum(items.map((i) => i.base))), formatAmount(sum(items.map((i) => i.vat))), null, null, null] : null}
        empty={`No foreign digital service entered in ${c.range.label}. Open the invoice in the Inbox and choose “Billed in a foreign currency”, or upload it first.`}
        note={
          <>
            VAT withheld by the client: {formatPeso(sum(withheld.map((i) => i.vat)))}. It is in the Books as VAT Withheld Payable - Non-residents until the 1600-VT is paid. All of these go on the SLP with the other purchases; see the <Link href={booksHref(c.id, "summary", c.month)} className="underline">Books</Link>.
          </>
        }
      />
    </BooksFrame>
  );
}

function returnCell(i: ForeignServiceItem, returns: Map<string, { id: string; status: string; due: string }>) {
  if (i.vatBy !== "client" || !i.paidOn) return "Not needed";
  const r = returns.get(i.paidOn.slice(0, 7));
  if (!r) return "Not opened yet";
  return <Link href={`/app/filings/${r.id}`} className="text-button-ghost-foreground hover:underline">{r.status === "filed" ? "Filed" : `Due ${showDate(r.due)}`}</Link>;
}
