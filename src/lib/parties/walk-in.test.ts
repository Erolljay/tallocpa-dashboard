import { describe, expect, it } from "vitest";
import { isWalkIn, WALK_IN_NAME } from "./walk-in";

describe("isWalkIn", () => {
  it("is the walk-in name with no TIN, in any letter case", () => {
    expect(isWalkIn(WALK_IN_NAME, null)).toBe(true);
    expect(isWalkIn(" walk-in / various customers ", "")).toBe(true);
  });
  it("is not a named customer, nor the walk-in name with a TIN", () => {
    expect(isWalkIn("Customer One Corp.", null)).toBe(false);
    expect(isWalkIn(WALK_IN_NAME, "123-456-789")).toBe(false);
    expect(isWalkIn(null, null)).toBe(false);
  });
});
