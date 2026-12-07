/**
 * The Client Wiki vault (docs/SECOND-MEMORY.md §4.1 and §5, build step 11): one section
 * per client under `Clients/<Client name>/`, for the Owner only (Q86). Markdown pages with
 * YAML frontmatter and [[wikilinks]] for Obsidian.
 *
 * Pure: the caller loads one client's data (client-load.ts, with the caller's own
 * session) and passes plain objects; the output is a list of pages. Deterministic: the
 * same input gives the same pages, byte for byte. Every page stands on its own (frontmatter,
 * back-links, notice), so a single page can be handed to an AI employee (step 12).
 *
 * What is left out on purpose:
 *   - individual ledger entries (books pages carry month totals only, §5);
 *   - meetings that are drafts, rejected, or still court-flagged (Q87, §3);
 *   - the raw text pasted or uploaded for a meeting (only the accepted minutes);
 *   - the proof files on a registration step: their names only, never their contents.
 *
 * The client's own TIN is profile data for the Owner and is kept (unlike the Firm Wiki).
 */
import { BRIEF_SECTIONS, type BriefSections } from "@/lib/clients/brief";
import { filingStatusLabel } from "@/lib/filings/labels";
import { scopeReason } from "@/lib/meetings/scope";
import { daysTone, manilaDate } from "@/lib/registration/slip";
import { daysBetween, daysOpen, progress, routingSlip, STEP_STATUSES, waitingOn, type StepStatus } from "@/lib/registration/steps";
import { frontmatter, type FrontmatterValue, pagePath, safeName, table, wikilink, type WikiPage } from "./markdown";

export const CLIENT_WIKI_NOTICE = "Generated from TalloCPA OS — do not edit here; edit in the app.";
/** The vault's home page and the list of clients. */
export const CLIENT_WIKI_HOME = "Home.md";
export const CLIENTS_INDEX_PATH = pagePath("Clients", "Clients");

// ── Input ───────────────────────────────────────────────────────

export interface WikiClientProfile {
  id: string;
  code: string;
  name: string;
  /** Labels, as the app shows them ("Active", "Corporation"). */
  status: string;
  taxpayerType: string;
  tin: string | null;
  rdoCode: string | null;
  address: string | null;
  /** YYYY-MM-DD, from the COR. */
  registeredOn: string | null;
  taxTypes: string[];
  /** "December". */
  fiscalYearEnd: string;
  /** "eBIRForms", "eFPS (group A)". */
  filingChannel: string;
  bookType: string;
  paymentMode: string;
  submissionCutoffDay: number;
  branch: string | null;
}

export interface WikiContact {
  name: string;
  position: string | null;
  primary: boolean;
}

export interface WikiTeamMember {
  name: string;
  /** "Preparer", "Reviewer". */
  role: string;
}

export interface WikiEngagement {
  service: string;
  status: string;
  startDate: string;
  endDate: string | null;
  monthlyRetainer: number;
  notes: string | null;
  services: { description: string; monthlyFee: number; annualFee: number }[];
}

export interface WikiBenchmarkLine {
  /** "23. HARDWARE (NON-IND.) · PSIC 5143/5234". */
  label: string;
  /** Rates in %, as printed. */
  gpr: number | null;
  itRate: number | null;
  vatRate: number | null;
  /** "RMO 5-2012 Annex B, Metro Manila, as of 2012-06-30". */
  source: string | null;
  verified: boolean;
}

/** One line of the benchmark check, already worded by the app (src/lib/audit/benchmark-check.ts). */
export interface WikiBenchmarkMetric {
  label: string;
  actual: string;
  benchmark: string;
  gap: string;
  rmoClass: string | null;
  source: string | null;
  reason: string | null;
}

export interface WikiBenchmarkCheck {
  /** "2025", "FY ending June 2025". */
  yearLabel: string;
  metrics: WikiBenchmarkMetric[];
}

export type WikiRiskStatus = "green" | "amber" | "red" | "no_data";

/** One row of the Audit Risk Check (src/lib/audit/risk-check.ts), worded by the app. */
export interface WikiRiskRow {
  key: string;
  label: string;
  status: WikiRiskStatus;
  value: string;
  reason: string;
  source: string | null;
  amberText: string;
  redText: string;
  /** The prepared explanation of this signal for the year, if any. */
  explanation: { text: string; documents: string; accepted: boolean; preparedOn: string | null; acceptedOn: string | null } | null;
}

export interface WikiRiskCheck {
  yearLabel: string;
  rows: WikiRiskRow[];
}

export interface WikiCoaRule {
  /** "Party “Globe Telecom”". */
  match: string;
  /** "6150 Communication". */
  account: string;
  note: string;
  priority: number;
}

export interface WikiObligation {
  form: string;
  frequency: string;
  startDate: string;
  endDate: string | null;
}

export interface WikiFiling {
  id: string;
  form: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  statutoryDueDate: string;
  /** The stored status key (filing_instances.status). */
  status: string;
  amendmentNo: number;
  taxDue: number | null;
  filedOn: string | null;
  filingReference: string | null;
  paidOn: string | null;
  paymentReference: string | null;
  catchUp: boolean;
  /** Files kept on the return (filed copy, proof of payment, validation report…), current ones only. */
  files: { kind: string; name: string }[];
  /** Bank payment confirmations attached to the return (Payment Proof Clerk). */
  paymentMail: { paidOn: string | null; paymentReference: string | null; birReference: string | null }[];
}

export interface WikiBirMail {
  receivedAt: string;
  subject: string;
  /** "Filing confirmation", "Notice (PAN)". */
  kind: string;
  /** The return it was matched to, or null for mail about the client in general. */
  filingId: string | null;
}

export interface WikiBooksTotals {
  /** Debits and credits posted in the month. */
  debits: number;
  credits: number;
  /** Month movement: revenue and other income (credit side), costs, expenses and income tax (debit side). */
  revenue: number;
  costsAndExpenses: number;
  netIncome: number;
  /** Closing balances at month end. */
  assets: number;
  liabilities: number;
  equity: number;
}

export interface WikiBooksMonth {
  /** YYYY-MM. */
  month: string;
  /** "Locked", "Open", "Unlock requested"… */
  status: string;
  lockedOn: string | null;
  /** Totals from the trial balance, or null when the client keeps no books with us that month. */
  totals: WikiBooksTotals | null;
}

export interface WikiRequest {
  id: string;
  subject: string;
  direction: "to_client" | "from_client";
  status: "open" | "answered" | "closed";
  dueDate: string | null;
  createdAt: string;
  closedAt: string | null;
  /** "Monthly AR/AP update for 2026-10" for a standing request; null otherwise. */
  standing: string | null;
}

export interface WikiMeeting {
  id: string;
  heldOn: string;
  title: string;
  attendees: string;
  source: string;
  purpose: string;
  clientAsked: string;
  decisions: string;
  newInformation: string;
  documentsNoted: string;
  actionItems: { who: string; what: string; dueOn?: string; becomes: string }[];
  recordingConsent: string;
  status: "draft" | "accepted" | "rejected";
  courtFlag: boolean;
  /** The Owner cleared the court flag. */
  cleared: boolean;
  acceptedAt: string | null;
}

export type WikiNoteAnchor = { type: "filing" | "request" | "journal_entry"; id: string; label?: string } | { type: "books_month"; id: string; label?: string };

export interface WikiNote {
  id: string;
  at: string;
  author: string | null;
  /** "Habit", "Watch-out"… */
  kind: string;
  pinned: boolean;
  body: string;
  anchor: WikiNoteAnchor | null;
}

/** The website inquiry, discovery-call notes and onboarding answers (the Notes timeline's other sources). */
export interface WikiFirstContact {
  at: string;
  label: string;
  author: string | null;
  body: string | null;
  answers: { question: string; answer: string }[];
}

