import { describe, expect, it } from "vitest";
import { dayOrdinal, inCutoffDays, ocrTiming } from "./timing";

const base = { nightly: true, source: "link", docType: "purchase_receipt", today: "2026-11-18", cutoffDay: 5, instantUntilDay: 10 };

describe("ocrTiming", () => {
  it("leaves a client's own uploads for the night's batch", () => {
    for (const source of ["portal", "link", "telegram"]) expect(ocrTiming({ ...base, source })).toBe("tonight");
  });

  it("reads at once during the cutoff days, the 1st to the 10th", () => {
    expect(ocrTiming({ ...base, today: "2026-12-01" })).toBe("now");
    expect(ocrTiming({ ...base, today: "2026-12-10" })).toBe("now");
    expect(ocrTiming({ ...base, today: "2026-12-11" })).toBe("tonight");
    // The Owner can set another last day in Settings.
    expect(ocrTiming({ ...base, today: "2026-12-08", instantUntilDay: 7 })).toBe("tonight");
    // A client whose own document cutoff is later keeps that longer window.
    expect(ocrTiming({ ...base, today: "2026-12-14", cutoffDay: 15 })).toBe("now");
  });

  it("reads staff and batch uploads and payroll at once, and everything when the batch is off", () => {
    expect(ocrTiming({ ...base, source: "staff" })).toBe("now");
    expect(ocrTiming({ ...base, source: "batch" })).toBe("now");
    expect(ocrTiming({ ...base, source: "email" })).toBe("now");
    expect(ocrTiming({ ...base, docType: "payroll" })).toBe("now");
    expect(ocrTiming({ ...base, nightly: false })).toBe("now");
  });

  it("counts the cutoff days from the 1st", () => {
    expect(inCutoffDays("2026-11-01", 5)).toBe(true);
    expect(inCutoffDays("2026-11-30", 5)).toBe(false);
  });
});

it("writes days as ordinals", () => {
  expect([1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 28].map(dayOrdinal)).toEqual(["1st", "2nd", "3rd", "4th", "10th", "11th", "12th", "13th", "21st", "22nd", "23rd", "28th"]);
});
