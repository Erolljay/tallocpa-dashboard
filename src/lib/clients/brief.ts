/**
 * The Client Brief (docs/SECOND-MEMORY.md §8) and the client's industry, benchmark line
 * and audit history (§10.1, §11.3, §12.2). Migration 20270115000002_client_industry_brief.sql.
 * Pure helpers: no database, no React.
 */

/** The staff-written sections, in page order. Keys are the client_briefs columns. */
export const BRIEF_SECTIONS = [
  { key: "wants", title: "What they want from us", hint: "Scope per engagement, what matters most to them, what annoys them." },
  { key: "business", title: "The business", hint: "How they earn, where they sell, seasonality, key people." },
  { key: "working_with_us", title: "How they work with us", hint: "Preferred channel, who sends documents and when, habits." },
  { key: "coa_notes", title: "Chart of accounts notes", hint: "Client-specific account titles and how their transactions are mapped." },
  { key: "tax_notes", title: "Tax profile notes", hint: "Special treatments and open BIR matters. Registrations and tax types are shown above." },
  { key: "watch_outs", title: "Watch-outs", hint: "Recurring problems, past findings, sensitive topics." },
  { key: "decisions", title: "Decisions log", hint: "What we agreed, when and why." },
] as const;

export type BriefKey = (typeof BRIEF_SECTIONS)[number]["key"];
export type BriefSections = Record<BriefKey, string>;

/** The database's limit per section. */
export const BRIEF_SECTION_MAX = 20000;

export const EMPTY_BRIEF: BriefSections = Object.fromEntries(BRIEF_SECTIONS.map((s) => [s.key, ""])) as BriefSections;

/** A brief row (or nothing yet) as the sections, empty where unwritten. */
export function briefFromRow(row: Partial<Record<BriefKey, string | null>> | null | undefined): BriefSections {
  return Object.fromEntries(BRIEF_SECTIONS.map((s) => [s.key, row?.[s.key] ?? ""])) as BriefSections;
}

/** The sections posted by the brief form. Line endings are normalised; outer blank lines dropped. */
export function briefFromForm(form: FormData): { sections: BriefSections } | { error: string } {
  const out = { ...EMPTY_BRIEF };
  for (const s of BRIEF_SECTIONS) {
    const text = String(form.get(s.key) ?? "").replace(/\r\n?/g, "\n").replace(/^\s*\n|\s+$/g, "");
    if (text.length > BRIEF_SECTION_MAX) return { error: `${s.title} is too long (${BRIEF_SECTION_MAX.toLocaleString("en-PH")} characters at most).` };
    out[s.key] = text;
  }
  return { sections: out };
}

/** The sections whose text differs. */
export function changedSections(before: BriefSections, after: BriefSections): BriefKey[] {
  return BRIEF_SECTIONS.map((s) => s.key).filter((k) => before[k] !== after[k]);
}

// ── Audit history ───────────────────────────────────────────────

export const AUDIT_HISTORY = ["unknown", "never_audited", "audited"] as const;
export type AuditHistory = (typeof AUDIT_HISTORY)[number];

export const AUDIT_HISTORY_LABEL: Record<AuditHistory, string> = {
  unknown: "Not recorded",
  never_audited: "Never audited",
  audited: "Audited",
};

export const isAuditHistory = (v: unknown): v is AuditHistory => typeof v === "string" && (AUDIT_HISTORY as readonly string[]).includes(v);

/** "Audited, last in 2019", "Never audited", "Not recorded". */
export function auditHistoryText(history: AuditHistory, lastAuditedYear: number | null): string {
  if (history === "audited") return lastAuditedYear ? `Audited, last in ${lastAuditedYear}` : "Audited";
  return AUDIT_HISTORY_LABEL[history];
}

/**
 * Years without an audit before the signal turns amber (§12.2, RMO 22-2026: "more than
 * 5 years in operation and never audited"). A setting tied to the approved rule card
 * once the Audit Risk Check is built (build step 10).
 */
export const YEARS_WITHOUT_AUDIT = 5;

