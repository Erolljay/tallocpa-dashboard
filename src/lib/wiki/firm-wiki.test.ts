import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cardKey, parseCard } from "@/lib/audit/cards";
import { readmeRows } from "@/lib/audit/readme";
import { BOOKS_LEVELS, DEPARTMENTS, RUNS_ON, STANDARD_WORKFORCE } from "@/lib/ai/workforce";
import { COA_TEMPLATES } from "@/lib/ledger/coa";
import { TEMPLATES, type TemplateCode } from "@/lib/ledger/types";
import { HOUSE_RULES, MARKETING_RULES } from "@/lib/mcp/resources";
import { readFirmDocs } from "./docs";
import { buildFirmWiki, COMING_LATER, conditionsText, FIRM_WIKI_NOTICE, HOME_PATH, resolveRepoLink, type FirmWikiInput, type WikiAuditRule, type WikiAuditThreshold } from "./firm-wiki";
import { linkTarget, safeName, TIN_PATTERN, wikilinkTargets } from "./markdown";

/** The seven researched cards, as the migration seeds them from docs/bir-audit-rules. */
const RULES_DIR = path.resolve(import.meta.dirname, "../../../docs/bir-audit-rules");
const AUDIT_RULES: WikiAuditRule[] = readmeRows(readFileSync(path.join(RULES_DIR, "README.md"), "utf8")).map((r) => {
  const c = parseCard(readFileSync(path.join(RULES_DIR, r.file), "utf8"));
  return {
    key: cardKey(r.file), issuance: c.issuance, title: c.title, dateIssued: c.dateIssued, dateLabel: r.date, effectivity: c.effectivity, status: c.status, statusLabel: r.status,
    supersedes: c.supersedes, officialSource: c.officialSource, verifiedAgainst: c.verifiedAgainst, verification: c.verification, approval: c.approval,
    approvedAt: c.approval === "approved" ? "2026-11-30T00:00:00+08:00" : null, approvalNote: c.approvalNote, summary: r.summary, bodyMd: c.body, researchedOn: c.researchedOn,
  };
});
const AUDIT_THRESHOLDS: WikiAuditThreshold[] = [
  { key: "benchmark_gap", label: "Below the industry benchmark (GPR, VAT rate)", direction: "above", amber: 16, red: 30, amberInclusive: true, redInclusive: false, unit: "pct", ruleKey: "rmo-05-2012", notes: "RMO 5-2012 III(6)." },
  { key: "sales_drop", label: "Sales down from the prior year", direction: "above", amber: 20, red: 30, amberInclusive: true, redInclusive: true, unit: "pct", ruleKey: "rmo-22-2026", notes: "Q95." },
  { key: "income_tax_ratio", label: "Income tax due as % of gross sales", direction: "below", amber: null, red: 2, amberInclusive: true, redInclusive: false, unit: "pct", ruleKey: "rmo-22-2026", notes: "" },
];

