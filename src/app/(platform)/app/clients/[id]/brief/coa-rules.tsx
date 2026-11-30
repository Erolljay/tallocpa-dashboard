import Link from "next/link";
import { RuleSummary, type MappingRuleRow } from "../books/accounts/mapping-rules";

/**
 * Under "Chart of accounts notes": the client's active mapping rules, read-only
 * (docs/SECOND-MEMORY.md §8, §9). They are managed in the client's chart of accounts.
 */
export function BriefCoaRules({ clientId, rules }: { clientId: string; rules: MappingRuleRow[] }) {
  return (
    <div className="rounded-xl border border-separator-border bg-background-secondary-default px-4 py-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-caption-1-semibold text-text-secondary">Mapping rules in use</h4>
        <Link href={`/app/clients/${clientId}/books/accounts#mapping-rules`} className="rounded-md text-caption-1-regular text-text-secondary underline outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">
          Manage rules
        </Link>
      </div>
      {rules.length === 0 ? (
        <p className="text-body-regular text-text-tertiary">No active rules yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rules.map((r) => (
            <li key={r.id}>
              <RuleSummary rule={r} compact />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
