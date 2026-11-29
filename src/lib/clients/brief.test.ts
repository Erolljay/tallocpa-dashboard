import { describe, expect, it } from "vitest";
import {
  auditHistoryText,
  auditSignal,
  BRIEF_SECTION_MAX,
  BRIEF_SECTIONS,
  benchmarkLineLabel,
  briefFromForm,
  briefFromRow,
  changedSections,
  EMPTY_BRIEF,
  groupBenchmarkLines,
  parseAuditFields,
  rateText,
  wholeYearsBetween,
} from "./brief";

describe("brief sections", () => {
  it("lists the seven staff-written sections in page order", () => {
    expect(BRIEF_SECTIONS.map((s) => s.title)).toEqual([
      "What they want from us",
      "The business",
      "How they work with us",
      "Chart of accounts notes",
      "Tax profile notes",
      "Watch-outs",
      "Decisions log",
    ]);
  });

  it("reads a row, empty where unwritten", () => {
    expect(briefFromRow(null)).toEqual(EMPTY_BRIEF);
    expect(briefFromRow({ wants: "VAT on time", business: null }).wants).toBe("VAT on time");
    expect(briefFromRow({ wants: "VAT on time", business: null }).business).toBe("");
  });

  it("reads the form, normalising line endings and trimming outer blank lines", () => {
    const form = new FormData();
    form.set("wants", "\r\n\r\n  - VAT on time\r\n  - No surprises  \n\n");
    const r = briefFromForm(form);
    expect("sections" in r && r.sections.wants).toBe("  - VAT on time\n  - No surprises");
    expect("sections" in r && r.sections.decisions).toBe("");
  });

  it("refuses a section over the limit", () => {
    const form = new FormData();
    form.set("watch_outs", "x".repeat(BRIEF_SECTION_MAX + 1));
    expect(briefFromForm(form)).toEqual({ error: "Watch-outs is too long (20,000 characters at most)." });
  });

  it("finds the changed sections", () => {
    expect(changedSections(EMPTY_BRIEF, { ...EMPTY_BRIEF, business: "Hardware store", decisions: "x" })).toEqual(["business", "decisions"]);
    expect(changedSections(EMPTY_BRIEF, EMPTY_BRIEF)).toEqual([]);
  });
});

describe("audit history", () => {
  it("describes the history", () => {
    expect(auditHistoryText("audited", 2019)).toBe("Audited, last in 2019");
    expect(auditHistoryText("never_audited", null)).toBe("Never audited");
    expect(auditHistoryText("unknown", null)).toBe("Not recorded");
  });

  it("counts completed years only", () => {
    expect(wholeYearsBetween("2020-12-01", "2026-11-29")).toBe(5);
    expect(wholeYearsBetween("2020-11-29", "2026-11-29")).toBe(6);
    expect(wholeYearsBetween("2027-01-01", "2026-11-29")).toBe(0);
  });

  it("flags more than 5 years in operation and never audited", () => {
    const today = "2026-11-29";
    expect(auditSignal({ history: "never_audited", lastAuditedYear: null, registeredOn: "2019-03-01", today })).toEqual({
      tone: "waiting",
      text: "More than 5 years in operation (7) and never audited.",
    });
    expect(auditSignal({ history: "never_audited", lastAuditedYear: null, registeredOn: "2021-01-01", today }).tone).toBe("done");
    // Exactly five completed years is not "more than five".
    expect(auditSignal({ history: "never_audited", lastAuditedYear: null, registeredOn: "2021-11-29", today }).tone).toBe("done");
    expect(auditSignal({ history: "never_audited", lastAuditedYear: null, registeredOn: null, today }).tone).toBe("neutral");
  });

  it("flags a last audit more than 5 years ago", () => {
    const today = "2026-11-29";
    expect(auditSignal({ history: "audited", lastAuditedYear: 2019, registeredOn: null, today }).tone).toBe("waiting");
    expect(auditSignal({ history: "audited", lastAuditedYear: 2021, registeredOn: null, today })).toEqual({ tone: "done", text: "Last audited in 2021." });
    expect(auditSignal({ history: "unknown", lastAuditedYear: null, registeredOn: "2000-01-01", today }).tone).toBe("neutral");
  });

  it("parses the form: audited needs a year; other answers drop it", () => {
    expect(parseAuditFields("audited", "2019", 2026)).toEqual({ history: "audited", year: 2019 });
    expect(parseAuditFields("never_audited", "2019", 2026)).toEqual({ history: "never_audited", year: null });
    expect(parseAuditFields("", "", 2026)).toEqual({ history: "unknown", year: null });
    expect(parseAuditFields("audited", "", 2026)).toMatchObject({ field: "last_audited_year" });
    expect(parseAuditFields("audited", "2027", 2026)).toMatchObject({ field: "last_audited_year" });
    expect(parseAuditFields("audited", "19", 2026)).toMatchObject({ field: "last_audited_year" });
    expect(parseAuditFields("sometimes", "", 2026)).toMatchObject({ field: "audit_history" });
  });
});

describe("benchmarks", () => {
  it("labels a line and its rates as printed", () => {
    expect(benchmarkLineLabel({ row_no: 23, industry: "HARDWARE (NON-IND.)", psic: "5143/5234" })).toBe("23. HARDWARE (NON-IND.) · PSIC 5143/5234");
    expect(benchmarkLineLabel({ row_no: 16, industry: "GARMENTS - MANUFACTURING (NON-IND.)", psic: null })).toBe("16. GARMENTS - MANUFACTURING (NON-IND.)");
    expect(rateText("6.10")).toBe("6.10%");
    expect(rateText(null)).toBe("—");
  });

  it("puts the lines suggested for the client's industries first", () => {
    const lines = [{ id: "c", row_no: 7 }, { id: "a", row_no: 1 }, { id: "b", row_no: 23 }];
    expect(groupBenchmarkLines(lines, ["b", "c"])).toEqual({ suggested: [{ id: "c", row_no: 7 }, { id: "b", row_no: 23 }], others: [{ id: "a", row_no: 1 }] });
  });
});
