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
  docs: readonly WikiDoc[];
}

/** Firm Wiki parts the design (SECOND-MEMORY §4.1) names that the app does not have yet. */
export const COMING_LATER: readonly string[] = [
  "FS notes library",
  "Tone guide",
  "Chart-of-accounts mapping rules (SECOND-MEMORY §9, build step 6)",
  "Industry Playbooks (§10, build step 7)",
  "BIR industry benchmarks (§11, build step 8)",
  "BIR Audit Rules library (§12, build step 9)",
];

export const HOME_PATH = "Home.md";

const P = {
  houseRules: pagePath("AI", "House rules"),
  marketingRules: pagePath("AI", "Marketing rules"),
  workforce: pagePath("AI", "AI workforce"),
  deadlines: pagePath("Deadlines", "BIR deadline rules"),
  firm: pagePath("Firm", "Firm profile"),
  fees: pagePath("Fees", "Fee schedule"),
  charts: pagePath("Chart of accounts", "Chart-of-accounts templates"),
  docs: pagePath("Docs", "Firm documents"),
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
    ...(sections.length ? sections : ["No deadline rules saved yet."]),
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

// ── Repository documents ────────────────────────────────────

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

/** Turns Markdown links to other included documents into [[wikilinks]]; other links stay as they are. */
function linkDocs(doc: WikiDoc, body: string, docPath: Map<string, string>): string {
  return body.replace(/\[([^\]]+)\]\(([^)\s]+?\.md)(#[^)\s]*)?\)/g, (whole, text: string, href: string) => {
    if (/^[a-z]+:/i.test(href)) return whole;
    const target = resolveRepoLink(doc.repoPath, decodeURI(href));
    const path = target ? docPath.get(target) : undefined;
    return path ? wikilink(path, text) : whole;
  });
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

  const sections: string[] = [
    `## AI employees\n\n- ${wikilink(P.houseRules, "House rules")}\n- ${wikilink(P.marketingRules, "Marketing rules")}\n- ${wikilink(P.workforce, "AI workforce")}`,
    `## BIR deadlines\n\n- ${wikilink(P.deadlines, "BIR deadline rules")}${deadlines.holidayLinks.map((l) => `\n- ${l}`).join("")}`,
    `## Fees\n\n${fees ? `- ${wikilink(P.fees, "Fee schedule")}` : "No fee schedule is active yet."}`,
  ];
  if (charts.index) sections.push(`## Chart of accounts\n\n- ${wikilink(P.charts, "Chart-of-accounts templates")}`);
  if (firm) sections.push(`## The firm\n\n- ${wikilink(P.firm, "Firm profile")}`);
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

  return [home, ...ai, deadlines.index, ...deadlines.pages, ...(fees ? [fees] : []), ...(charts.index ? [charts.index, ...charts.pages] : []), ...(firm ? [firm] : []), ...(docs.index ? [docs.index, ...docs.pages] : [])];
}
