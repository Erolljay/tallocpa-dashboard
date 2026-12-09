import { ClientAreaEntry } from "@/components/clients/client-area-entry";

/** Clients → Returns: the last client's returns, else the clients to pick from. */
export default function ReturnsEntryPage(props: PageProps<"/app/returns">) {
  return <ClientAreaEntry area="returns" searchParams={props.searchParams} />;
}