export interface WikiAuditCase {
  id: string;
  year: number;
  /** "eLA (electronic Letter of Authority)". */
  authority: string;
  authorityNo: string;
  issuedOn: string | null;
  receivedOn: string | null;
  taxesCovered: string[];
  periods: string;
  status: "open" | "closed";
  notes: string;
  events: { kind: string; due: string; receivedOn: string | null; dueOn: string | null; dueBasis: string; doneOn: string | null; notes: string }[];
}

export interface WikiKickoffScript {
  status: string;
  preparedAt: string;
  bodyMd: string;
}

/** One agency step of a registration case, as the routing slip on the case page shows it. */
export interface WikiRegistrationStep {
  id: string;
  code: string;
  /** The office, as the app names it ("BIR", "City Hall"). */
  agency: string;
  label: string;
  /** What the reference number is called on this step ("COR no.", "Permit no."). */
  referenceLabel: string;
  sortOrder: number;
  status: StepStatus;
  referenceNo: string | null;
  /** YYYY-MM-DD, when done. */
  doneOn: string | null;
  governmentFee: number | null;
  notes: string | null;
  /** When the status last changed (timestamp). */
  statusChangedAt: string;
  /** The names of the proof files on the step (receipts, permits, certificates); never their contents. */
  files: string[];
}

/** A registration case (src/lib/registration/steps.ts): new business, renewal, BIR update, branch, closure… */
export interface WikiRegistrationCase {
  id: string;
  /** The kind, as the app names it ("New business", "Annual renewal"). */
  kind: string;
  /** "Annual renewal 2026", "New branch (Jaro)". */
  title: string;
  /** What else the case page header shows: the changes filed, the effective date, the certificate, the city. */
  details: string[];
  status: "open" | "completed" | "cancelled";
  openedAt: string;
  openedBy: string | null;
  closedAt: string | null;
  closedBy: string | null;
  /** YYYY-MM-DD. */
  targetDate: string | null;
  notes: string | null;
  cancelReason: string | null;
  steps: WikiRegistrationStep[];
}

export interface ClientWikiInput {
  /** YYYY-MM-DD, Manila. Also "today" for upcoming/overdue. */
  generatedOn: string;
  /** The client's folder under Clients/ (see clientFolders); the client's name when left out. */
  folder?: string;
  client: WikiClientProfile;
  contacts: WikiContact[];
  team: WikiTeamMember[];
  engagements: WikiEngagement[];
  industries: string[];
  benchmarkLine: WikiBenchmarkLine | null;
  audit: {
    /** "Audited, last in 2019". */
    history: string;
    /** The years-without-audit signal, as the Client Brief words it. */
    signal: string;
  };
  brief: { sections: BriefSections; version: number; savedAt: string | null; savedBy: string | null };
  coaRules: WikiCoaRule[];
  benchmarkCheck: WikiBenchmarkCheck | null;
  benchmarkCheckError: string | null;
  riskCheck: WikiRiskCheck | null;
  riskCheckError: string | null;
  /**
   * The reader may not see the client's books (an AI employee at books access None,
   * AI-WORKFORCE §6): no Books pages, no benchmark check in the brief, and no Audit Risk
   * Check. Notes written on a books month then show on the Notes page.
   */
  booksWithheld?: boolean;
  obligations: WikiObligation[];
  filings: WikiFiling[];
  birMail: WikiBirMail[];
  books: WikiBooksMonth[];
  requests: WikiRequest[];
  meetings: WikiMeeting[];
  notes: WikiNote[];
  firstContact: WikiFirstContact[];
  auditCases: WikiAuditCase[];
  kickoffScripts: WikiKickoffScript[];
  /** Registration cases, open and closed. None when the reader may not see them (row-level security). */
  registrations: WikiRegistrationCase[];
  /** SEC GIS and AFS due dates (Q100). Optional: none for clients that file no SEC reports. */
  secDeadlines?: WikiSecDeadline[];
}

/** One SEC annual filing due date, as computed and stored by the app (Q100). */
export interface WikiSecDeadline {
  year: number;
  kind: "gis" | "afs";
  label: string;
  dueOn: string;
  basis: string | null;
  flag: string | null;
  filed: boolean;
  filedOn: string | null;
  filedReference: string | null;
}

// ── Helpers ─────────────────────────────────────────────────────

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 });
const money = (n: number | null | undefined) => (n === null || n === undefined ? null : peso.format(n));
const manilaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
/** A date or a timestamp as YYYY-MM-DD (timestamps in Manila time). */
export const day = (v: string | null | undefined): string | null => (!v ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : manilaDay.format(new Date(v)));
const monthName = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (ym: string) => monthName.format(new Date(`${ym}-01T00:00:00Z`));
const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Staff and client text as Markdown, but never a [[wikilink]] (a link typed in a note
 * would point at a page the vault does not have) and never an Obsidian comment: `%%`
 * hides everything up to the next `%%`. A backslash after each `%` that starts a pair
 * leaves no `%%` in the file, and Obsidian still shows `%%`.
 */
