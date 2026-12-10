import { Card } from "@/components/ui";
import { historyLine, type HistoryEvent } from "@/lib/books/corrections";
import { formatAmount } from "@/lib/returns/money";

const when = (at: string) =>
  new Date(at).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/** A transaction's history: posted, edited, deleted, reversal asked, approved or rejected, reversed; who, when and why. */
export function TransactionHistory({ events }: { events: HistoryEvent[] }) {
  if (events.length === 0) return null;
  return (
    <Card>
      <h2 className="text-headline-medium text-text-primary">History</h2>
      <ol className="mt-3 divide-y divide-separator-border">
        {events.map((e, i) => (
          <li key={i} className="flex flex-wrap gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
            <span className="w-44 shrink-0 text-caption-1-regular tabular-nums text-text-tertiary">{when(e.at)}</span>
            <span className="min-w-0 flex-1 text-body-regular text-text-primary">{historyLine(e, (p) => formatAmount(Math.round(p * 100)))}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
