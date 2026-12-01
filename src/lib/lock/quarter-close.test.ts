import { describe, expect, it } from "vitest";
import { canTick, quarterActionFor, quarterBlocker, type QuarterRow } from "./quarter-close";

const row = (o: Partial<QuarterRow> = {}): QuarterRow => ({
  quarter_start: "2027-01-01", quarter_end: "2027-03-31", status: "open", months_locked: 0, waiting_documents: 0, checks_done: 7,
  cutoff: "2027-04-10", close_target: "2027-04-15", late: false,
  requested_by: null, requested_at: null, closed_by: null, closed_at: null, note: null, reopened_at: null, ...o,
});
const viewer = (o: Partial<{ owner: boolean; preparer: boolean; reviewer: boolean }> = {}) => ({ userId: "u", owner: false, preparer: false, reviewer: false, acting: false, ...o });

describe("quarterBlocker", () => {
  it("waits for the quarter to end, the Inbox and the checklist, in that order", () => {
    expect(quarterBlocker(row(), "2027-03-31")).toMatch(/not ended/);
    expect(quarterBlocker(row({ waiting_documents: 2 }), "2027-04-05")).toMatch(/2 documents still in the Inbox/);
    expect(quarterBlocker(row({ checks_done: 6 }), "2027-04-05")).toMatch(/1 checklist step not done/);
    expect(quarterBlocker(row(), "2027-04-05")).toBeNull();
  });
});

describe("quarterActionFor", () => {
  it("lets the preparer ask and the reviewer or the Owner close", () => {
    expect(quarterActionFor(row(), viewer({ preparer: true }), "2027-04-05")).toEqual({ kind: "request_close", disabled: null });
    expect(quarterActionFor(row(), viewer({ reviewer: true }), "2027-04-05")).toEqual({ kind: "close", disabled: null });
    expect(quarterActionFor(row({ status: "close_requested" }), viewer({ preparer: true }), "2027-04-05")).toBeNull();
    expect(quarterActionFor(row({ status: "reopened" }), viewer({ owner: true }), "2027-04-05")).toEqual({ kind: "close", disabled: null });
  });
  it("offers nothing on a closed quarter or one locked month by month", () => {
    expect(quarterActionFor(row({ status: "closed" }), viewer({ owner: true }), "2027-04-05")).toBeNull();
    expect(quarterActionFor(row({ status: "monthly" }), viewer({ owner: true }), "2027-04-05")).toBeNull();
  });
});

describe("canTick", () => {
  it("is for the client's staff while the quarter is not closed", () => {
    expect(canTick(row(), viewer({ preparer: true }))).toBe(true);
    expect(canTick(row({ status: "closed" }), viewer({ owner: true }))).toBe(false);
    expect(canTick(row(), viewer())).toBe(false);
  });
});