const text = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\[\[/g, "[\\[")
    .replace(/%(?=%)/g, "%\\")
    .trim();
const block = (s: string | null | undefined, empty = "—") => text(s) || empty;

/** Whether a meeting may enter the memory: accepted, and not court-flagged unless the Owner cleared it (Q87). */
export function meetingInScope(m: WikiMeeting): boolean {
  if (m.status !== "accepted") return false;
  if (m.courtFlag && !m.cleared) return false;
  // A last guard: the minutes' own text, checked with the app's scope terms.
  if (!m.cleared && scopeReason([m.title, m.purpose, m.clientAsked, m.decisions, m.newInformation, m.documentsNoted, ...m.actionItems.map((a) => a.what)].join("\n"))) return false;
  return true;
}

/** The folder for each client: the name, with the code added when two names would share a folder. */
export function clientFolders(clients: readonly { id: string; name: string; code: string }[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const c of clients) count.set(safeName(c.name).toLowerCase(), (count.get(safeName(c.name).toLowerCase()) ?? 0) + 1);
  return new Map(clients.map((c) => [c.id, (count.get(safeName(c.name).toLowerCase()) ?? 0) > 1 ? safeName(`${c.name} (${c.code})`) : safeName(c.name)]));
}

/** The path of a client's index page, "Clients/<folder>/<folder>.md". */
export const clientIndexPath = (folder: string) => pagePath("Clients", folder, folder);

const filingName = (f: Pick<WikiFiling, "periodEnd" | "form" | "amendmentNo">) => `${f.periodEnd.slice(0, 7)} ${f.form}${f.amendmentNo > 0 ? ` amended ${f.amendmentNo}` : ""}`;

/** Filings that get their own page: started, overdue, or with something attached. Upcoming untouched ones stay on Deadlines. */
const filingHasPage = (f: WikiFiling, birMail: WikiBirMail[], notes: WikiNote[], today: string) =>
  f.status !== "not_started" || f.dueDate <= today || f.files.length > 0 || birMail.some((m) => m.filingId === f.id) || notes.some((n) => n.anchor?.type === "filing" && n.anchor.id === f.id);

// ── The plan: every page's path, before any body is written ─────

export type ClientWikiPageType =
  | "client-index"
  | "client-brief"
  | "profile"
  | "deadlines"
  | "filing"
  | "books-month"
  | "requests"
  | "meeting"
  | "notes"
  | "audit-risk"
  | "audit-cases"
  | "timeline"
  | "kickoff-agenda"
  | "registrations"
  | "registration-case";

export interface ClientWikiPageRef {
  path: string;
  type: ClientWikiPageType;
  title: string;
}

interface Plan {
  folder: string;
  index: string;
  brief: string;
  profile: string;
  deadlines: string;
  requests: string;
  notes: string;
  auditRisk: string;
  timeline: string;
  kickoff: string | null;
  /** Registrations.md, when the client has registration cases the reader can see. */
  registrations: string | null;
  filings: Map<string, string>;
  books: Map<string, string>;
  meetings: Map<string, string>;
  auditYears: Map<number, string>;
  cases: Map<string, string>;
  refs: ClientWikiPageRef[];
}

function plan(input: ClientWikiInput): Plan {
  const folder = safeName(input.folder ?? input.client.name);
  const taken = new Set<string>();
  const claim = (path: string) => {
    let p = path;
    for (let n = 2; taken.has(p.toLowerCase()); n++) p = path.replace(/\.md$/, ` (${n}).md`);
    taken.add(p.toLowerCase());
    return p;
  };
  const at = (...segments: string[]) => claim(pagePath("Clients", folder, ...segments));
  const refs: ClientWikiPageRef[] = [];
  const add = (path: string, type: ClientWikiPageType, title: string) => (refs.push({ path, type, title }), path);

  const index = add(claim(clientIndexPath(folder)), "client-index", input.client.name);
  const brief = add(at("Client Brief"), "client-brief", "Client Brief");
  const profile = add(at("Profile"), "profile", "Profile");
  const deadlines = add(at("Deadlines"), "deadlines", "Deadlines");
  const requests = add(at("Requests"), "requests", "Requests");
  const notes = add(at("Notes"), "notes", "Notes");
  const auditRisk = add(at("Audit Risk"), "audit-risk", "Audit Risk");
  const timeline = add(at("Timeline"), "timeline", "Timeline");
  const kickoff = input.kickoffScripts.length ? add(at("Kick-off Agenda"), "kickoff-agenda", "Kick-off agenda") : null;
  const registrations = input.registrations.length ? add(at("Registrations"), "registrations", "Registrations") : null;

  const filings = new Map<string, string>();
  for (const f of sortedFilings(input.filings)) {
    if (filingHasPage(f, input.birMail, input.notes, input.generatedOn)) filings.set(f.id, add(at("Filings", filingName(f)), "filing", `${f.form} ${f.periodLabel}${f.amendmentNo > 0 ? ` (amended ${f.amendmentNo})` : ""}`));
  }
  const books = new Map<string, string>();
  if (!input.booksWithheld) for (const ym of booksMonths(input)) books.set(ym, add(at("Books", ym), "books-month", `Books, ${monthLabel(ym)}`));
  const meetings = new Map<string, string>();
  for (const m of keptMeetings(input.meetings)) meetings.set(m.id, add(at("Meetings", `${m.heldOn} ${m.title}`), "meeting", `${m.title} (${m.heldOn})`));
  const auditYears = new Map<number, string>();
  for (const y of [...new Set(input.auditCases.map((c) => c.year))].sort((a, b) => a - b)) auditYears.set(y, add(at("Audit Cases", String(y)), "audit-cases", `Audit cases, ${y}`));
  const cases = new Map<string, string>();
  for (const k of sortedCases(input.registrations)) cases.set(k.id, add(at("Registrations", `${openedOn(k)} ${k.kind}`), "registration-case", `${k.title} (opened ${openedOn(k)})`));

  return { folder, index, brief, profile, deadlines, requests, notes, auditRisk, timeline, kickoff, registrations, filings, books, meetings, auditYears, cases, refs };
}

const sortedFilings = (fs: WikiFiling[]) => [...fs].sort((a, b) => byString(a.periodEnd, b.periodEnd) || byString(a.form, b.form) || a.amendmentNo - b.amendmentNo || byString(a.id, b.id));
/** Oldest first, as the pages are planned. */
const sortedCases = (ks: WikiRegistrationCase[]) => [...ks].sort((a, b) => byString(a.openedAt, b.openedAt) || byString(a.kind, b.kind) || byString(a.id, b.id));
/** The day the case opened, in Manila (the case page counts from it). */
const openedOn = (k: WikiRegistrationCase) => manilaDate(new Date(k.openedAt));
const keptMeetings = (ms: WikiMeeting[]) => ms.filter(meetingInScope).sort((a, b) => byString(a.heldOn, b.heldOn) || byString(a.title, b.title) || byString(a.id, b.id));
/** Months with books totals, plus months a note is written on. */
function booksMonths(input: ClientWikiInput): string[] {
  const set = new Set(input.books.map((b) => b.month));
  for (const n of input.notes) if (n.anchor?.type === "books_month") set.add(n.anchor.id);
  return [...set].sort(byString);
}

/** Every page of a client's section, without building the pages: path, type and title. */
export function clientWikiPagePaths(input: ClientWikiInput): ClientWikiPageRef[] {
  return plan(input).refs;
}

// ── Pages ───────────────────────────────────────────────────────

function page(input: ClientWikiInput, p: Plan, path: string, meta: { title: string; type: ClientWikiPageType; extra?: Record<string, FrontmatterValue> }, body: string): WikiPage {
  const fm = frontmatter({
    title: meta.title,
    type: meta.type,
    vault: "client-wiki",
    client_code: input.client.code,
    client: input.client.name,
    generated: input.generatedOn,
    tags: ["client-wiki", meta.type],
    ...meta.extra,
  });
  const back = path === p.index ? `${wikilink(CLIENTS_INDEX_PATH, "All clients")} · ${wikilink(CLIENT_WIKI_HOME, "Home")}` : `${wikilink(p.index, input.client.name)} · ${wikilink(CLIENT_WIKI_HOME, "Home")}`;
  return { path, markdown: `${fm}\n${body.trim()}\n\n---\n\n${back} · ${CLIENT_WIKI_NOTICE}\n` };
}

const noteLine = (n: WikiNote, where?: string | null) => `- ${n.pinned ? "Pinned · " : ""}**${n.kind}** · ${day(n.at)}${n.author ? ` · ${text(n.author)}` : ""}${where ? ` · ${where}` : ""}\n\n${indent(block(n.body))}`;
const indent = (s: string) => s.split("\n").map((l) => (l ? `  ${l}` : l)).join("\n");
const notesOn = (input: ClientWikiInput, type: WikiNoteAnchor["type"], id: string) =>
  orderNotes(input.notes.filter((n) => n.anchor?.type === type && n.anchor.id === id));
const orderNotes = (ns: WikiNote[]) => [...ns].sort((a, b) => Number(b.pinned) - Number(a.pinned) || byString(b.at, a.at) || byString(a.id, b.id));
const notesSection = (ns: WikiNote[], empty: string) => `## Notes\n\n${ns.length ? ns.map((n) => noteLine(n)).join("\n\n") : empty}`;

function indexPage(input: ClientWikiInput, p: Plan): WikiPage {
  const c = input.client;
  const filingLinks = sortedFilings(input.filings).filter((f) => p.filings.has(f.id)).reverse();
  const general = input.birMail.filter((m) => !m.filingId || !p.filings.has(m.filingId));
  const sections = [
    `# ${c.name}`,
    `${c.code} · ${c.status} · ${c.taxpayerType}${input.industries.length ? ` · ${input.industries.join(", ")}` : ""}`,
    `## Pages\n\n${[
      `${wikilink(p.brief, "Client Brief")}: read this first`,
      wikilink(p.profile, "Profile"),
      wikilink(p.deadlines, "Deadlines"),
      wikilink(p.requests, "Requests"),
      wikilink(p.notes, "Notes"),
      wikilink(p.auditRisk, "Audit Risk"),
      wikilink(p.timeline, "Timeline"),
      ...(p.kickoff ? [wikilink(p.kickoff, "Kick-off agenda")] : []),
      ...(p.registrations ? [wikilink(p.registrations, "Registrations")] : []),
    ].map((l) => `- ${l}`).join("\n")}`,
    `## Filings\n\n${filingLinks.length ? filingLinks.map((f) => `- ${wikilink(p.filings.get(f.id)!, `${f.form} ${f.periodLabel}${f.amendmentNo ? ` (amended ${f.amendmentNo})` : ""}`)}: ${filingStatusLabel[f.status] ?? f.status}`).join("\n") : "No returns started or due yet."}`,
    `## Books\n\n${input.booksWithheld ? BOOKS_WITHHELD : p.books.size ? [...p.books].reverse().map(([ym, path]) => `- ${wikilink(path, monthLabel(ym))}`).join("\n") : "No books months yet."}`,
    `## Meetings\n\n${p.meetings.size ? keptMeetings(input.meetings).reverse().map((m) => `- ${wikilink(p.meetings.get(m.id)!, `${m.heldOn} ${m.title}`)}`).join("\n") : "No accepted minutes yet."}`,
    `## Audit cases\n\n${p.auditYears.size ? [...p.auditYears].map(([y, path]) => `- ${wikilink(path, String(y))}`).join("\n") : "No BIR audit cases."}`,
  ];
  if (p.registrations) {
    sections.push(`## Registration cases\n\n${registrationOrder(input.registrations).map((k) => `- ${wikilink(p.cases.get(k.id)!, `${openedOn(k)} ${k.title}`)}: ${CASE_STATUS[k.status]}`).join("\n")}`);
  }
  if (general.length) {
    sections.push(`## BIR mail about the client\n\n${table(["Received", "Kind", "Subject"], [...general].sort((a, b) => byString(b.receivedAt, a.receivedAt)).map((m) => [day(m.receivedAt), m.kind, m.subject]))}`);
  }
  return page(input, p, p.index, { title: c.name, type: "client-index", extra: { status: c.status } }, sections.join("\n\n"));
}

function briefPage(input: ClientWikiInput, p: Plan): WikiPage {
  const b = input.brief;
  const line = input.benchmarkLine;
  const parts = [
    `# ${input.client.name}: Client Brief`,
    b.version
      ? `Version ${b.version}${b.savedBy ? `, saved by ${text(b.savedBy)}` : ""}${b.savedAt ? ` on ${day(b.savedAt)}` : ""}. Accepted text only; a draft waiting for acceptance is not shown.`
      : "Not written yet. The sections fill in as the team writes the brief in the app.",
    ...BRIEF_SECTIONS.map((s) => `## ${s.title}\n\n${block(b.sections[s.key], "Not written yet.")}`),
    `## Chart-of-accounts mapping rules\n\n${input.coaRules.length ? table(["Priority", "When", "Account", "Why"], input.coaRules.map((r) => [r.priority, r.match, r.account, r.note])) : "No active rules."}`,
    `## Industry and BIR benchmark\n\n${[
      `- Industry: ${input.industries.length ? input.industries.join(", ") : "not yet classified"}`,
      line
        ? `- Benchmark line: ${line.label}. GPR ${pct(line.gpr)}, income tax ÷ sales ${pct(line.itRate)}, VAT ÷ sales ${pct(line.vatRate)}.${line.source ? ` ${line.source}.` : ""}${line.verified ? "" : " Not yet checked against the scan by a second person."}`
        : "- Benchmark line: not chosen yet",
      "- A risk indicator, never a target: never adjust the client's figures to meet it.",
    ].join("\n")}`,
    ...(input.booksWithheld ? [] : [`## Benchmark check\n\n${benchmarkCheckText(input)}`]),
    `## Audit history\n\n- ${text(input.audit.history)}\n- ${text(input.audit.signal)}\n- Audit Risk Check: ${wikilink(p.auditRisk, "Audit Risk")}${p.auditYears.size ? `\n- Audit cases: ${[...p.auditYears].map(([y, path]) => wikilink(path, String(y))).join(", ")}` : ""}`,
  ];
  return page(input, p, p.brief, { title: "Client Brief", type: "client-brief", extra: { version: b.version } }, parts.join("\n\n"));
}

/** In place of the books, for a reader without books access (booksWithheld). */
export const BOOKS_WITHHELD = "Not shown: your books access to this client is None. The Owner sets books access in Settings → AI employees.";

const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

function benchmarkCheckText(input: ClientWikiInput): string {
  if (input.benchmarkCheckError) return `Not available: ${text(input.benchmarkCheckError)}`;
  const c = input.benchmarkCheck;
  if (!c) return "Not available.";
  return `Taxable year ${c.yearLabel}.\n\n${table(
    ["Measure", "Client", "Benchmark", "Gap", "RMO 5-2012 class", "From / why missing"],
    c.metrics.map((m) => [m.label, m.actual, m.benchmark, m.gap, m.rmoClass, m.source ?? m.reason]),
  )}`;
}

function profilePage(input: ClientWikiInput, p: Plan): WikiPage {
  const c = input.client;
  const line = input.benchmarkLine;
  const rows: [string, string | number | null][] = [
    ["Code", c.code],
    ["Status", c.status],
    ["Taxpayer", c.taxpayerType],
    ["TIN", c.tin],
    ["RDO", c.rdoCode],
    ["Registered address", c.address],
    ["Registered on", c.registeredOn],
    ["Tax types", c.taxTypes.join(", ") || null],
    ["Fiscal year ends", c.fiscalYearEnd],
    ["Filing channel", c.filingChannel],
    ["Books", c.bookType],
    ["Who pays the BIR", c.paymentMode],
    ["Documents due", `day ${c.submissionCutoffDay} of the following month`],
    ["Branch", c.branch],
    ["Industry", input.industries.join(", ") || null],
    ["Benchmark line", line?.label ?? null],
    ["Audit history", input.audit.history],
  ];
  const parts = [
    `# ${c.name}: Profile`,
    table(["Field", "Value"], rows.map(([k, v]) => [k, v])),
    `## Contacts\n\n${input.contacts.length ? table(["Name", "Position", "Primary"], input.contacts.map((x) => [x.name, x.position, x.primary ? "Yes" : ""])) : "No portal contacts yet."}`,
    `## Team\n\n${input.team.length ? table(["Name", "Role"], input.team.map((t) => [t.name, t.role])) : "Nobody is assigned yet."}`,
    `## Engagements\n\n${
      input.engagements.length
        ? input.engagements
            .map(
              (e) =>
                `### ${e.service} (${e.status})\n\n${e.startDate}${e.endDate ? ` to ${e.endDate}` : ", ongoing"} · retainer ${money(e.monthlyRetainer)} a month${e.notes ? `\n\n${text(e.notes)}` : ""}${
                  e.services.length ? `\n\n${table(["Service", "Monthly", "Annual"], e.services.map((s) => [s.description, money(s.monthlyFee), money(s.annualFee)]))}` : ""
                }`,
            )
            .join("\n\n")
        : "No engagement recorded."
    }`,
    `## Obligations\n\n${wikilink(p.deadlines, "Deadlines")} lists every form and its due dates.`,
  ];
  return page(input, p, p.profile, { title: "Profile", type: "profile" }, parts.join("\n\n"));
}

