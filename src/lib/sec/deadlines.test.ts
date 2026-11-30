import { describe, expect, it } from "vitest";
import {
  buildSecDeadlineRows,
  computeAfs,
  computeGis,
  describeMeetingRule,
  lastDigit,
  meetingDateFor,
  meetingRuleError,
  meetingRuleOf,
  NOT_HELD_FLAG,
  opensOn,
  SET_MEETING_PROMPT,
  shouldAutoOpen,
  type AfsSchedule,
} from "./deadlines";

const NONE = new Set<string>();

describe("the by-laws meeting date", () => {
  it("a fixed date", () => {
    expect(meetingDateFor({ kind: "fixed", month: 5, day: 15 }, 2027)).toBe("2027-05-15");
  });

  it("29 February in a leap year, and the 28th in other years", () => {
    expect(meetingDateFor({ kind: "fixed", month: 2, day: 29 }, 2028)).toBe("2028-02-29");
    expect(meetingDateFor({ kind: "fixed", month: 2, day: 29 }, 2027)).toBe("2027-02-28");
    expect(describeMeetingRule({ kind: "fixed", month: 2, day: 29 })).toMatch(/28 February in other years/);
  });

  it("the nth weekday of a month", () => {
    // May 2027 starts on a Saturday.
    expect(meetingDateFor({ kind: "rule", month: 5, nth: 2, weekday: 2 }, 2027)).toBe("2027-05-11");
    expect(meetingDateFor({ kind: "rule", month: 5, nth: 1, weekday: 6 }, 2027)).toBe("2027-05-01");
    expect(meetingDateFor({ kind: "rule", month: 5, nth: 4, weekday: 5 }, 2027)).toBe("2027-05-28");
    expect(describeMeetingRule({ kind: "rule", month: 5, nth: 2, weekday: 2 })).toBe("Second Tuesday of May");
  });

  it("the last weekday of a month, leap February included", () => {
    expect(meetingDateFor({ kind: "rule", month: 4, nth: -1, weekday: 5 }, 2027)).toBe("2027-04-30");
    expect(meetingDateFor({ kind: "rule", month: 4, nth: -1, weekday: 1 }, 2027)).toBe("2027-04-26");
    // 29 February 2028 is a Tuesday.
    expect(meetingDateFor({ kind: "rule", month: 2, nth: -1, weekday: 2 }, 2028)).toBe("2028-02-29");
    expect(meetingDateFor({ kind: "rule", month: 2, nth: -1, weekday: 2 }, 2027)).toBe("2027-02-23");
    expect(describeMeetingRule({ kind: "rule", month: 4, nth: -1, weekday: 5 })).toBe("Last Friday of April");
  });

  it("validates the rule", () => {
    expect(meetingRuleError({ kind: "fixed", month: 4, day: 31 })).toMatch(/between 1 and 30/);
    expect(meetingRuleError({ kind: "fixed", month: 2, day: 29 })).toBeNull();
    expect(meetingRuleError({ kind: "fixed", month: 13, day: 1 })).toMatch(/month/);
    expect(meetingRuleError({ kind: "rule", month: 5, nth: 5 as never, weekday: 2 })).toMatch(/first, second/);
    expect(meetingRuleOf({ meeting_kind: "rule", meeting_month: 5, meeting_day: null, meeting_nth: -1, meeting_weekday: 3 })).toEqual({ kind: "rule", month: 5, nth: -1, weekday: 3 });
    expect(meetingRuleOf({ meeting_kind: null, meeting_month: null, meeting_day: null, meeting_nth: null, meeting_weekday: null })).toBeNull();
  });
});

