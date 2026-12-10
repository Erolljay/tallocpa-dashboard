import { describe, expect, it } from "vitest";
import { dayOf, vatRegisteredIn, vatWindowsFrom } from "./vat-windows";

describe("vatRegisteredIn", () => {
  const open = [{ start: "2025-01-01", end: null }];
  it("is VAT-registered on and after an open 2550Q's start, not before it", () => {
    expect(vatRegisteredIn(open, "2026-10-07")).toBe(true);
    expect(vatRegisteredIn(open, "2025-01-01")).toBe(true);
    // A misread year falls before the registration: the form shows one gross line.
    expect(vatRegisteredIn(open, "2024-10-07")).toBe(false);
  });
  it("respects an end date and several periods", () => {
    const w = [{ start: "2024-01-01", end: "2024-06-30" }, { start: "2025-01-01", end: null }];
    expect(vatRegisteredIn(w, "2024-06-30")).toBe(true);
    expect(vatRegisteredIn(w, "2024-09-01")).toBe(false);
    expect(vatRegisteredIn(w, "2025-03-01")).toBe(true);
    expect(vatRegisteredIn([], "2026-01-01")).toBe(false);
  });
});

describe("dayOf", () => {
  it("takes the day from a date or a document month, null otherwise", () => {
    expect(dayOf("2026-10-07")).toBe("2026-10-07");
    expect(dayOf("2026-10-01T00:00:00Z")).toBe("2026-10-01");
    expect(dayOf("")).toBeNull();
    expect(dayOf(null)).toBeNull();
    expect(dayOf("10/07/2026")).toBeNull();
  });
});

describe("vatWindowsFrom", () => {
  const tracked = [{ start_date: "2027-01-01", end_date: null }];
  it("uses the VAT-registered-since date, not the tracking start", () => {
    // Mateo: VAT since 2025, returns tracked from 2027; a 2026 receipt is VAT.
    const w = vatWindowsFrom("2025-01-01", tracked);
    expect(w).toEqual([{ start: "2025-01-01", end: null }]);
    expect(vatRegisteredIn(w, "2026-10-12")).toBe(true);
    expect(vatRegisteredIn(w, "2024-12-31")).toBe(false);
  });
  it("ends when every 2550Q obligation has ended", () => {
    const w = vatWindowsFrom("2025-01-01", [{ start_date: "2027-01-01", end_date: "2027-06-30" }]);
    expect(w).toEqual([{ start: "2025-01-01", end: "2027-06-30" }]);
    expect(vatRegisteredIn(w, "2027-07-01")).toBe(false);
    expect(vatWindowsFrom("2025-01-01", [])).toEqual([{ start: "2025-01-01", end: null }]);
  });
  it("falls back to the obligations' own dates when the date is not set", () => {
    expect(vatWindowsFrom(null, tracked)).toEqual([{ start: "2027-01-01", end: null }]);
    expect(vatRegisteredIn(vatWindowsFrom(null, tracked), "2026-10-12")).toBe(false);
  });
});