const filingRef = (p: Plan, f: WikiFiling) => (p.filings.has(f.id) ? wikilink(p.filings.get(f.id)!, `${f.form} ${f.periodLabel}`) : `${f.form} ${f.periodLabel}`);
const filed = (f: WikiFiling) => f.status === "filed";

function deadlinesPage(input: ClientWikiInput, p: Plan): WikiPage {
  const today = input.generatedOn;
  const fs = sortedFilings(input.filings);
  const open = fs.filter((f) => !filed(f));
  const overdue = open.filter((f) => f.dueDate < today).sort((a, b) => byString(a.dueDate, b.dueDate) || byString(a.form, b.form));
  const upcoming = open.filter((f) => f.dueDate >= today).sort((a, b) => byString(a.dueDate, b.dueDate) || byString(a.form, b.form));
  const recent = fs.filter(filed).sort((a, b) => byString(b.dueDate, a.dueDate) || byString(a.form, b.form)).slice(0, 12);
  const row = (f: WikiFiling) => [f.dueDate, filingRef(p, f), filingStatusLabel[f.status] ?? f.status, f.dueDate !== f.statutoryDueDate ? `moved from ${f.statutoryDueDate}` : null];
  const auditDue = input.auditCases
    .flatMap((c) => c.events.filter((e) => e.dueOn && !e.doneOn).map((e) => ({ c, e })))
    .sort((a, b) => byString(a.e.dueOn!, b.e.dueOn!));
  const freqOrder: Record<string, number> = { monthly: 0, quarterly: 1, annual: 2 };
  const obligations = [...input.obligations].sort((a, b) => (freqOrder[a.frequency] ?? 9) - (freqOrder[b.frequency] ?? 9) || byString(a.form, b.form) || byString(a.startDate, b.startDate));
  const parts = [
    `# ${input.client.name}: Deadlines`,
    `As of ${today}. Due dates are the app's, from the BIR deadline rules (moved for non-working days).`,
    `## Obligations\n\n${obligations.length ? table(["Form", "Frequency", "Since", "Until"], obligations.map((o) => [o.form, o.frequency, o.startDate, o.endDate ?? "ongoing"])) : "No obligations recorded."}`,
    `## Overdue\n\n${overdue.length ? table(["Due", "Return", "Status", "Note"], overdue.map(row)) : "Nothing overdue."}`,
    `## Upcoming\n\n${upcoming.length ? table(["Due", "Return", "Status", "Note"], upcoming.map(row)) : "Nothing scheduled."}`,
    `## Recently filed\n\n${recent.length ? table(["Due", "Return", "Filed", "Paid"], recent.map((f) => [f.dueDate, filingRef(p, f), f.filedOn, f.paidOn])) : "Nothing filed yet."}`,
    `## BIR audit deadlines\n\n${
      auditDue.length
        ? table(["Due", "What", "Case", "Basis"], auditDue.map(({ c, e }) => [e.dueOn, e.due, wikilink(p.auditYears.get(c.year)!, `${c.year} case`), e.dueBasis]))
        : "No open audit deadlines."
    }`,
    ...secSection(input),
  ];
  return page(input, p, p.deadlines, { title: "Deadlines", type: "deadlines" }, parts.join("\n\n"));
}

