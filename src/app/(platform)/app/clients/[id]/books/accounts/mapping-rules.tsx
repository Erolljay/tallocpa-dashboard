import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { accountText, COA_RULE_SOURCES, matchText, type CoaMatchKind, type CoaRuleSource, type CoaRuleStatus } from "@/lib/ledger/coa-rules";
import type { supabaseServer } from "@/lib/supabase/server";
import { AddRuleForm, RuleDecision } from "./rule-forms";

type Supabase = Awaited<ReturnType<typeof supabaseServer>>;

export interface MappingRuleRow {
  id: string;
  match_kind: CoaMatchKind;
  match_value: string;
  account: { id: string; code: string; name: string } | null;
  note: string;
  priority: number;
  status: CoaRuleStatus;
  source: CoaRuleSource;
  proposedBy: string;
  proposedAt: string;
  acceptedAt: string | null;
  retiredReason: string | null;
}

const fmtDate = (t: string) => new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(t));

/** The client's mapping rules with their accounts and who proposed them (staff, by RLS). */
export async function loadMappingRules(supabase: Supabase, clientId: string, activeOnly = false): Promise<MappingRuleRow[]> {
  let q = supabase
    .from("coa_mapping_rules")
    .select("id, match_kind, match_value, account_id, note, priority, status, source, proposed_by_user, proposed_by_ai, proposed_at, accepted_at, retired_reason")
    .eq("client_id", clientId)
    .order("priority")
    .order("proposed_at");
  if (activeOnly) q = q.eq("status", "active");
  const { data } = await q;
  const rows = (data ?? []) as {
    id: string; match_kind: CoaMatchKind; match_value: string; account_id: string; note: string; priority: number; status: CoaRuleStatus; source: CoaRuleSource;
    proposed_by_user: string | null; proposed_by_ai: string | null; proposed_at: string; accepted_at: string | null; retired_reason: string | null;
  }[];
  const accountIds = [...new Set(rows.map((r) => r.account_id))];
  const people = [...new Set(rows.map((r) => r.proposed_by_user).filter((v): v is string => Boolean(v)))];
  const ais = [...new Set(rows.map((r) => r.proposed_by_ai).filter((v): v is string => Boolean(v)))];
  const [{ data: accounts }, { data: staff }, { data: aiRows }] = await Promise.all([
    accountIds.length ? supabase.from("ledger_accounts").select("id, code, name").in("id", accountIds) : Promise.resolve({ data: [] }),
    people.length ? supabase.from("staff_profiles").select("user_id, full_name").in("user_id", people) : Promise.resolve({ data: [] }),
    ais.length ? supabase.from("ai_employees").select("user_id, name").in("user_id", ais) : Promise.resolve({ data: [] }),
  ]);
  const accountOf = new Map(((accounts ?? []) as { id: string; code: string; name: string }[]).map((a) => [a.id, a]));
  const nameOf = new Map([
    ...((staff ?? []) as { user_id: string; full_name: string }[]).map((s) => [s.user_id, s.full_name] as const),
    ...((aiRows ?? []) as { user_id: string; name: string }[]).map((a) => [a.user_id, a.name] as const),
  ]);
  return rows.map((r) => ({
    id: r.id,
    match_kind: r.match_kind,
    match_value: r.match_value,
    account: accountOf.get(r.account_id) ?? null,
    note: r.note,
    priority: r.priority,
    status: r.status,
    source: r.source,
    proposedBy: nameOf.get((r.proposed_by_user ?? r.proposed_by_ai)!) ?? (r.proposed_by_ai ? "An AI employee" : "Someone"),
    proposedAt: r.proposed_at,
    acceptedAt: r.accepted_at,
    retiredReason: r.retired_reason,
  }));
}

