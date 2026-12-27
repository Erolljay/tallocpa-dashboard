import { describe, expect, it } from "vitest";
import { aiRating, AUTO_APPROVAL_REASONS, checkReading, modeLine, readingClarity, recordLine, suggestedDocument, type AutoApprovalFacts, type AutoApprovalSummary, correctionWords } from "./auto-approve";

const TODAY = "2026-02-05";
const fields = { date: "2026-01-15", number: "0042", party_name: "ILOILO OFFICE SUPPLY", party_tin: "123-456-789-00000", vatable: "1000.00", vat: "120.00", total: "1120.00", payment_terms: "charge" };
const sure = { date: 0.98, number: 0.97, party_tin: 0.96, vatable: 0.95, vat: 0.95, total: 0.99 };

const facts = (over: Partial<AutoApprovalFacts> = {}, read: Record<string, string | null> = {}, confidence: Record<string, number> = {}): AutoApprovalFacts => ({
  document_id: "d",
  draft_id: "s",
  doc_type: "purchase_receipt",
  document_month: "2026-01-01",
  prior_year: false,
  reading: { status: "done", fields: { ...fields, ...read }, confidence: { ...sure, ...confidence } },
  vat_registered: true,
  account_id: "a",
  terms: "cash",
  cash_account_id: "11111111-1111-1111-1111-111111111111",
  slp_category: "other_goods",
  party: { party_name: "Iloilo Office Supply Inc.", party_address: "JM Basa St., Iloilo City", party_kind: "non_individual" },
  reasons: [],
  ...over,
});

describe("checkReading", () => {
  it("passes a clear reading, with the figures as read and the rest from the supplier's history", () => {
    const r = checkReading(facts(), TODAY);
    expect(r.reasons).toEqual([]);
    expect(r.fields).toMatchObject({
      date: "2026-01-15", number: "0042", party_tin: "123-456-789-00000", vatable: "1000.00", vat: "120.00", total: "1120.00",
      party_name: "Iloilo Office Supply Inc.", party_address: "JM Basa St., Iloilo City",
      // The reading said "charge"; staff always booked this supplier as cash.
      payment_terms: "cash", payment_account: "11111111-1111-1111-1111-111111111111", slp_category: "other_goods",
    });
  });

  it("needs 95% on every figure it books: 94% is not enough, and no confidence given counts as unsure", () => {
    expect(checkReading(facts({}, {}, { total: 0.95 }), TODAY).reasons).toEqual([]);
    expect(checkReading(facts({}, {}, { total: 0.94 }), TODAY).reasons).toEqual(["unsure"]);
    const f = facts();
    f.reading.confidence = { ...sure, party_tin: undefined };
    expect(checkReading(f, TODAY).reasons).toEqual(["unsure"]);
  });

  it("does not mind an unsure name or terms: those come from the history", () => {
    expect(checkReading(facts({}, {}, { party_name: 0.3, payment_terms: 0 }), TODAY).reasons).toEqual([]);
  });

  it("sends a misread year, a wrong VAT, parts that do not add up and a future date to staff", () => {
    expect(checkReading(facts({}, { date: "2024-01-15" }), TODAY).reasons).toContain("check");
    expect(checkReading(facts({}, { vat: "100.00" }), TODAY).reasons).toContain("check");
    expect(checkReading(facts({}, { total: "1500.00" }), TODAY).reasons).toContain("check");
    expect(checkReading(facts({}, { date: "2026-03-01" }), TODAY).reasons).toContain("check");
  });

  it("sends a document missing its number, TIN, date, total or the supplier's address to staff", () => {
    for (const k of ["number", "party_tin", "date", "total"]) expect(checkReading(facts({}, { [k]: null }), TODAY).reasons).toContain("missing");
    expect(checkReading(facts({ party: { party_name: "Iloilo Office Supply Inc.", party_address: null } }), TODAY).reasons).toContain("missing");
  });

  it("sends a VAT client's document with only a total to staff, not a non-VAT client's", () => {
    const only = { vatable: null, vat: null };
    expect(checkReading(facts({}, only), TODAY).reasons).toEqual(["vat_split"]);
    expect(checkReading(facts({ vat_registered: false }, only), TODAY).reasons).toEqual([]);
  });

  it("never passes a document that was not read", () => {
    for (const status of [null, "pending", "failed"]) {
      const f = facts();
      f.reading.status = status;
      expect(checkReading(f, TODAY).reasons).toEqual(["unread"]);
    }
  });

  it("keeps no SLP category on a sale, and no cash account on a charge", () => {
    expect(checkReading(facts({ doc_type: "sales_invoice" }), TODAY).fields.slp_category).toBeNull();
    expect(checkReading(facts({ terms: "charge" }), TODAY).fields).toMatchObject({ payment_terms: "charge", payment_account: null });
  });
});

