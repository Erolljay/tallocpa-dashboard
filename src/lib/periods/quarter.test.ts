import { describe, expect, it } from "vitest";
import { alignsWithCalendar, calendarQuarterStart, firstQuarterOnOrAfter, nextQuarter, quarterDates, quarterLabel, quarterOf, taxableYearStart } from "./quarter";

describe("taxableYearStart", () => {
  it("is 1 January for a calendar year", () => {
    expect(taxableYearStart("2027-05-20", 12)).toBe("2027-01-01");
  });
  it("follows a fiscal year", () => {
    expect(taxableYearStart("2027-05-20", 6)).toBe("2026-07-01");
    expect(taxableYearStart("2027-07-01", 6)).toBe("2027-07-01");
    expect(taxableYearStart("2027-01-15", 1)).toBe("2026-02-01");
  });
});

describe("quarterOf", () => {
  it("gives calendar quarters for a calendar year", () => {
    expect(quarterOf("2027-02-14", 12)).toEqual({ n: 1, start: "2027-01-01", end: "2027-03-31", months: ["2027-01-01", "2027-02-01", "2027-03-01"] });
    expect(quarterOf("2027-12-31", 12)).toMatchObject({ n: 4, start: "2027-10-01", end: "2027-12-31" });
  });
  it("counts from the start of a fiscal year", () => {
    expect(quarterOf("2027-08-10", 6)).toMatchObject({ n: 1, start: "2027-07-01", end: "2027-09-30" });
    expect(quarterOf("2027-06-30", 6)).toMatchObject({ n: 4, start: "2027-04-01", end: "2027-06-30" });
  });
  it("handles a year end that is off the calendar quarters", () => {
    // Year ends in January: quarters are Feb–Apr, May–Jul, Aug–Oct, Nov–Jan.
    expect(quarterOf("2027-01-20", 1)).toMatchObject({ n: 4, start: "2026-11-01", end: "2027-01-31" });
    expect(quarterOf("2027-02-01", 1)).toMatchObject({ n: 1, start: "2027-02-01", end: "2027-04-30" });
  });
});

describe("nextQuarter and firstQuarterOnOrAfter", () => {
  it("moves to the next quarter, across the year end", () => {
    expect(nextQuarter("2027-11-05", 12)).toMatchObject({ n: 1, start: "2028-01-01" });
  });
  it("finds the first quarter starting on or after a date", () => {
    expect(firstQuarterOnOrAfter("2027-01-01", 12).start).toBe("2027-01-01");
    expect(firstQuarterOnOrAfter("2027-01-01", 6).start).toBe("2027-01-01");
    expect(firstQuarterOnOrAfter("2027-01-01", 1).start).toBe("2027-02-01");
    expect(firstQuarterOnOrAfter("2027-01-01", 11).start).toBe("2027-03-01");
  });
});

describe("calendar quarters", () => {
  it("knows which year ends line up with them", () => {
    expect([3, 6, 9, 12].every(alignsWithCalendar)).toBe(true);
    expect([1, 2, 4, 11].some(alignsWithCalendar)).toBe(false);
  });
  it("gives the calendar quarter of a date", () => {
    expect(calendarQuarterStart("2027-05-31")).toBe("2027-04-01");
    expect(calendarQuarterStart("2027-12-01")).toBe("2027-10-01");
  });
});

describe("quarterDates and quarterLabel", () => {
  it("puts the cutoff on the 10th and the close target on the 15th of the next month", () => {
    expect(quarterDates(quarterOf("2027-11-05", 12))).toEqual({ cutoff: "2028-01-10", closeTarget: "2028-01-15" });
  });
  it("labels a quarter", () => {
    expect(quarterLabel(quarterOf("2027-02-14", 12))).toBe("Q1 · Jan–Mar 2027");
  });
});