const STATUS: Record<"proposed" | "active" | "retired" | "rejected", { label: string; tone: "waiting" | "done" | "neutral" | "blocked" }> = {
  proposed: { label: "Proposed", tone: "waiting" },
  active: { label: "Active", tone: "done" },
  retired: { label: "Retired", tone: "neutral" },
  rejected: { label: "Rejected", tone: "neutral" },
};
const shownStatus = (r: Pick<MappingRuleRow, "status" | "acceptedAt">) => (r.status === "retired" && !r.acceptedAt ? "rejected" : r.status);

/** One rule: "When … → account", its reason, and where it came from. */
export function RuleSummary({ rule, compact = false }: { rule: MappingRuleRow; compact?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={compact ? "text-body-regular text-text-primary" : "text-body-medium text-text-primary"}>
        {matchText(rule)} → <span className="tabular-nums">{accountText(rule.account)}</span>
      </p>
      {rule.note && <p className="mt-0.5 whitespace-pre-wrap break-words text-body-regular text-text-secondary">{rule.note}</p>}
      {!compact && (
        <p className="mt-1 text-caption-1-regular text-text-tertiary">
          Priority {rule.priority} · {COA_RULE_SOURCES[rule.source]} · {rule.proposedBy}, {fmtDate(rule.proposedAt)}
          {rule.retiredReason ? ` · ${rule.retiredReason}` : ""}
        </p>
      )}
    </div>
  );
}

/**
 * The "Mapping rules" section of the client's chart of accounts (docs/SECOND-MEMORY.md
 * §9): the reasons behind the account titles. Active rules are tried first when the app
 * suggests an account for a document or a batch row; staff still choose and post.
 */
export function MappingRules({ clientId, rules, accounts, canDecide }: { clientId: string; rules: MappingRuleRow[]; accounts: { id: string; code: string; name: string }[]; canDecide: boolean }) {
  const proposed = rules.filter((r) => r.status === "proposed");
  const active = rules.filter((r) => r.status === "active");
  const retired = rules.filter((r) => r.status === "retired");
  const list = (rows: MappingRuleRow[], empty: string) =>
    rows.length === 0 ? (
      <p className="text-body-regular text-text-secondary">{empty}</p>
    ) : (
      <ul className="flex flex-col divide-y divide-separator-border">
        {rows.map((r) => {
          const s = STATUS[shownStatus(r)];
          return (
            <li key={r.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 md:flex-row md:items-start md:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <Badge tone={s.tone}>{s.label}</Badge>
                <RuleSummary rule={r} />
              </div>
              {canDecide && (r.status === "proposed" || r.status === "active") && (
                <div className="shrink-0 md:max-w-72">
                  <RuleDecision clientId={clientId} id={r.id} status={r.status} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );

  return (
    <div id="mapping-rules" className="flex scroll-mt-24 flex-col gap-6">
      <Card title="Mapping rules">
        <p className="mb-4 text-body-regular text-text-secondary">
          The reasons behind this client&apos;s account titles. When the app suggests an account for a document or a batch row, active rules are tried first (priority 1 first), then the client&apos;s history. A rule only suggests: staff still choose the account and post. <Link href={`/app/clients/${clientId}/brief`} className="underline">Client Brief</Link> lists the active rules.
        </p>
        {proposed.length > 0 && (
          <section className="mb-6">
            <h3 className="mb-2 text-headline-medium text-text-primary">Waiting for acceptance</h3>
            {list(proposed, "")}
          </section>
        )}
        <section>
          <h3 className="mb-2 text-headline-medium text-text-primary">Active</h3>
          {list(active, "No rules yet.")}
        </section>
        {retired.length > 0 && (
          <details className="mt-6">
            <summary className="cursor-pointer rounded-md text-body-medium text-text-secondary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">Retired and rejected ({retired.length})</summary>
            <div className="mt-3">{list(retired, "")}</div>
          </details>
        )}
      </Card>
      {canDecide && (
        <Card title="Add a mapping rule">
          <AddRuleForm clientId={clientId} accounts={accounts} />
        </Card>
      )}
    </div>
  );
}