const fixture = (docs: FirmWikiInput["docs"]): FirmWikiInput => ({
  generatedOn: "2026-11-29",
  houseRules: HOUSE_RULES,
  marketingRules: MARKETING_RULES,
  workforce: { departments: DEPARTMENTS, runsOn: RUNS_ON, booksLevels: BOOKS_LEVELS, employees: STANDARD_WORKFORCE },
  firm: {
    brandName: "Tallo CPA",
    tagline: "Clear Numbers. Clean Compliance.",
    practitioner: "Practitioner, CPA",
    website: "https://example.invalid",
    services: [{ name: "Bookkeeping", group: "Accounting and tax", summary: "Books kept monthly.", includes: ["Monthly recording"], forWhom: "Businesses." }],
  },
  deadlineRules: [
    { form: "1601-C", frequency: "monthly", due: { kind: "day_of_month_after", monthsAfter: 1, day: 10 }, channel: null, efpsGroup: null, calendarYear: true, periodFilter: "exclude_year_end_month", effectiveFrom: "2024-01-31", source: "RR 11-2018", verifiedAt: "2026-11-01" },
    { form: "1601-C", frequency: "monthly", due: { kind: "day_of_month_after", monthsAfter: 1, day: 15 }, channel: null, efpsGroup: null, calendarYear: true, periodFilter: "year_end_month_only", effectiveFrom: "2024-01-31", source: "RR 11-2018", verifiedAt: null },
    { form: "2550Q", frequency: "quarterly", due: { kind: "day_of_month_after", monthsAfter: 1, day: 25 }, channel: "efps", efpsGroup: "A", calendarYear: false, periodFilter: "all", effectiveFrom: "2023-01-31", source: "RR 3-2024", verifiedAt: "2026-11-01" },
    { form: "1702-RT", frequency: "annual", due: { kind: "days_after", days: 105 }, channel: null, efpsGroup: null, calendarYear: false, periodFilter: "all", effectiveFrom: "2023-12-31", source: "NIRC 77", verifiedAt: "2026-11-01" },
  ],
  holidays: [
    { date: "2026-12-25", name: "Christmas Day", kind: "regular", source: "Proc. 727", place: null, rdoCodes: null },
    { date: "2027-01-01", name: "New Year's Day", kind: "regular", source: "UNVERIFIED", place: null, rdoCodes: null },
    { date: "2027-08-25", name: "Iloilo City Charter Day", kind: "local", source: "RA 11xxx", place: "Iloilo City", rdoCodes: ["074"] },
  ],
  feeSchedule: {
    name: "2027 schedule",
    effectiveFrom: "2027-01-01",
    activatedAt: "2026-11-28T00:00:00Z",
    notes: "Owner's prices.",
    settings: { pricesIncludeTax: true, quoteValidDays: 30, minimumMonthlyRetainer: 2500, lateSurchargeAmount: 300, lateSurchargeAuto: false, monthlyCap: null, catchUpFactor: 0.5 },
    items: [
      { code: "A.individual", component: "A", label: "Base", band: "Individual", billing: "monthly", isCustomQuote: false, unit: null, conditions: { taxpayer_types: ["individual"] }, price: 1500, sortOrder: 10 },
      { code: "H.audit_small", component: "H", label: "Audit", band: "Small", billing: "annual", isCustomQuote: true, unit: null, conditions: { annual_sales: { min: 0, max: 3000000 } }, price: null, sortOrder: 20 },
      { code: "I.registration", component: "I", label: "Registration", band: null, billing: "one_time", isCustomQuote: false, unit: null, conditions: {}, price: null, sortOrder: 30 },
    ],
  },
  chartTemplates: (Object.keys(TEMPLATES) as TemplateCode[]).map((code) => ({ code, label: TEMPLATES[code], accounts: COA_TEMPLATES[code] })),
  auditRules: AUDIT_RULES,
  auditThresholds: AUDIT_THRESHOLDS,
  docs,
});

const fixtureDocs: FirmWikiInput["docs"] = [
  { repoPath: "docs/AI-WORKFORCE.md", markdown: "# AI workforce\n\nSee [the plan](SECOND-MEMORY.md#4-how-it-fits-together) and [code](../src/lib/x.ts).\n" },
  { repoPath: "docs/SECOND-MEMORY.md", markdown: "# Second Memory\n\nCompanion to [`AI-WORKFORCE.md`](AI-WORKFORCE.md).\n" },
  { repoPath: "docs/ai-desks/taskman/README.md", markdown: "# Taskman desk\n\nPaste [`project-instructions.md`](project-instructions.md).\n" },
  { repoPath: "docs/ai-desks/taskman/project-instructions.md", markdown: "Instructions with no heading.\n" },
  { repoPath: "docs/ai-desks/payment-proof-clerk/payment-proofs/SKILL.md", markdown: '---\nname: payment-proofs\ndescription: "Match: proofs"\n---\n# Payment proofs\n\nExample: "TIN 123-456-789-00000, 0619-E for October 2026 all match."\n' },
];

