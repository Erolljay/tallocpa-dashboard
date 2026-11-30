import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { approvalOf, cardKey, parseCard, verificationOf } from "./cards";
import { readmeRows } from "./readme";

const dir = path.resolve(import.meta.dirname, "../../../docs/bir-audit-rules");
const files = readdirSync(dir).filter((n) => n.endsWith(".md") && n !== "README.md").sort();

describe("BIR audit rule cards", () => {
  it("reads every card: 5 approved, 2 on hold (Q94)", () => {
    const cards = files.map((f) => ({ key: cardKey(f), ...parseCard(readFileSync(path.join(dir, f), "utf8")) }));
    expect(cards).toHaveLength(7);
    expect(cards.filter((c) => c.approval === "approved").map((c) => c.key).sort()).toEqual(["rmc-14-2026", "rmo-01-2026", "rmo-05-2012", "rmo-06-2026", "rmo-22-2026"]);
    expect(cards.filter((c) => c.approval === "on_hold").map((c) => c.key).sort()).toEqual(["nirc-203-222-prescription", "rr-12-1999-due-process"]);
    for (const c of cards) {
      expect(c.body, c.key).toMatch(/^# /);
      expect(c.verification, c.key).toBe(c.approval === "approved" ? "official" : "secondary");
    }
  });

  it("the README lists each card once, with its date, status and summary", () => {
    const rows = readmeRows(readFileSync(path.join(dir, "README.md"), "utf8"));
    expect(rows.map((r) => r.file).sort()).toEqual(files);
    for (const r of rows) expect(r.summary.length, r.file).toBeGreaterThan(20);
  });

  it("reads the approval and verification lines", () => {
    expect(approvalOf("APPROVED by the Owner, 30 Nov 2026")).toBe("approved");
    expect(approvalOf("ON HOLD — later")).toBe("on_hold");
    expect(approvalOf("DRAFT — awaiting Owner approval")).toBe("draft");
    expect(verificationOf("official text — https://x")).toBe("official");
    expect(verificationOf("secondary — web")).toBe("secondary");
  });

  it("refuses a file without frontmatter", () => {
    expect(() => parseCard("# No frontmatter")).toThrow(/frontmatter/);
  });
});
