/**
 * Call scripts (docs/DECISIONS.md Q98; docs/SECOND-MEMORY.md build steps 5a and 5b): the
 * discovery call script a lead's call follows and the kick-off agenda of a new client's
 * kick-off meeting. Both start from the firm's templates in docs/templates/ (embedded in
 * ./template-text.ts, checked byte for byte against the files by templates.test.ts).
 *
 * A script is Markdown. Its questions are read from the numbered sections ("## 1. …"):
 * the numbered items, checklist items ("- [ ] …") and bullets under each heading, grouped
 * by section, so a script can pre-fill the meeting minutes (./prefill.ts). The "Before"
 * and "After" sections are the caller's own preparation and follow-up, not questions.
 * The **[bracketed]** parts are what the AI employee fills; placeholders() lists them.
 *
 * Pure: no database, no React. Migration 20270118000001_call_scripts_prospect_briefs.sql
 * holds the same limits (SCRIPT_LIMITS).
 */
import { DISCOVERY_TEMPLATE_MD, KICKOFF_TEMPLATE_MD } from "./template-text";

export const SCRIPT_KINDS = ["discovery", "kickoff"] as const;
export type ScriptKind = (typeof SCRIPT_KINDS)[number];

export const SCRIPT_STATUSES = ["draft", "ready"] as const;
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];
export const SCRIPT_STATUS_LABEL: Record<ScriptStatus, string> = { draft: "Draft", ready: "Ready" };

/** The database's limits (call_scripts and private.call_script_questions). */
export const SCRIPT_LIMITS = { body: 60000, sections: 30, questionsPerSection: 60, question: 1000, sectionTitle: 200 } as const;

/** One section of a script and its questions, in order. */
export interface ScriptSection {
  section: string;
  questions: string[];
}

export interface ScriptTemplate {
  kind: ScriptKind;
  title: string;
  /** For whom: a lead's discovery call, or a client's kick-off meeting. */
  usedFor: string;
  /** Which docs file it comes from. */
  file: string;
  markdown: string;
  /** "v1", from the template's "Template v1 (…)" line. */
  version: string;
  sections: ScriptSection[];
  placeholders: string[];
}

const NUMBERED_SECTION = /^##\s+(\d+\.\s+.*?)\s*$/;
const ANY_HEADING = /^#{1,6}\s+/;
const ITEM = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)(.*)$/;

/** Removes the Markdown emphasis around words (**bold**, *italic*), keeping the words. */
export function plainText(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** The template version a script names ("Template v1 (30 Nov 2026)" → "v1"), or null. */
export function templateVersion(markdown: string): string | null {
  const m = /\bTemplate\s+(v\d+(?:\.\d+)?)\b/i.exec(markdown);
  return m ? m[1].toLowerCase() : null;
}

/**
 * The questions of a script, by numbered section: each numbered item, checklist item or
 * bullet becomes one question (its continuation lines joined, emphasis removed). Quotes
 * (what to say), paragraphs and notes in italics are not questions. Sections with no
 * question are kept, so the minutes keep the agenda's order.
 */
export function scriptQuestions(markdown: string): ScriptSection[] {
  const out: ScriptSection[] = [];
  let current: ScriptSection | null = null;
  let item: string[] | null = null;
  const flush = () => {
    if (current && item) {
      const q = plainText(item.join(" ")).slice(0, SCRIPT_LIMITS.question);
      if (q) current.questions.push(q);
    }
    item = null;
  };
  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = NUMBERED_SECTION.exec(raw);
    if (heading) {
      flush();
      current = { section: plainText(heading[1]).slice(0, SCRIPT_LIMITS.sectionTitle), questions: [] };
      out.push(current);
      continue;
    }
    if (ANY_HEADING.test(raw) || /^\s*-{3,}\s*$/.test(raw)) {
      flush();
      current = null;
      continue;
    }
    if (!current) continue;
    const it = ITEM.exec(raw);
    if (it) {
      flush();
      item = [it[2]];
      continue;
    }
    // A continuation line of the item above (indented, not blank).
    if (item && /^\s+\S/.test(raw)) {
      item.push(raw.trim());
      continue;
    }
    flush();
  }
  flush();
  return out.slice(0, SCRIPT_LIMITS.sections).map((s) => ({ ...s, questions: s.questions.slice(0, SCRIPT_LIMITS.questionsPerSection) }));
}

/**
 * The **[bracketed]** parts still to fill, in order, each once: "[contact name]",
 * "[industry]", "[cutoff day — default 5th]". A checkbox ("[ ]", "[x]") and a link's
 * text ("[text](url)") are not placeholders. A placeholder may run over two lines.
 */
export function placeholders(markdown: string): string[] {
  // The script starts after its first rule ("---"); the notes above it explain the template.
  const text = markdown.replace(/\r\n?/g, "\n");
  const rule = /^\s*-{3,}\s*$/m.exec(text);
  const flat = (rule ? text.slice(rule.index + rule[0].length) : text).replace(/\s*\n\s*/g, " ");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of flat.matchAll(/\[([^[\]]+)\](?!\()/g)) {
    const inner = m[1].trim();
    if (!inner || /^[xX]$/.test(inner)) continue;
    const p = `[${inner}]`;
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

function template(kind: ScriptKind, title: string, usedFor: string, file: string, markdown: string): ScriptTemplate {
  return { kind, title, usedFor, file, markdown, version: templateVersion(markdown) ?? "v1", sections: scriptQuestions(markdown), placeholders: placeholders(markdown) };
}

export const DISCOVERY_TEMPLATE = template("discovery", "Discovery call script", "A lead's discovery call", "docs/templates/discovery-call-script.md", DISCOVERY_TEMPLATE_MD);
export const KICKOFF_TEMPLATE = template("kickoff", "Kick-off agenda", "A new client's kick-off meeting", "docs/templates/onboarding-kickoff-agenda.md", KICKOFF_TEMPLATE_MD);

export const TEMPLATES: Record<ScriptKind, ScriptTemplate> = { discovery: DISCOVERY_TEMPLATE, kickoff: KICKOFF_TEMPLATE };

export const SCRIPT_KIND_LABEL: Record<ScriptKind, string> = { discovery: DISCOVERY_TEMPLATE.title, kickoff: KICKOFF_TEMPLATE.title };

/** A stored questions column (jsonb), tolerant of anything odd. */
export function questionsFromRow(v: unknown): ScriptSection[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    if (typeof o.section !== "string" || !o.section.trim()) return [];
    const qs = Array.isArray(o.questions) ? o.questions.filter((q): q is string => typeof q === "string" && q.trim() !== "") : [];
    return [{ section: o.section, questions: qs }];
  });
}

/** How many questions a script has. */
export const questionCount = (sections: ScriptSection[]) => sections.reduce((n, s) => n + s.questions.length, 0);
