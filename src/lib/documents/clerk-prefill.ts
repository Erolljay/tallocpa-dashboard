/**
 * What the Document Clerk suggested, filled into the review form of a waiting document for
 * staff to check: the VAT category of each line (parts and service apart) and the account
 * titles. Nothing is saved until a person approves it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CATEGORY_CODE, CATEGORY_PORTION, PURCHASE_CATEGORIES } from "./invoice-figures";
import type { OcrFields } from "@/lib/ocr/fields";

export interface ClerkLine {
  account_id: string;
  tax_code_id: string;
  tax_code: string;
  /** Before VAT. */
  amount: string | null;
  account_basis: string;
  tax_basis: string;
}

export interface ClerkSuggestion {
  /** Only when they add up. */
  lines: ClerkLine[] | null;
  /** Tax the document shows as withheld, with the clerk's codes (withheldOn). */
  withheld: { rows: { atc: string; amount: string | null }[] } | null;
}

/** The clerk's open suggestion on a document. */
export async function clerkSuggestion(supabase: SupabaseClient, documentId: string): Promise<ClerkSuggestion> {
  const { data } = await supabase
    .from("ai_drafts")
    .select("payload, ai_employees!inner(key)")
    .eq("subject_table", "documents")
    .eq("subject_id", documentId)
    .eq("kind", "document_review")
    .eq("status", "open")
    .eq("ai_employees.key", "document_clerk")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const p = data?.payload as { lines?: ClerkLine[]; adds_up?: boolean; withheld?: ClerkSuggestion["withheld"] } | undefined;
  return { lines: p?.adds_up && Array.isArray(p.lines) && p.lines.length ? p.lines : null, withheld: p?.withheld?.rows?.length ? p.withheld : null };
}

/** The figures with the clerk's withholding codes, where the document shows tax withheld and no code yet. The amount stays as read. */
export function withClerkWithholding(f: OcrFields, w: ClerkSuggestion["withheld"]): OcrFields {
  if (!w || f.atc || f.withholding_lines || !(Number(f.withholding ?? 0) > 0)) return f;
  if (w.rows.length === 1) return { ...f, atc: w.rows[0].atc };
  if (w.rows.some((r) => !(Number(r.amount ?? 0) > 0))) return f;
  return { ...f, atc: w.rows[0].atc, withholding_lines: JSON.stringify(w.rows.map((r) => ({ atc: r.atc, amount: r.amount }))) };
}

/** The figures with the clerk's VAT categories. Amounts change only by being shared between categories: VATable, VAT and total stay as read. */
export function withClerkCategories(f: OcrFields, lines: ClerkLine[], docType: string): OcrFields {
  if (docType !== "purchase_receipt" || f.slp_category || PURCHASE_CATEGORIES.some((k) => f[CATEGORY_PORTION[k]])) return f;
  const used = PURCHASE_CATEGORIES.filter((k) => lines.some((l) => l.tax_code === CATEGORY_CODE[k]));
  if (used.length === 0) return f;
  if (used.length === 1) return { ...f, slp_category: used[0] };
  const cents = (k: (typeof used)[number]) => lines.filter((l) => l.tax_code === CATEGORY_CODE[k]).reduce((t, l) => t + Math.round(Number(l.amount ?? 0) * 100), 0);
  return { ...f, slp_category: null, ...Object.fromEntries(used.map((k) => [CATEGORY_PORTION[k], (cents(k) / 100).toFixed(2)])) };
}