describe("the GIS due date", () => {
  const rule = { kind: "rule", month: 5, nth: 2, weekday: 2 } as const; // 11 May 2027

  it("is 30 days after the by-laws meeting", () => {
    const g = computeGis(rule, null, 2027, NONE);
    expect(g).toMatchObject({ dueOn: "2027-06-10", lastDay: "2027-06-10", meetingOn: "2027-05-11", flag: null, missing: null });
    expect(g.basis).toMatch(/by the by-laws \(Second Tuesday of May\) \+ 30 days = 2027-06-10/);
  });

  it("rolls past a weekend and a holiday, and says so", () => {
    // 15 May 2027 + 30 = 14 June 2027, a Monday; make it a holiday → Tuesday.
    const g = computeGis({ kind: "fixed", month: 5, day: 15 }, null, 2027, new Set(["2027-06-14"]));
    expect(g).toMatchObject({ dueOn: "2027-06-15", lastDay: "2027-06-14" });
    expect(g.basis).toMatch(/falls on a holiday; moved to the next working day, 2027-06-15/);
    // 13 May 2027 + 30 = 12 June 2027, a Saturday → Monday 14 June.
    const w = computeGis({ kind: "fixed", month: 5, day: 13 }, null, 2027, NONE);
    expect(w).toMatchObject({ dueOn: "2027-06-14", lastDay: "2027-06-12" });
    expect(w.basis).toMatch(/Saturday or Sunday/);
  });

  it("uses the actual meeting date when recorded", () => {
    expect(computeGis(rule, { held: true, actualOn: "2027-05-20" }, 2027, NONE)).toMatchObject({ dueOn: "2027-06-21", lastDay: "2027-06-19", meetingOn: "2027-05-20", flag: null });
    // Even without a by-laws date.
    expect(computeGis(null, { held: true, actualOn: "2027-05-20" }, 2027, NONE).dueOn).toBe("2027-06-21");
  });

  it("a meeting not held: still 30 days after the by-laws date, flagged", () => {
    const g = computeGis(rule, { held: false, actualOn: null }, 2027, NONE);
    expect(g).toMatchObject({ dueOn: "2027-06-10", flag: NOT_HELD_FLAG });
    expect(g.basis).toMatch(/not held/);
  });

  it("no by-laws date: no computed date, and the prompt", () => {
    expect(computeGis(null, null, 2027, NONE)).toMatchObject({ dueOn: null, missing: SET_MEETING_PROMPT });
  });
});

describe("the AFS due date", () => {
  const schedule: AfsSchedule = {
    year: 2027,
    dueDates: ["2027-05-03", "2027-05-04", "2027-05-05", "2027-05-06", "2027-05-07", "2027-05-10", "2027-05-11", "2027-05-12", "2027-05-13", "2027-05-14"],
    approved: true,
    source: "SEC notice for 2027",
  };

  it("reads the last digit of the SEC registration number", () => {
    expect(lastDigit("CS201912345")).toBe(5);
    expect(lastDigit("A-2000-0010")).toBe(0);
    expect(lastDigit("CS2019-123A")).toBe(3);
    expect(lastDigit("ABC")).toBeNull();
  });

  it("is the approved schedule's date for that digit", () => {
    const a = computeAfs("CS201912345", schedule, 2027, NONE);
    expect(a).toMatchObject({ dueOn: "2027-05-10", lastDay: "2027-05-10", missing: null });
    expect(a.basis).toMatch(/ends in 5: 2027-05-10 by the SEC AFS filing schedule for 2027/);
  });

  it("rolls past a holiday", () => {
    expect(computeAfs("CS0000000001", schedule, 2027, new Set(["2027-05-04"])).dueOn).toBe("2027-05-05");
  });

  it("no computed date without an approved schedule or a registration number", () => {
    expect(computeAfs("CS201912345", null, 2027, NONE).missing).toMatch(/No SEC AFS filing schedule for 2027/);
    expect(computeAfs("CS201912345", { ...schedule, approved: false }, 2027, NONE).missing).toMatch(/not approved by the Owner/);
    expect(computeAfs(null, schedule, 2027, NONE).missing).toMatch(/Enter the SEC registration number/);
    expect(computeAfs("ABC", schedule, 2027, NONE).missing).toMatch(/no digit/);
  });
});

describe("the stored rows and the case auto-open", () => {
  it("builds GIS and AFS rows for current SEC registrants only", () => {
    const rows = buildSecDeadlineRows({
      clients: [
        { id: "a", taxpayer_type: "corporation", status: "active" },
        { id: "b", taxpayer_type: "individual", status: "active" },
        { id: "c", taxpayer_type: "partnership", status: "inactive" },
      ],
      profiles: [{ client_id: "a", sec_registration_no: "CS1", meeting_kind: "fixed", meeting_month: 5, meeting_day: 15, meeting_nth: null, meeting_weekday: null, bylaws_reference: null }],
      meetings: [{ client_id: "a", year: 2028, held: false, actual_meeting_on: null }],
      schedules: [],
      holidays: NONE,
      years: [2027, 2028],
    });
    expect(rows.map((r) => `${r.client_id} ${r.year} ${r.kind} ${r.due_on ?? "-"} ${r.flag ?? ""}`.trim())).toEqual([
      "a 2027 gis 2027-06-14",
      "a 2027 afs -",
      `a 2028 gis 2028-06-14 ${NOT_HELD_FLAG}`,
      "a 2028 afs -",
    ]);
  });

  it("opens the year's case 45 days before the GIS due date", () => {
    expect(opensOn("2027-06-14")).toBe("2027-04-30");
    expect(shouldAutoOpen("2027-06-14", "2027-04-29")).toBe(false);
    expect(shouldAutoOpen("2027-06-14", "2027-04-30")).toBe(true);
  });
});