/** SEC annual filings (Q100): the GIS and AFS due dates, by year then due date; nothing for a client with none. */
function secSection(input: ClientWikiInput): string[] {
  const rows = [...(input.secDeadlines ?? [])].sort((a, b) => b.year - a.year || byString(a.dueOn, b.dueOn) || byString(a.kind, b.kind));
  if (!rows.length) return [];
  return [
    `## SEC annual filings\n\n${table(
      ["Due", "Filing", "Year", "Status", "Basis"],
      rows.map((d) => [d.dueOn, d.label, String(d.year), d.filed ? `Filed${d.filedOn ? ` ${d.filedOn}` : ""}${d.filedReference ? ` · ${d.filedReference}` : ""}` : d.dueOn < input.generatedOn ? "Overdue" : "Open", [d.basis, d.flag].filter(Boolean).join(" — ") || null]),
    )}`,
  ];
}

const FILE_KIND: Record<string, string> = { filed_copy: "Filed copy", payment_proof: "Proof of payment", validation_report: "Validation report", esubmission_dat: "eSubmission DAT file" };

function filingPage(input: ClientWikiInput, p: Plan, f: WikiFiling): WikiPage {
  const path = p.filings.get(f.id)!;
  const mail = input.birMail.filter((m) => m.filingId === f.id).sort((a, b) => byString(a.receivedAt, b.receivedAt));
  const files = [...f.files].sort((a, b) => byString(a.kind, b.kind) || byString(a.name, b.name));
  const parts = [
    `# ${f.form} ${f.periodLabel}${f.amendmentNo ? ` (amended return ${f.amendmentNo})` : ""}`,
    table(
      ["Field", "Value"],
      [
        ["Status", filingStatusLabel[f.status] ?? f.status],
        ["Period", `${f.periodStart} to ${f.periodEnd}`],
        ["Due", f.dueDate !== f.statutoryDueDate ? `${f.dueDate} (moved from ${f.statutoryDueDate})` : f.dueDate],
        ["Tax due", money(f.taxDue)],
        ["Filed on", f.filedOn],
        ["Filing reference", f.filingReference],
        ["Paid on", f.paidOn],
        ["Payment reference", f.paymentReference],
        ...(f.catchUp ? [["Catch-up", "Filed outside the app, recorded by staff"] as [string, string]] : []),
      ],
    ),
    `## Proof and files\n\n${files.length ? files.map((x) => `- ${FILE_KIND[x.kind] ?? x.kind}: ${text(x.name)}`).join("\n") : "No files kept yet."}${
      f.paymentMail.length ? `\n\nBank confirmations attached:\n\n${table(["Paid on", "Payment reference", "BIR reference"], f.paymentMail.map((m) => [m.paidOn, m.paymentReference, m.birReference]))}` : ""
    }`,
    `## BIR mail matched\n\n${mail.length ? table(["Received", "Kind", "Subject"], mail.map((m) => [day(m.receivedAt), m.kind, m.subject])) : "None."}`,
    notesSection(notesOn(input, "filing", f.id), "No notes on this return."),
    `Back to ${wikilink(p.deadlines, "Deadlines")}.`,
  ];
  return page(input, p, path, { title: `${f.form} ${f.periodLabel}`, type: "filing", extra: { form: f.form, period_end: f.periodEnd, status: f.status } }, parts.join("\n\n"));
}

function booksPage(input: ClientWikiInput, p: Plan, ym: string): WikiPage {
  const path = p.books.get(ym)!;
  const m = input.books.find((b) => b.month === ym);
  const t = m?.totals ?? null;
  const parts = [
    `# Books, ${monthLabel(ym)}`,
    m ? `Status: ${m.status}${m.lockedOn ? ` (locked on ${day(m.lockedOn)})` : ""}.` : "Not among the months loaded for the wiki.",
    `## Totals\n\n${
      t
        ? `${table(
            ["Total", "Amount"],
            [
              ["Debits posted in the month", money(t.debits)],
              ["Credits posted in the month", money(t.credits)],
              ["Revenue and other income", money(t.revenue)],
              ["Costs, expenses and income tax", money(t.costsAndExpenses)],
              ["Net income for the month", money(t.netIncome)],
              ["Assets at month end", money(t.assets)],
              ["Liabilities at month end", money(t.liabilities)],
              ["Equity accounts at month end", money(t.equity)],
            ],
          )}\n\nTotals from the trial balance; the entries themselves stay in the app.`
        : "No totals: the client's books with us do not cover this month."
    }`,
    notesSection(notesOn(input, "books_month", ym), "No notes on this month."),
  ];
  return page(input, p, path, { title: `Books, ${monthLabel(ym)}`, type: "books-month", extra: { month: ym } }, parts.join("\n\n"));
}

const REQUEST_STATUS: Record<WikiRequest["status"], string> = { open: "Open", answered: "Answered", closed: "Closed" };

