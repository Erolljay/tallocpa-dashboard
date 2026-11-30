import { describe, expect, it } from "vitest";
import { applyNonWorkingDayPolicy, computeEventDue, dueText, eventKindForNotice, holidaysFor } from "./case-deadlines";

const APPROVED = new Set(["rmo-22-2026", "rmo-01-2026", "rmo-06-2026", "rmc-14-2026", "rmo-05-2012"]);
const NONE = new Set<string>();

describe("audit-case due dates", () => {
  it("eLA records: 10 calendar days from receipt (RMO 22-2026 V(4)(a))", () => {
    // Monday 2 Nov 2026 + 10 = Thursday 12 Nov.
    const r = computeEventDue({ kind: "authority", authorityKind: "eLA", receivedOn: "2026-11-02" }, NONE, APPROVED);
    expect(r).toMatchObject({ manual: false, dueOn: "2026-11-12", ruleKey: "rmo-22-2026" });
    if (!r.manual) {
      expect(r.dueBasis).toMatch(/RMO 22-2026 V\(4\)\(a\)/);
      expect(r.dueBasis).toMatch(/Received 2026-11-02 \+ 10 days = 2026-11-12\.$/);
    }
  });

  it("First Notice: 10 days; PAN: 15 days; FAN and FLD: 30 days", () => {
    const due = (kind: "first_notice_records" | "pan" | "fan" | "fld") => computeEventDue({ kind, authorityKind: "eLA", receivedOn: "2026-11-02" }, NONE, APPROVED);
    expect(due("first_notice_records")).toMatchObject({ dueOn: "2026-11-12", ruleKey: "rmo-22-2026" });
    expect(due("pan")).toMatchObject({ dueOn: "2026-11-17", ruleKey: "rmo-22-2026" });
    expect(due("fan")).toMatchObject({ dueOn: "2026-12-02", ruleKey: "rmo-06-2026" });
    expect(due("fld")).toMatchObject({ dueOn: "2026-12-02", ruleKey: "rmo-06-2026" });
    const pan = due("pan");
    if (!pan.manual) expect(pan.dueBasis).toMatch(/fresh fifteen \(15\)-day/);
  });

  it("a last day on a weekend moves to the next working day, and the basis says so", () => {
    // Wednesday 4 Nov + 10 = Saturday 14 Nov → Monday 16 Nov.
    const r = computeEventDue({ kind: "authority", authorityKind: "eLA", receivedOn: "2026-11-04" }, NONE, APPROVED);
    expect(r).toMatchObject({ manual: false, dueOn: "2026-11-16" });
    if (!r.manual) expect(r.dueBasis).toMatch(/2026-11-14, falls on a Saturday or Sunday; moved to the next working day, 2026-11-16/);
  });

  it("a last day on a holiday (and a weekend after it) moves past both", () => {
    // PAN received 15 Nov + 15 = Monday 30 Nov (Bonifacio Day) → 1 Dec, also a holiday here → Wednesday 2 Dec.
    const r = computeEventDue({ kind: "pan", authorityKind: "eLA", receivedOn: "2026-11-15" }, new Set(["2026-11-30", "2026-12-01"]), APPROVED);
    expect(r).toMatchObject({ dueOn: "2026-12-02" });
    if (!r.manual) expect(r.dueBasis).toMatch(/falls on a holiday/);
    expect(applyNonWorkingDayPolicy("2026-11-14", NONE, "keep")).toEqual({ date: "2026-11-14", note: expect.stringMatching(/kept as is/) });
    expect(applyNonWorkingDayPolicy("2026-11-13", NONE)).toEqual({ date: "2026-11-13", note: null });
  });

  it("NoD and FDDA have no computed date: their rules are in an ON-HOLD card", () => {
    for (const kind of ["nod", "fdda"] as const) {
      const r = computeEventDue({ kind, authorityKind: "eLA", receivedOn: "2026-11-02" }, NONE, APPROVED);
      expect(r, kind).toMatchObject({ manual: true, reason: expect.stringMatching(/ON HOLD/) });
    }
    for (const kind of ["second_final_notice", "subpoena", "other"] as const) {
      expect(computeEventDue({ kind, authorityKind: "eLA", receivedOn: "2026-11-02" }, NONE, APPROVED).manual, kind).toBe(true);
    }
  });

  it("a TVN or Mission Order sets its own dates", () => {
    expect(computeEventDue({ kind: "authority", authorityKind: "TVN", receivedOn: "2026-11-02" }, NONE, APPROVED)).toMatchObject({ manual: true });
    expect(computeEventDue({ kind: "authority", authorityKind: "MO", receivedOn: "2026-11-02" }, NONE, APPROVED)).toMatchObject({ manual: true });
  });

  it("computes nothing from a card the Owner has not approved, or without the date received", () => {
    expect(computeEventDue({ kind: "pan", authorityKind: "eLA", receivedOn: "2026-11-02" }, NONE, new Set(["rmo-06-2026"]))).toMatchObject({ manual: true, reason: expect.stringMatching(/rmo-22-2026 is not approved/) });
    expect(computeEventDue({ kind: "pan", authorityKind: "eLA", receivedOn: null }, NONE, APPROVED)).toMatchObject({ manual: true });
  });

  it("the client's holidays: national ones and local ones of its RDO", () => {
    const rows = [
      { date: "2026-11-30", kind: "regular" },
      { date: "2026-08-25", kind: "local", rdo_codes: ["074"] },
      { date: "2026-10-12", kind: "local", rdo_codes: ["075"] },
    ];
    expect([...holidaysFor(rows, "74")].sort()).toEqual(["2026-08-25", "2026-11-30"]);
    expect([...holidaysFor(rows, null)]).toEqual(["2026-11-30"]);
  });

  it("maps BIR-mail notices to audit events", () => {
    expect(eventKindForNotice("loa")).toEqual({ kind: "authority", authorityKind: "eLA" });
    expect(eventKindForNotice("pan")).toEqual({ kind: "pan" });
    expect(eventKindForNotice("fld")).toEqual({ kind: "fld" });
    expect(eventKindForNotice("subpoena")).toEqual({ kind: "subpoena" });
    expect(eventKindForNotice("informal_conference")).toBeNull();
  });

  it("says how far a due date is", () => {
    expect(dueText("2026-11-30", "2026-11-30")).toBe("Due today");
    expect(dueText("2026-12-02", "2026-11-30")).toBe("Due in 2 days");
    expect(dueText("2026-11-29", "2026-11-30")).toBe("1 day overdue");
  });
});
