/**
 * The scope rule for meetings (docs/SECOND-MEMORY.md §3, DECISIONS Q87): liquidation,
 * rehabilitation and receivership stay outside TalloCPA OS. A meeting whose text mentions
 * court-appointed work is flagged, and cannot be accepted until the Owner clears it.
 *
 * The database decides (private.meeting_scope_terms, migration 20270117000001_meetings.sql,
 * run by a trigger on every write of a meeting); this is the same list for the app, so the
 * Add minutes form can warn before saving. supabase/tests/meetings.test.ts checks both agree.
 *
 * Whole words, any case. Written to catch court cases without flagging everyday words:
 * "courtesy", "receivables", "liquidation of cash advances", a construction client's "road
 * rehabilitation project" and a mall's "food court" are not flagged.
 */
export interface ScopeTerm {
  label: string;
  pattern: RegExp;
}

export const SCOPE_TERMS: readonly ScopeTerm[] = [
  { label: "court", pattern: /\bcourts?\b/i },
  { label: "receiver", pattern: /\breceivers?\b/i },
  { label: "receivership", pattern: /\breceiverships?\b/i },
  {
    label: "rehabilitation",
    pattern:
      /\b(corporate|financial)\s+rehabilitation\b|\brehabilitation\s+(plans?|proceedings?|petitions?|cases?|courts?|receivers?)\b|\bunder\s+rehabilitation\b|\bpetitions?\s+for\s+rehabilitation\b/i,
  },
  {
    label: "liquidation",
    pattern:
      /\b(voluntary|involuntary|corporate|judicial)\s+liquidation\b|\bliquidation\s+(proceedings?|petitions?|plans?|courts?|orders?)\b|\b(petitions?\s+for|orders?\s+of)\s+liquidation\b|\b(under|in)\s+liquidation\b/i,
  },
  { label: "liquidator", pattern: /\bliquidators?\b/i },
  { label: "creditors' committee", pattern: /\bcreditors?['’]?\s+committees?\b|\bcommittees?\s+of\s+creditors\b/i },
  { label: "stay order", pattern: /\bstay\s+(or\s+suspension\s+)?orders?\b/i },
  { label: "commencement order", pattern: /\bcommencement\s+orders?\b/i },
  { label: "FRIA", pattern: /\bfria\b/i },
  { label: "insolvency", pattern: /\binsolven(cy|t)\b/i },
  { label: "bankruptcy", pattern: /\bbankrupt(cy|cies)?\b/i },
];

/** A mall's food court is a place, not a court. */
const IGNORED = /\bfood\s+courts?\b/gi;

/** The scope terms a text mentions, in list order (empty when none). */
export function scopeTerms(text: string | null | undefined): string[] {
  const t = (text ?? "").replace(IGNORED, " ");
  if (!t.trim()) return [];
  return SCOPE_TERMS.filter((s) => s.pattern.test(t)).map((s) => s.label);
}

/** "Mentions: court, receivership", as the database stores it, or null. */
export function scopeReason(text: string | null | undefined): string | null {
  const terms = scopeTerms(text);
  return terms.length ? `Mentions: ${terms.join(", ")}` : null;
}

/** The banner on a flagged meeting. */
export const COURT_FLAG_BANNER =
  "This meeting may concern court-appointed work (liquidation, rehabilitation or receivership), which stays outside TalloCPA OS. The Owner checks it before it can be accepted.";
