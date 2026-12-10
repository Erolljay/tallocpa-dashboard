import { Card } from "@/components/ui";
import { clientLevel, periodTitle, type FinancialStatements } from "@/lib/ledger/statements";
import { formatAmount } from "@/lib/returns/money";
import { PrintButton } from "./print-button";
import { StatementTable } from "./statement-table";

/**
 * A client's financial statements (spec §3.6 slice 6), for staff on the Books
 * reports page and for the client in the portal once released. Server-rendered
 * and print friendly: each statement is a card, notes follow.
 *
 * `expandable` (staff only): each FS line opens down to its accounts. Without it the
 * statements are at the fixed level clients see, and the accounts behind the lines
 * are dropped here, before anything reaches the browser.
 */
export function FinancialStatementsView({ fs: given, footer, expandable = false }: { fs: FinancialStatements; footer?: React.ReactNode; expandable?: boolean }) {
  const fs = expandable ? given : clientLevel(given);
  return (
    <div className="space-y-6">
      <header className="space-y-1 text-center">
        <p className="text-title-3-semibold text-text-primary">{fs.client.name}</p>
        {fs.client.tin && <p className="text-body-regular text-text-secondary">TIN {fs.client.tin}</p>}
        {fs.client.address && <p className="text-body-regular text-text-secondary">{fs.client.address}</p>}
        <p className="text-body-medium text-text-secondary">{periodTitle(fs.kind, fs.periodEnd)}</p>
        <div className="flex justify-center print:hidden"><PrintButton /></div>
      </header>
      <StatementTable s={fs.position} expandable={expandable} />
      <StatementTable s={fs.income} expandable={expandable} />
      <StatementTable s={fs.equity} expandable={expandable} />
      {fs.cashFlows && <StatementTable s={fs.cashFlows} expandable={expandable} />}
      {fs.notes.length > 0 && (
        <Card title="Notes to the financial statements" className="print:break-before-page print:border-0 print:shadow-none">
          <div className="space-y-6">
            {fs.notes.map((n) => (
              <section key={n.number} className="break-inside-avoid">
                <h3 className="mb-1 text-body-semibold text-text-primary">{n.number}. {n.title}</h3>
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full min-w-[28rem] text-body-regular">
                    {n.columns.length > 1 && (
                      <thead className="text-caption-1-medium text-text-tertiary">
                        <tr>
                          <th scope="col" className="px-2 py-1 text-start"><span className="sr-only">Account</span></th>
                          {n.columns.map((c) => <th key={c} scope="col" className="w-36 px-2 py-1 text-end">{c}</th>)}
                        </tr>
                      </thead>
                    )}
                    <tbody>
                      {n.rows.map((r) => (
                        <tr key={r.label}>
                          <td className="px-2 py-1 text-text-secondary">{r.label}</td>
                          {r.amounts.map((a, i) => <td key={i} className="w-36 px-2 py-1 text-end tabular-nums text-text-primary">{formatAmount(a)}</td>)}
                        </tr>
                      ))}
                      <tr className="border-t border-separator-border text-body-medium">
                        <td className="px-2 py-1 text-text-primary">Total</td>
                        {n.total.map((a, i) => <td key={i} className="w-36 px-2 py-1 text-end tabular-nums text-text-primary">{formatAmount(a)}</td>)}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </Card>
      )}
      {footer}
    </div>
  );
}
