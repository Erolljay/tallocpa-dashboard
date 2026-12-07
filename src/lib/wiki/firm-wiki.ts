/**
 * The Firm Wiki vault (docs/SECOND-MEMORY.md §4.1, build step 1): firm-level
 * knowledge only, as Markdown pages with YAML frontmatter and [[wikilinks]] for
 * Obsidian. No client data: no client, TIN, figure, filing or note ever enters it.
 *
 * Pure: the caller loads the data (load.ts) and passes plain objects; the output is
 * a list of pages. The app stays the source of truth and the vault is a read-only
 * copy (one way: app → vault).
 */
import type { BooksLevel, Department, RunsOn, StandardEmployee } from "@/lib/ai/workforce";
import { describeDue, describePeriods, FREQUENCY_SECTIONS, taxTypeOfForm } from "@/lib/deadlines/describe";
import type { DueRule, Frequency, PeriodFilter } from "@/lib/deadlines/engine";
import { PRICE_SECTIONS, priceSection } from "@/lib/fees/sections";
import { COMPONENTS, type Conditions, type FeeItem, type ScheduleSettings } from "@/lib/fees/types";
import { BIR_LINES } from "@/lib/ledger/bir-lines";
import { FS_LINES } from "@/lib/ledger/fs-lines";
import type { AccountDef } from "@/lib/ledger/types";
import { describeLimit, type ThresholdDirection, type ThresholdUnit } from "@/lib/audit/thresholds";
import { PLAYBOOK_SECTIONS, SECTION_LABEL, type Citation, type PlaybookSection, type PlaybookStatus } from "@/lib/playbooks/sections";
import { MINUTES_TEMPLATE } from "@/lib/meetings/minutes";
import { frontmatter, type FrontmatterValue, pagePath, redactTins, splitFrontmatter, table, wikilink, type WikiPage } from "./markdown";

export const FIRM_WIKI_NOTICE = "Generated from TalloCPA OS — do not edit here; edit in the app.";

export interface WikiDeadlineRule {
  form: string;
  frequency: Frequency;
  due: DueRule;
  channel: "efps" | "ebirforms" | null;
  efpsGroup: string | null;
  calendarYear: boolean;
  periodFilter: PeriodFilter;
  effectiveFrom: string;
  source: string;
  verifiedAt: string | null;
}

export interface WikiHoliday {
  date: string;
  name: string;
  kind: string;
  source: string;
  place: string | null;
  rdoCodes: string[] | null;
}

export interface WikiFeeSchedule {
  name: string;
  effectiveFrom: string;
  activatedAt: string | null;
  notes: string | null;
  settings: ScheduleSettings;
  items: (FeeItem & { sortOrder: number })[];
}

export interface WikiChartTemplate {
  code: string;
  label: string;
  accounts: AccountDef[];
}

export interface WikiFirmProfile {
  brandName: string;
  tagline: string;
  practitioner: string;
  website: string;
  services: { name: string; group: string; summary: string; includes: string[]; forWhom: string; notes?: string[] }[];
}

/** A BIR Audit Rules card (public.audit_rules), firm reference. */
export interface WikiAuditRule {
  key: string;
  issuance: string;
  title: string;
  dateIssued: string;
  dateLabel: string;
  effectivity: string;
  status: string;
  statusLabel: string;
  supersedes: string[];
  officialSource: string;
  verifiedAgainst: string;
  verification: "official" | "secondary";
  approval: "draft" | "approved" | "on_hold";
  approvedAt: string | null;
  approvalNote: string | null;
  summary: string;
  bodyMd: string;
  researchedOn: string | null;
}

/** An audit-risk threshold (public.audit_risk_thresholds), a firm setting. */
export interface WikiAuditThreshold {
  key: string;
  label: string;
  direction: ThresholdDirection;
  amber: number | null;
  red: number | null;
  amberInclusive: boolean;
  redInclusive: boolean;
  unit: ThresholdUnit;
  ruleKey: string;
  notes: string;
}

/** One section of an Industry Playbook (public.industry_playbook_sections), firm reference. */
export interface WikiPlaybookSection {
  section: PlaybookSection;
  status: PlaybookStatus;
  version: number;
  bodyMd: string;
  citations: readonly Citation[];
  /** The Owner's last approved text; null until a version is approved. */
  approvedVersion: number | null;
  approvedBodyMd: string | null;
  approvedCitations: readonly Citation[] | null;
  approvedAt: string | null;
  reviewDue: string | null;
}

/** An industry's playbook: its sections, in any order (pages follow the plan's order). */
export interface WikiPlaybook {
  industry: string;
  active: boolean;
  sections: readonly WikiPlaybookSection[];
}

/** A firm document from the repository, by its repo path (e.g. "docs/ai-desks/taskman/README.md"). */
export interface WikiDoc {
  repoPath: string;
  markdown: string;
}

