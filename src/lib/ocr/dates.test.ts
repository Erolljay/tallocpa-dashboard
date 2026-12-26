import { describe, expect, it } from "vitest";
import { booksMonthLabel, booksYearDate, dateFarFromMonth, parseMonthDay, parsePrintedDate, withBooksYear } from "./dates";

describe("parsePrintedDate", () => {
  it("reads month first, as Philippine invoices print it", () => {
    expect(parsePrintedDate("11/27/2026")).toBe("2026-11-27");
    expect(parsePrintedDate("03/04/2026")).toBe("2026-03-04");
    expect(parsePrintedDate("3/4/2026")).toBe("2026-03-04");
    expect(parsePrintedDate("11-27-2026")).toBe("2026-11-27");
    expect(parsePrintedDate("11.27.2026")).toBe("2026-11-27");
    expect(parsePrintedDate("Date: 11 / 27 / 2026")).toBe("2026-11-27");
  });

  it("puts a two-digit year in the 2000s", () => {
    expect(parsePrintedDate("11/27/26")).toBe("2026-11-27");
    expect(parsePrintedDate("01/05/25")).toBe("2025-01-05");
  });

  it("reads day first only when the first number cannot be a month", () => {
    expect(parsePrintedDate("27/11/2026")).toBe("2026-11-27");
    expect(parsePrintedDate("13/01/2026")).toBe("2026-01-13");
  });

  it("reads month names either way round", () => {
    expect(parsePrintedDate("Nov 27, 2026")).toBe("2026-11-27");
    expect(parsePrintedDate("November 27 2026")).toBe("2026-11-27");
    expect(parsePrintedDate("Sept. 3, 2026")).toBe("2026-09-03");
    expect(parsePrintedDate("27 Nov 2026")).toBe("2026-11-27");
    expect(parsePrintedDate("27-Nov-26")).toBe("2026-11-27");
    expect(parsePrintedDate("27th of November, 2026")).toBe("2026-11-27");
  });

  it("keeps ISO dates (older readings) and rejects what is not a real date", () => {
    expect(parsePrintedDate("2026-11-27")).toBe("2026-11-27");
    expect(parsePrintedDate("02/30/2026")).toBeNull();
    expect(parsePrintedDate("13/13/2026")).toBeNull();
    expect(parsePrintedDate("next week")).toBeNull();
    expect(parsePrintedDate("")).toBeNull();
    expect(parsePrintedDate(null)).toBeNull();
  });
});

describe("dateFarFromMonth", () => {
  it("accepts dates in the month, a little before, or the next month", () => {
    expect(dateFarFromMonth("2026-11-27", "2026-11-01")).toBeNull();
    expect(dateFarFromMonth("2026-08-31", "2026-11-01")).toBeNull();
    expect(dateFarFromMonth("2026-12-02", "2026-11-01")).toBeNull();
  });

  it("flags a likely misread year or month", () => {
    expect(dateFarFromMonth("2024-11-27", "2026-11-01")).toMatch(/far from the month this was sent for \(November 2026\)/);
    expect(dateFarFromMonth("2027-11-27", "2026-11-01")).not.toBeNull();
  });
});

describe("parsePrintedDate with a time or weekday (cash register receipts)", () => {
  it("drops the time and the weekday", () => {
    expect(parsePrintedDate("12/14/2026 14:05")).toBe("2026-12-14");
    expect(parsePrintedDate("12/14/26 2:05 PM")).toBe("2026-12-14");
    expect(parsePrintedDate("12/14/2026 10:32:11")).toBe("2026-12-14");
    expect(parsePrintedDate("12-14-2026 11:02AM")).toBe("2026-12-14");
    expect(parsePrintedDate("12/14/2026 (Mon)")).toBe("2026-12-14");
    expect(parsePrintedDate("Monday, Dec. 14, 2026")).toBe("2026-12-14");
    expect(parsePrintedDate("2026/12/14 14:05:22")).toBe("2026-12-14");
    expect(parsePrintedDate("2026-12-14T14:05:22+08:00")).toBe("2026-12-14");
    expect(parsePrintedDate("14-Dec-2026 10:00")).toBe("2026-12-14");
    expect(parsePrintedDate("Date: 12/14/2026 2:05 p.m.")).toBe("2026-12-14");
  });
});

describe("parseMonthDay", () => {
  it("reads a date printed without a year, month first", () => {
    expect(parseMonthDay("12/14")).toEqual({ month: 12, day: 14 });
    expect(parseMonthDay("12/14 14:05")).toEqual({ month: 12, day: 14 });
    expect(parseMonthDay("Dec. 14")).toEqual({ month: 12, day: 14 });
    expect(parseMonthDay("14 Dec")).toEqual({ month: 12, day: 14 });
    expect(parseMonthDay("12/14/2026")).toBeNull();
    expect(parseMonthDay("13/13")).toBeNull();
  });
});

describe("booksYearDate (the year of the books)", () => {
  it("keeps a year that is the books' year or one year off (a real 2025 receipt stays 2025)", () => {
    expect(booksYearDate("2026-12-14", "12/14/2026", "2026-12-01")).toBeNull();
    expect(booksYearDate("2025-12-14", "12/14/2025", "2026-12-01")).toBeNull();
    expect(booksYearDate("2027-01-02", "01/02/2027", "2026-12-01")).toBeNull();
  });
  it("puts a year far from the books' year in the books' year (a misread 2026)", () => {
    expect(booksYearDate("2024-12-14", "12/14/2024", "2026-12-01")).toEqual({ date: "2026-12-14", reason: "far_year" });
    expect(booksYearDate("2020-10-26", "10/26/20", "2026-10-01")).toEqual({ date: "2026-10-26", reason: "far_year" });
  });
  it("gives a date with no year the books' year", () => {
    expect(booksYearDate(null, "11/22", "2026-11-01")).toEqual({ date: "2026-11-22", reason: "no_year" });
  });
  it("comes from the books' month, never a fixed year: December receipts in January 2027 books are 2026", () => {
    expect(booksYearDate(null, "12/28", "2027-01-01")).toEqual({ date: "2026-12-28", reason: "no_year" });
    expect(booksYearDate("2024-12-28", "12/28/24", "2027-01-01")).toEqual({ date: "2026-12-28", reason: "far_year" });
    expect(booksYearDate(null, "03/05", "2028-03-01")).toEqual({ date: "2028-03-05", reason: "no_year" });
  });
  it("leaves the date alone without a books month or anything to read", () => {
    expect(booksYearDate("2024-12-14", "12/14/2024", null)).toBeNull();
    expect(booksYearDate(null, null, "2026-12-01")).toBeNull();
    expect(booksYearDate(null, "next week", "2026-12-01")).toBeNull();
  });
});

describe("withBooksYear", () => {
  it("sets the date and lowers its confidence so the reviewer looks at it", () => {
    const out = withBooksYear({ fields: { date: "2024-12-14", date_printed: "12/14/24" }, confidence: { date: 0.95 } }, "2026-12-01");
    expect(out.fields.date).toBe("2026-12-14");
    expect(out.fields.date_printed).toBe("12/14/24");
    expect(out.confidence.date).toBe(0.5);
  });
  it("changes nothing when the year is fine", () => {
    const read = { fields: { date: "2026-12-14", date_printed: "12/14/26" }, confidence: { date: 0.95 } };
    expect(withBooksYear(read, "2026-12-01")).toBe(read);
  });
  it("labels the books month for the OCR prompt", () => {
    expect(booksMonthLabel("2026-11-01")).toBe("November 2026");
    expect(booksMonthLabel(null)).toBeNull();
  });
});
