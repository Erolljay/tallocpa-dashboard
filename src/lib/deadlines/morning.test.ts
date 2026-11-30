import { describe, expect, it } from "vitest";
import { ownerEmail, staffEmails } from "./morning";
import { riskOf, stepsFor } from "./safeguards";
import type { BoardRow } from "./safeguards-load";

const none = new Set<string>();
const steps = stepsFor({ dueDate: "2027-04-12", periodEnd: "2027-03-31", cutoffDay: 5, holidays: none });
const RHEA = { userId: "u-rhea", name: "Rhea S." };
const MARCO = { userId: "u-marco", name: "Marco R." };

function row(id: string, clientName: string, status: BoardRow["status"], documentsIn: boolean, today: string, team: Partial<Pick<BoardRow, "preparer" | "reviewer">> = {}): BoardRow {
  return {
    id, clientId: `c-${id}`, clientName, clientCode: "", form: "1601-C", periodLabel: "March 2027", periodEnd: "2027-03-31", dueDate: "2027-04-12", status, taxDue: null,
    preparer: RHEA, reviewer: MARCO, ...team, steps, risk: riskOf({ steps, status, documentsIn, today, holidays: none }),
  };
}

const today = "2027-04-07";
const board = [
  row("1", "Molo Bakeshop", "not_started", false, today), // critical: documents and preparing both late
  row("2", "Jaro Agri Supply", "prepared", true, today), // on track: review is due today
  row("3", "Lapaz Hardware", "not_started", true, today, { preparer: { userId: "u-joy", name: "Joy L." } }), // at risk: preparing late
];

describe("morning email", () => {
  it("gives the Owner the critical and overdue filings, the count at risk and the coverage gaps", () => {
    const e = ownerEmail(today, board, [{ clientId: "c9", clientName: "Oton Rice Mill", kind: "payroll_without_1601c", text: "Payroll was posted, but there is no 1601-C obligation." }], "https://os", "owner@x");
    expect(e?.subject).toBe("Deadlines: 1 critical or overdue, 1 coverage gap");
    expect(e?.bodyText).toContain("Critical · Molo Bakeshop · 1601-C March 2027 · due Apr 12 · next: Documents in (client, was due Apr 5) · waiting on the client");
    expect(e?.bodyText).toContain("1 more at risk");
    expect(e?.bodyText).toContain("- Oton Rice Mill: Payroll was posted, but there is no 1601-C obligation.");
    expect(e?.bodyText).not.toContain("Jaro Agri Supply");
  });

  it("sends the Owner nothing on a quiet morning", () => {
    expect(ownerEmail(today, [board[1]], [], "https://os", "owner@x")).toBeNull();
  });

  it("adds the BIR audit-case deadlines overdue or due within 7 days (docs/SECOND-MEMORY.md §12.3)", () => {
    const at = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const audit = [
      { caseId: "a1", clientId: "c1", clientName: "Jaro Hardware", taxableYear: 2025, label: "Reply to the PAN", dueOn: at(3) },
      { caseId: "a2", clientId: "c2", clientName: "Molo Builders", taxableYear: 2024, label: "Records for the eLA", dueOn: at(-1) },
      { caseId: "a3", clientId: "c3", clientName: "Later Inc.", taxableYear: 2024, label: "Protest the FAN", dueOn: at(20) },
    ];
    const e = ownerEmail(today, [board[1]], [], "https://os", "owner@x", audit);
    expect(e?.subject).toBe("Deadlines: 0 critical or overdue, 2 BIR audit deadlines");
    expect(e?.bodyText).toMatch(/Overdue since .* · Molo Builders · Records for the eLA \(TY 2024\)\n  https:\/\/os\/app\/clients\/c2\/audit/);
    expect(e?.bodyText).toContain("Jaro Hardware · Reply to the PAN (TY 2025)");
    expect(e?.bodyText.indexOf("Molo Builders")).toBeLessThan(e?.bodyText.indexOf("Jaro Hardware") ?? 0);
    expect(e?.bodyText).not.toContain("Later Inc.");
  });

  it("adds the SEC GIS and AFS not yet filed, overdue or due within 14 days (Q100)", () => {
    const at = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    const sec = [
      { clientId: "c1", clientName: "Jaro Hardware", year: 2027, label: "SEC – GIS", dueOn: at(10), flag: "Meeting not held — confirm with client" },
      { clientId: "c2", clientName: "Later Inc.", year: 2027, label: "SEC – AFS", dueOn: at(30), flag: null },
    ];
    const e = ownerEmail(today, [board[1]], [], "https://os", "owner@x", [], sec);
    expect(e?.subject).toBe("Deadlines: 0 critical or overdue, 1 SEC deadline");
    expect(e?.bodyText).toMatch(/Due .* · Jaro Hardware · SEC – GIS 2027 \(Meeting not held — confirm with client\)\n  https:\/\/os\/app\/clients\/c1/);
    expect(e?.bodyText).not.toContain("Later Inc.");
  });

  it("gives each preparer and reviewer only their own filings that need attention", () => {
    const emails = staffEmails(today, board, new Map([["u-rhea", "rhea@x"], ["u-marco", "marco@x"], ["u-joy", "joy@x"]]), "https://os");
    const of = (to: string) => emails.find((e) => e.to === to)?.bodyText ?? "";
    expect(emails.map((e) => e.to).sort()).toEqual(["joy@x", "marco@x", "rhea@x"]);
    expect(of("rhea@x")).toContain("Molo Bakeshop");
    expect(of("rhea@x")).not.toContain("Lapaz Hardware");
    expect(of("joy@x")).toContain("Lapaz Hardware");
    expect(of("marco@x")).toContain("Molo Bakeshop");
    expect(of("marco@x")).toContain("Lapaz Hardware");
    expect(emails.some((e) => e.bodyText.includes("Jaro Agri Supply"))).toBe(false);
  });
});
