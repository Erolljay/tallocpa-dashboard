import { describe, expect, it } from "vitest";
import { DEADLINES, HOLIDAYS, deadlinesInMonth, nonWorkingReason, rollForward } from "./tax-calendar-2027";

const on = (code: string, date: string) => DEADLINES.filter((d) => d.code === code && d.date === date);

describe("BIR tax calendar 2027", () => {
  it("puts every deadline in 2027 on a working day", () => {
    for (const d of DEADLINES) {
      expect(d.date.startsWith("2027-")).toBe(true);
      expect(nonWorkingReason(d.date)).toBeNull();
    }
  });

  it("moves a Saturday or Sunday to Monday, and over holidays", () => {
    expect(rollForward("2027-01-31").date).toBe("2027-02-01");
    expect(rollForward("2027-01-30").date).toBe("2027-02-01");
    expect(rollForward("2027-10-31").date).toBe("2027-11-03"); // Sunday, All Saints', All Souls'
    expect(rollForward("2027-08-29").date).toBe("2027-08-31"); // Sunday, National Heroes Day
    expect(rollForward("2027-04-15").movedBecause).toEqual([]);
  });

  it("gives the dates we checked by hand", () => {
    expect(on("1604-C / 1604-F", "2027-02-01")).toHaveLength(1);
    expect(on("1604-E", "2027-03-01")).toHaveLength(1);
    expect(on("1701Q", "2027-05-17")).toHaveLength(1);
    expect(on("1702Q", "2027-08-31")).toHaveLength(1);
    expect(on("1601-EQ / 1601-FQ", "2027-11-03")).toHaveLength(1);
    expect(on("2550Q / 2551Q", "2027-04-26")).toHaveLength(1);
    expect(on("1601-C", "2027-01-15")).toHaveLength(1);
  });

  it("uses January 8 for December 2026 DST (RMC 122-2026)", () => {
    const jan = DEADLINES.find((d) => d.code === "2000 / 2000-OT" && d.period === "December 2026");
    expect(jan?.date).toBe("2027-01-08");
    expect(jan?.moved).toContain("RMC 122-2026");
  });

  it("explains every moved date", () => {
    for (const d of DEADLINES) expect(Boolean(d.moved)).toBe(d.date !== d.ruleDate);
  });

  it("has a deadline every month and no duplicates", () => {
    for (let m = 1; m <= 12; m++) expect(deadlinesInMonth(m).length).toBeGreaterThan(0);
    expect(new Set(DEADLINES.map((d) => d.key)).size).toBe(DEADLINES.length);
    expect(new Set(HOLIDAYS.map((h) => h.date)).size).toBe(HOLIDAYS.length);
  });
});
