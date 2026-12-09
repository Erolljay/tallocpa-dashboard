import { workClients } from "@/lib/clients/work-clients";
import { ClientPickerField } from "./client-picker-field";

/**
 * The client picker for a client's Books, Returns and Year-end header: the clients the
 * person works on (loaded once per request), and the current one even if it is not
 * among them (the Owner's archived client). `alone`: what shows with a single client.
 */
export async function ClientPicker({ clientId, clientName, clientCode = "", alone = "none", className }: { clientId: string; clientName: string; clientCode?: string; alone?: "name" | "none"; className?: string }) {
  const list = (await workClients()).map(({ id, name, code }) => ({ id, name, code }));
  const clients = list.some((c) => c.id === clientId) ? list : [{ id: clientId, name: clientName, code: clientCode }, ...list];
  return <ClientPickerField clientId={clientId} clients={clients} alone={alone} className={className} />;
}
