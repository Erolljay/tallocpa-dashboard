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