export interface FirmWikiInput {
  /** YYYY-MM-DD, Manila. */
  generatedOn: string;
  houseRules: string;
  marketingRules: string;
  workforce: {
    departments: Record<Department, string>;
    runsOn: Record<RunsOn, string>;
    booksLevels: Record<BooksLevel, { label: string; detail: string }>;
    employees: readonly StandardEmployee[];
  };
  firm: WikiFirmProfile | null;
  /** Current rules only (effective_to is null). */
  deadlineRules: readonly WikiDeadlineRule[];
  holidays: readonly WikiHoliday[];
  /** The active fee schedule, or null when none is active. */
  feeSchedule: WikiFeeSchedule | null;
  chartTemplates: readonly WikiChartTemplate[];
  /** Every card, approved or not; each page shows its approval. */
  auditRules: readonly WikiAuditRule[];
  auditThresholds: readonly WikiAuditThreshold[];
  /** Every industry's playbook; approved text is shown, drafts are marked DRAFT. */
  playbooks: readonly WikiPlaybook[];
  docs: readonly WikiDoc[];
  /**
   * Parts the reader may not read, with what to say in their place (an AI employee's copy:
   * the deadline rules and the fee schedule are staff-only tables). Left out for the Owner.
   */
  withheld?: { deadlineRules?: string; feeSchedule?: string };
}

/** Firm Wiki parts the design (SECOND-MEMORY §4.1) names that the app does not have yet. */
export const COMING_LATER: readonly string[] = [
  "FS notes library",
  "Tone guide",
  "Chart-of-accounts mapping rules (SECOND-MEMORY §9, build step 6)",
  "BIR industry benchmarks (§11, build step 8)",
];

export const HOME_PATH = "Home.md";

const P = {
  houseRules: pagePath("AI", "House rules"),
  marketingRules: pagePath("AI", "Marketing rules"),
  workforce: pagePath("AI", "AI workforce"),
  deadlines: pagePath("Deadlines", "BIR deadline rules"),
  firm: pagePath("Firm", "Firm profile"),
  meetingTemplate: pagePath("Firm", "Meeting minutes template"),
  fees: pagePath("Fees", "Fee schedule"),
  charts: pagePath("Chart of accounts", "Chart-of-accounts templates"),
  docs: pagePath("Docs", "Firm documents"),
  auditRules: pagePath("BIR Audit Rules", "BIR Audit Rules"),
  auditThresholds: pagePath("BIR Audit Rules", "Audit risk thresholds"),
  playbooks: pagePath("Industry Playbooks", "Industry Playbooks"),
} as const;

const KIND_LABEL: Record<string, string> = { regular: "Regular", special: "Special non-working", suspension: "Work suspension", local: "Local" };

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 });
const money = (n: number | null) => (n === null ? null : peso.format(n));

/** Claims page paths, so two pages never share one (case-insensitively, for macOS and Windows). */
class Paths {
  private taken = new Set<string>([HOME_PATH.toLowerCase(), ...Object.values(P).map((p) => p.toLowerCase())]);
  claim(path: string): string {
    let p = path;
    for (let n = 2; this.taken.has(p.toLowerCase()); n++) p = path.replace(/\.md$/, ` (${n}).md`);
    this.taken.add(p.toLowerCase());
    return p;
  }
}

function page(path: string, meta: { title: string; type: string; source: string; tags?: string[]; extra?: Record<string, FrontmatterValue> }, generatedOn: string, body: string): WikiPage {
  const fm = frontmatter({
    title: meta.title,
    type: meta.type,
    vault: "firm-wiki",
    source: meta.source,
    generated: generatedOn,
    tags: ["firm-wiki", ...(meta.tags ?? [])],
    ...meta.extra,
  });
  const footer = path === HOME_PATH ? `${FIRM_WIKI_NOTICE}` : `${wikilink(HOME_PATH, "Home")} · ${FIRM_WIKI_NOTICE}`;
  return { path, markdown: redactTins(`${fm}\n${body.trim()}\n\n---\n\n${footer}\n`) };
}

// ── Deadlines ───────────────────────────────────────────────

function appliesTo(r: WikiDeadlineRule): string {
  if (r.channel === "efps") return `eFPS · Group ${r.efpsGroup ?? "?"}`;
  if (r.channel === "ebirforms") return "eBIRForms";
  return "All filers";
}

const storedDue = (d: DueRule) => (d.kind === "days_after" ? `days_after: ${d.days}` : `day_of_month_after: months ${d.monthsAfter}, day ${d.day}`);