/** Checks every page; returns the pages for further assertions. */
function checkVault(input: FirmWikiInput) {
  const pages = buildFirmWiki(input);
  const paths = pages.map((p) => p.path);
  const targets = new Set(paths.map(linkTarget));

  // File names are safe and unique, also on case-insensitive file systems.
  expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
  for (const p of paths) {
    expect(p).toMatch(/\.md$/);
    for (const seg of linkTarget(p).split("/")) expect(seg).toBe(safeName(seg));
  }

  for (const p of pages) {
    // Frontmatter: a block of `key: <JSON>` lines that any YAML parser reads.
    const m = /^---\n([\s\S]*?)\n---\n/.exec(p.markdown);
    expect(m, p.path).not.toBeNull();
    const fields = Object.fromEntries(
      m![1].split("\n").map((line) => {
        const at = line.indexOf(": ");
        expect(line.slice(0, at), `${p.path}: ${line}`).toMatch(/^[a-z][a-z0-9_]*$/);
        return [line.slice(0, at), JSON.parse(line.slice(at + 2))];
      }),
    );
    expect(fields).toMatchObject({ vault: "firm-wiki", generated: input.generatedOn });
    expect(typeof fields.title).toBe("string");
    expect(fields.tags).toContain("firm-wiki");

    // Every [[wikilink]] resolves to a page in the vault.
    for (const t of wikilinkTargets(p.markdown)) expect(targets.has(t), `${p.path} → [[${t}]]`).toBe(true);

    // No client data: nothing TIN-shaped, no client fields.
    expect(p.markdown.match(TIN_PATTERN), p.path).toBeNull();
    // Pages built from app data carry no client field (the repo's design docs may name columns).
    if (!p.markdown.includes('source: "repo: docs/')) expect(p.markdown).not.toMatch(/client_id|client_name|clients\.|taxpayer_tin/);
    expect(p.markdown).toContain(FIRM_WIKI_NOTICE);
  }
  return pages;
}

