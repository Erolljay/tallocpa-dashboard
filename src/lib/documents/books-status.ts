/**
 * An approved document's place in the Books (document_books_status, migration
 * 20270120000004): the badge the Inbox's Approved view and the document page show, and
 * what needs attention. Pure, so it can be tested.
 */
import { toCentavos } from "@/lib/returns/money";
import type { Centavos } from "@/lib/returns/types";

export type BooksStatus = "agrees" | "differs" | "not_in_books" | "before_books" | "matched" | "not_matched" | "in_books" | "not_booked";

export const BOOKS_STATUS: Record<BooksStatus, { label: string; tone: "done" | "blocked" | "waiting" | "neutral"; attention: boolean }> = {
  agrees: { label: "Agrees", tone: "done", attention: false },
  differs: { label: "Differs", tone: "blocked", attention: true },
  not_in_books: { label: "Not in the Books", tone: "waiting", attention: true },
  before_books: { label: "Before the books start", tone: "neutral", attention: false },
  matched: { label: "Matched", tone: "done", attention: false },
  not_matched: { label: "Not matched", tone: "waiting", attention: false },
  in_books: { label: "In the Books", tone: "done", attention: false },
  not_booked: { label: "Not booked", tone: "neutral", attention: false },
};

/** A row of document_books_status (numeric columns arrive as strings). */
export interface BooksStatusRow {
  document_id: string;
  status: BooksStatus;
  invoice_id: string | null;
  invoice_kind: "sales" | "purchase" | null;
  settlement_id: string | null;
  settlement_kind: "receipt" | "payment" | null;
  doc_date: string | null;
  books_date: string | null;
  doc_total: string | number | null;
  books_total: string | number | null;
  doc_vat: string | number | null;
  books_vat: string | number | null;
  doc_withholding: string | number | null;
  books_withholding: string | number | null;
  doc_vat_withheld: string | number | null;
  books_vat_withheld: string | number | null;
  doc_discount: string | number | null;
  books_discount: string | number | null;
}

const c = (v: string | number | null | undefined): Centavos | null => (v == null ? null : toCentavos(v));

/** One figure on both sides, and whether they agree. */
export interface FigurePair {
  label: string;
  doc: Centavos | string | null;
  books: Centavos | string | null;
  agrees: boolean;
}

/**
 * The figures the reconciliation compares, document beside Books. Only for a sale or
 * purchase that is in the Books (agrees or differs); otherwise there is nothing to set beside.
 */
export function figurePairs(r: BooksStatusRow): FigurePair[] {
  if (r.status !== "agrees" && r.status !== "differs") return [];
  const date = (v: string | null) => (v ? String(v).slice(0, 10) : null);
  const pair = (label: string, doc: Centavos | string | null, books: Centavos | string | null): FigurePair => ({ label, doc, books, agrees: doc === books });
  return [
    pair("Date", date(r.doc_date), date(r.books_date)),
    pair("Total", c(r.doc_total), c(r.books_total)),
    pair("VAT", c(r.doc_vat), c(r.books_vat)),
    pair("Tax withheld", c(r.doc_withholding), c(r.books_withholding)),
    pair("VAT withheld", c(r.doc_vat_withheld), c(r.books_vat_withheld)),
    pair("SC/PWD discount", c(r.doc_discount), c(r.books_discount)),
  ];
}

/** What the document became in the Books, in a few words ("Sales Invoice + Receipt"). */
export function booksSummary(r: Pick<BooksStatusRow, "status" | "invoice_kind" | "settlement_kind">): string {
  const invoice = r.invoice_kind === "sales" ? "Sales Invoice" : r.invoice_kind === "purchase" ? "Purchase Invoice" : null;
  const settlement = r.settlement_kind === "receipt" ? "Receipt" : r.settlement_kind === "payment" ? "Payment" : null;
  switch (r.status) {
    case "agrees":
    case "differs":
    case "in_books":
      return [invoice, settlement].filter(Boolean).join(" + ") || "In the Books";
    case "not_in_books":
      return "Approve it again to post it";
    case "before_books":
      return "Returns read it from the document";
    case "matched":
      return invoice ? `Supports a ${invoice}'s CWT` : "Supports an invoice's CWT";
    case "not_matched":
      return "Match it to the Sales Invoice";
    default:
      return "";
  }
}

/** Counts for the Approved view's summary. */
export function statusCounts(statuses: (BooksStatus | null)[]): { total: number; agrees: number; differs: number; notInBooks: number; attention: number } {
  const n = (s: BooksStatus) => statuses.filter((x) => x === s).length;
  return {
    total: statuses.length,
    agrees: n("agrees") + n("matched") + n("in_books"),
    differs: n("differs"),
    notInBooks: n("not_in_books"),
    attention: statuses.filter((s) => s != null && BOOKS_STATUS[s].attention).length,
  };
}
