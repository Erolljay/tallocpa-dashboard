import { describe, expect, it } from "vitest";
import { parseLineCorrection } from "./benchmark-lines";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const ok = { respondents: "25", model_pct: "56", gpr: "31.77", it_rate: "0.65", vat_rate: "3.87", confidence: "high", reason: "Checked against the scan: 3.87." };

describe("parseLineCorrection", () => {
  it("keeps the figures as printed", () => {
    expect(parseLineCorrection(form(ok))).toEqual({
      correction: { respondents: 25, modelPct: "56", gpr: "31.77", itRate: "0.65", vatRate: "3.87", confidence: "high", reason: "Checked against the scan: 3.87." },
    });
  });

  it("treats a blank figure as blank and drops a % sign", () => {
    const r = parseLineCorrection(form({ ...ok, respondents: "", model_pct: "", gpr: "31.77%" }));
    expect(r).toMatchObject({ correction: { respondents: null, modelPct: null, gpr: "31.77" } });
  });

  it("refuses rates outside 0–100, bad numbers, no confidence and no reason", () => {
    expect(parseLineCorrection(form({ ...ok, gpr: "101" }))).toEqual({ error: expect.stringMatching(/^GPR/) });
    expect(parseLineCorrection(form({ ...ok, vat_rate: "-1" }))).toEqual({ error: expect.stringMatching(/^VAT rate/) });
    expect(parseLineCorrection(form({ ...ok, it_rate: "1,13" }))).toEqual({ error: expect.stringMatching(/^IT rate/) });
    expect(parseLineCorrection(form({ ...ok, respondents: "2.5" }))).toEqual({ error: expect.stringMatching(/^Respondents/) });
    expect(parseLineCorrection(form({ ...ok, confidence: "" }))).toEqual({ error: "Choose the confidence." });
    expect(parseLineCorrection(form({ ...ok, reason: "  " }))).toEqual({ error: expect.stringMatching(/^Say what was corrected/) });
  });
});
