import { ClientAreaEntry } from "@/components/clients/client-area-entry";

/** Clients → Books: the last client's Books, else the clients to pick from. */
export default function BooksEntryPage(props: PageProps<"/app/books">) {
  return <ClientAreaEntry area="books" searchParams={props.searchParams} />;
}