function deadlinePages(input: FirmWikiInput, paths: Paths): { pages: WikiPage[]; index: WikiPage; holidayLinks: string[] } {
  const forms = [...new Set(input.deadlineRules.map((r) => r.form))].sort();
  const formPath = new Map(forms.map((f) => [f, paths.claim(pagePath("Deadlines", f))]));
  const pages: WikiPage[] = [];

  for (const form of forms) {
    const rules = input.deadlineRules.filter((r) => r.form === form);
    const rows = rules.map((r) => [
      appliesTo(r),
      describeDue(r.due, r.frequency) + describePeriods(r.periodFilter, r.calendarYear),
      `\`${storedDue(r.due)}\``,
      r.effectiveFrom,
      r.verifiedAt ? r.source : `${r.source} (unverified)`,
    ]);
    const freq = [...new Set(rules.map((r) => r.frequency))].join(", ");
    const body = [
      `# BIR Form ${form}`,
      `**Tax type:** ${taxTypeOfForm(form)} · **Filed:** ${freq}${rules.some((r) => r.calendarYear) ? " · calendar year" : ""}`,
      table(["Applies to", "Deadline", "Stored rule", "From periods ending", "Source"], rows),
      `A due date on a weekend or a non-working day moves to the next working day (see ${wikilink(P.deadlines, "BIR deadline rules")}). The app computes each client's due dates from these rules; this page only lists them.`,
    ].join("\n\n");
    pages.push(page(formPath.get(form)!, { title: `BIR Form ${form}`, type: "deadline-rule", source: "app: deadline_rules", tags: ["deadline", `form/${form}`], extra: { form } }, input.generatedOn, body));
  }

  const years = [...new Set(input.holidays.map((h) => h.date.slice(0, 4)))].sort();
  const holidayLinks: string[] = [];
  for (const year of years) {
    const path = paths.claim(pagePath("Deadlines", `Non-working days ${year}`));
    const rows = input.holidays
      .filter((h) => h.date.startsWith(year))
      .map((h) => [h.date, h.name, KIND_LABEL[h.kind] ?? h.kind, h.kind === "local" ? `${h.place ?? ""} · RDO ${(h.rdoCodes ?? []).join(", ")}` : null, h.source === "UNVERIFIED" ? "Unverified" : h.source]);
    const body = [
      `# Non-working days ${year}`,
      "A due date on a weekend or one of these days moves to the next working day. A local holiday moves it only for clients of its RDOs.",
      table(["Date", "Name", "Kind", "Local to", "Source"], rows),
    ].join("\n\n");
    pages.push(page(path, { title: `Non-working days ${year}`, type: "holidays", source: "app: holidays", tags: ["deadline", "holidays"], extra: { year: Number(year) } }, input.generatedOn, body));
    holidayLinks.push(wikilink(path, `Non-working days ${year}`));
  }

  const sections = FREQUENCY_SECTIONS.map((s) => {
    const list = forms.filter((f) => input.deadlineRules.some((r) => r.form === f && r.frequency === s.frequency));
    if (list.length === 0) return null;
    return `## ${s.title}\n\n${s.hint}\n\n${list.map((f) => `- ${wikilink(formPath.get(f)!, f)} — ${taxTypeOfForm(f)}`).join("\n")}`;
  }).filter(Boolean);
  const unverified = input.deadlineRules.filter((r) => !r.verifiedAt).length;
  const indexBody = [
    "# BIR deadline rules",
    "The rules the app uses to set every filing's due date, as saved under Settings. Figures are as stored; nothing here is computed.",
    ...(sections.length ? sections : [input.withheld?.deadlineRules ?? "No deadline rules saved yet."]),
    unverified ? `${unverified} rule(s) still to check against current BIR issuances.` : "",
    "## Non-working days",
    holidayLinks.length ? holidayLinks.map((l) => `- ${l}`).join("\n") : "None saved yet.",
  ].join("\n\n");
  const index = page(P.deadlines, { title: "BIR deadline rules", type: "index", source: "app: deadline_rules, holidays", tags: ["deadline"] }, input.generatedOn, indexBody);
  return { pages, index, holidayLinks };
}

// ── Fees ────────────────────────────────────────────────────

const range = (label: string, r: { min: number; max: number | null }) => `${label} ${r.min}${r.max === null ? " and up" : `–${r.max}`}`;

/** When a fee item applies, in words, from its stored conditions. */
export function conditionsText(c: Conditions): string {
  const parts: string[] = [];
  if (c.taxpayer_types?.length) parts.push(`Taxpayer: ${c.taxpayer_types.join(", ")}`);
  if (c.vat !== undefined) parts.push(c.vat ? "VAT-registered" : "Non-VAT");
  if (c.ewt) parts.push(`EWT: ${c.ewt}`);
  if (c.employees) parts.push(range("Employees", c.employees));
  if (c.remits_contributions !== undefined) parts.push(c.remits_contributions ? "We remit contributions" : "We do not remit contributions");
  if (c.documents) parts.push(range("Documents a month", c.documents));
  if (c.annual_sales) parts.push(range("Annual sales (₱)", c.annual_sales));
  if (c.bookkeeping) parts.push(`Bookkeeping: ${c.bookkeeping}`);
  if (c.complexity) parts.push(`Complexity: ${c.complexity}`);
  if (c.per) parts.push(`Per ${c.per}`);
  if (c.above !== undefined) parts.push(`Above ${c.above}`);
  if (c.of) parts.push(`Of the ${c.of.replace(/_/g, " ")}`);
  return parts.length ? parts.join("; ") : "Always";
}

