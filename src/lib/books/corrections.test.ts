import { describe, expect, it } from "vitest";
import { historyLine, type HistoryEvent } from "./corrections";

const peso = (p: number) => `₱${p.toFixed(2)}`;
const ev = (e: Partial<HistoryEvent>): HistoryEvent => ({ at: "2026-12-10T01:00:00Z", actor: "Ana", event: "Posted", detail: null, amountBefore: null, amountAfter: null, ...e });

describe("historyLine", () => {
  it("shows the amount posted", () => {
    expect(historyLine(ev({ amountAfter: 1500 }), peso)).toBe("Posted by Ana (₱1500.00)");
  });
  it("shows an edit's reason and the old and new amounts", () => {
    expect(historyLine(ev({ event: "Edited", detail: "Wrong amount", amountBefore: 100, amountAfter: 80 }), peso)).toBe("Edited by Ana: Wrong amount (₱100.00 → ₱80.00)");
  });
  it("leaves out amounts that did not change", () => {
    expect(historyLine(ev({ event: "Edited", detail: "Wrong date", amountBefore: 100, amountAfter: 100 }), peso)).toBe("Edited by Ana: Wrong date");
  });
  it("tells a reversal request and its decision", () => {
    expect(historyLine(ev({ event: "Reversal rejected", actor: "Reviewer", detail: "Date it in May" }), peso)).toBe("Reversal rejected by Reviewer: Date it in May");
  });
});