function requestsPage(input: ClientWikiInput, p: Plan): WikiPage {
  const sorted = [...input.requests].sort((a, b) => byString(b.createdAt, a.createdAt) || byString(a.id, b.id));
  const open = sorted.filter((r) => r.status !== "closed");
  const closed = sorted.filter((r) => r.status === "closed");
  const entry = (r: WikiRequest) => {
    const ns = notesOn(input, "request", r.id);
    const head = `### ${text(r.subject)}\n\n${r.direction === "to_client" ? "We asked the client" : "The client asked us"} · ${REQUEST_STATUS[r.status]} · opened ${day(r.createdAt)}${r.dueDate ? ` · due ${r.dueDate}` : ""}${r.closedAt ? ` · closed ${day(r.closedAt)}` : ""}${r.standing ? ` · ${text(r.standing)}` : ""}`;
    return ns.length ? `${head}\n\n${ns.map((n) => noteLine(n)).join("\n\n")}` : head;
  };
  const parts = [
    `# ${input.client.name}: Requests`,
    `## Open\n\n${open.length ? open.map(entry).join("\n\n") : "No open requests."}`,
    `## Closed\n\n${closed.length ? closed.map(entry).join("\n\n") : "None closed yet."}`,
  ];
  return page(input, p, p.requests, { title: "Requests", type: "requests" }, parts.join("\n\n"));
}

function meetingPage(input: ClientWikiInput, p: Plan, m: WikiMeeting): WikiPage {
  const path = p.meetings.get(m.id)!;
  const items = m.actionItems.filter((a) => a.what.trim());
  const parts = [
    `# ${text(m.title)}`,
    `${m.heldOn} · ${text(m.source)} · accepted${m.acceptedAt ? ` on ${day(m.acceptedAt)}` : ""}`,
    `**Attendees:** ${block(m.attendees)}\n\n**Recording:** ${m.recordingConsent}`,
    `## Purpose of meeting\n\n${block(m.purpose)}`,
    `## What the client asked / wants\n\n${block(m.clientAsked)}`,
    `## Decisions made\n\n${block(m.decisions)}`,
    `## Action items\n\n${items.length ? table(["Who", "What", "By when", "Became"], items.map((a) => [a.who, a.what, a.dueOn ?? null, a.becomes])) : "None."}`,
    `## New information about the client\n\n${block(m.newInformation)}`,
    `## Documents received / to follow\n\n${block(m.documentsNoted)}`,
  ];
  return page(input, p, path, { title: `${m.title} (${m.heldOn})`, type: "meeting", extra: { held_on: m.heldOn } }, parts.join("\n\n"));
}

function notesPage(input: ClientWikiInput, p: Plan): WikiPage {
  // Notes on a filing, month or request live on that page; client-level and entry notes are here.
  const here = orderNotes(input.notes.filter((n) => !n.anchor || n.anchor.type === "journal_entry" || (n.anchor.type === "filing" && !p.filings.has(n.anchor.id)) || (n.anchor.type === "request" && !input.requests.some((r) => r.id === n.anchor!.id)) || (n.anchor.type === "books_month" && !p.books.has(n.anchor.id))));
  const elsewhere = input.notes.length - here.length;
  const line = (n: WikiNote) => {
    const label = text(n.anchor?.label ?? "");
    const where = n.anchor?.type === "journal_entry" ? `on entry ${label}` : n.anchor?.type === "filing" ? `on return ${label}` : n.anchor?.type === "request" ? `on request ${label}` : n.anchor?.type === "books_month" ? `on the books for ${n.anchor.id}` : null;
    return noteLine(n, where?.trim());
  };
  const first = [...input.firstContact].sort((a, b) => byString(a.at, b.at) || byString(a.label, b.label));
  const parts = [
    `# ${input.client.name}: Notes`,
    "The memory: habits, preferences, decisions and watch-outs. Pinned notes first, then newest first.",
    here.length ? here.map(line).join("\n\n") : "No notes on the client yet.",
    ...(elsewhere ? [`${elsewhere} more note${elsewhere === 1 ? " is" : "s are"} kept on the return, books-month and request pages they were written on (see ${wikilink(p.timeline, "Timeline")}).`] : []),
    `## First contact and onboarding\n\n${
      first.length
        ? first
            .map((e) => `### ${text(e.label)} · ${day(e.at)}${e.author ? ` · ${text(e.author)}` : ""}\n\n${[e.answers.length ? table(["Question", "Answer"], e.answers.map((a) => [a.question, a.answer])) : "", text(e.body)].filter(Boolean).join("\n\n") || "—"}`)
            .join("\n\n")
        : "Nothing recorded."
    }`,
  ];
  return page(input, p, p.notes, { title: "Notes", type: "notes" }, parts.join("\n\n"));
}

const RISK_STATUS: Record<WikiRiskStatus, string> = { green: "Green", amber: "Amber", red: "Red", no_data: "No data" };

function auditRiskPage(input: ClientWikiInput, p: Plan): WikiPage {
  const r = input.riskCheck;
  const parts = [`# ${input.client.name}: Audit Risk`];
  if (input.booksWithheld) parts.push(`The Audit Risk Check is calculated from the books. ${BOOKS_WITHHELD}`);
  else if (input.riskCheckError) parts.push(`The Audit Risk Check is not available: ${text(input.riskCheckError)}`);
  else if (!r) parts.push("The Audit Risk Check is not available.");
  else {
    const counts = (["red", "amber", "green", "no_data"] as const).map((s) => `${RISK_STATUS[s]} ${r.rows.filter((x) => x.status === s).length}`).join(" · ");
    parts.push(
      `Taxable year ${r.yearLabel}, calculated by the app. ${counts}.`,
      "A risk indicator, never a target: a gap means asking the client for the reason and the support, never changing the figures (house rule, §12.4).",
      table(["Signal", "Status", "Value", "Amber at", "Red at", "Why"], r.rows.map((x) => [x.label, RISK_STATUS[x.status], x.value, x.amberText, x.redText, x.reason])),
      `## Prepared explanations\n\n${
        r.rows.some((x) => x.explanation)
          ? r.rows
              .filter((x) => x.explanation)
              .map((x) => {
                const e = x.explanation!;
                return `### ${x.label}\n\n${e.accepted ? `Accepted${e.acceptedOn ? ` on ${day(e.acceptedOn)}` : ""}.` : "Prepared, not yet accepted."}\n\n${block(e.text)}${e.documents.trim() ? `\n\n**Documents to prepare:**\n\n${text(e.documents)}` : ""}`;
              })
              .join("\n\n")
          : "No explanations prepared for this year."
      }`,
      `## Where the figures came from\n\n${r.rows.filter((x) => x.source).map((x) => `- ${x.label}: ${x.source}`).join("\n") || "No figures found."}`,
    );
  }
  if (p.auditYears.size) parts.push(`## Audit cases\n\n${[...p.auditYears].map(([y, path]) => `- ${wikilink(path, String(y))}`).join("\n")}`);
  return page(input, p, p.auditRisk, { title: "Audit Risk", type: "audit-risk" }, parts.join("\n\n"));
}

function auditCasesPage(input: ClientWikiInput, p: Plan, year: number): WikiPage {
  const path = p.auditYears.get(year)!;
  const cases = input.auditCases.filter((c) => c.year === year).sort((a, b) => byString(a.receivedOn ?? a.issuedOn ?? "", b.receivedOn ?? b.issuedOn ?? "") || byString(a.id, b.id));
  const parts = [
    `# ${input.client.name}: BIR audit cases, ${year}`,
    ...cases.map((c) => {
      const events = [...c.events].sort((a, b) => byString(a.receivedOn ?? "", b.receivedOn ?? "") || byString(a.dueOn ?? "", b.dueOn ?? ""));
      return [
        `## ${c.authority}${c.authorityNo ? ` ${text(c.authorityNo)}` : ""} (${c.status === "open" ? "open" : "closed"})`,
        table(
          ["Field", "Value"],
          [
            ["Issued", c.issuedOn],
            ["Received", c.receivedOn],
            ["Taxes covered", c.taxesCovered.join(", ") || null],
            ["Periods", c.periods || null],
          ],
        ),
        c.notes.trim() ? text(c.notes) : "",
        events.length
          ? table(["Notice", "Received", "Due", "Done", "Basis", "Notes"], events.map((e) => [e.kind, e.receivedOn, e.dueOn, e.doneOn, e.dueBasis, e.notes]))
          : "No notices recorded yet.",
      ]
        .filter(Boolean)
        .join("\n\n");
    }),
  ];
  return page(input, p, path, { title: `Audit cases, ${year}`, type: "audit-cases", extra: { year } }, parts.join("\n\n"));
}