function feePage(input: FirmWikiInput): WikiPage | null {
  const s = input.feeSchedule;
  if (!s) return null;
  const st = s.settings;
  const settings = table(
    ["Setting", "Value"],
    [
      ["Prices include the tax on our fee", st.pricesIncludeTax ? "Yes" : "No"],
      ["Quote valid for", `${st.quoteValidDays} days`],
      ["Minimum monthly retainer", money(st.minimumMonthlyRetainer)],
      ["Late-submission surcharge", st.lateSurchargeAmount === null ? null : `${money(st.lateSurchargeAmount)}${st.lateSurchargeAuto ? " (added automatically)" : ""}`],
      ["Monthly cap (above it: quoted on request)", money(st.monthlyCap)],
      ["Catch-up factor (share of the monthly retainer per month behind)", st.catchUpFactor === null ? "On request" : String(st.catchUpFactor)],
    ],
  );
  const items = [...s.items].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
  const sections = PRICE_SECTIONS.map((sec) => {
    const rows = items.filter((i) => priceSection(i) === sec.key);
    if (rows.length === 0) return null;
    return `## ${sec.title}\n\n${sec.hint}\n\n${table(
      ["Code", "Component", "Item", "Band", "Billing", "Price", "Applies when"],
      rows.map((i) => [i.code, `${i.component} · ${COMPONENTS[i.component].title}`, i.label, i.band, `${i.billing.replace(/_/g, " ")}${i.unit ? ` (${i.unit})` : ""}`, i.isCustomQuote ? "On request" : money(i.price), conditionsText(i.conditions)]),
    )}`;
  }).filter(Boolean);
  const body = [
    `# Fee schedule: ${s.name}`,
    `The active fee schedule, in effect from ${s.effectiveFrom}. Prices are as saved under Settings → Fee schedule; a blank price is not set yet.`,
    s.notes ? `> ${s.notes.replace(/\n/g, "\n> ")}` : "",
    "## Settings",
    settings,
    ...sections,
  ].join("\n\n");
  return page(P.fees, { title: `Fee schedule: ${s.name}`, type: "fee-schedule", source: "app: fee_schedules, fee_items (active)", tags: ["fees"], extra: { effective_from: s.effectiveFrom } }, input.generatedOn, body);
}

// ── Chart of accounts ───────────────────────────────────────

function chartPages(input: FirmWikiInput, paths: Paths): { pages: WikiPage[]; index: WikiPage | null } {
  if (input.chartTemplates.length === 0) return { pages: [], index: null };
  const fs = FS_LINES as Record<string, { label: string }>;
  const bir = BIR_LINES as Record<string, { label: string }>;
  const pages: WikiPage[] = [];
  const links: string[] = [];
  for (const t of input.chartTemplates) {
    const path = paths.claim(pagePath("Chart of accounts", t.label));
    const rows = t.accounts.map((a) => [a.code, a.name, a.type, a.normalSide, fs[a.fsLine]?.label ?? a.fsLine, a.birLine ? (bir[a.birLine]?.label ?? a.birLine) : null, a.control, `\`${a.key}\``]);
    const body = [
      `# Chart of accounts: ${t.label}`,
      "The template a new client's books start from. Each client's own chart is copied from it at setup and can then be changed in the app.",
      table(["Code", "Account", "Type", "Normal side", "FS line", "BIR income tax line", "Control", "Key"], rows),
    ].join("\n\n");
    pages.push(page(path, { title: `Chart of accounts: ${t.label}`, type: "chart-template", source: "code: src/lib/ledger/coa", tags: ["chart-of-accounts"], extra: { template: t.code } }, input.generatedOn, body));
    links.push(`- ${wikilink(path, t.label)} — ${t.accounts.length} accounts`);
  }
  const index = page(
    P.charts,
    { title: "Chart-of-accounts templates", type: "index", source: "code: src/lib/ledger/coa", tags: ["chart-of-accounts"] },
    input.generatedOn,
    `# Chart-of-accounts templates\n\nOne template per kind of entity, following the firm's FS working papers.\n\n${links.join("\n")}`,
  );
  return { pages, index };
}

// ── AI ──────────────────────────────────────────────────────

/** "chief_of_staff" → "chief-of-staff", the desk's folder under docs/ai-desks. */
const deskFolder = (key: string) => `docs/ai-desks/${key.replace(/_/g, "-")}/README.md`;

