import { describe, expect, it } from "vitest";
import { dayOf, vatRegisteredIn } from "./vat-windows";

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
