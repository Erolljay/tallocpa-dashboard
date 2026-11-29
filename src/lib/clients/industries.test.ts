import { describe, expect, it } from "vitest";
import { industryName } from "./industries";

describe("industryName", () => {
  it("collapses spaces and trims", () => {
    expect(industryName("  Construction   services ")).toEqual({ value: "Construction services" });
  });

  it("refuses a blank or overlong name", () => {
    expect(industryName("   ")).toEqual({ error: "Enter the industry's name." });
    expect(industryName(null)).toEqual({ error: "Enter the industry's name." });
    expect(industryName("x".repeat(81))).toEqual({ error: "Keep the name to 80 characters." });
  });
});
