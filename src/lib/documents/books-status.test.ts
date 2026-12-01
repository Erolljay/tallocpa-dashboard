import { describe, expect, it } from "vitest";
import { booksSummary, figurePairs, statusCounts, type BooksStatusRow } from "./books-status";

const row = (over: Partial<BooksStatusRow> = {}): BooksStatusRow => ({
  document_id: "d1",
  status: "agrees",
  invoice_id: "i1",
  invoice_kind: "sales",
  settlement_id: null,
  settlement_kind: null,
  doc_date: "2026-11-09",
  books_date: "2026-11-09",
  doc_total: "22400.00",
  books_total: "22400.00",
  doc_vat: "2400.00",
  books_vat: "2400.00",
  doc_withholding: "400.00",
  books_withholding: "400.00",
  doc_vat_withheld: "0",
  books_vat_withheld: "0.00",
  doc_discount: "0.00",
  books_discount: "0",
  ...over,
});

describe("an approved document's place in the Books", () => {
  it("sets each figure beside the Books' and marks the ones that differ", () => {
    const pairs = figurePairs(row({ status: "differs", books_total: "22000.00", books_vat: "2357.14" }));
    expect(pairs.map((p) => [p.label, p.agrees])).toEqual([
      ["Date", true],
      ["Total", false],
      ["VAT", false],
      ["Tax withheld", true],
      ["VAT withheld", true],
      ["SC/PWD discount", true],
    ]);
    expect(pairs[1]).toMatchObject({ doc: 2240000, books: 2200000 });
  });

  it("has nothing to set beside when the document is not in the Books", () => {
    expect(figurePairs(row({ status: "not_in_books", invoice_id: null }))).toEqual([]);
    expect(figurePairs(row({ status: "before_books" }))).toEqual([]);
  });

  it("says what the document became", () => {
    expect(booksSummary({ status: "agrees", invoice_kind: "sales", settlement_kind: "receipt" })).toBe("Sales Invoice + Receipt");
    expect(booksSummary({ status: "agrees", invoice_kind: "purchase", settlement_kind: null })).toBe("Purchase Invoice");
    expect(booksSummary({ status: "not_in_books", invoice_kind: null, settlement_kind: null })).toBe("Approve it again to post it");
    expect(booksSummary({ status: "matched", invoice_kind: "sales", settlement_kind: null })).toBe("Supports a Sales Invoice's CWT");
  });

  it("counts what needs attention", () => {
    expect(statusCounts(["agrees", "differs", "not_in_books", "matched", "before_books", null])).toEqual({ total: 6, agrees: 2, differs: 1, notInBooks: 1, attention: 2 });
  });
});
