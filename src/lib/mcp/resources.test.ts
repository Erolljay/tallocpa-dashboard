import { describe, expect, it } from "vitest";
import { HOUSE_RULES, houseRulesFor, MARKETING_RULES } from "./resources";

describe("house rules", () => {
  it("are numbered 1 to 9 without gaps", () => {
    const numbers = [...HOUSE_RULES.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("carry the benchmark and audit-risk rule (SECOND-MEMORY §12.4)", () => {
    const rule = HOUSE_RULES.split("\n").find((l) => l.startsWith("8. "))!;
    expect(rule).toMatch(/keep the books correct and the explanations documented/);
    expect(rule).toMatch(/Never suggest changing sales, costs or entries to meet a benchmark or avoid a BIR audit trigger/);
    expect(rule).toMatch(/asking the client for the reason and the support, and recording the answer/);
  });

  it("go to every AI employee, Marketing with its own rules added", () => {
    expect(houseRulesFor({ department: "compliance" })).toBe(HOUSE_RULES);
    expect(houseRulesFor({ department: "marketing" })).toBe(`${HOUSE_RULES}\n\n${MARKETING_RULES}`);
  });
});