function aiPages(input: FirmWikiInput, docPath: Map<string, string>): WikiPage[] {
  const w = input.workforce;
  const byDept = (Object.keys(w.departments) as Department[])
    .map((d) => {
      const list = w.employees.filter((e) => e.department === d);
      if (list.length === 0) return null;
      const rows = list.map((e) => {
        const desk = docPath.get(deskFolder(e.key));
        return [`**${e.name}**`, e.job, w.runsOn[e.runsOn], e.clientData ? w.booksLevels[e.booksLevel].label : "No client data", desk ? wikilink(desk, "Desk SOP") : null];
      });
      return `## ${w.departments[d]}\n\n${table(["AI employee", "Job", "Runs on", "Books access", "Desk"], rows)}`;
    })
    .filter(Boolean);
  const levels = (Object.keys(w.booksLevels) as BooksLevel[]).map((k) => `- **${w.booksLevels[k].label}:** ${w.booksLevels[k].detail}`).join("\n");
  const workforceBody = [
    "# The Tallo CPA AI workforce",
    `AI employees prepare; people decide. Every one follows the ${wikilink(P.houseRules, "House rules")}; Marketing & Growth also follows the ${wikilink(P.marketingRules, "Marketing rules")}. Each starts switched off; the Owner sets them up under Settings → AI employees.`,
    ...byDept,
    "## Books access levels",
    levels,
  ].join("\n\n");
  const workforceDoc = docPath.get("docs/AI-WORKFORCE.md");
  return [
    page(P.houseRules, { title: "House rules", type: "ai-rules", source: "code: src/lib/mcp/resources.ts (HOUSE_RULES)", tags: ["ai"] }, input.generatedOn, `${input.houseRules}\n\nSee also: ${wikilink(P.workforce, "AI workforce")}, ${wikilink(P.marketingRules, "Marketing rules")}.`),
    page(P.marketingRules, { title: "Marketing rules", type: "ai-rules", source: "code: src/lib/mcp/resources.ts (MARKETING_RULES)", tags: ["ai", "marketing"] }, input.generatedOn, `# Marketing rules\n\n${input.marketingRules}\n\nThese are added to the ${wikilink(P.houseRules, "House rules")} for the Marketing & Growth department.`),
    page(P.workforce, { title: "AI workforce", type: "ai-workforce", source: "code: src/lib/ai/workforce.ts (STANDARD_WORKFORCE)", tags: ["ai"] }, input.generatedOn, workforceDoc ? `${workforceBody}\n\nThe full design: ${wikilink(workforceDoc, "AI workforce (design)")}.` : workforceBody),
  ];
}

// ── Firm profile ────────────────────────────────────────────

function firmPage(input: FirmWikiInput): WikiPage | null {
  const f = input.firm;
  if (!f) return null;
  const groups = [...new Set(f.services.map((s) => s.group))];
  const services = groups.map((g) =>
    [`## ${g}`, ...f.services.filter((s) => s.group === g).map((s) => [`### ${s.name}`, s.summary, s.includes.map((i) => `- ${i}`).join("\n"), `**For:** ${s.forWhom}`, ...(s.notes ?? []).map((n) => `> ${n}`)].join("\n\n"))].join("\n\n"),
  );
  const body = [
    `# ${f.brandName}`,
    `*${f.tagline}*`,
    table(["Item", "Value"], [["Practitioner", f.practitioner], ["Website", f.website]]),
    "The services as the public website describes them. Public copy follows the " + wikilink(P.marketingRules, "Marketing rules") + ".",
    ...services,
  ].join("\n\n");
  return page(P.firm, { title: "Firm profile", type: "firm-profile", source: "code: src/lib/site (config, content)", tags: ["firm"] }, input.generatedOn, body);
}

// ── Meeting minutes template ────────────────────────────────

/** The template for staff minutes (SECOND-MEMORY §7), as the Add minutes page prints it. */
function meetingTemplatePage(input: FirmWikiInput): WikiPage {
  const body = [
    "# Meeting minutes template",
    "Staff hand over the minutes of a client meeting on this template: typed, a Word or PDF file, or a photo of handwritten notes. In the app: Client → Meetings → Add minutes. Typed minutes pasted with these headings fill the form's fields.",
    "```text\n" + MINUTES_TEMPLATE + "\n```",
    [
      "- **Client first.** Every meeting belongs to a client that already exists in the app.",
      "- **Action items:** one per line, as who · what · by when. On acceptance each can become a staff task or a request to the client.",
      "- **Consent:** where a recording was used, write whether the client consented (Data Privacy Act).",
      "- **Scope:** liquidation, rehabilitation and receivership stay outside TalloCPA OS. Minutes that mention a court, a receiver, a rehabilitation plan, a liquidator, a creditors' committee, a stay order or FRIA are flagged for the Owner and cannot be accepted until the Owner clears them.",
      "- Minutes are saved as a draft; the Owner or the staff assigned to the client accept or reject them. Internal: never shown in the client portal.",
    ].join("\n"),
  ].join("\n\n");
  return page(P.meetingTemplate, { title: "Meeting minutes template", type: "template", source: "code: src/lib/meetings/minutes.ts (MINUTES_TEMPLATE)", tags: ["firm", "meetings"] }, input.generatedOn, body);
}