describe("the words", () => {
  const s = (over: Partial<AutoApprovalSummary>, record: Partial<AutoApprovalSummary["record"]> = {}): AutoApprovalSummary => ({
    mode: "live", booked: 0, to_check: 0, to_staff: 0, ...over, record: { checked: 0, right: 0, wrong: 0, proven: false, needed: 59, ...record },
  });

  it("says plainly that live books nothing until the record proves it", () => {
    expect(modeLine(s({}))).toMatch(/still watching: it books nothing/);
    expect(modeLine(s({}, { checked: 59, right: 59, proven: true, needed: 0 }))).toMatch(/approved and booked/);
    expect(modeLine(s({ mode: "off" }))).toMatch(/^Off/);
  });

  it("states the record and what is still needed", () => {
    expect(recordLine(s({}))).toBe("No record yet. It needs 59 right answers in a row to prove more than 95%.");
    expect(recordLine(s({}, { checked: 30, right: 29, wrong: 1, needed: 63 }))).toBe("29 of 30 documents right (96.6%). 63 more right answers in a row would prove more than 95%.");
    expect(recordLine(s({}, { checked: 59, right: 59, proven: true, needed: 0 }))).toBe("59 of 59 documents right (100%). That proves more than 95%.");
  });

  it("has words for every reason the database gives", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync(new URL("../../../supabase/migrations/20270211000001_auto_approval.sql", import.meta.url), "utf8");
    const given = new Set([...sql.matchAll(/why := why \|\| '([a-z_]+)'::text/g)].map((m) => m[1]));
    expect(given.size).toBeGreaterThan(15);
    for (const k of [...given, "tax_code", "could_not_book", "unread"]) expect(AUTO_APPROVAL_REASONS[k], k).toBeTruthy();
  });
});

describe("suggestedDocument", () => {
  const id = "0f0e0d0c-1111-4222-8333-444455556666";
  const call = (name = "suggest_document_review", args: unknown = { document_id: id }) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const ok = { status: 200, json: { jsonrpc: "2.0", id: 1, result: { content: [] } } };

  it("is the document of a suggestion the Document Clerk saved", () => {
    expect(suggestedDocument("document_clerk", call(), ok)).toBe(id);
  });

  it("is nothing when the call was refused or failed", () => {
    for (const status of [202, 400, 401, 403, 500]) expect(suggestedDocument("document_clerk", call(), { ...ok, status })).toBe(null);
    expect(suggestedDocument("document_clerk", call(), { status: 200, json: { result: { isError: true, content: [] } } })).toBe(null);
    expect(suggestedDocument("document_clerk", call(), { status: 200, json: { error: { code: -32602, message: "Unknown tool" } } })).toBe(null);
    expect(suggestedDocument("document_clerk", call(), { status: 200 })).toBe(null);
  });

  it("is nothing for another AI employee, another tool or a malformed request", () => {
    expect(suggestedDocument("batch_reviewer", call(), ok)).toBe(null);
    expect(suggestedDocument("taskman", call(), ok)).toBe(null);
    expect(suggestedDocument("document_clerk", call("read_document"), ok)).toBe(null);
    expect(suggestedDocument("document_clerk", { ...call(), method: "tools/list" }, ok)).toBe(null);
    for (const args of [null, {}, { document_id: 5 }, { document_id: "x' or true" }, { document_id: `${id}0` }]) expect(suggestedDocument("document_clerk", call(undefined, args), ok)).toBe(null);
    for (const body of [null, "x", [call()], {}]) expect(suggestedDocument("document_clerk", body, ok)).toBe(null);
  });
});

