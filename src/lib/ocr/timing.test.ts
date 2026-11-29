import { describe, expect, it } from "vitest";
import { inCutoffDays, ocrTiming } from "./timing";

const base = { nightly: true, source: "link", docType: "purchase_receipt", today: "2026-11-18", cutoffDay: 5 };

describe("ocrTiming", () => {
  it("leaves a client's own uploads for the night's batch", () => {
    for (const source of ["portal", "link", "telegram"]) expect(ocrTiming({ ...base, source })).toBe("tonight");
  });

  it("reads at once during the client's cutoff days", () => {
    expect(ocrTiming({ ...base, today: "2026-12-01" })).toBe("now");
    expect(ocrTiming({ ...base, today: "2026-12-05" })).toBe("now");
    expect(ocrTiming({ ...base, today: "2026-12-06" })).toBe("tonight");
    // A client with a later cutoff gets a longer window.
    expect(ocrTiming({ ...base, today: "2026-12-08", cutoffDay: 10 })).toBe("now");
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