export interface AuditSignal {
  tone: "neutral" | "waiting" | "done";
  text: string;
}

/** Whole years from a YYYY-MM-DD date to another, counting only completed years. */
export function wholeYearsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  let years = ty - fy;
  if (tm < fm || (tm === fm && td < fd)) years -= 1;
  return Math.max(0, years);
}

/**
 * The "years since last audit" signal for the brief. `registeredOn` is the client's
 * registration date (YYYY-MM-DD) or null; `today` is Manila's date (YYYY-MM-DD).
 */
export function auditSignal(input: { history: AuditHistory; lastAuditedYear: number | null; registeredOn: string | null; today: string }): AuditSignal {
  const { history, lastAuditedYear, registeredOn, today } = input;
  const year = Number(today.slice(0, 4));
  if (history === "unknown") return { tone: "neutral", text: "Audit history not recorded yet." };
  if (history === "audited") {
    if (!lastAuditedYear) return { tone: "neutral", text: "Audited; year not recorded." };
    const since = year - lastAuditedYear;
    return since > YEARS_WITHOUT_AUDIT
      ? { tone: "waiting", text: `Last audited ${since} years ago (${lastAuditedYear}): more than ${YEARS_WITHOUT_AUDIT} years.` }
      : { tone: "done", text: `Last audited in ${lastAuditedYear}.` };
  }
  if (!registeredOn) return { tone: "neutral", text: "Never audited; registration date not recorded, so years in operation are unknown." };
  const years = wholeYearsBetween(registeredOn, today);
  return years > YEARS_WITHOUT_AUDIT
    ? { tone: "waiting", text: `More than ${YEARS_WITHOUT_AUDIT} years in operation (${years}) and never audited.` }
    : { tone: "done", text: `Never audited; ${years} year${years === 1 ? "" : "s"} in operation.` };
}

/** Parse the audit fields of the classification form. */
export function parseAuditFields(historyRaw: unknown, yearRaw: unknown, thisYear: number): { history: AuditHistory; year: number | null } | { error: string; field: "audit_history" | "last_audited_year" } {
  const history = String(historyRaw ?? "") || "unknown";
  if (!isAuditHistory(history)) return { error: "Choose the audit history.", field: "audit_history" };
  if (history !== "audited") return { history, year: null };
  const text = String(yearRaw ?? "").trim();
  if (!/^\d{4}$/.test(text)) return { error: "Enter the last year the BIR audited this client.", field: "last_audited_year" };
  const year = Number(text);
  if (year < 1950 || year > thisYear) return { error: `Enter a year from 1950 to ${thisYear}.`, field: "last_audited_year" };
  return { history, year };
}

// ── Benchmarks ──────────────────────────────────────────────────

export interface BenchmarkLine {
  id: string;
  row_no: number;
  psic: string | null;
  industry: string;
  taxpayer_kind: "IND" | "NON-IND" | null;
  gpr: string | number | null;
  it_rate: string | number | null;
  vat_rate: string | number | null;
  confidence: "high" | "low";
}

/**
 * "HARDWARE (NON-IND.) · PSIC 5143/5234". The industry name is kept as printed on the
 * scan, which already says IND / NON-IND where the table does.
 */
export function benchmarkLineLabel(line: Pick<BenchmarkLine, "industry" | "psic" | "row_no">): string {
  return `${line.row_no}. ${line.industry}${line.psic ? ` · PSIC ${line.psic}` : ""}`;
}

/** A rate as printed, with a % sign; a dash when blank. */
export function rateText(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  return `${String(v)}%`;
}

/**
 * The benchmark lines for a picker: those suggested for the client's industries first,
 * then the rest, each in table order.
 */
export function groupBenchmarkLines<T extends { id: string; row_no: number }>(lines: T[], suggestedIds: Iterable<string>): { suggested: T[]; others: T[] } {
  const want = new Set(suggestedIds);
  const sorted = [...lines].sort((a, b) => a.row_no - b.row_no);
  return { suggested: sorted.filter((l) => want.has(l.id)), others: sorted.filter((l) => !want.has(l.id)) };
}