// ── BIR Audit Rules ─────────────────────────────────────────

const APPROVAL_TEXT = { approved: "Approved", on_hold: "On hold", draft: "Draft" } as const;
const VERIFIED_TEXT = { official: "Official text", secondary: "Secondary sources" } as const;
const NEVER_A_TARGET =
  "Benchmarks and risk checks exist to keep the books correct and the explanations documented. Never change sales, costs or entries to meet a benchmark or avoid a trigger; a gap means asking the client for the reason and the support, and recording it.";

function auditRulePages(input: FirmWikiInput, paths: Paths): { pages: WikiPage[]; index: WikiPage; thresholds: WikiPage } | null {
  if (input.auditRules.length === 0 && input.auditThresholds.length === 0) return null;
  const cardPath = new Map(input.auditRules.map((r) => [r.key, paths.claim(pagePath("BIR Audit Rules", r.issuance))]));
  const cardLink = (key: string) => {
    const r = input.auditRules.find((x) => x.key === key);
    return r ? wikilink(cardPath.get(key)!, r.issuance) : key;
  };

  const pages = input.auditRules.map((r) => {
    const facts = table(
      ["Item", "Value"],
      [
        ["Issuance", r.issuance],
        ["Title", r.title],
        ["Date issued", r.dateIssued],
        ["Effectivity", r.effectivity],
        ["Status", r.status],
        ["Supersedes or amends", r.supersedes.join("; ")],
        ["Official source", r.officialSource],
        ["Checked against", r.verifiedAgainst],
        ["Approval", `${APPROVAL_TEXT[r.approval]}${r.approvalNote ? ` — ${r.approvalNote}` : ""}`],
        ["Researched on", r.researchedOn],
      ],
    );
    const banner = r.approval === "approved" ? [] : [`> **${APPROVAL_TEXT[r.approval]}: not approved by the Owner.** Do not rely on this card until the Owner approves it.`];
    const used = input.auditThresholds.filter((t) => t.ruleKey === r.key);
    return page(
      cardPath.get(r.key)!,
      { title: r.issuance, type: "audit-rule", source: "app: audit_rules", tags: ["bir-audit-rules", `approval/${r.approval}`], extra: { key: r.key, approval: r.approval, verified: r.verification, status: r.statusLabel } },
      input.generatedOn,
      [
        ...banner,
        r.bodyMd.trim(),
        "## Card details",
        facts,
        used.length ? `Audit risk thresholds from this card: ${used.map((t) => t.label).join("; ")}. See ${wikilink(P.auditThresholds, "Audit risk thresholds")}.` : "",
        `All cards: ${wikilink(P.auditRules, "BIR Audit Rules")}.`,
      ].filter(Boolean).join("\n\n"),
    );
  });

  const index = page(
    P.auditRules,
    { title: "BIR Audit Rules", type: "index", source: "app: audit_rules", tags: ["bir-audit-rules"] },
    input.generatedOn,
    [
      "# BIR Audit Rules",
      "One card per BIR issuance: how the BIR selects, authorizes and assesses. Superseded cards stay, marked, because past years can still be audited. Rely only on cards the Owner approved.",
      input.auditRules.length
        ? table(["Issuance", "Date", "Status", "Verified", "Approval", "Summary"], input.auditRules.map((r) => [cardLink(r.key), r.dateLabel, r.statusLabel, VERIFIED_TEXT[r.verification], APPROVAL_TEXT[r.approval], r.summary]))
        : "No cards yet.",
      `The firm's lines for the Audit Risk Check: ${wikilink(P.auditThresholds, "Audit risk thresholds")}.`,
      NEVER_A_TARGET,
    ].join("\n\n"),
  );

  const thresholds = page(
    P.auditThresholds,
    { title: "Audit risk thresholds", type: "audit-thresholds", source: "app: audit_risk_thresholds", tags: ["bir-audit-rules"] },
    input.generatedOn,
    [
      "# Audit risk thresholds",
      "The firm's lines for the Audit Risk Check, set by the Owner under Settings → BIR Audit Rules. Red is checked first, then amber; anything else is green. A level marked Off never fires.",
      input.auditThresholds.length
        ? table(
            ["Signal", "Amber", "Red", "Rule", "Notes"],
            input.auditThresholds.map((t) => [t.label, describeLimit(t.amber, t.amberInclusive, t.direction, t.unit), describeLimit(t.red, t.redInclusive, t.direction, t.unit), cardLink(t.ruleKey), t.notes]),
          )
        : "No thresholds set.",
      NEVER_A_TARGET,
      `All cards: ${wikilink(P.auditRules, "BIR Audit Rules")}.`,
    ].join("\n\n"),
  );
  return { pages, index, thresholds };
}

