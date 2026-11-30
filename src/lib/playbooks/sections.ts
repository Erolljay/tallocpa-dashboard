/**
 * Industry Playbooks (docs/SECOND-MEMORY.md §10.2): one playbook per industry, in six
 * sections, each drafted with citations and approved by the Owner section by section
 * (public.industry_playbook_sections, migration 20270117000004). Pure helpers for the
 * app, the Firm Wiki and the AI tools.
 */

export const PLAYBOOK_SECTIONS = ["how_it_runs", "coa_template", "best_practice", "tax_points", "audit_findings", "documents_to_ask"] as const;
export type PlaybookSection = (typeof PLAYBOOK_SECTIONS)[number];
export type PlaybookStatus = "draft" | "approved";

export const SECTION_LABEL: Record<PlaybookSection, string> = {
  how_it_runs: "How it runs",
  coa_template: "Chart of accounts template",
  best_practice: "Best practice",
  tax_points: "Tax points",
  audit_findings: "Common audit findings",
  documents_to_ask: "Documents to ask for",
};

export const isPlaybookSection = (v: unknown): v is PlaybookSection => typeof v === "string" && (PLAYBOOK_SECTIONS as readonly string[]).includes(v);

export interface Citation {
  source: string;
  url: string;
  /** YYYY-MM-DD. */
  valid_as_of: string;
}

/** The columns the app reads (public.industry_playbook_sections). */
export const PLAYBOOK_COLUMNS =
  "id, industry_id, section, body_md, citations, status, version, prepared_by_user, prepared_by_ai, prepared_by_name, prepared_at, approved_by, approved_at, approved_version, approved_body_md, approved_citations, review_due, return_note, returned_version, returned_at";

export interface PlaybookRow {
  id: string;
  industry_id: string;
  section: PlaybookSection;
  body_md: string;
  citations: Citation[];
  status: PlaybookStatus;
  version: number;
  prepared_by_user: string | null;
  prepared_by_ai: string | null;
  prepared_by_name: string | null;
  prepared_at: string;
  approved_by: string | null;
  approved_at: string | null;
  approved_version: number | null;
  approved_body_md: string | null;
  approved_citations: Citation[] | null;
  review_due: string | null;
  return_note: string | null;
  returned_version: number | null;
  returned_at: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/**
 * Citations typed one per line as "source | link | valid as of" (the link may be left
 * empty: "source | | 2026-11-30"). Blank lines are skipped. Mirrors the database check
 * (private.playbook_citations).
 */
export function parseCitations(text: string): { value: Citation[] } | { error: string } {
  const out: Citation[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 50) return { error: "At most 50 citations." };
  for (const [i, line] of lines.entries()) {
    const parts = line.split("|").map((p) => p.trim());
    if (parts.length !== 3) return { error: `Citation ${i + 1}: write it as source | link | valid as of (YYYY-MM-DD).` };
    const [source, url, asOf] = parts;
    if (!source || source.length > 300) return { error: `Citation ${i + 1}: name the source (300 characters at most).` };
    if (url && (!/^https?:\/\/\S+$/.test(url) || url.length > 1000)) return { error: `Citation ${i + 1}: the link must start with http:// or https://.` };
    if (!isDate(asOf)) return { error: `Citation ${i + 1}: the valid-as-of date must be a date, YYYY-MM-DD.` };
    out.push({ source, url, valid_as_of: asOf });
  }
  return { value: out };
}

/** The textarea form of citations, for editing. */
export const citationsText = (c: readonly Citation[] | null | undefined) => (c ?? []).map((x) => `${x.source} | ${x.url} | ${x.valid_as_of}`).join("\n");

/** Review state of an approved section: due within 30 days is "soon"; past is "overdue". */
export function reviewState(reviewDue: string | null, today: string): "none" | "ok" | "soon" | "overdue" {
  if (!reviewDue) return "none";
  if (reviewDue < today) return "overdue";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  return reviewDue <= soon.toISOString().slice(0, 10) ? "soon" : "ok";
}

/** Whether a newer draft waits on top of an approved text (show the difference). */
export const hasPendingDraft = (r: Pick<PlaybookRow, "status" | "approved_version">) => r.status === "draft" && r.approved_version !== null;

export type DiffLine = { kind: "same" | "added" | "removed"; text: string };

/** Line-by-line difference from `before` to `after` (longest common subsequence). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ kind: "removed", text: a[i++] });
    else out.push({ kind: "added", text: b[j++] });
  }
  while (i < n) out.push({ kind: "removed", text: a[i++] });
  while (j < m) out.push({ kind: "added", text: b[j++] });
  return out;
}

/** The citations that changed between two lists, by their text. */
export function citationChanges(before: readonly Citation[], after: readonly Citation[]): { added: Citation[]; removed: Citation[] } {
  const key = (c: Citation) => `${c.source}\u0000${c.url}\u0000${c.valid_as_of}`;
  const was = new Set(before.map(key));
  const now = new Set(after.map(key));
  return { added: after.filter((c) => !was.has(key(c))), removed: before.filter((c) => !now.has(key(c))) };
}
