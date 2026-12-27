"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Field, Notice, Select, Textarea } from "@/components/ui";
import { showMonth } from "@/lib/documents/labels";
import { showDate } from "@/lib/filings/labels";
import { matchReceipts, missingEmail, type Matched, type Receipt } from "@/lib/receipts/match";
import { parseStatement, type StatementKind } from "@/lib/receipts/statement";
import { formatAmount, toDecimalString } from "@/lib/returns/money";

/** The statement stays in this component: it is read here and forgotten when the page closes. */
export function MissingReceipts({ client, from, due, months, receipts, cut }: { client: string; from: string; due: string; months: string[]; receipts: Receipt[]; cut: boolean }) {
  const [kind, setKind] = useState<StatementKind>("bank");
  const [month, setMonth] = useState(months[0]);
  const [text, setText] = useState("");
  const [result, setResult] = useState<(Matched & { skipped: number; other: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Payments staff say need no receipt. */
  const [fine, setFine] = useState<ReadonlySet<number>>(new Set());
  const [copied, setCopied] = useState(false);

  function check() {
    setResult(null);
    setError(null);
    setFine(new Set());
    setCopied(false);
    const s = parseStatement(text, kind, Number(month.slice(0, 4)));
    if ("error" in s) return setError(s.error);
    const lines = s.lines.filter((l) => l.date.slice(0, 7) === month.slice(0, 7));
    if (lines.length === 0) return setError(`No payment on this statement is dated in ${showMonth(month)}. Choose its month above.`);
    setResult({ ...matchReceipts(lines, receipts), skipped: s.skipped, other: s.lines.length - lines.length });
  }

  const missing = (result?.missing ?? []).filter((l) => !fine.has(l.row));
  const mail = missing.length ? missingEmail({ client, from, period: showMonth(month), due, lines: missing.map((l) => ({ date: showDate(l.date), description: l.description, amount: formatAmount(l.amount), transfer: l.transfer })) }) : null;
  const row = (key: string | number, date: string, what: React.ReactNode, amount: number, side?: React.ReactNode) => (
    <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-body-regular">
      <span className="w-28 shrink-0 text-text-secondary">{showDate(date)}</span>
      <span className="min-w-0 flex-1 break-words text-text-primary">{what}</span>
      <span className="text-text-primary tabular-nums">₱{formatAmount(amount)}</span>
      {side}
    </li>
  );

  return (
    <div className="space-y-6">
      <Card title="The statement">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Field label="Month" htmlFor="mr_month">
            <Select id="mr_month" value={month} onChange={(e) => { setMonth(e.target.value); setResult(null); }}>
              {months.map((m) => <option key={m} value={m}>{showMonth(m)}</option>)}
            </Select>
          </Field>
          <Field label="Statement of a" htmlFor="mr_kind">
            <Select id="mr_kind" value={kind} onChange={(e) => { setKind(e.target.value as StatementKind); setResult(null); }}>
              <option value="bank">Bank account</option>
              <option value="card">Credit card</option>
            </Select>
          </Field>
          <Field label="Open a CSV file" htmlFor="mr_file">
            <input id="mr_file" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="text-body-regular text-text-primary" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setResult(null); } }} />
          </Field>
        </div>
        <Field label="Or paste it from Excel, with the row that names the columns" htmlFor="mr_text">
          <Textarea id="mr_text" rows={6} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} />
        </Field>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={!text.trim()} onClick={check}>Match the receipts</Button>
          <span className="text-caption-1-regular text-text-secondary">It is read on this device only, and not saved.</span>
        </div>
        {error && <div className="mt-3"><Notice tone="blocked">{error}</Notice></div>}
        {cut && <div className="mt-3"><Notice>This client has more than 1,000 receipts here, so only the newest are matched.</Notice></div>}
      </Card>

      {result && (
        <>
          <Card title={missing.length ? `${missing.length} payment${missing.length === 1 ? "" : "s"} with no receipt` : "Every payment has a receipt"}>
            {(result.skipped > 0 || result.other > 0) && (
              <p className="mb-2 text-caption-1-regular text-text-secondary">
                {result.other > 0 && `${result.other} payment${result.other === 1 ? "" : "s"} of other months left out. `}
                {result.skipped > 0 && `${result.skipped} row${result.skipped === 1 ? "" : "s"} skipped: the date could not be read. Check them on the statement.`}
              </p>
            )}
            <ul className="divide-y divide-separator-border">
              {missing.map((l) => row(l.row, l.date, <>{l.description}{l.transfer && <span className="block text-caption-1-regular text-text-secondary">A transfer or check: ask what it was for</span>}</>, l.amount, <Button variant="ghost" size="sm" onClick={() => { setFine((cur) => new Set(cur).add(l.row)); setCopied(false); }}>No receipt needed</Button>))}
            </ul>
            {fine.size > 0 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setFine(new Set())}>Bring back {fine.size} marked as not needed</Button>}
          </Card>

          {mail && (
            <Card title="Email to the client" actions={<Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(`${mail.subject}\n\n${mail.body}`).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</Button>}>
              <p className="mb-3 text-caption-1-regular text-text-secondary">A draft only: nothing is sent. Read it, then send it from your own email.</p>
              <p className="text-body-medium text-text-primary">{mail.subject}</p>
              <p className="mt-2 text-body-regular whitespace-pre-wrap text-text-primary">{mail.body}</p>
            </Card>
          )}

          <Card title={`${result.matches.length} matched`}>
            <ul className="divide-y divide-separator-border">
              {result.matches.map((m) =>
                row(
                  m.line.row,
                  m.line.date,
                  <>
                    {m.line.description}
                    <Link className="block text-caption-1-regular text-button-ghost-foreground hover:underline" href={`/app/documents/${m.receipt.id}${m.by === "dollars" ? `?pesos=${toDecimalString(m.line.amount)}&paid=${m.line.date}` : ""}`}>
                      {m.receipt.supplier}{m.receipt.number ? ` ${m.receipt.number}` : ""}{m.by === "dollars" ? `: enter these pesos (₱${m.rate?.toFixed(2)} to the dollar)` : ""}
                    </Link>
                  </>,
                  m.line.amount,
                  <Badge tone={m.by === "name" ? "done" : "waiting"}>{m.by === "name" ? "Matched" : m.by === "dollars" ? "In dollars" : "Amount only: check"}</Badge>,
                ),
              )}
            </ul>
          </Card>

          {result.none.length > 0 && (
            <Card title={`${result.none.length} with no supplier's receipt`}>
              <ul className="divide-y divide-separator-border">{result.none.map((l) => row(l.row, l.date, <>{l.description}<span className="block text-caption-1-regular text-text-secondary">{l.why}</span></>, l.amount))}</ul>
            </Card>
          )}
          <p className="text-caption-1-regular text-text-secondary">
            {result.unpaid.length} receipt{result.unpaid.length === 1 ? " is" : "s are"} not on this statement: another month, paid in cash or from another account, or not paid yet.
          </p>
        </>
      )}
    </div>
  );
}
