"use server";

import { revalidatePath } from "next/cache";
import { loadBatchContext } from "@/lib/batch/load";
import { checkBatch, type BatchKind } from "@/lib/batch/register";
import { readBatch } from "@/lib/batch/xlsx";
import { payrollAccess } from "@/lib/payroll/data";
import type { Centavos } from "@/lib/returns/types";

export interface BatchPreview {
  rowCount: number;
  errorCount: number;
  bookedCount: number;
  total: Centavos;
  months: { month: string; count: number; total: Centavos }[];
  /** Rows with problems first, then the first clean rows. */
  rows: { line: number; date: string | null; number: string | null; party: string; total: Centavos; net: Centavos; booked: boolean; errors: string[] }[];
  shown: number;
}
export type BatchState = { error?: string; ok?: string; preview?: BatchPreview; batchId?: string };

const SHOWN = 150;

async function readAndCheck(clientId: string, kind: BatchKind, form: FormData) {
  const { supabase } = await payrollAccess(clientId);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the filled-in register (.xlsx)." } as const;
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { error: "Upload the register as an Excel workbook (.xlsx)." } as const;
  const ctx = await loadBatchContext(supabase, clientId, kind);
  if (!ctx) return { error: "Set up the client's chart of accounts first (Books page): every row needs an account title." } as const;
  const read = await readBatch(await file.arrayBuffer(), kind);
  if ("error" in read) return { error: read.error } as const;
  if (read.rows.length === 0) return { error: "The register has no rows." } as const;
  const check = checkBatch(read.rows, ctx);
  const bad = check.rows.filter((r) => r.errors.length);
  const clean = check.rows.filter((r) => !r.errors.length);
  const rows = [...bad, ...clean].slice(0, SHOWN).map((r) => ({ line: r.line, date: r.date, number: r.fields.number ?? null, party: r.party, total: r.total, net: r.net, booked: r.booked, errors: r.errors }));
  const preview: BatchPreview = {
    rowCount: check.rows.length,
    errorCount: check.errorCount,
    bookedCount: check.rows.filter((r) => r.booked).length,
    total: check.total,
    months: check.months,
    rows,
    shown: rows.length,
  };
  return { supabase, check, preview, fileName: file.name } as const;
}

/** Step 1: read and check every row; nothing is saved. */
export async function previewBatchAction(clientId: string, kind: BatchKind, _: BatchState, form: FormData): Promise<BatchState> {
  const r = await readAndCheck(clientId, kind, form);
  if ("error" in r) return { error: r.error };
  return { preview: r.preview };
}

/** Step 2: read the file again, check it again, and save it for review (public.stage_batch). Nothing is posted. */
export async function postBatchAction(clientId: string, kind: BatchKind, _: BatchState, form: FormData): Promise<BatchState> {
  const r = await readAndCheck(clientId, kind, form);
  if ("error" in r) return { error: r.error };
  if (r.check.errorCount > 0) return { error: "Fix the rows with problems and upload the file again.", preview: r.preview };
  const rows = r.check.rows.map((x) => ({ row: x.line, fields: x.fields, account_id: x.accountId, pos_min: x.posMin }));
  const { data, error } = await r.supabase.rpc("stage_batch", { p_client: clientId, p_kind: kind, p_file_name: r.fileName, p_rows: rows });
  if (error) return { error: `Nothing was saved. ${error.message}`, preview: r.preview };
  revalidatePath(`/app/clients/${clientId}/batch`);
  const n = r.preview.rowCount;
  return { ok: `Saved ${n} row${n === 1 ? "" : "s"} for review. The Batch Reviewer checks the file; then post it from its review page.`, batchId: data as string };
}

/** Rows a call posts: a part stays well inside the API's time limit (migration 20270120000007). */
const BATCH_PART = 100;

/**
 * Post the next part of a reviewed file with the account titles (and directory names) staff
 * chose (public.post_staged_batch). Returns the rows still to post: the form calls again
 * until none are left. A part that fails posts nothing of that part; earlier parts stay posted.
 */
export async function postStagedBatchAction(
  clientId: string,
  batchId: string,
  choices: { row: number; account_id: string | null; party_name?: string | null }[],
  override: string | null,
): Promise<{ error?: string; left?: number }> {
  const { supabase } = await payrollAccess(clientId);
  const { data, error } = await supabase.rpc("post_staged_batch", { p_batch: batchId, p_choices: choices.filter((c) => c.account_id || c.party_name), p_override: override, p_limit: BATCH_PART });
  if (error) {
    revalidatePath(`/app/clients/${clientId}`, "layout");
    revalidatePath("/app/documents");
    return { error: error.message };
  }
  const left = Number(data ?? 0);
  if (left === 0) {
    revalidatePath(`/app/clients/${clientId}`, "layout");
    revalidatePath("/app/documents");
  }
  return { left };
}

/** Set a waiting file aside, with the reason (public.discard_batch). */
export async function discardBatchAction(clientId: string, batchId: string, _: { error?: string; ok?: string }, form: FormData): Promise<{ error?: string; ok?: string }> {
  const { supabase } = await payrollAccess(clientId);
  const { error } = await supabase.rpc("discard_batch", { p_batch: batchId, p_reason: String(form.get("reason") ?? "") });
  if (error) return { error: error.message };
  revalidatePath(`/app/clients/${clientId}/batch`);
  return { ok: "Set aside. The client can upload a corrected file." };
}