describe("aiRating", () => {
  it("says a routine document would pass, how clearly it was read, and why", () => {
    expect(aiRating(facts({ history: 4 }), TODAY)).toEqual({ clarity: 95, pass: true, reasons: ["Staff booked the last 4 from this supplier or customer the same way"], codes: [] });
  });

  it("shows the clerk's account and VAT category, and which are guesses", () => {
    const l = { account_code: "6100", account: "Repairs and Maintenance", tax_code: "IVAT12-S", account_basis: "history", tax_basis: "guess", withholding_code: null };
    expect(aiRating(facts({ suggested: [l, { ...l, account_code: "6050", account: "Supplies", tax_code: "IVAT12-OG", tax_basis: "history", withholding_code: "WC158" }], reasons: ["split", "guess"] }), TODAY).codes).toEqual([
      { account: "6100 Repairs and Maintenance", tax: "IVAT12-S", withholding: null, guess: true },
      { account: "6050 Supplies", tax: "IVAT12-OG", withholding: "WC158", guess: false },
    ]);
  });

  it("does what the rule does: a pass only when no check of the reading or the database fails", () => {
    for (const f of [facts(), facts({ reasons: ["duplicate"] }), facts({}, {}, { total: 0.9 }), facts({}, { number: null })]) {
      expect(aiRating(f, TODAY).pass).toBe(f.reasons.length + checkReading(f, TODAY).reasons.length === 0);
    }
  });

  it("puts what a person should settle first in front", () => {
    expect(aiRating(facts({ history: 1, reasons: ["no_account", "short_history", "duplicate"] }, {}, { total: 0.8 }), TODAY)).toEqual({
      clarity: 80,
      pass: false,
      reasons: ["A possible duplicate", "A figure was not read clearly", "Staff have booked only 1 of the 3 needed from this supplier or customer", "The Document Clerk suggested no account title"],
      codes: [],
    });
  });

  it("a clear reading alone never passes", () => {
    expect(aiRating(facts({ reasons: ["new_party"] }, {}, { date: 0.99, number: 0.99, party_tin: 0.99, vatable: 0.99, vat: 0.99, total: 0.99 }), TODAY)).toMatchObject({ clarity: 99, pass: false });
  });

  it("gives only the one reason for a kind the rule never books", () => {
    expect(aiRating(facts({ doc_type: "bir_2307_received", reasons: ["kind", "no_suggestion", "new_party"] }), TODAY).reasons).toEqual(["Not a sales invoice or a purchase receipt"]);
  });
});

describe("readingClarity", () => {
  it("is the least clear figure, rounded down so 94.9% never shows as 95%", () => {
    expect(readingClarity(fields as never, { ...sure, total: 0.949 })).toBe(94);
    expect(readingClarity(fields as never, { ...sure, total: 0.29 })).toBe(29);
  });
  it("is unknown when nothing was read or a figure has no rating", () => {
    expect(readingClarity({}, sure)).toBe(null);
    expect(readingClarity(fields as never, { date: 0.98 })).toBe(null);
    expect(readingClarity(fields as never, null)).toBe(null);
  });
});

describe("tax withheld with no amount read", () => {
  it("goes to staff", () => {
    const f = facts({});
    const read = { ...f, reading: { ...f.reading, fields: { ...f.reading.fields, atc: "WC158" } } };
    expect(checkReading(f, TODAY).reasons).not.toContain("special_amount");
    expect(checkReading(read, TODAY).reasons).toContain("special_amount");
  });
});

describe("correctionWords", () => {
  it("says what the clerk suggested and what staff booked, lines alike once", () => {
    const parts = { account_code: "6050", account: "Supplies", tax_code: "IVAT12-OG" };
    expect(correctionWords({ suggested: [parts, parts], chosen: [parts, { account_code: "6100", account: "Repairs and Maintenance", tax_code: "IVAT12-S" }] })).toEqual({
      suggested: "6050 Supplies, IVAT12-OG",
      chosen: "6050 Supplies, IVAT12-OG and 6100 Repairs and Maintenance, IVAT12-S",
    });
  });
});
