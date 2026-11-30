import Link from "next/link";
import { Badge } from "@/components/ui";
import { lastCompleteYear } from "@/lib/audit/benchmark-check";
import { loadRiskCheck } from "@/lib/audit/risk-check";
import { manilaToday } from "@/lib/filings/run";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * The client Overview's small Audit Risk Check badge (docs/SECOND-MEMORY.md §12.2): the
 * last complete taxable year's reds and ambers, linking to Audit readiness on the Brief;
 * and open audit-case notices still to answer, linking to the Audit tab. Nothing when the
 * check cannot be read (a staff member who may not see the client's books totals).
 */
export async function AuditRiskBadge({ clientId, fiscalYearEndMonth }: { clientId: string; fiscalYearEndMonth: number }) {
  const supabase = await supabaseServer();
  const today = manilaToday();
  const year = lastCompleteYear(today, fiscalYearEndMonth);
  const [check, { count }] = await Promise.all([
    loadRiskCheck(supabase, clientId, year, today).catch(() => null),
    supabase.from("audit_deadlines").select("event_id", { count: "exact", head: true }).eq("client_id", clientId),
  ]);
  const open = count ?? 0;
  if (!check && !open) return null;
  const c = check?.counts;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {c && (
        <Link href={`/app/clients/${clientId}/brief?year=${year}#audit-readiness`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring" title={`Audit Risk Check, ${year}`}>
          <Badge tone={c.red ? "blocked" : c.amber ? "waiting" : c.no_data ? "neutral" : "done"}>
            {c.red || c.amber ? `Audit risk ${year}: ${[c.red ? `${c.red} red` : "", c.amber ? `${c.amber} amber` : ""].filter(Boolean).join(", ")}` : c.no_data ? `Audit risk ${year}: ${c.no_data} no data` : `Audit risk ${year}: green`}
          </Badge>
        </Link>
      )}
      {open > 0 && (
        <Link href={`/app/clients/${clientId}/audit`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          <Badge tone="blocked">{open} BIR audit notice{open === 1 ? "" : "s"} to answer</Badge>
        </Link>
      )}
    </span>
  );
}
