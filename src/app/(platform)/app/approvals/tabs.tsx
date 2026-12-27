import Link from "next/link";
import { cx } from "@/utils/cx";

/** Returns and bills waiting for the Owner, as links so each keeps its URL (as the section tabs). */
export function ApprovalTabs({ active, returns, bills }: { active: "returns" | "bills"; returns: number; bills: number }) {
  const tabs = [
    { key: "returns", label: "Returns", href: "/app/approvals", count: returns },
    { key: "bills", label: "Bills", href: "/app/approvals/bills", count: bills },
  ] as const;
  return (
    <nav aria-label="Approvals" className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-separator-border">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex items-center gap-1.5 border-b-2 px-2.5 py-2 whitespace-nowrap transition-colors duration-150 pointer-coarse:min-h-11",
            "outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring",
            t.key === active ? "border-accent-600 text-body-medium text-accent-600" : "border-transparent text-body-regular text-text-secondary hover:text-text-primary",
          )}
        >
          {t.label}
          <span className="tabular-nums text-text-tertiary">{t.count}</span>
        </Link>
      ))}
    </nav>
  );
}