// ── Industry Playbooks ──────────────────────────────────────

const day = (t: string | null) => (t ? t.slice(0, 10) : null);
const citationTable = (c: readonly Citation[]) =>
  c.length ? table(["Source", "Link", "Valid as of"], c.map((x) => [x.source, x.url || null, x.valid_as_of])) : "No citations yet.";

/** A playbook section as the wiki shows it: the approved text, or the draft marked DRAFT. */
function playbookSection(s: WikiPlaybookSection | undefined): string {
  if (!s) return "Not written yet.";
  if (s.approvedBodyMd !== null) {
    return [
      s.approvedBodyMd.trim(),
      `**Sources** (approved version ${s.approvedVersion}, ${day(s.approvedAt)}; review by ${s.reviewDue}):`,
      citationTable(s.approvedCitations ?? []),
      s.status === "draft" ? `> A newer DRAFT (version ${s.version}) is waiting for the Owner; the approved text above stays in force until then.` : "",
    ].filter(Boolean).join("\n\n");
  }
  return [`> **DRAFT: not approved by the Owner** (version ${s.version}). Do not rely on it until the Owner approves it.`, s.bodyMd.trim(), "**Sources:**", citationTable(s.citations)].join("\n\n");
}

function playbookPages(input: FirmWikiInput, paths: Paths): { pages: WikiPage[]; index: WikiPage } | null {
  if (input.playbooks.length === 0) return null;
  const pathOf = new Map(input.playbooks.map((p) => [p.industry, paths.claim(pagePath("Industry Playbooks", p.industry))]));
  const approvedCount = (p: WikiPlaybook) => p.sections.filter((s) => s.approvedBodyMd !== null).length;
  const pages = input.playbooks.map((p) => {
    const body = [
      `# ${p.industry} — Industry Playbook`,
      "How businesses in this industry run, and what to check. Explains reasoning only: figures always come from the books and the app. Every tax point carries its source and a \"valid as of\" date, and is reviewed yearly and after major issuances.",
      ...PLAYBOOK_SECTIONS.map((key) => `## ${SECTION_LABEL[key]}\n\n${playbookSection(p.sections.find((s) => s.section === key))}`),
      `All playbooks: ${wikilink(P.playbooks, "Industry Playbooks")}.`,
    ].join("\n\n");
    return page(
      pathOf.get(p.industry)!,
      { title: `${p.industry} playbook`, type: "industry-playbook", source: "app: industry_playbook_sections", tags: ["industry-playbook"], extra: { industry: p.industry, approved_sections: approvedCount(p), sections: PLAYBOOK_SECTIONS.length } },
      input.generatedOn,
      body,
    );
  });
  const index = page(
    P.playbooks,
    { title: "Industry Playbooks", type: "index", source: "app: industry_playbook_sections", tags: ["industry-playbook"] },
    input.generatedOn,
    [
      "# Industry Playbooks",
      "One playbook per industry, drafted with citations and approved by the Owner section by section. Rely only on approved sections; a DRAFT is not yet the firm's view.",
      table(
        ["Industry", "Approved sections", "Drafts waiting", "Offered"],
        input.playbooks.map((p) => [wikilink(pathOf.get(p.industry)!, p.industry), `${approvedCount(p)} of ${PLAYBOOK_SECTIONS.length}`, p.sections.filter((s) => s.status === "draft").length, p.active ? "Yes" : "No"]),
      ),
    ].join("\n\n"),
  );
  return { pages, index };
}

// ── Repository documents────────────────────────────────────

