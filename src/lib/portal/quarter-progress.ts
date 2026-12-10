/**
 * The three months of the client's open quarter as a checklist (quarterly close, step 3):
 * what was sent, what is still missing, what was filed. Pure.
 *
 * Sales and purchases are soft by the month and due with the quarter; payroll and
 * purchases with withholding tax are needed every month, for the monthly returns.
 */
import { addMonths } from "@/lib/periods/quarter";

export type LineState = "done" | "waiting" | "missing";

export interface MonthLine {
  key: "sales" | "purchases" | "payroll" | "ewt_return" | "payroll_return";
  label: string;
  state: LineState;
  detail?: string;
  /** Needed by the monthly date, not only by the quarter's. */
  required?: boolean;
}

export interface QuarterMonth {
  month: string;
  started: boolean;
  /** The monthly date for this month's payroll and withheld purchases. */
  monthlyCutoff: string;
  lines: MonthLine[];
}

const FILED = new Set(["filed", "paid", "proof_uploaded"]);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function sent(label: MonthLine["key"], name: string, docs: { status: string }[]): MonthLine {
  if (docs.length === 0) return { key: label, label: `${name}: nothing sent yet`, state: "missing" };
  const approved = docs.filter((d) => d.status === "posted").length;
  const returned = docs.filter((d) => d.status === "returned").length;
  return {
    key: label,
    label: `${name}: ${plural(docs.length, "document")} sent`,
    state: approved === docs.length ? "done" : "waiting",
    detail: `${approved} checked into your books${returned ? ` · ${returned} returned to you` : ""}`,
  };
}

/** A kind the client confirmed for a month: all sent, or none (stream confirmations). */
export interface StreamConfirmation {
  period: string;
  stream: "sales" | "purchases" | "payroll";
  none: boolean;
}

/**
 * Applies the client's own word to a line: "none this month" is done; "all sent" says so.
 * A confirmed kind with nothing sent can only be none (a month confirmed whole).
 */
function withConfirmation(line: MonthLine, name: string, c: StreamConfirmation | undefined): MonthLine {
  if (!c) return line;
  if (line.state === "missing") return { key: line.key, label: `${name}: none this month`, state: "done", detail: "You told us there was none" };
  return { ...line, detail: line.detail ? `You confirmed all sent · ${line.detail}` : "You confirmed all sent" };
}

export function quarterMonths(input: {
  quarter: { start: string; end: string };
  today: string;
  cutoffDay: number;
  documents: { document_month: string; doc_type: string; status: string }[];
  payroll: { pay_month: string; status: string }[];
  filings: { form: string; period_end: string; status: string }[];
  /** Kinds the client confirmed, one by one. */
  confirmations?: StreamConfirmation[];
}): QuarterMonth[] {
  const { quarter, today } = input;
  return [0, 1, 2].map((i) => {
    const month = addMonths(quarter.start, i);
    const of = (types: string[]) => input.documents.filter((d) => d.document_month.slice(0, 7) === month.slice(0, 7) && types.includes(d.doc_type));
    const payroll = input.payroll.filter((p) => p.pay_month.slice(0, 7) === month.slice(0, 7));
    const payrollDocs = of(["payroll"]);
    const filing = (form: string) => input.filings.find((f) => f.form === form && f.period_end.slice(0, 7) === month.slice(0, 7));
    const confirmed = (stream: StreamConfirmation["stream"]) =>
      (input.confirmations ?? []).find((c) => c.stream === stream && c.period.slice(0, 7) === month.slice(0, 7));
    const lines: MonthLine[] = [
      withConfirmation(sent("sales", "Sales", of(["sales_invoice", "z_reading", "bir_2307_received"])), "Sales", confirmed("sales")),
      withConfirmation(sent("purchases", "Purchases and expenses", of(["purchase_receipt", "bir_2307_issued"])), "Purchases and expenses", confirmed("purchases")),
    ];
    const payrollSent = payroll.length + payrollDocs.length;
    lines.push(withConfirmation(
      payrollSent === 0
        ? { key: "payroll", label: "Payroll: not sent yet", state: "missing", required: true }
        : {
            key: "payroll", label: "Payroll: sent",
            state: payroll.every((p) => p.status === "posted") && payrollDocs.every((d) => d.status === "posted") ? "done" : "waiting",
            detail: payroll.some((p) => p.status === "returned") || payrollDocs.some((d) => d.status === "returned") ? "Returned to you: see Documents" : undefined,
          },
      "Payroll",
      confirmed("payroll"),
    ));
    for (const [form, key, name] of [["0619-E", "ewt_return", "Withholding tax on purchases (0619-E)"], ["1601-C", "payroll_return", "Withholding tax on payroll (1601-C)"]] as const) {
      const f = filing(form);
      if (f) lines.push({ key, label: `${name}: ${FILED.has(f.status) ? "filed" : "being prepared"}`, state: FILED.has(f.status) ? "done" : "waiting" });
    }
    const next = addMonths(month, 1);
    return { month, started: month <= today, monthlyCutoff: `${next.slice(0, 8)}${String(input.cutoffDay).padStart(2, "0")}`, lines };
  });
}
