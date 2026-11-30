/**
 * Chart-of-accounts mapping rules (docs/SECOND-MEMORY.md §9; migration
 * 20270117000003_coa_mapping_rules.sql): the client's reasons for mapping a transaction
 * to an account, applied before the client's history when the app suggests an account
 * title for a document or a batch row. A rule only suggests: staff choose and post.
 *
 * A rule matches what the app reads (OCR fields, the register template); neither has a
 * line description, so the kinds are the party (TIN or exact name), words in the party's
 * name, the document type, and the withholding ATC. Pure.
 */
import { DOC_TYPES, type DocType } from "@/lib/documents/labels";

export const COA_MATCH_KINDS = {
  party: "Supplier or customer is",
  party_contains: "Supplier or customer name contains",
  document_kind: "Document type is",
  atc: "Withholding ATC is",
} as const;
export type CoaMatchKind = keyof typeof COA_MATCH_KINDS;

export const COA_RULE_STATUSES = { proposed: "Proposed", active: "Active", retired: "Retired" } as const;
export type CoaRuleStatus = keyof typeof COA_RULE_STATUSES;

export const COA_RULE_SOURCES = { preparer: "Preparer", meeting: "Meeting", ai_pattern: "AI employee (pattern in past entries)" } as const;
export type CoaRuleSource = keyof typeof COA_RULE_SOURCES;

/** The document types a rule may name: the ones that are booked. */
export const COA_RULE_DOC_TYPES: DocType[] = ["sales_invoice", "purchase_receipt", "bir_2307_received", "bir_2307_issued"];

export interface CoaRuleAccount {
  id: string;
  code: string;
  name: string;
}

export interface CoaRule {
  id: string;
  match_kind: CoaMatchKind;
  match_value: string;
  account_id: string;
  /** The rule's reason, in plain words. */
  note: string;
  /** 1 is applied first. */
  priority: number;
  status: CoaRuleStatus;
  /** For the label; absent when the account cannot be read. */
  account?: CoaRuleAccount | null;
}

/** What the app knows about a document line or a batch row. */
export interface RuleLine {
  party_name?: string | null;
  party_tin?: string | null;
  doc_type?: string | null;
  atc?: string | null;
}

export interface RuleMatch {
  rule: CoaRule;
  account: CoaRuleAccount;
  /** "Rule: <match> → <account> — <reason>", for staff to see why. */
  label: string;
}

/** The columns of a rule the suggestions need. */
export const COA_RULE_COLUMNS = "id, match_kind, match_value, account_id, note, priority, status";

/** The rules with their accounts from the client's chart (already loaded by the page). */
export function attachAccounts<R extends CoaRule>(rules: readonly R[] | null | undefined, chart: readonly CoaRuleAccount[] | null | undefined): R[] {
  const byId = new Map((chart ?? []).map((a) => [a.id, { id: a.id, code: a.code, name: a.name }]));
  return (rules ?? []).map((r) => ({ ...r, account: r.account ?? byId.get(r.account_id) ?? null }));
}

const LEGAL = new Set(["corporation", "corp", "inc", "incorporated", "co", "company", "ltd", "limited", "opc", "the", "and"]);

/** A name for comparing: lower case, no punctuation, no legal-form words (as the batch review). */
export function ruleNameKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .split(" ")
    .filter((w) => w && !LEGAL.has(w))
    .join(" ");
}

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** A party value that is a TIN: 9 digits or more, nothing but digits, dashes and spaces. */
const isTin = (v: string) => /^[\d\s-]+$/.test(v) && digits(v).length >= 9;

