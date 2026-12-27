/**
 * Automatic approval of routine documents (Owner, 27 December 2026; docs/AUTO-APPROVAL.md):
 * the checks on one document's READING, and the words for every reason a document goes to
 * staff. The checks against the client's own history, the month lock and duplicates are
 * the database's (private.auto_approval_check, migration 20270211000001), which also
 * decides whether anything is booked. Pure: the run and the tests share it.
 *
 * Loosen a check here or there: raise private.auto_approval_rule_version(), so the record
 * that proves the rule starts again.
 */
import { checkFields } from "@/lib/ocr/checks";
import { normalizeFields, type FieldKey, type OcrConfidence, type OcrFields } from "@/lib/ocr/fields";
import { missingForApproval } from "./required";

/** Each figure the rule books must have been read with at least this confidence. Needed, not enough: see the record. */
export const SURE = 0.95;
/** The figures the rule takes from the reading; the supplier's name, terms and account come from its history. */
export const READ_FIGURES = ["date", "number", "party_tin", "vatable", "vat_exempt", "zero_rated", "vat", "total"] as const satisfies readonly FieldKey[];

/** What the database hands over for one document (public.auto_approval_facts). */
export interface AutoApprovalFacts {
  document_id: string;
  draft_id: string | null;
  doc_type: string;
  document_month: string | null;
  prior_year: boolean;
  reading: { status: string | null; fields: OcrFields; confidence: OcrConfidence };
  /** How many documents of this supplier or customer people approved, of the last 12. */
  history?: number;
  vat_registered: boolean;
  account_id: string | null;
  terms: "cash" | "charge" | null;
  cash_account_id: string | null;
  slp_category: string | null;
  party: OcrFields;
  /** The account and VAT category the Document Clerk suggests, by line. */
  suggested?: { account_code: string; account: string; tax_code: string; tax_name?: string; amount?: string | null; account_basis?: string; tax_basis?: string; withholding_code?: string | null }[] | null;
  /** The database's own reasons to send it to staff. */
  reasons: string[];
}

export const AUTO_APPROVAL_REASONS: Record<string, string> = {
  // From the reading (this file).
  unread: "Not read yet",
  unsure: "A figure was not read clearly",
  check: "A figure did not pass a check",
  missing: "Something the Books or the BIR lists need is missing",
  vat_split: "The VAT breakdown is not on the reading",
  // From the database.
  not_waiting: "No longer waiting",
  kind: "Not a sales invoice or a purchase receipt",
  taken_back: "Staff took it back before",
  late: "Late, moved or from a prior year",
  no_books: "The client's books are not set up",
  no_suggestion: "No suggestion from the Document Clerk",
  clerk_flag: "The Document Clerk flagged it as a duplicate or to return",
  type_or_month: "The Document Clerk suggests another type or month",
  no_account: "The Document Clerk suggested no account title",
  no_tax_code: "The Document Clerk gave no VAT category",
  guess: "The account title or VAT category is a guess: staff have not booked it so before",
  split: "It has several accounts or VAT categories (such as parts and service)",
  does_not_add_up: "The lines, the VAT and the total do not agree",
  tax_code_differs: "The VAT category differs from the one staff used before",
  withholding_kind: "Tax may have to be withheld (rent, a professional or a contractor)",
  withholding_due: "The client is a top withholding agent: tax may have to be withheld",
  withholding_unset: "Set whether the client is a top withholding agent: tax may have to be withheld",
  before_books: "Dated before the books start",
  month_locked: "Its month is locked or filed",
  special_amount: "It has tax withheld, a discount or another deduction",
  new_party: "New supplier or customer",
  short_history: "Fewer than 3 approved documents from this supplier or customer",
  history_varies: "Staff have booked this supplier or customer in different ways",
  account_differs: "The account title differs from the one used before",
  special_history: "Tax is usually withheld for this supplier or customer",
  unusual_amount: "The amount is outside the usual range",
  name_differs: "The name read does not match the TIN's",
  duplicate: "A possible duplicate",
  changed_figure: "A figure differs from the reading",
  tax_code: "The tax code differs from the one used before",
  could_not_book: "The Books did not accept it",
};

export const reasonLabel = (key: string) => AUTO_APPROVAL_REASONS[key] ?? key;

