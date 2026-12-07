"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { DocumentCodes } from "@/lib/books/actions";
import { slpCategoryFromCodes } from "@/lib/books/slp-from-codes";
import type { DocActionState } from "@/lib/documents/actions";
import { missingForApproval, missingMessage } from "@/lib/documents/required";
import { streamOf, type DocType } from "@/lib/documents/labels";
import { normalizeFields, OCR_FIELDS, type OcrFields } from "@/lib/ocr/fields";
import {
  BOOKS_ONLY_MISSING,
  buildBooksCodes,
  computeFigures,
  FIG,
  figureInputsFromForm,
  parseAllocations,
  portionCodes,
  taxLineOptions,
  toStoredFields,
  withholdingIssues,
  withholdingLinesField,
  type FigureInputs,
  type WithholdingEntry,
} from "@/lib/documents/invoice-figures";
import { vatRegisteredOn } from "@/lib/documents/vat-registered";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Staff approve the figures (as edited), or correct an approved document's figures
 * before its month is locked. Corrections from OCR are logged by the database.
 */
export async function approveDocumentAction(documentId: string, mode: "approve" | "edit", _: DocActionState, form: FormData): Promise<DocActionState> {
  const raw: OcrFields = {};
  for (const f of OCR_FIELDS) {
    const v = form.get(f.key);
    raw[f.key] = typeof v === "string" && v.trim() !== "" ? v.trim() : null;
  }
  const supabase = await supabaseServer();
  const { data: docRow } = await supabase.from("documents").select("doc_type, client_id, document_month").eq("id", documentId).maybeSingle();
  // A sale or purchase reviewed in the invoice-style Figures: the stored amounts are worked
  // out here again from what was typed (VATable lines VAT inclusive), never taken from the form.
  const side = docRow?.doc_type === "sales_invoice" ? "sales" : docRow?.doc_type === "purchase_receipt" ? "purchase" : null;
  let figures: FigureInputs | null = null;
  let withholdings: WithholdingEntry[] = [];
  if (side && form.get(FIG.layout) === "invoice") {
    const vatRegistered = await vatRegisteredOn(supabase, docRow!.client_id, normalizeFields({ date: raw.date }).date ?? docRow!.document_month);
    const shownVat = form.get(FIG.vatRegistered) === "1";
    // A non-VAT client's lines cannot be split into VAT lines here: ask for them.
    if (vatRegistered && !shownVat) {
      return { error: "The client is VAT-registered on this date, but the form showed one gross line (the date moved into its VAT registration). Ask the Owner: the VAT lines cannot be worked out from a gross amount." };
    }
    const read = figureInputsFromForm((k) => {
      const v = form.get(k);
      return typeof v === "string" ? v : null;
    }, side, shownVat);
    if ("error" in read) return { error: read.error };
    figures = read.inputs;
    withholdings = read.withholdings;
    // Not VAT-registered on this date (the date moved out of its VAT registration): the lines become one gross amount.
    if (shownVat && !vatRegistered) figures = { ...figures, vatRegistered: false, gross: figures.noTin ? figures.gross : computeFigures(figures).total };
    // Goods, services and capital goods may share one receipt: each category's net amount is stored.
    Object.assign(raw, toStoredFields(figures));
    raw.no_tin = figures.noTin ? "1" : null;
    // Withholding by ATC: the sum is the withholding; the first row's ATC the document's ATC
    // (Books clients: the ATC of each code, set below once the codes are checked).
    const issues = withholdingIssues(withholdings, form.has("books_codes"));
    if (issues.length) return { error: issues[0] };
    raw.withholding = figures.withholding == null ? null : (figures.withholding / 100).toFixed(2);
    raw.atc = withholdings[0]?.atc ?? null;
    raw.withholding_lines = withholdingLinesField(withholdings);
    // No invoice or no TIN: the party is not named (and goes on no BIR list).
    if (figures.noTin) Object.assign(raw, { party_name: null, party_kind: null, party_last_name: null, party_first_name: null, party_middle_name: null, party_tin: null, party_address: null });
  }
  const fields = normalizeFields(raw);
  for (const f of OCR_FIELDS) {
    if (f.kind === "amount" && raw[f.key] && !fields[f.key]) return { error: `${f.label}: enter a number like 1120.50.` };
  }
  // Bookkeeping clients: bank or card charges need their account before anything is approved.
  if (form.has("ledger_account") && Number(fields.other_deduction ?? 0) > 0 && !fields.other_deduction_account) {
    return { error: "Choose the account for the other deduction (for example Bank Charges)." };
  }
  if (Number(form.get("books_unconfirmed") ?? 0) > 0) return { error: "Confirm the tax codes OCR suggested (or choose others) first." };
  if (form.has("ledger_account") && fields.payment_terms === "cash" && form.has("books_codes") && !fields.payment_account) {
    return { error: "Choose the cash or bank account it went to or came from." };
  }
  let codes: DocumentCodes | null = null;
  try {
    const rawCodes = String(form.get("books_codes") ?? "");
    codes = rawCodes ? (JSON.parse(rawCodes) as DocumentCodes) : null;
  } catch {
    codes = null;
  }
  if (codes && (typeof codes !== "object" || Array.isArray(codes))) codes = null;
  // The account-title rows: shape checked here, then each on a tax line this document has.
  if (codes) {
    const parsed = parseAllocations(codes.allocations);
    if ("error" in parsed) return { error: parsed.error };
    codes.allocations = parsed.allocations;
    if (figures) {
      const lines = new Set(taxLineOptions(figures).map((o) => o.portion));
      if (parsed.allocations.some((a) => !lines.has(a.portion))) return { error: "An account title is on a tax line this document does not have: choose its tax line again." };
    }
  }
  // Invoice-style Figures: each line's tax code is fixed by the line (looked up again here);
  // the withholding and VAT-withheld codes are the ones chosen, and the ATC follows the code.
  if (figures && codes) {
    const booksOnly = Boolean(codes.allocations?.some((a) => a.portion === "books_only"));
    const wanted = [...new Set([...portionCodes(figures).map((p) => p.code), ...(booksOnly ? ["BO"] : [])])];
    // The codes chosen on the withholding rows (the first is the invoice's code) and the business-tax-withheld code.
    const rowCodes = withholdings.length > 1 ? withholdings.map((w) => w.codeId) : [typeof codes.withholding_code_id === "string" ? codes.withholding_code_id : null];
    const vwId = typeof codes.vat_withholding_code_id === "string" ? codes.vat_withholding_code_id : null;
    const picked = [...rowCodes, vwId].filter((x): x is string => typeof x === "string" && UUID.test(x));
    const [{ data: byCode, error: codeError }, { data: byId, error: idError }] = await Promise.all([
      supabase.from("tax_codes").select("id, code").in("code", wanted).eq("active", true),
      picked.length ? supabase.from("tax_codes").select("id, code, kind, atc").in("id", picked) : Promise.resolve({ data: [] as { id: string; code: string; kind: string; atc: string | null }[], error: null }),
    ]);
    if (codeError || idError) return { error: `Could not read the tax codes: ${(codeError ?? idError)!.message}` };
    const ids = new Map((byCode ?? []).map((r) => [r.code as string, r.id as string]));
    const pickedCodes = new Map(((byId ?? []) as { id: string; code: string; kind: string; atc: string | null }[]).map((r) => [r.id, r]));
    // Each withholding row: a withholding code (kind withholding) that exists; its ATC follows the code.
    const rows: WithholdingEntry[] = rowCodes.map((id, j) => ({ codeId: id, atc: null, amount: withholdings.length > 1 ? withholdings[j].amount : figures!.withholding }));
    for (const [j, r] of rows.entries()) {
      if (!r.codeId) continue;
      const code = pickedCodes.get(r.codeId);
      if (!code || code.kind !== "withholding") return { error: `Withholding tax${rows.length > 1 ? `, row ${j + 1}` : ""}: choose a withholding code (WC / WI).` };
      r.atc = code.atc;
    }
    // Business tax withheld by a government customer: WV010 / WV020 for a VAT client, WB080 (3% percentage tax) for a non-VAT one.
    if (vwId && figures.side === "sales") {
      const vw = pickedCodes.get(vwId);
      if (!vw || !["govt_vat_withheld", "govt_pt_withheld"].includes(vw.kind)) return { error: "Business tax withheld: choose WV010 / WV020 (VAT) or WB080 (percentage tax)." };
      if (figures.vatRegistered && vw.kind !== "govt_vat_withheld") return { error: `Business tax withheld: ${vw.code} is percentage tax, but the client is VAT-registered on this date. Choose WV010 or WV020.` };
      if (!figures.vatRegistered && vw.kind === "govt_vat_withheld") return { error: `Business tax withheld: ${vw.code} is VAT, but the client is not VAT-registered on this date. Choose WB080.` };
    }
    const built = buildBooksCodes(figures, (code) => ids.get(code) ?? null, {
      withholdingCodeId: rows[0]?.codeId ?? null,
      vatWithholdingCodeId: vwId,
      booksOnly,
      withholdings: rows,
    });
    if (built.missing.includes("BO")) return { error: BOOKS_ONLY_MISSING };
    if (built.missing.length) return { error: `The tax code ${built.missing.join(", ")} is not set up: ask the Owner.` };
    codes = { ...built.codes, allocations: codes.allocations };
    if (figures.noTin && figures.side === "sales" && !codes.allocations?.some((a) => a.portion === "books_only")) {
      return { error: "Put the amount received on an account title (for example Due to Guards): a receipt without an invoice goes to the Books only." };
    }
    if (Number(fields.withholding ?? 0) > 0) {
      if (rows[0]?.atc) fields.atc = rows[0].atc;
      fields.withholding_lines = withholdingLinesField(rows);
    }
  }
  // What the Books and the BIR lists (SLS, SLP, QAP, SAWT) need, checked before anything is approved.
  const inBooks = form.has("ledger_account");
  const missing = missingForApproval(String(fields.doc_type ?? docRow?.doc_type ?? ""), fields, inBooks ? {
    accountId: String(form.get("ledger_account") ?? "") || null,
    invoice: codes ? {
      lineCodes: (codes.lines ?? []).map((l) => l.tax_code_id),
      withholdingCode: codes.withholding_code_id ?? null,
      vatWithholdingCode: codes.vat_withholding_code_id ?? null,
      terms: fields.payment_terms === "charge" ? "charge" : "cash",
      cashAccountId: fields.payment_account ?? null,
    } : null,
  } : null);
  if (missing.length) return { error: missingMessage(missing) };
  // Books clients choose the SLP category once, on the Input VAT tax code: the register follows it.
  if (codes && !figures) {
    try {
      fields.slp_category = (await slpCategoryFromCodes(supabase, codes)) ?? fields.slp_category ?? null;
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  // Approved and posted to the Books together (bookkeeping clients): a Sales or Purchase
  // Invoice, with its Receipt or Payment when cash; a 2307 received marks the CWT it
  // supports. When it cannot be posted (a locked month, no account), nothing is approved.
  // Correcting a document already in the Books voids its invoice first, in the same step.
  const books = form.has("ledger_account");
  const account = String(form.get("ledger_account") ?? "");
  const { data, error } = await supabase.rpc("approve_and_post_document", {
    p_document: documentId,
    p_fields: fields,
    p_post: books,
    p_account: books ? account || null : null,
    p_cash_account: books && fields.payment_terms === "cash" ? fields.payment_account ?? null : null,
    p_codes: books ? codes : null,
    p_redate: form.get("redate") === "1",
  });
  if (error) {
    // Dated in a locked month: offer the first open month after it (the late-document practice).
    if (error.code === "TL001" && error.hint) return { lockedMonth: { message: error.message, openMonth: error.hint, canRedate: error.details === "can_redate" } };
    return { error: books ? `Not approved: it could not be posted to the Books. ${error.message}` : error.message };
  }
  revalidatePath("/app", "layout");
  revalidatePath("/portal", "layout");
  const clientId = (data as { client_id?: string } | null)?.client_id;
  // Back to the Inbox tab the document came from (Sales, Purchases & Expenses, Other):
  // its Approved list after a correction, else what is still waiting.
  const stream = streamOf((data as { doc_type?: string } | null)?.doc_type as DocType);
  const tab = (stream && stream !== "sales" ? `&tab=${stream}` : "") + (mode === "edit" ? "&view=approved" : "");
  redirect(clientId ? `/app/documents?client=${clientId}${tab}` : "/app/documents");
}
