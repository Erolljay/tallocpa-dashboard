import { describe, expect, it } from "vitest";
import { scopeReason, scopeTerms } from "./scope";
import { FLAGGED, NOT_FLAGGED } from "./scope-corpus";

describe("the scope rule (§3, Q87)", () => {
  it.each(FLAGGED)("flags %j", (text, terms) => {
    expect(scopeTerms(text)).toEqual(terms);
  });

  it.each(NOT_FLAGGED)("does not flag %j", (text) => {
    expect(scopeTerms(text)).toEqual([]);
  });

  it("lists every term once, in list order", () => {
    expect(scopeTerms("The receiver told the court; the court and the receiver agreed. FRIA.")).toEqual(["court", "receiver", "FRIA"]);
  });

  it("flags a food court only alongside a real court", () => {
    expect(scopeTerms("Food court stall; the court hearing is Monday")).toEqual(["court"]);
  });

  it("states the reason as the database stores it", () => {
    expect(scopeReason("The receiver and the court")).toBe("Mentions: court, receiver");
    expect(scopeReason("Monthly VAT")).toBeNull();
    expect(scopeReason(null)).toBeNull();
  });
});
