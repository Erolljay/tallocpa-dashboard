import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { modeLine, recordLine, type AutoApprovalSummary } from "@/lib/documents/auto-approve";
import { supabaseServer } from "@/lib/supabase/server";
import { AutoApprovalSwitch } from "./forms";

/** Settings → AI employees → Document Clerk: the Owner's switch for automatic approval. */
export async function AutoApprovalCard() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("auto_approval_summary");
  if (error || !data) return null;
  const s = data as AutoApprovalSummary;
  return <AutoApprovalCardView summary={s} />;
}

export function AutoApprovalCardView({ summary: s }: { summary: AutoApprovalSummary }) {
  const live = s.mode === "live" && s.record.proven;
  return (
    <Card title="Automatic approval" actions={<Badge tone={live ? "done" : s.mode === "off" ? "neutral" : "waiting"}>{live ? "On" : s.mode === "off" ? "Off" : "Watching"}</Badge>}>
      <div className="flex flex-col gap-4">
        <p className="text-body-regular text-text-primary">{modeLine(s)}</p>
        <AutoApprovalSwitch mode={s.mode} />
        <ul className="list-disc space-y-1 ps-5 text-body-regular text-text-secondary">
          <li>A document passes only when it was read clearly, is not a duplicate, and staff booked at least 3 from the same supplier or customer the same way, for a usual amount.</li>
          <li>The rule approves and books it, account title included. The Document Clerk itself still only suggests.</li>
          <li>Returns, statements, payments and anything sent to a client stay with people.</li>
        </ul>
        <div className="flex flex-col gap-1">
          <p className="text-body-medium text-text-primary">{recordLine(s)}</p>
          <p className="text-caption-1-regular text-text-tertiary">
            {s.booked} booked automatically · {s.to_check} to check · {s.to_staff} left for staff ·{" "}
            <Link href="/app/documents/automatic" className="text-button-ghost-foreground hover:underline">See the list</Link>
          </p>
        </div>
      </div>
    </Card>
  );
}
