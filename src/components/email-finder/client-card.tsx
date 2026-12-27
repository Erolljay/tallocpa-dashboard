import type { SupabaseClient } from "@supabase/supabase-js";
import { Badge, Card } from "@/components/ui";
import { emailFinderEnv } from "@/lib/env";
import { EmailFinderSwitch } from "./switch";

/** The client's page: whether its contacts can find invoices in their own email (docs/EXPENSE-FINDER.md). */
export async function EmailFinderCard({ db, clientId, canWork }: { db: SupabaseClient; clientId: string; canWork: boolean }) {
  const { data } = await db.from("clients").select("email_finder_enabled").eq("id", clientId).maybeSingle();
  if (!data) return null;
  const on = Boolean(data.email_finder_enabled);
  return (
    <Card title="Invoices from email" actions={<Badge tone={on ? "done" : "neutral"}>{on ? "On" : "Off"}</Badge>}>
      <p className="mb-4 text-body-regular text-text-secondary">
        {on
          ? "Portal contacts can connect their own email on their Upload page, and send the invoices they choose. The files arrive in the Inbox marked Email."
          : "Off: the client does not see it. When on, portal contacts can connect their own email on their Upload page and send the invoices they choose. We never get access to their mailbox."}
      </p>
      {on && !emailFinderEnv() && <p className="mb-4 text-caption-1-regular text-text-tertiary">Not set up yet (docs/EXPENSE-FINDER.md), so the client does not see it.</p>}
      {canWork ? <EmailFinderSwitch clientId={clientId} on={on} /> : <p className="text-body-regular text-text-tertiary">The Owner or staff assigned to this client change it.</p>}
    </Card>
  );
}
