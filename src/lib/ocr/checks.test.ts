import { describe, expect, it } from "vitest";
import { checkFields } from "./checks";
import { normalizeAmount, normalizeFields, normalizeTin, ocrOutputSchema } from "./fields";

const ok = { date: "2026-11-10", number: "0012", party_tin: "123-456-789-000", vatable: "1000.00", vat: "120.00", total: "1120.00" };
const msgs = (f: object, ctx = {}) => checkFields(f, { today: "2026-11-23", ...ctx }).map((i) => i.field);

describe("checkFields", () => {
  it("passes a clean VAT receipt", () => {
    expect(msgs(ok)).toEqual([]);
  });
  it("flags a bad TIN, wrong VAT and a total that does not add up", () => {
    expect(msgs({ ...ok, party_tin: "12345" })).toEqual(["party_tin"]);
    expect(msgs({ ...ok, vat: "100.00", total: "1100.00" })).toEqual(["vat"]);
    expect(msgs({ ...ok, total: "1200.00" })).toEqual(["total"]);
  });
  it("flags a date before the printer's date issued (a misread year)", () => {
    // The Mateo receipt: pad printed 03/10/2026, date read as 2024-10-07.
    const issues = checkFields({ ...ok, date: "2024-10-07", atp_date: "2026-03-10" }, { today: "2026-11-23" });
    expect(issues.map((i) => i.field)).toEqual(["date"]);
    expect(issues[0].message).toContain("printer's date issued");
    expect(msgs({ ...ok, atp_date: "2026-03-10" })).toEqual([]);
    expect(msgs({ ...ok, atp_date: "2026-11-10" })).toEqual([]);
  });
  it("flags a missing or future date, a prior year and a duplicate", () => {
    expect(msgs({ ...ok, date: null })).toEqual(["date"]);
    expect(msgs({ ...ok, date: "2026-12-01" })).toEqual(["date"]);
    expect(msgs(ok, { priorYear: true, duplicateOf: "x" })).toEqual(["date", "number"]);
  });
});

describe("normalizing what OCR read", () => {
  it("cleans amounts and TINs", () => {
    expect(normalizeAmount("₱1,120.5")).toBe("1120.50");
    expect(normalizeAmount("PHP 99")).toBe("99.00");
    expect(normalizeAmount("about 5")).toBeNull();
    expect(normalizeTin("123456789000")).toBe("123-456-789-000");
    expect(normalizeTin("12")).toBeNull();
  });
  it("reads dates as printed, month first, and drops what is not a date", () => {
    expect(normalizeFields({ date: "11/10/2026", total: "1,000" })).toMatchObject({ date: "2026-11-10", total: "1000.00" });
    expect(normalizeFields({ date: "11/10/26" })).toMatchObject({ date: "2026-11-10" });
    expect(normalizeFields({ date: "2026-11-10" })).toMatchObject({ date: "2026-11-10" });
    expect(normalizeFields({ date: "sometime" })).toMatchObject({ date: null });
  });
  it("keeps the No invoice / no TIN flag as \"1\" or null", () => {
    expect(normalizeFields({ no_tin: "1" }).no_tin).toBe("1");
    expect(normalizeFields({ no_tin: "on" }).no_tin).toBe("1");
    expect(normalizeFields({ no_tin: "0" }).no_tin).toBeNull();
    expect(normalizeFields({ no_tin: null }).no_tin).toBeNull();
    expect(normalizeFields({}).no_tin).toBeNull();
  });
  it("rejects provider output in the wrong shape", () => {
    expect(ocrOutputSchema.safeParse({ fields: { total: 5 }, confidence: { total: 0.9 } }).success).toBe(true);
    expect(ocrOutputSchema.safeParse({ total: 5 }).success).toBe(false);
    expect(ocrOutputSchema.safeParse({ fields: {}, confidence: { total: 2 } }).success).toBe(false);
  });
});

describe("individual names", () => {
  it("asks for the last and first name of an individual", () => {
    const base = { date: "2026-11-10", party_kind: "individual" };
    expect(checkFields({ ...base, party_last_name: "Dela Cruz" }, { today: "2026-11-25" }).map((i) => i.field)).toEqual(["party_last_name"]);
    expect(checkFields({ ...base, party_last_name: "Dela Cruz", party_first_name: "Juan" }, { today: "2026-11-25" })).toEqual([]);
  });
});

describe("normalizeFields for the party's kind", () => {
  it("splits an individual read in one line, and clears name parts for a business", () => {
    expect(normalizeFields({ party_kind: "Individual", party_name: "Juan S. Dela Cruz" })).toMatchObject({ party_kind: "individual", party_last_name: "Dela Cruz", party_first_name: "Juan", party_middle_name: "S." });
    expect(normalizeFields({ party_kind: "individual", party_name: "Juan Dela Cruz", party_last_name: "DELA CRUZ", party_first_name: "JUAN" })).toMatchObject({ party_last_name: "DELA CRUZ", party_middle_name: null });
    expect(normalizeFields({ party_kind: "non_individual", party_last_name: "X" })).toMatchObject({ party_last_name: null });
    expect(normalizeFields({ party_kind: "someone" })).toMatchObject({ party_kind: null });
  });
});

describe("a date far from the month it was sent for", () => {
  it("is flagged, usually a misread year", () => {
    expect(msgs({ date: "2024-11-10" }, { documentMonth: "2026-11-01" })).toContain("date");
    expect(msgs({ date: "2026-11-10" }, { documentMonth: "2026-11-01" })).not.toContain("date");
    expect(msgs({ date: "2026-10-28" }, { documentMonth: "2026-11-01" })).not.toContain("date");
  });
  it("says when the year came from the books, with what the document shows", () => {
    const far = checkFields({ ...ok, date: "2026-11-10", date_printed: "11/10/24" }, { today: "2026-11-23" });
    expect(far.map((i) => i.field)).toEqual(["date"]);
    expect(far[0].message).toContain("read the year as 2024");
    const none = checkFields({ ...ok, date: "2026-11-10", date_printed: "11/10" }, { today: "2026-11-23" });
    expect(none[0].message).toContain("shows no year");
    expect(msgs({ ...ok, date_printed: "11/10/2026 14:05" })).toEqual([]);
  });
});

describe("normalizeFields keeps the date as printed", () => {
  it("keeps what OCR read and turns the date into YYYY-MM-DD", () => {
    expect(normalizeFields({ date: "12/14/26 2:05 PM" })).toMatchObject({ date: "2026-12-14", date_printed: "12/14/26 2:05 PM" });
    expect(normalizeFields({ date: "2026-12-14", date_printed: "12/14/24" })).toMatchObject({ date: "2026-12-14", date_printed: "12/14/24" });
    expect(normalizeFields({ date: "2026-12-14" }).date_printed).toBeNull();
  });
});