/** Resolves a relative link from one repo file to another ("a/b.md" + "../c.md" → "c.md"); null if it leaves the repo. */
export function resolveRepoLink(fromRepoPath: string, href: string): string | null {
  const parts = fromRepoPath.split("/").slice(0, -1);
  for (const seg of href.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

/**
 * Turns Markdown links to other included documents into [[wikilinks]]; other links stay as they are.
 * In a table row the alias bar is escaped (`[[Page\|Label]]`), or Obsidian reads it as a cell border.
 */
function linkDocs(doc: WikiDoc, body: string, docPath: Map<string, string>): string {
  return body
    .split("\n")
    .map((line) => {
      const inTable = line.trimStart().startsWith("|");
      return line.replace(/\[([^\]]+)\]\(([^)\s]+?\.md)(#[^)\s]*)?\)/g, (whole, text: string, href: string) => {
        if (/^[a-z]+:/i.test(href)) return whole;
        const target = resolveRepoLink(doc.repoPath, decodeURI(href));
        const path = target ? docPath.get(target) : undefined;
        if (!path) return whole;
        const link = wikilink(path, text);
        return inTable ? link.replace("|", "\\|") : link;
      });
    })
    .join("\n");
}

const docTitle = (doc: WikiDoc, body: string) => /^#\s+(.+)$/m.exec(body)?.[1].trim() ?? doc.repoPath.split("/").pop()!.replace(/\.md$/, "");

function docPages(input: FirmWikiInput, docPath: Map<string, string>): { pages: WikiPage[]; index: WikiPage | null } {
  if (input.docs.length === 0) return { pages: [], index: null };
  const pages: WikiPage[] = [];
  const links: string[] = [];
  for (const doc of [...input.docs].sort((a, b) => a.repoPath.localeCompare(b.repoPath))) {
    const path = docPath.get(doc.repoPath)!;
    const { header, body } = splitFrontmatter(doc.markdown);
    const title = docTitle(doc, body);
    const head = header ? `\`\`\`yaml\n${header}\n\`\`\`\n\n` : "";
    pages.push(page(path, { title, type: "firm-document", source: `repo: ${doc.repoPath}`, tags: ["document"] }, input.generatedOn, `${head}${linkDocs(doc, body, docPath)}`));
    links.push(`- ${wikilink(path, title)} — \`${doc.repoPath}\``);
  }
  const index = page(P.docs, { title: "Firm documents", type: "index", source: "repo: docs/", tags: ["document"] }, input.generatedOn, `# Firm documents\n\nDesign notes, decisions and the AI desks' SOPs, as kept with the app.\n\n${links.join("\n")}`);
  return { pages, index };
}

// ── The vault ───────────────────────────────────────────────

/** Builds every page of the Firm Wiki vault. */
export function buildFirmWiki(input: FirmWikiInput): WikiPage[] {
  const paths = new Paths();
  const docPath = new Map(input.docs.map((d) => [d.repoPath, paths.claim(pagePath("Docs", ...d.repoPath.replace(/^docs\//, "").replace(/\.md$/, "").split("/")))]));

  const ai = aiPages(input, docPath);
  const deadlines = deadlinePages(input, paths);
  const fees = feePage(input);
  const charts = chartPages(input, paths);
  const firm = firmPage(input);
  const docs = docPages(input, docPath);
  const audit = auditRulePages(input, paths);
  const playbooks = playbookPages(input, paths);

  const sections: string[] = [
    `## AI employees\n\n- ${wikilink(P.houseRules, "House rules")}\n- ${wikilink(P.marketingRules, "Marketing rules")}\n- ${wikilink(P.workforce, "AI workforce")}`,
    `## BIR deadlines\n\n- ${wikilink(P.deadlines, "BIR deadline rules")}${deadlines.holidayLinks.map((l) => `\n- ${l}`).join("")}`,
    `## Fees\n\n${fees ? `- ${wikilink(P.fees, "Fee schedule")}` : (input.withheld?.feeSchedule ?? "No fee schedule is active yet.")}`,
  ];
  if (charts.index) sections.push(`## Chart of accounts\n\n- ${wikilink(P.charts, "Chart-of-accounts templates")}`);
  sections.push(`## The firm\n\n${firm ? `- ${wikilink(P.firm, "Firm profile")}\n` : ""}- ${wikilink(P.meetingTemplate, "Meeting minutes template")}`);
  if (audit) {
    const approved = input.auditRules.filter((r) => r.approval === "approved").length;
    sections.push(`## BIR Audit Rules\n\n- ${wikilink(P.auditRules, "BIR Audit Rules")} (${approved} of ${input.auditRules.length} cards approved)\n- ${wikilink(P.auditThresholds, "Audit risk thresholds")}`);
  }
  if (playbooks) {
    const all = input.playbooks.flatMap((p) => p.sections);
    sections.push(`## Industry Playbooks\n\n- ${wikilink(P.playbooks, "Industry Playbooks")} (${all.filter((s) => s.approvedBodyMd !== null).length} of ${input.playbooks.length * PLAYBOOK_SECTIONS.length} sections approved)`);
  }
  if (docs.index) sections.push(`## Firm documents\n\n- ${wikilink(P.docs, "Firm documents")} (design notes, decisions and desk SOPs)`);
  sections.push(`## Coming later\n\n${COMING_LATER.map((c) => `- ${c}`).join("\n")}`);

  const home = page(
    HOME_PATH,
    { title: "Firm Wiki", type: "index", source: "app", tags: ["index"] },
    input.generatedOn,
    [
      "# Tallo CPA Firm Wiki",
      `Generated on ${input.generatedOn}. ${FIRM_WIKI_NOTICE}`,
      "Firm-level knowledge only: SOPs, rules, the fee schedule and templates. No client data.",
      ...sections,
    ].join("\n\n"),
  );

  return [home, ...ai, deadlines.index, ...deadlines.pages, ...(fees ? [fees] : []), ...(charts.index ? [charts.index, ...charts.pages] : []), ...(firm ? [firm] : []), meetingTemplatePage(input), ...(audit ? [audit.index, audit.thresholds, ...audit.pages] : []), ...(playbooks ? [playbooks.index, ...playbooks.pages] : []), ...(docs.index ? [docs.index, ...docs.pages] : [])];
}
