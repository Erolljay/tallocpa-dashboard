import { describe, expect, it } from "vitest";
import { citationChanges, citationsText, diffLines, hasPendingDraft, isPlaybookSection, parseCitations, PLAYBOOK_SECTIONS, reviewState, SECTION_LABEL } from "./sections";

describe("playbook sections", () => {
  it("has the six sections of the plan, each with a label", () => {
    expect(PLAYBOOK_SECTIONS).toEqual(["how_it_runs", "coa_template", "best_practice", "tax_points", "audit_findings", "documents_to_ask"]);
    for (const s of PLAYBOOK_SECTIONS) expect(SECTION_LABEL[s].length).toBeGreaterThan(3);
    expect(isPlaybookSection("tax_points")).toBe(true);
    expect(isPlaybookSection("taxes")).toBe(false);
  });
});

describe("parseCitations", () => {
  it("reads one citation per line: source | link | valid as of", () => {
    const r = parseCitations("RR No. 3-2024 | https://bir-cdn.bir.gov.ph/BIR/pdf/RR%203-2024.pdf | 2026-11-30\n\n  NIRC Sec. 109 |  | 2026-11-01 ");
    expect(r).toEqual({
      value: [
        { source: "RR No. 3-2024", url: "https://bir-cdn.bir.gov.ph/BIR/pdf/RR%203-2024.pdf", valid_as_of: "2026-11-30" },
        { source: "NIRC Sec. 109", url: "", valid_as_of: "2026-11-01" },
      ],
    });
    expect(parseCitations("")).toEqual({ value: [] });
  });

  it("refuses a missing source, a bad link or a missing or impossible date", () => {
    expect(parseCitations(" | https://x.invalid | 2026-11-30")).toMatchObject({ error: expect.stringMatching(/Citation 1: name the source/) });
    expect(parseCitations("RR 3-2024 | ftp://x | 2026-11-30")).toMatchObject({ error: expect.stringMatching(/http/) });
    expect(parseCitations("RR 3-2024 | | 30 Nov 2026")).toMatchObject({ error: expect.stringMatching(/YYYY-MM-DD/) });
    expect(parseCitations("RR 3-2024 | | 2026-02-30")).toMatchObject({ error: expect.stringMatching(/YYYY-MM-DD/) });
    expect(parseCitations("RR 3-2024 | 2026-11-30")).toMatchObject({ error: expect.stringMatching(/source \| link \| valid as of/) });
  });

  it("round-trips through the editing text", () => {
    const text = "RR No. 3-2024 | https://bir.gov.ph/x | 2026-11-30\nNIRC Sec. 109 |  | 2026-11-01";
    const parsed = parseCitations(text);
    if (!("value" in parsed)) throw new Error(parsed.error);
    expect(parseCitations(citationsText(parsed.value))).toEqual(parsed);
  });
});

describe("reviewState", () => {
  it("is none before approval, ok far ahead, soon within 30 days, overdue once past", () => {
    expect(reviewState(null, "2026-11-30")).toBe("none");
    expect(reviewState("2027-11-30", "2026-11-30")).toBe("ok");
    expect(reviewState("2026-12-30", "2026-11-30")).toBe("soon");
    expect(reviewState("2026-11-30", "2026-11-30")).toBe("soon");
    expect(reviewState("2026-11-29", "2026-11-30")).toBe("overdue");
  });

  it("shows the difference only when a draft waits on an approved text", () => {
    expect(hasPendingDraft({ status: "draft", approved_version: 2 })).toBe(true);
    expect(hasPendingDraft({ status: "draft", approved_version: null })).toBe(false);
    expect(hasPendingDraft({ status: "approved", approved_version: 2 })).toBe(false);
  });
});

describe("diffLines", () => {
  it("marks kept, removed and added lines in order", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "B" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
    expect(diffLines("same", "same")).toEqual([{ kind: "same", text: "same" }]);
    expect(diffLines("x\ny", "y").map((l) => l.kind)).toEqual(["removed", "same"]);
  });

  it("lists the citations added and removed", () => {
    const a = { source: "RR 3-2024", url: "", valid_as_of: "2026-01-01" };
    const b = { source: "RR 3-2024", url: "", valid_as_of: "2026-11-30" };
    expect(citationChanges([a], [b])).toEqual({ added: [b], removed: [a] });
    expect(citationChanges([a], [a])).toEqual({ added: [], removed: [] });
  });
});