/** Whether one rule matches the line. */
export function ruleMatches(rule: Pick<CoaRule, "match_kind" | "match_value">, line: RuleLine): boolean {
  const value = rule.match_value.trim();
  if (!value) return false;
  switch (rule.match_kind) {
    case "party": {
      if (isTin(value)) {
        const want = digits(value);
        const have = digits(line.party_tin);
        if (have.length < 9 || want.slice(0, 9) !== have.slice(0, 9)) return false;
        // A branch other than the head office narrows the rule to that branch.
        const branch = want.slice(9).replace(/^0+$/, "");
        return !branch || have.slice(9).replace(/^0+/, "") === branch.replace(/^0+/, "");
      }
      const key = ruleNameKey(value);
      return Boolean(key) && ruleNameKey(line.party_name) === key;
    }
    case "party_contains": {
      const want = words(value);
      return Boolean(want) && ` ${words(line.party_name)} `.includes(want);
    }
    case "document_kind":
      return Boolean(line.doc_type) && line.doc_type!.trim().toLowerCase() === value.toLowerCase();
    case "atc":
      return Boolean(line.atc) && line.atc!.trim().toUpperCase() === value.toUpperCase();
    default:
      return false;
  }
}

/** The narrower kind wins a tie on priority: a named party before words in a name, then the ATC, then the document type. */
const SPECIFIC: Record<CoaMatchKind, number> = { party: 0, party_contains: 1, atc: 2, document_kind: 3 };

/** Active rules in the order they are tried: priority (1 first), the narrower kind, the longer value. */
export function orderRules<R extends CoaRule>(rules: readonly R[]): R[] {
  return rules
    .filter((r) => r.status === "active")
    .sort((a, b) => a.priority - b.priority || SPECIFIC[a.match_kind] - SPECIFIC[b.match_kind] || b.match_value.length - a.match_value.length || a.id.localeCompare(b.id));
}

/** "Supplier or customer name contains "grabfood"". */
export function matchText(rule: Pick<CoaRule, "match_kind" | "match_value">): string {
  if (rule.match_kind === "document_kind") return `${COA_MATCH_KINDS.document_kind} ${DOC_TYPES[rule.match_value as DocType] ?? rule.match_value}`;
  if (rule.match_kind === "atc") return `${COA_MATCH_KINDS.atc} ${rule.match_value.toUpperCase()}`;
  return `${COA_MATCH_KINDS[rule.match_kind]} “${rule.match_value}”`;
}

export const accountText = (a: CoaRuleAccount | null | undefined) => (a ? `${a.code} ${a.name}`.trim() : "an account you cannot see");

/** "Rule: Supplier or customer name contains "grabfood" → 4020 Sales – Online — gross; commission goes to 6150". */
export function ruleLabel(rule: CoaRule): string {
  const why = rule.note.trim();
  return `Rule: ${matchText(rule)} → ${accountText(rule.account)}${why ? ` — ${why}` : ""}`;
}

/**
 * The first active rule that matches the line, in priority order, with its account; null
 * when none matches. Proposed and retired rules are never applied.
 */
export function matchRule(line: RuleLine, rules: readonly CoaRule[]): RuleMatch | null {
  for (const rule of orderRules(rules)) {
    if (!ruleMatches(rule, line)) continue;
    const account = rule.account ?? { id: rule.account_id, code: "", name: "" };
    return { rule, account, label: ruleLabel(rule) };
  }
  return null;
}

/** A row from Supabase (the account embed may come as an array) as a rule. */
export function ruleFromRow(r: Record<string, unknown>): CoaRule {
  const a = r.account as CoaRuleAccount | CoaRuleAccount[] | null | undefined;
  return {
    id: String(r.id),
    match_kind: r.match_kind as CoaMatchKind,
    match_value: String(r.match_value ?? ""),
    account_id: String(r.account_id),
    note: String(r.note ?? ""),
    priority: Number(r.priority ?? 100),
    status: r.status as CoaRuleStatus,
    account: (Array.isArray(a) ? a[0] : a) ?? null,
  };
}

/** A batch register's rows are this document type. */
export const batchDocType = (kind: "sales" | "purchases"): DocType => (kind === "sales" ? "sales_invoice" : "purchase_receipt");
