/**
 * BIR Audit Rules cards (docs/SECOND-MEMORY.md §12.1): one card per BIR issuance, kept
 * in public.audit_rules (migration 20270116000002). The first seven were researched as
 * Markdown files in docs/bir-audit-rules/; parseCard reads one (its YAML frontmatter
 * and body) so the seed can be generated from the files and tested against them.
 */

export type Approval = "draft" | "approved" | "on_hold";
export type Verification = "official" | "secondary";

export const APPROVAL_LABEL: Record<Approval, string> = { draft: "Draft", approved: "Approved", on_hold: "On hold" };
/** The Badge tone for each approval. */
export const APPROVAL_TONE = { approved: "done", on_hold: "waiting", draft: "neutral" } as const satisfies Record<Approval, string>;
export const VERIFICATION_LABEL: Record<Verification, string> = { official: "Official text", secondary: "Secondary sources" };

export interface CardFile {
  issuance: string;
  title: string;
  dateIssued: string;
  effectivity: string;
  status: string;
  supersedes: string[];
  officialSource: string;
  verifiedAgainst: string;
  /** The approval line as written on the card, e.g. "APPROVED by the Owner, 30 Nov 2026". */
  approvalNote: string;
  approval: Approval;
  verification: Verification;
  researchedOn: string;
  /** The card's Markdown after the frontmatter, starting at its "# " heading. */
  body: string;
}

/** The approval a card's frontmatter line states: APPROVED, ON HOLD, anything else is a draft. */
export function approvalOf(line: string): Approval {
  if (/^\s*APPROVED\b/i.test(line)) return "approved";
  if (/^\s*ON HOLD\b/i.test(line)) return "on_hold";
  return "draft";
}

/** "official text — …" or "secondary — …". */
export const verificationOf = (line: string): Verification => (/^\s*official\b/i.test(line) ? "official" : "secondary");

/** Reads one card file. Frontmatter values are JSON strings or JSON arrays of strings, as the research wrote them. */
export function parseCard(markdown: string): CardFile {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(markdown.replace(/\r\n/g, "\n"));
  if (!m) throw new Error("The card has no frontmatter");
  const fm = new Map<string, unknown>();
  for (const line of m[1].split("\n")) {
    const kv = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    fm.set(kv[1], JSON.parse(kv[2]));
  }
  const text = (k: string) => {
    const v = fm.get(k);
    if (typeof v !== "string") throw new Error(`The card's ${k} is missing`);
    return v;
  };
  const list = fm.get("supersedes");
  if (!Array.isArray(list) || list.some((x) => typeof x !== "string")) throw new Error("The card's supersedes must be a list");
  return {
    issuance: text("issuance"),
    title: text("title"),
    dateIssued: text("date_issued"),
    effectivity: text("effectivity"),
    status: text("status"),
    supersedes: list as string[],
    officialSource: text("official_source"),
    verifiedAgainst: text("verified_against"),
    approvalNote: text("approval"),
    approval: approvalOf(text("approval")),
    verification: verificationOf(text("verified_against")),
    researchedOn: text("researched_on"),
    body: m[2].trim(),
  };
}

/** The card's key from its file name: "rmo-22-2026.md" → "rmo-22-2026". */
export const cardKey = (fileName: string) => fileName.replace(/\.md$/, "");
