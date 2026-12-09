import { ClientAreaEntry } from "@/components/clients/client-area-entry";

/** Clients → Year-end: the last client's year-end, else the clients to pick from. */
export default function YearEndEntryPage(props: PageProps<"/app/year-end">) {
  return <ClientAreaEntry area="year-end" searchParams={props.searchParams} />;
}