/** What a person changed, for the record's list. */
export const DIFFERENCE_LABELS: Record<string, string> = {
  date: "date", number: "document number", party_tin: "TIN", payment_terms: "cash or charge", total: "total", vatable: "VATable amount", vat: "VAT",
  vat_exempt: "VAT-exempt amount", zero_rated: "zero-rated amount", withholding: "tax withheld", vat_withheld: "business tax withheld", discount: "discount",
  other_deduction: "other deduction", account: "account title", tax_code: "tax code", cash_account: "cash or bank account", not_approved: "approval",
};

const has = (v: string | null | undefined) => v != null && String(v).trim() !== "";
const amount = (v: string | null | undefined) => (has(v) ? Number(v) : 0);

/** The figures as they would be booked, and the reading's reasons to send the document to staff (empty: it passes them). */
export function checkReading(facts: AutoApprovalFacts, today: string): { fields: OcrFields; reasons: string[] } {
  const read = normalizeFields(facts.reading.fields ?? {});
  // The figures are the reading's own; who it is with, and how it is paid, are the history's.
  const fields: OcrFields = {
    ...read,
    ...Object.fromEntries(Object.entries(facts.party ?? {}).map(([k, v]) => [k, v ?? null])),
    payment_terms: facts.terms ?? null,
    payment_account: facts.terms === "cash" ? facts.cash_account_id : null,
    slp_category: facts.doc_type === "purchase_receipt" ? facts.slp_category : null,
  };
  if (facts.reading.status !== "done") return { fields, reasons: ["unread"] };

  const reasons: string[] = [];
  const confidence = facts.reading.confidence ?? {};
  // A figure with no confidence given counts as unsure.
  if (READ_FIGURES.some((k) => has(read[k]) && !(Number(confidence[k] ?? 0) >= SURE))) reasons.push("unsure");
  if (checkFields(fields, { today, priorYear: facts.prior_year, documentMonth: facts.document_month }).length) reasons.push("check");
  // Always named and numbered, with its TIN: a document without them is never routine.
  if (!has(read.number) || !has(read.party_tin) || !has(read.date) || !(amount(read.total) > 0) || missingForApproval(facts.doc_type, fields).length) reasons.push("missing");
  // A VAT client's document with only a total: how much of it carries VAT is a person's call.
  if (facts.vat_registered && !(amount(read.vatable) > 0 || amount(read.vat_exempt) > 0 || amount(read.zero_rated) > 0)) reasons.push("vat_split");
  // A withholding code with no amount read: tax is withheld, so a person books it (the database sees the amount).
  if (has(read.atc) && !(amount(read.withholding) > 0)) reasons.push("special_amount");
  return { fields, reasons };
}

/** Documents of one supplier or customer that people must have approved first (c_history in the migration). */
export const HISTORY_NEEDED = 3;

/** The Inbox's "AI rating" of a waiting document: how clearly it was read, and what the rule would do. */
export interface AiRating {
  /** The least clear of the figures the rule books, 0 to 100. NOT how likely the entry is right. Null: not read, or no rating given. */
  clarity: number | null;
  pass: boolean;
  /** Why, the reason that matters most first. On a pass, the one reason it passes. */
  reasons: string[];
  /** The clerk's account and VAT category, one entry a line; `guess` when staff have not booked it so before. */
  codes: { account: string; tax: string; withholding: string | null; guess: boolean }[];
}

/** What a person should settle first: the document itself, then its figures, then its history. */
const REASON_ORDER = [
  "kind", "duplicate", "clerk_flag", "taken_back", "month_locked", "before_books", "late", "no_books", "type_or_month",
  "unread", "missing", "check", "unsure", "vat_split", "special_amount", "name_differs", "unusual_amount",
  "does_not_add_up", "withholding_unset", "withholding_due", "withholding_kind", "split",
  "new_party", "short_history", "history_varies", "special_history", "account_differs", "tax_code_differs", "no_account", "no_tax_code", "guess", "no_suggestion",
];
const rank = (k: string) => (REASON_ORDER.includes(k) ? REASON_ORDER.indexOf(k) : REASON_ORDER.length);

/** Rounded down, so a figure under the bar never shows as on it. */
export function readingClarity(fields: OcrFields, confidence: OcrConfidence | null | undefined): number | null {
  const read = READ_FIGURES.filter((k) => has(fields[k])).map((k) => confidence?.[k]);
  if (read.length === 0 || read.some((c) => c == null)) return null;
  return Math.floor(Math.min(...read.map(Number)) * 100 + 1e-9);
}

