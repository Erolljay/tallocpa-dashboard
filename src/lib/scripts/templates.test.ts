import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ANSWER, prefillMinutes, questionOutline, sectionName } from "./prefill";
import { DISCOVERY_TEMPLATE_MD, KICKOFF_TEMPLATE_MD } from "./template-text";
import { DISCOVERY_TEMPLATE, KICKOFF_TEMPLATE, placeholders, plainText, questionCount, questionsFromRow, scriptQuestions, templateVersion } from "./templates";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const doc = (f: string) => readFileSync(path.join(ROOT, "docs/templates", f), "utf8");

describe("the call script templates", () => {
  it("are the docs/templates files, byte for byte", () => {
    expect(DISCOVERY_TEMPLATE_MD).toBe(doc("discovery-call-script.md"));
    expect(KICKOFF_TEMPLATE_MD).toBe(doc("onboarding-kickoff-agenda.md"));
    expect(DISCOVERY_TEMPLATE.markdown).toBe(DISCOVERY_TEMPLATE_MD);
    expect(KICKOFF_TEMPLATE.markdown).toBe(KICKOFF_TEMPLATE_MD);
  });

  it("name their version", () => {
    expect(DISCOVERY_TEMPLATE.version).toBe("v1");
    expect(KICKOFF_TEMPLATE.version).toBe("v1.1");
    expect(templateVersion("Template V2.1 (1 Jan 2027)")).toBe("v2.1");
    expect(templateVersion("no version")).toBeNull();
  });

  it("reads the discovery script's questions by numbered section, leaving out the before and after lists", () => {
    const s = DISCOVERY_TEMPLATE.sections;
    expect(s.map((x) => x.section)).toEqual([
      "1. Opening (2 minutes)", "2. The business (10 minutes)", "3. Registration (5 minutes)", "4. Current compliance (8 minutes)",
      "5. Records and systems (5 minutes)", "6. Industry questions — [industry]", "7. What you need from us (5 minutes)", "8. How we work (3 minutes)", "9. Close (2 minutes)",
    ]);
    expect(s.map((x) => x.questions.length)).toEqual([0, 7, 6, 6, 3, 3, 5, 0, 3]);
    expect(s[1].questions[0]).toBe("What do you sell or what service do you provide? Since when?");
    // Continuation lines are joined, emphasis removed, brackets kept.
    expect(s[3].questions[2]).toBe("Any BIR letters or notices — LOA / eLA, TVN, Notice of Discrepancy, PAN, FAN? Any open penalties or compromise?");
    expect(s[2].questions[2]).toBe("VAT or non-VAT? (Brief assumes: [assumption] — confirm.)");
    expect(s[5].questions[0]).toMatch(/^Retail \/ trading: inventory count/);
    // What to say and the notes are not questions.
    expect(s.flatMap((x) => x.questions).some((q) => /Good \[morning|Do not give tax advice|Hiligaynon|Read the Prospect Brief/.test(q))).toBe(false);
    expect(questionCount(s)).toBe(33);
  });

  it("reads the kick-off agenda's questions, checklist items included", () => {
    const s = KICKOFF_TEMPLATE.sections;
    expect(s).toHaveLength(10);
    expect(s[5].section).toBe("6. Documents to send (10 minutes)");
    expect(s[5].questions[0]).toBe("[list: COR, permits, registered invoice samples, last returns and proofs of payment, 2307s, BIR notices, bank statements, …]");
    expect(s[7].questions).toEqual(["[e.g. VAT registration if approaching the threshold, books type change, who signs returns, authority for the firm to act — SPA or Secretary's Certificate]"]);
    expect(s[9].questions).toEqual(["Read back the action list: who · what · by when.", "Next touchpoint: [date]."]);
    expect(s[8].questions[1]).toMatch(/^Maker and approver: /);
    expect(questionCount(s)).toBe(28);
  });

  it("lists the bracketed parts still to fill, once each, without checkboxes or the notes above the script", () => {
    expect(DISCOVERY_TEMPLATE.placeholders).toEqual([
      "[industry]", "[morning/afternoon]", "[contact name]", "[your name]", "[locations found]", "[assumption]", "[cutoff day — default 5th]", "[n]",
      "[COR, latest returns filed, BIR notices if any, permits — from the playbook]",
    ]);
    expect(KICKOFF_TEMPLATE.placeholders).toContain("[month/year]");
    expect(KICKOFF_TEMPLATE.placeholders).toContain("[list: COR, permits, registered invoice samples, last returns and proofs of payment, 2307s, BIR notices, bank statements, …]");
    expect(KICKOFF_TEMPLATE.placeholders).not.toContain("[ ]");
    expect(placeholders("- [ ] done\n- [x] also\nSee [the site](https://example.com) and [name].")).toEqual(["[name]"]);
    // A filled script has none left.
    expect(placeholders("Good morning, Mr. Tan. This is Ana of Tallo CPA.")).toEqual([]);
  });

  it("parses a filled script the same way", () => {
    const filled = "## 1. The business\n\n1. What do you sell?\n2. Since when?\n   (Brief says: 2019.)\n\n> Say hello.\n\n## 2. Retail\n\n- **Inventory:** count monthly?\n";
    expect(scriptQuestions(filled)).toEqual([
      { section: "1. The business", questions: ["What do you sell?", "Since when? (Brief says: 2019.)"] },
      { section: "2. Retail", questions: ["Inventory: count monthly?"] },
    ]);
    expect(plainText("**a** and *b* (*c*)")).toBe("a and b (c)");
  });

  it("reads a stored questions column, tolerating anything odd", () => {
    expect(questionsFromRow([{ section: "1. A", questions: ["q", 3, ""] }, { section: "" }, null, "x"])).toEqual([{ section: "1. A", questions: ["q"] }]);
    expect(questionsFromRow(null)).toEqual([]);
  });
});

describe("pre-filling the minutes from a script", () => {
  it("puts every question in the source text with a blank answer, in the agenda's order", () => {
    const outline = questionOutline(KICKOFF_TEMPLATE.sections);
    expect(outline.startsWith("## 1. Welcome and team (5 minutes)\n- Introduce the Owner")).toBe(true);
    expect(outline.split(`${ANSWER} `).length - 1).toBe(questionCount(KICKOFF_TEMPLATE.sections));
    // A section with no question still gets its heading and one blank.
    expect(questionOutline([{ section: "1. Opening", questions: [] }])).toBe(`## 1. Opening\n${ANSWER} `);
  });

  it("maps the documents and decisions sections to their minutes fields, answers blank, and leaves the rest empty", () => {
    const m = prefillMinutes("kickoff", KICKOFF_TEMPLATE.sections, "2026-12-01");
    expect(m.held_on).toBe("2026-12-01");
    expect(m.title).toBe("Kick-off meeting");
    expect(m.minutes.purpose).toBe("Onboarding kick-off meeting, following the kick-off agenda.");
    expect(m.minutes.documents_noted.split("\n")).toEqual(KICKOFF_TEMPLATE.sections[5].questions.map((q) => `- ${q}: `));
    expect(m.minutes.decisions).toBe(`- ${KICKOFF_TEMPLATE.sections[7].questions[0]}: `);
    expect(m.minutes.client_asked).toBe("");
    expect(m.minutes.new_information).toBe("");
    expect(m.minutes.action_items).toEqual([]);
    expect(m.recording_consent).toBe("not_recorded");
    expect(m.source_text).toBe(questionOutline(KICKOFF_TEMPLATE.sections));
  });

  it("works for a discovery script, which has no documents or decisions section", () => {
    const m = prefillMinutes("discovery", DISCOVERY_TEMPLATE.sections, "2026-12-01");
    expect(m.title).toBe("Discovery call");
    expect(m.minutes.documents_noted).toBe("");
    expect(m.minutes.decisions).toBe("");
    expect(sectionName("6. Documents to send (10 minutes)")).toBe("Documents to send");
    expect(sectionName("6. Industry questions — Retail")).toBe("Industry questions — Retail");
  });
});