function kickoffPage(input: ClientWikiInput, p: Plan): WikiPage {
  const s = [...input.kickoffScripts].sort((a, b) => byString(b.preparedAt, a.preparedAt))[0];
  const parts = [`# ${input.client.name}: Kick-off agenda`, `${s.status} · prepared ${day(s.preparedAt)}`, text(s.bodyMd)];
  return page(input, p, p.kickoff!, { title: "Kick-off agenda", type: "kickoff-agenda" }, parts.join("\n\n"));
}

// ── Registrations ───────────────────────────────────────────────

const CASE_STATUS: Record<WikiRegistrationCase["status"], string> = { open: "Open", completed: "Completed", cancelled: "Cancelled" };
/** daysTone's three bands in words: up to a week is normal, over a week needs a follow-up (amber), over two weeks is late (red). */
const DAYS_TONE: Record<ReturnType<typeof daysTone>["tone"], string> = { neutral: "normal", waiting: "amber: follow up", blocked: "red: late" };
const heldText = (days: number | null) => (days === null ? null : `${days} (${DAYS_TONE[daysTone(days).tone]})`);
const WAITING: Record<"client" | "agency", string> = { client: "The client", agency: "An agency" };
const manilaTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** A timestamp as "YYYY-MM-DD HH:mm", Manila time. */
const stamp = (v: string) => `${day(v)} ${manilaTime.format(new Date(v))}`;

/** Open cases first, then closed ones; newest opened first within each. */
const registrationOrder = (ks: WikiRegistrationCase[]) =>
  [...ks].sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open") || byString(b.openedAt, a.openedAt) || byString(a.id, b.id));

/** The case as its page in the app works it out: the routing slip, where the file is now, days open, who it waits on, the fees. */
function caseFacts(k: WikiRegistrationCase, today: string) {
  const opened = openedOn(k);
  const slip = routingSlip(k.steps, opened, today);
  const here = slip.find((r) => r.current) ?? null;
  return {
    opened,
    slip,
    here,
    hereFor: here ? daysBetween(manilaDate(new Date(here.step.statusChangedAt)), today) : null,
    daysOpen: daysOpen(k.steps, opened, k.closedAt ? manilaDate(new Date(k.closedAt)) : today),
    progress: progress(k.steps),
    waiting: waitingOn(k.steps),
    fees: k.steps.reduce((sum, s) => sum + (s.governmentFee ?? 0), 0),
  };
}

const nowAt = (k: WikiRegistrationCase, f: ReturnType<typeof caseFacts>) =>
  f.here ? `${f.here.step.agency}: ${f.here.step.label}` : k.status === "open" ? "All steps finished" : CASE_STATUS[k.status];

function registrationsPage(input: ClientWikiInput, p: Plan): WikiPage {
  const today = input.generatedOn;
  const ordered = registrationOrder(input.registrations).map((k) => ({ k, f: caseFacts(k, today) }));
  const open = ordered.filter(({ k }) => k.status === "open");
  const closed = ordered.filter(({ k }) => k.status !== "open");
  const link = (k: WikiRegistrationCase) => wikilink(p.cases.get(k.id)!, k.title);
  const parts = [
    `# ${input.client.name}: Registrations`,
    `As of ${today}. Each case's routing slip is on its page: the file moves from office to office, with the days it sat at each.`,
    `## Open\n\n${
      open.length
        ? table(
            ["Case", "Opened", "Now at", "Days here", "Days open", "Steps done", "Waiting on", "Target"],
            open.map(({ k, f }) => [link(k), f.opened, nowAt(k, f), heldText(f.here?.days ?? null), f.daysOpen, `${f.progress.done} of ${f.progress.total}`, f.waiting ? WAITING[f.waiting] : null, k.targetDate]),
          )
        : "No open registration cases."
    }`,
    `## Closed\n\n${
      closed.length
        ? table(
            ["Case", "Status", "Opened", "Closed", "Days open", "Steps done"],
            closed.map(({ k, f }) => [link(k), CASE_STATUS[k.status], f.opened, day(k.closedAt), f.daysOpen, `${f.progress.done} of ${f.progress.total}`]),
          )
        : "None closed yet."
    }`,
  ];
  return page(input, p, p.registrations!, { title: "Registrations", type: "registrations" }, parts.join("\n\n"));
}

function registrationCasePage(input: ClientWikiInput, p: Plan, k: WikiRegistrationCase): WikiPage {
  const path = p.cases.get(k.id)!;
  const today = input.generatedOn;
  const f = caseFacts(k, today);
  const by = (who: string | null) => (who ? ` by ${text(who)}` : "");
  const files = f.slip.filter((r) => r.step.files.length);
  const parts = [
    `# ${text(k.title)}`,
    table(
      ["Field", "Value"],
      [
        ["Case", k.kind],
        ...k.details.map((d): [string, string] => ["Details", d]),
        ["Status", CASE_STATUS[k.status]],
        ["Opened", `${stamp(k.openedAt)}${by(k.openedBy)}`],
        ...(k.closedAt ? [[k.status === "cancelled" ? "Cancelled" : "Completed", `${stamp(k.closedAt)}${by(k.closedBy)}`] as [string, string]] : []),
        ["Target date", k.targetDate ? `${k.targetDate}${k.status === "open" && k.targetDate < today ? " (passed)" : ""}` : null],
        ["Now at", nowAt(k, f)],
        ...(f.here ? [["Status there", `${STEP_STATUSES[f.here.step.status]} for ${f.hereFor} days`] as [string, string]] : []),
        ["Days at this step", heldText(f.here?.days ?? null)],
        ["Days open", `${f.daysOpen}${k.closedAt ? "" : ` (as of ${today})`}`],
        ["Steps done", `${f.progress.done} of ${f.progress.total} (steps not needed left out)`],
        ["Waiting on", f.waiting ? WAITING[f.waiting] : "Nobody"],
        ["Government fees", money(f.fees)],
      ],
    ),
    `## Case notes\n\n${block(k.notes, "No notes on the case.")}${k.cancelReason ? `\n\n**Cancelled because:** ${text(k.cancelReason)}` : ""}`,
    `## Routing slip\n\nThe file moves from step to step in order: a step receives it the day the step before it is done (or the day the case opened) and releases it the day it is done. Days held: up to 7 is normal, over 7 amber (follow up), over 14 red (late).\n\n${
      f.slip.length
        ? table(
            ["#", "Step", "Office", "Status", "Received", "Released", "Days held", "Reference no.", "Gov't fee", "Notes", "Status changed"],
            f.slip.map(({ step, receivedOn, releasedOn, days, current }, i) => [
              i + 1,
              `${step.label}${current ? " (here now)" : ""}`,
              step.agency,
              STEP_STATUSES[step.status],
              receivedOn,
              releasedOn,
              heldText(days),
              step.referenceNo ? `${step.referenceLabel} ${step.referenceNo}` : null,
              money(step.governmentFee),
              text(step.notes) || null,
              stamp(step.statusChangedAt),
            ]),
          )
        : "No steps on the case."
    }\n\nTotal government fees: ${money(f.fees)}.`,
    `## Proof on file\n\n${files.length ? `${files.map((r) => `- ${text(r.step.label)}: ${r.step.files.map(text).join(", ")}`).join("\n")}\n\nFile names only; the files stay in the app.` : "No files attached."}`,
    `Back to ${wikilink(p.registrations!, "Registrations")}.`,
  ];
  return page(input, p, path, { title: `${k.title} (opened ${f.opened})`, type: "registration-case", extra: { kind: k.kind, status: k.status, opened: f.opened } }, parts.join("\n\n"));
}