/** Display only: it runs the rule's checks and decides nothing (public.auto_approval_ratings). */
export function aiRating(facts: AutoApprovalFacts, today: string): AiRating {
  const n = facts.history ?? 0;
  const all = [...new Set([...facts.reasons, ...checkReading(facts, today).reasons])].filter((k) => k !== "not_waiting");
  // One of a kind says it all: the other checks are about sales invoices and receipts.
  const keys = all.includes("kind") ? ["kind"] : all.sort((a, b) => rank(a) - rank(b));
  const words = (k: string) => (k === "short_history" ? `Staff have booked only ${n} of the ${HISTORY_NEEDED} needed from this supplier or customer` : reasonLabel(k));
  return {
    clarity: facts.reading.status === "done" ? readingClarity(normalizeFields(facts.reading.fields ?? {}), facts.reading.confidence) : null,
    pass: keys.length === 0,
    reasons: keys.length ? keys.map(words) : [`Staff booked the last ${n} from this supplier or customer the same way`],
    codes: (facts.suggested ?? []).map((l) => ({
      account: `${l.account_code} ${l.account ?? ""}`.trim(),
      tax: l.tax_code,
      withholding: l.withholding_code ?? null,
      guess: l.account_basis === "guess" || l.tax_basis === "guess",
    })),
  };
}

/** The summary the settings card shows (public.auto_approval_summary). */
export type AutoApprovalMode = "off" | "watch" | "live";
export interface AutoApprovalSummary {
  mode: AutoApprovalMode;
  record: { checked: number; right: number; wrong: number; proven: boolean; needed: number };
  booked: number;
  to_check: number;
  to_staff: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the switch is doing now, in one sentence. */
export function modeLine(s: AutoApprovalSummary): string {
  if (s.mode === "off") return "Off. Staff approve and post every document.";
  if (s.mode === "watch") return "Watching. It records what it would have booked and compares that with what staff approve. It books nothing.";
  return s.record.proven
    ? "On. Documents that pass every check are approved and booked; the rest wait for staff."
    : "On, but still watching: it books nothing until its record proves it is right more than 95% of the time.";
}

/** The record, in one sentence. */
export function recordLine(s: AutoApprovalSummary): string {
  const { checked, right, needed, proven } = s.record;
  if (checked === 0) return `No record yet. It needs ${plural(needed, "right answer")} in a row to prove more than 95%.`;
  const share = `${right} of ${plural(checked, "document")} right (${Math.floor((right / checked) * 1000) / 10}%)`;
  return proven ? `${share}. That proves more than 95%.` : `${share}. ${plural(needed, "more right answer")} in a row would prove more than 95%.`;
}

/**
 * The document the Document Clerk just saved a suggestion on, or null: the one call that
 * starts the rule (src/app/api/mcp/[ai]/route.ts). Null for any other AI employee, tool or
 * request, and when the call was refused or failed. It only says which document to look
 * at: the database decides, on its own checks (public.auto_approval_decide).
 */
export function suggestedDocument(aiKey: string, body: unknown, res: { status: number; json?: unknown }): string | null {
  if (aiKey !== "document_clerk" || res.status !== 200) return null;
  const answer = res.json as { result?: { isError?: boolean } } | null | undefined;
  if (!answer?.result || answer.result.isError) return null;
  const call = body as { method?: unknown; params?: { name?: unknown; arguments?: { document_id?: unknown } } } | null;
  if (call?.method !== "tools/call" || call.params?.name !== "suggest_document_review") return null;
  const id = call.params.arguments?.document_id;
  return typeof id === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

type CorrectionLine = { account_code: string; account?: string | null; tax_code: string | null };
/** public.clerk_corrections: a document whose account or VAT category staff changed from the clerk's. */
export interface ClerkCorrectionRow {
  document_id: string;
  client_id: string;
  approved_at: string;
  suggested: CorrectionLine[];
  chosen: CorrectionLine[];
  changed: ("account" | "tax_code")[];
  why: string | null;
}

/** "6100 Repairs and Maintenance, IVAT12-S" on each side; lines alike are said once. */
export function correctionWords(c: Pick<ClerkCorrectionRow, "suggested" | "chosen">) {
  const say = (lines: CorrectionLine[]) => [...new Set(lines.map((l) => `${`${l.account_code} ${l.account ?? ""}`.trim()}, ${l.tax_code ?? "no VAT category"}`))].join(" and ");
  return { suggested: say(c.suggested), chosen: say(c.chosen) };
}
