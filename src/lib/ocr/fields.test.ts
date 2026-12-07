import { describe, expect, it } from "vitest";
import { normalizeFields, OCR_FIELDS, OCR_READ_FIELDS, parseWithholdingLines } from "./fields";

describe("withholding_lines (several ATCs on one invoice)", () => {
  it("is a field OCR never reads", () => {
    expect(OCR_FIELDS.find((f) => f.key === "withholding_lines")).toMatchObject({ kind: "json", ocr: false });
    expect(OCR_READ_FIELDS.some((f) => f.key === "withholding_lines")).toBe(false);
  });

  it("normalizes the rows; the withholding is their sum and the ATC the first row's", () => {
    const f = normalizeFields({ withholding_lines: '[{"atc":"wc158","amount":"1,000"},{"atc":" WC160 ","amount":200.5}]', withholding: "5.00", atc: "WI010" });
    expect(f.withholding_lines).toBe('[{"atc":"WC158","amount":"1000.00"},{"atc":"WC160","amount":"200.50"}]');
    expect(f.withholding).toBe("1200.50");
    expect(f.atc).toBe("WC158");
  });

  it("drops it when it does not read, keeping the single ATC and amount", () => {
    for (const bad of ["not json", "[]", '[{"atc":"WC158"}]', '[{"atc":"WC158","amount":"0"}]', '[{"atc":"","amount":"10"}]', '{"atc":"WC158","amount":"10"}']) {
      const f = normalizeFields({ withholding_lines: bad, withholding: "20", atc: "WC160" });
      expect(f.withholding_lines).toBeNull();
      expect(f.withholding).toBe("20.00");
      expect(f.atc).toBe("WC160");
    }
  });

  it("keeps one row with an amount", () => {
    expect(parseWithholdingLines([{ atc: "WC158", amount: "20" }])).toEqual([{ atc: "WC158", amount: "20.00" }]);
    expect(normalizeFields({ withholding_lines: '[{"atc":"WC158","amount":"20"}]' })).toMatchObject({ withholding: "20.00", atc: "WC158" });
  });
});