interface Event {
  on: string;
  what: string;
}

function timelinePage(input: ClientWikiInput, p: Plan): WikiPage {
  const ev: Event[] = [];
  const push = (on: string | null | undefined, what: string) => {
    const d = day(on);
    if (d) ev.push({ on: d, what });
  };
  for (const n of input.notes) {
    const where = n.anchor?.type === "filing" && p.filings.has(n.anchor.id) ? wikilink(p.filings.get(n.anchor.id)!) : n.anchor?.type === "books_month" && p.books.has(n.anchor.id) ? wikilink(p.books.get(n.anchor.id)!) : n.anchor?.type === "request" ? wikilink(p.requests, "Requests") : wikilink(p.notes, "Notes");
    push(n.at, `Note (${n.kind}) ${where}: ${oneLine(n.body)}`);
  }
  for (const e of input.firstContact) push(e.at, `${oneLine(e.label)} ${wikilink(p.notes, "Notes")}`);
  for (const m of keptMeetings(input.meetings)) push(m.heldOn, `Meeting ${wikilink(p.meetings.get(m.id)!, m.title)}`);
  for (const f of input.filings) {
    if (f.filedOn) push(f.filedOn, `Filed ${filingRef(p, f)}`);
    if (f.paidOn && f.paidOn !== f.filedOn) push(f.paidOn, `Paid ${filingRef(p, f)}`);
  }
  for (const m of input.birMail) push(m.receivedAt, `BIR mail: ${m.kind}, ${oneLine(m.subject)}${m.filingId && p.filings.has(m.filingId) ? ` ${wikilink(p.filings.get(m.filingId)!)}` : ""}`);
  for (const r of input.requests) {
    push(r.createdAt, `Request opened: ${oneLine(r.subject)} ${wikilink(p.requests, "Requests")}`);
    if (r.closedAt) push(r.closedAt, `Request closed: ${oneLine(r.subject)} ${wikilink(p.requests, "Requests")}`);
  }
  for (const b of input.books) if (b.lockedOn) push(b.lockedOn, `Books locked: ${wikilink(p.books.get(b.month)!, monthLabel(b.month))}`);
  for (const c of input.auditCases) {
    const link = wikilink(p.auditYears.get(c.year)!, `${c.year} case`);
    for (const e of c.events) {
      push(e.receivedOn, `BIR audit: ${e.kind} received ${link}`);
      push(e.doneOn, `BIR audit: ${e.kind} answered ${link}`);
    }
  }
  for (const k of input.registrations) {
    const link = wikilink(p.cases.get(k.id)!, k.title);
    push(k.openedAt, `Registration opened: ${link}${k.openedBy ? ` by ${text(k.openedBy)}` : ""}`);
    if (k.closedAt) push(k.closedAt, `Registration ${k.status === "cancelled" ? "cancelled" : "completed"}: ${link}${k.closedBy ? ` by ${text(k.closedBy)}` : ""}`);
  }
  if (input.brief.savedAt) push(input.brief.savedAt, `Client Brief version ${input.brief.version} saved ${wikilink(p.brief, "Client Brief")}`);
  ev.sort((a, b) => byString(b.on, a.on) || byString(a.what, b.what));
  const parts = [`# ${input.client.name}: Timeline`, "Newest first.", ev.length ? table(["Date", "What"], ev.map((e) => [e.on, e.what])) : "Nothing recorded yet."];
  return page(input, p, p.timeline, { title: "Timeline", type: "timeline" }, parts.join("\n\n"));
}

/** A one-line summary of free text for a table row. */
function oneLine(s: string | null | undefined, max = 140): string {
  const t = text(s).replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

// ── The vault ───────────────────────────────────────────────────

/** Builds every page of one client's section of the Client Wiki. */
export function buildClientWiki(input: ClientWikiInput): WikiPage[] {
  const p = plan(input);
  const pages: WikiPage[] = [indexPage(input, p), briefPage(input, p), profilePage(input, p), deadlinesPage(input, p), requestsPage(input, p), notesPage(input, p), auditRiskPage(input, p), timelinePage(input, p)];
  if (p.kickoff) pages.push(kickoffPage(input, p));
  if (p.registrations) pages.push(registrationsPage(input, p));
  for (const k of sortedCases(input.registrations)) pages.push(registrationCasePage(input, p, k));
  for (const f of sortedFilings(input.filings)) if (p.filings.has(f.id)) pages.push(filingPage(input, p, f));
  for (const ym of p.books.keys()) pages.push(booksPage(input, p, ym));
  for (const m of keptMeetings(input.meetings)) pages.push(meetingPage(input, p, m));
  for (const y of p.auditYears.keys()) pages.push(auditCasesPage(input, p, y));
  // In plan order, so the list and the pages agree.
  const order = new Map(p.refs.map((r, i) => [r.path, i]));
  return pages.sort((a, b) => order.get(a.path)! - order.get(b.path)!);
}

/** One page of a client's section, or null when the client has no such page (for step 12's wiki_read). */
export function buildClientWikiPage(input: ClientWikiInput, path: string): WikiPage | null {
  return buildClientWiki(input).find((x) => x.path === path) ?? null;
}

export interface ClientWikiIndexEntry {
  name: string;
  code: string;
  status: string;
  /** The client's folder (clientFolders); the name when left out. */
  folder?: string;
}

/** The vault's Home page and Clients/Clients.md, the list of clients with links. */
export function buildClientWikiIndex(clients: readonly ClientWikiIndexEntry[], generatedOn: string): WikiPage[] {
  const sorted = [...clients].sort((a, b) => byString(a.name.toLowerCase(), b.name.toLowerCase()) || byString(a.code, b.code));
  const fm = (title: string, type: string) => frontmatter({ title, type, vault: "client-wiki", generated: generatedOn, tags: ["client-wiki", "index"] });
  const list = sorted.length
    ? table(["Client", "Code", "Status"], sorted.map((c) => [wikilink(clientIndexPath(safeName(c.folder ?? c.name)), c.name), c.code, c.status]))
    : "No clients.";
  const clientsPage: WikiPage = {
    path: CLIENTS_INDEX_PATH,
    markdown: `${fm("Clients", "clients-index")}\n# Clients\n\n${sorted.length} client${sorted.length === 1 ? "" : "s"}, generated on ${generatedOn}.\n\n${list}\n\n---\n\n${wikilink(CLIENT_WIKI_HOME, "Home")} · ${CLIENT_WIKI_NOTICE}\n`,
  };
  const home: WikiPage = {
    path: CLIENT_WIKI_HOME,
    markdown: `${fm("Client Wiki", "index")}\n# Tallo CPA Client Wiki\n\nGenerated on ${generatedOn}. ${CLIENT_WIKI_NOTICE}\n\nThe Owner's memory of each client: brief, profile, deadlines, filings, books totals, requests, accepted minutes, notes, audit risk, audit cases and registration cases. **For the Owner only; it contains client data. Keep it on your own device, not in a shared or synced folder.** Individual ledger entries stay in the app.\n\n- ${wikilink(CLIENTS_INDEX_PATH, "Clients")}\n`,
  };
  return [home, clientsPage];
}
