import { describe, expect, it } from "vitest";
import { monthChoices, nextCutoff, openMonth } from "./cutoff";

describe("document cutoff", () => {
  it("keeps last month open until its cutoff day", () => {
    expect(openMonth("2026-12-05", 5)).toBe("2026-11-01");
    expect(openMonth("2026-12-06", 5)).toBe("2026-12-01");
    expect(openMonth("2027-01-03", 5)).toBe("2026-12-01");
  });
  it("counts the days to the open month's cutoff", () => {
    expect(nextCutoff("2026-12-01", 5)).toEqual({ month: "2026-11-01", cutoff: "2026-12-05", daysLeft: 4 });
    expect(nextCutoff("2026-12-05", 5)).toEqual({ month: "2026-11-01", cutoff: "2026-12-05", daysLeft: 0 });
    expect(nextCutoff("2026-12-20", 10)).toEqual({ month: "2026-12-01", cutoff: "2027-01-10", daysLeft: 21 });
  });
  it("offers this month and earlier ones", () => {
    expect(monthChoices("2027-01-15", 3)).toEqual(["2027-01-01", "2026-12-01", "2026-11-01"]);
  });
});

describe("quarterChoices", () => {
  const q1 = { start: "2027-01-01", end: "2027-03-31" };
  it("offers the months of the open quarter that have started, newest first", async () => {
    const { quarterChoices } = await import("./cutoff");
    const c = quarterChoices("2027-02-14", q1, "2027-01-01");
    expect(c.months.slice(0, 2)).toEqual(["2027-02-01", "2027-01-01"]);
    expect(c.defaultMonth).toBe("2027-02-01");
    expect(c.groups["2026-12-01"]).toBe("monthly");
  });
  it("holds the months after the quarter until it is closed", async () => {
    const { quarterChoices } = await import("./cutoff");
    const c = quarterChoices("2027-04-20", q1, "2027-01-01");
    expect(c.months.slice(0, 4)).toEqual(["2027-03-01", "2027-02-01", "2027-01-01", "2027-04-01"]);
    expect(c.groups["2027-04-01"]).toBe("held");
    expect(c.defaultMonth).toBe("2027-03-01");
  });
  it("marks the quarter before as closed once it is in the quarterly close", async () => {
    const { quarterChoices } = await import("./cutoff");
    const c = quarterChoices("2027-05-03", { start: "2027-04-01", end: "2027-06-30" }, "2027-01-01");
    expect(c.groups["2027-03-01"]).toBe("closed");
    expect(c.months).toEqual(["2027-05-01", "2027-04-01", "2027-03-01", "2027-02-01", "2027-01-01"]);
  });
});

describe("intakeMonth (upload link and Telegram)", () => {
  const q4 = { start: "2026-10-01", end: "2026-12-31" };
  const q1 = { start: "2027-01-01", end: "2027-03-31" };
  it("is the open month before the quarterly close applies", async () => {
    const { intakeMonth } = await import("./cutoff");
    expect(intakeMonth("2026-12-01", 5, null)).toBe("2026-11-01");
  });
  it("stays the open month inside the open quarter, and after it", async () => {
    const { intakeMonth } = await import("./cutoff");
    expect(intakeMonth("2026-12-01", 5, q4)).toBe("2026-11-01");
    expect(intakeMonth("2027-01-04", 5, q4)).toBe("2026-12-01");
    expect(intakeMonth("2027-02-20", 5, q4)).toBe("2027-02-01");
  });
  it("never falls in a quarter already closed", async () => {
    const { intakeMonth } = await import("./cutoff");
    // The firm closed October to December on 3 January; the open month would still be December.
    expect(intakeMonth("2027-01-04", 5, q1)).toBe("2027-01-01");
  });
});

describe("staffMonthChoices (Telegram month buttons)", () => {
  it("offers this month and the three before it without a quarter", async () => {
    const { staffMonthChoices } = await import("./cutoff");
    expect(staffMonthChoices("2026-12-01", null)).toEqual(["2026-12-01", "2026-11-01", "2026-10-01", "2026-09-01"]);
  });
  it("puts the open quarter's started months first", async () => {
    const { staffMonthChoices } = await import("./cutoff");
    const q4 = { start: "2026-10-01", end: "2026-12-31" };
    expect(staffMonthChoices("2026-12-01", q4)).toEqual(["2026-12-01", "2026-11-01", "2026-10-01", "2026-09-01"]);
    expect(staffMonthChoices("2026-11-15", q4)).toEqual(["2026-11-01", "2026-10-01", "2026-09-01", "2026-08-01"]);
    // The quarter is not closed yet in February: its months come before the newer ones.
    expect(staffMonthChoices("2027-02-10", q4)).toEqual(["2026-12-01", "2026-11-01", "2026-10-01", "2027-02-01", "2027-01-01"]);
  });
});
