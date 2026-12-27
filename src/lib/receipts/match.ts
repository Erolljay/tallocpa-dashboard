/**
 * Missing receipts, step 2: match the payments on a statement to the receipts on file, so
 * only the exceptions are left to ask for. Pure rules, no AI, run in the staff's browser.
 */
import type { Centavos } from "@/lib/returns/types";
import type { PaidLine } from "./statement";

export interface Receipt {
  id: string;
  supplier: string;
  number: string | null;
  date: string | null;
  /** What the bank should show: the total, or for an entered foreign service the pesos paid. */
  total: Centavos | null;
  withheld: Centavos;
  /** A foreign supplier whose pesos are not entered yet: `total` is in its own currency, probably dollars. */
  foreign: boolean;
}

export interface Match {
  line: PaidLine;
  receipt: Receipt;
  /** "name": amount and supplier agree. "amount": only the amount does. "dollars": the supplier agrees and the pesos fit a dollar invoice. */
  by: "name" | "amount" | "dollars";
  /** Pesos for one dollar, for a "dollars" match. */
  rate?: number;
}
export interface Matched {
  matches: Match[];
  missing: (PaidLine & { transfer: boolean })[];
  /** Payments that come with no supplier's receipt, and why. */
  none: (PaidLine & { why: string })[];
  /** Receipts not on this statement: paid in cash, from another account, or not yet. */
  unpaid: Receipt[];
}

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const COMMON = new Set(["inc", "corp", "corporation", "company", "co", "ltd", "llc", "pte", "philippines", "phils", "phil", "services", "service", "trading", "enterprises", "enterprise", "the", "and", "store", "supply", "payment", "online", "city", "iloilo", "manila", "general", "marketing", "international", "center", "first", "national"]);
const tokens = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((t) => t.length >= 3 && !COMMON.has(t) && !/^\d+$/.test(t));

/** Whether the statement's words name the supplier; banks cut long names short ("GLOBE TELEC"). */
export function namesSupplier(description: string, supplier: string): boolean {
  const said = tokens(description);
  return tokens(supplier).some((t) => said.some((w) => w === t || (Math.min(w.length, t.length) >= 5 && (w.startsWith(t) || t.startsWith(w)))));
}

const NONE: [RegExp, string][] = [
  [/\b(service (charge|fee)|bank (charge|fee)s?|instapay fee|pesonet fee|transfer fee|annual fee|finance charge|late (charge|fee)|interest|dst|documentary stamp|withholding tax|w\/?tax|check ?book)\b/i, "Bank charge or interest: the statement is the proof"],
  [/\b(bir|bureau of internal|sss|philhealth|phic|pag-?ibig|hdmf)\b/i, "Paid to the government: its own proof of payment"],
  [/\b(payroll|salar(y|ies)|wages)\b/i, "Payroll: the payroll register is the proof"],
  [/\b(atm|cash) ?(withdrawal|w\/?d|wdl|advance)\b/i, "Cash withdrawn: the receipts are for what it bought"],
  [/\b(credit card payment|card payment|loan (payment|amortization)|own account)\b/i, "Payment of a card, a loan or another account of the client"],
];
const TRANSFER = /\b(transfer|instapay|pesonet|gcash|maya|sent to|check|cheque|chq|ck)\b/i;

/** Days between an invoice and its payment that still match: paid up to 60 days after it, or 7 before. */
const inWindow = (line: PaidLine, r: Receipt) => {
  if (!r.date) return true;
  const d = days(line.date, r.date);
  return d <= 60 && d >= -7;
};
const gap = (line: PaidLine, r: Receipt) => (r.date ? Math.abs(days(line.date, r.date)) : 90);
/** Pesos to the dollar that are believable; a wider gap is some other payment. */
const RATE = { low: 45, high: 75 };

export function matchReceipts(lines: PaidLine[], receipts: Receipt[]): Matched {
  const pairs: (Match & { score: number })[] = [];
  for (const line of lines) {
    for (const receipt of receipts) {
      if (!receipt.total || !inWindow(line, receipt)) continue;
      const named = namesSupplier(line.description, receipt.supplier);
      if (line.amount === receipt.total || (receipt.withheld > 0 && line.amount === receipt.total - receipt.withheld)) {
        pairs.push({ line, receipt, by: named ? "name" : "amount", score: (named ? 1000 : 500) - gap(line, receipt) });
      } else if (receipt.foreign && named) {
        const rate = line.amount / receipt.total;
        if (rate >= RATE.low && rate <= RATE.high) pairs.push({ line, receipt, by: "dollars", rate: Math.round(rate * 10_000) / 10_000, score: 800 - gap(line, receipt) });
      }
    }
  }
  // Best pairs first; each payment and each receipt is used once.
  pairs.sort((a, b) => b.score - a.score || a.line.row - b.line.row);
  const usedLines = new Set<PaidLine>();
  const usedReceipts = new Set<string>();
  const matches: Match[] = [];
  const pick = (p: Match) => {
    if (usedLines.has(p.line) || usedReceipts.has(p.receipt.id)) return;
    usedLines.add(p.line);
    usedReceipts.add(p.receipt.id);
    matches.push({ line: p.line, receipt: p.receipt, by: p.by, ...(p.rate ? { rate: p.rate } : {}) });
  };
  pairs.forEach(pick);
  const left = lines.filter((l) => !usedLines.has(l));
  const why = (l: PaidLine) => NONE.find(([re]) => re.test(l.description))?.[1];
  return {
    matches: matches.sort((a, b) => a.line.row - b.line.row),
    missing: left.filter((l) => !why(l)).map((l) => ({ ...l, transfer: TRANSFER.test(l.description) })),
    none: left.flatMap((l) => (why(l) ? [{ ...l, why: why(l)! }] : [])),
    unpaid: receipts.filter((r) => !usedReceipts.has(r.id)),
  };
}

/** The email that asks the client for what is missing, for staff to read, change and send. */
export function missingEmail(p: { client: string; from: string; period: string; due: string | null; lines: { date: string; description: string; amount: string; transfer: boolean }[] }): { subject: string; body: string } {
  const n = p.lines.length;
  const list = p.lines.map((l) => `• ${l.date}: ${l.description}, ₱${l.amount}${l.transfer ? " (please tell us what this was for)" : ""}`);
  return {
    subject: `Receipts we still need for ${p.period}`,
    body: [
      `Hi ${p.client},`,
      "",
      `We matched your payments for ${p.period} to the receipts and invoices you sent. ${n === 1 ? "One payment still has" : `${n} payments still have`} none:`,
      "",
      ...list,
      "",
      `Please send ${n === 1 ? "it" : "them"} on the Upload page of your portal${p.due ? ` by ${p.due}` : ""}. If a payment has no invoice, reply with what it was for. Personal payments can stay out of the books, so please point those out too.`,
      "",
      "Thank you,",
      p.from,
    ].join("\n"),
  };
}