describe("buildFirmWiki", () => {
  it("builds a vault whose links, names and frontmatter all check out", () => {
    const pages = checkVault(fixture(fixtureDocs));
    const byPath = new Map(pages.map((p) => [p.path, p.markdown]));

    const home = byPath.get(HOME_PATH)!;
    expect(home).toContain("Generated on 2026-11-29.");
    expect(home).toContain("Generated from TalloCPA OS — do not edit here; edit in the app");
    for (const c of COMING_LATER) expect(home).toContain(c);
    // Home reaches every section index.
    for (const t of ["AI/House rules", "AI/Marketing rules", "AI/AI workforce", "Deadlines/BIR deadline rules", "Fees/Fee schedule", "Chart of accounts/Chart-of-accounts templates", "Firm/Firm profile", "Docs/Firm documents"]) {
      expect(wikilinkTargets(home)).toContain(t);
    }

    // Deadline figures as stored, one page per form.
    const c1601 = byPath.get("Deadlines/1601-C.md")!;
    expect(c1601).toContain("10th of the following month · every month except December");
    expect(c1601).toContain("`day_of_month_after: months 1, day 15`");
    expect(c1601).toContain("RR 11-2018 (unverified)");
    expect(byPath.get("Deadlines/1702-RT.md")).toContain("`days_after: 105`");
    expect(byPath.get("Deadlines/2550Q.md")).toContain("eFPS · Group A");
    expect(byPath.get("Deadlines/Non-working days 2027.md")).toContain("Iloilo City · RDO 074");

    // Fee schedule: prices as stored, on-request items, sections.
    const fees = byPath.get("Fees/Fee schedule.md")!;
    expect(fees).toContain("₱1,500.00");
    expect(fees).toContain("On request");
    expect(fees).toContain("## Audit (separate engagement)");
    expect(fees).toContain("## Ad hoc jobs");

    // Every AI employee is listed; desks link to their SOP when it is in the vault.
    const workforce = byPath.get("AI/AI workforce.md")!;
    for (const e of STANDARD_WORKFORCE) expect(workforce).toContain(`**${e.name}**`);
    expect(workforce).toContain("[[Docs/ai-desks/taskman/README\\|Desk SOP]]"); // escaped bar inside a table, as Obsidian expects
    expect(byPath.get("AI/House rules.md")).toContain(HOUSE_RULES.split("\n")[2]);

    // Repo docs: relative links become wikilinks, other links stay; SKILL headers kept as YAML text.
    expect(byPath.get("Docs/AI-WORKFORCE.md")).toContain("[[Docs/SECOND-MEMORY|the plan]]");
    expect(byPath.get("Docs/AI-WORKFORCE.md")).toContain("[code](../src/lib/x.ts)");
    expect(byPath.get("Docs/ai-desks/taskman/README.md")).toContain("[[Docs/ai-desks/taskman/project-instructions|project-instructions.md]]");
    const skill = byPath.get("Docs/ai-desks/payment-proof-clerk/payment-proofs/SKILL.md")!;
    expect(skill).toContain("```yaml\nname: payment-proofs");
    expect(skill).toContain("TIN XXX-XXX-XXX, 0619-E");

    // Chart templates: one page per entity kind.
    expect(pages.filter((p) => p.path.startsWith("Chart of accounts/"))).toHaveLength(Object.keys(TEMPLATES).length + 1);
  });

  it("has the BIR Audit Rules: an index, a thresholds page and one page per card with its approval", () => {
    const pages = checkVault(fixture([]));
    const byPath = new Map(pages.map((p) => [p.path, p.markdown]));
    const home = byPath.get(HOME_PATH)!;
    expect(wikilinkTargets(home)).toEqual(expect.arrayContaining(["BIR Audit Rules/BIR Audit Rules", "BIR Audit Rules/Audit risk thresholds"]));
    expect(home).toContain("5 of 7 cards approved");
    expect(COMING_LATER.join()).not.toMatch(/Audit Rules/);

    const cards = pages.filter((p) => p.path.startsWith("BIR Audit Rules/") && p.markdown.includes('type: "audit-rule"'));
    expect(cards).toHaveLength(7);
    const index = byPath.get("BIR Audit Rules/BIR Audit Rules.md")!;
    for (const c of cards) expect(wikilinkTargets(index)).toContain(c.path.replace(/\.md$/, ""));
    expect(index).toMatch(/Never change sales, costs or entries/);

    const rmo22 = byPath.get("BIR Audit Rules/RMO No. 22-2026.md")!;
    expect(rmo22).toContain('approval: "approved"');
    expect(rmo22).toContain("# RMO No. 22-2026 — Consolidated BIR Audit Program");
    expect(rmo22).toContain("Approved — APPROVED by the Owner, 30 Nov 2026");
    expect(rmo22).not.toContain("not approved by the Owner");
    expect(rmo22).toContain("Sales down from the prior year");
    const nirc = byPath.get("BIR Audit Rules/NIRC Sections 203 and 222.md")!;
    expect(nirc).toContain('approval: "on_hold"');
    expect(nirc).toContain("**On hold: not approved by the Owner.**");

    const thresholds = byPath.get("BIR Audit Rules/Audit risk thresholds.md")!;
    expect(thresholds).toContain("| Below the industry benchmark (GPR, VAT rate) | 16% or more | above 30% |");
    expect(thresholds).toContain("| Sales down from the prior year | 20% or more | 30% or more |");
    expect(thresholds).toContain("| Income tax due as % of gross sales | Off | below 2% |");
    expect(thresholds).toContain("[[BIR Audit Rules/RMO No. 5-2012]]");
  });

  it("skips what does not exist yet", () => {
    const pages = checkVault({ ...fixture([]), feeSchedule: null, deadlineRules: [], holidays: [], chartTemplates: [], firm: null, auditRules: [], auditThresholds: [] });
    expect(pages.map((p) => p.path).sort()).toEqual(["AI/AI workforce.md", "AI/House rules.md", "AI/Marketing rules.md", "Deadlines/BIR deadline rules.md", "Home.md"]);
    expect(pages.find((p) => p.path === HOME_PATH)!.markdown).toContain("No fee schedule is active yet.");
  });

  it("builds cleanly from the firm documents in this repository", async () => {
    const docs = await readFirmDocs(process.cwd());
    expect(docs.map((d) => d.repoPath)).toEqual(expect.arrayContaining(["docs/AI-WORKFORCE.md", "docs/SECOND-MEMORY.md", "docs/DECISIONS.md", "docs/ai-desks/README.md"]));
    checkVault(fixture(docs));
  });
});

describe("helpers", () => {
  it("resolves relative repo links", () => {
    expect(resolveRepoLink("docs/ai-desks/x/README.md", "../README.md")).toBe("docs/ai-desks/README.md");
    expect(resolveRepoLink("docs/A.md", "./B.md")).toBe("docs/B.md");
    expect(resolveRepoLink("A.md", "../../x.md")).toBeNull();
  });
  it("words fee item conditions from what is stored", () => {
    expect(conditionsText({})).toBe("Always");
    expect(conditionsText({ vat: true, employees: { min: 1, max: null }, per: "employee", above: 10 })).toBe("VAT-registered; Employees 1 and up; Per employee; Above 10");
  });
});
