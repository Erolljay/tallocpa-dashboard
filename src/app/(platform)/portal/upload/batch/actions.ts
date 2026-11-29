"use server";

import { revalidatePath } from "next/cache";
import { getIdentity } from "@/lib/auth";
import { loadPortalBatchContext } from "@/lib/batch/load";
import { checkBatch, type BatchKind } from "@/lib/batch/register";
import { readBatch } from "@/lib/batch/xlsx";
import type { Centavos } from "@/lib/returns/types";
import { supabaseServer } from "@/lib/supabase/server";

export interface PortalBatchPreview {
  rowCount: number;
  errorCount: number;
  total: Centavos;
  months: { month: string; count: number; total: Centavos }[];
  rows: { line: number; date: string | null; number: string | null; party: string; total: Centavos; errors: string[] }[];
  shown: number;
}
export type PortalBatchState = { error?: string; ok?: string; preview?: PortalBatchPreview };

const SHOWN = 150;

/** Read and check a client's own register; the database decides whether this contact may send it (stage_batch). */
async function readAndCheck(clientId: string, kind: BatchKind, form: FormData) {
  const id = await getIdentity();
  if (id.staff || !id.clients.some((c) => c.clientId === clientId)) return { error: "Choose one of your businesses." } as const;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose your filled-in register (.xlsx)." } as const;
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { error: "Send the register as an Excel workbook (.xlsx), from the template on this page." } as const;
  const read = await readBatch(await file.arrayBuffer(), kind);
  if ("error" in read) return { error: read.error } as const;
  if (read.rows.length === 0) return { error: "The register has no rows." } as const;
  const supabase = await supabaseServer();
  const numbers = read.rows.map((r) => r.cells.number ?? "").filter(Boolean);
  const ctx = await loadPortalBatchContext(supabase, clientId, kind, numbers);
  if (!ctx) return { error: "Your books with Tallo CPA are not set up yet. Your accountant will tell you when you can send registers." } as const;
  const check = checkBatch(read.rows, ctx);
  const bad = check.rows.filter((r) => r.errors.length);
  const clean = check.rows.filter((r) => !r.errors.length);
  const rows = [...bad, ...clean].slice(0, SHOWN).map((r) => ({ line: r.line, date: r.date, number: r.fields.number ?? null, party: r.party, total: r.total, errors: r.errors }));
  const preview: PortalBatchPreview = { rowCount: check.rows.length, errorCount: check.errorCount, total: check.total, months: check.months, rows, shown: rows.length };
  return { supabase, check, preview, fileName: file.name } as const;
}

export async function previewPortalBatchAction(clientId: string, kind: BatchKind, _: PortalBatchState, form: FormData): Promise<PortalBatchState> {
  const r = await readAndCheck(clientId, kind, form);
  if ("error" in r) return { error: r.error };
  return { preview: r.preview };
}

/** Send a clean file to Tallo CPA. It waits for review; the firm posts it to the books. */
export async function sendPortalBatchAction(clientId: string, kind: BatchKind, _: PortalBatchState, form: FormData): Promise<PortalBatchState> {
  const r = await readAndCheck(clientId, kind, form);
  if ("error" in r) return { error: r.error };
  if (r.check.errorCount > 0) return { error: "Fix the rows with problems and choose the file again.", preview: r.preview };
  const rows = r.check.rows.map((x) => ({ row: x.line, fields: x.fields, account_id: x.accountId, pos_min: x.posMin }));
  const { error } = await r.supabase.rpc("stage_batch", { p_client: clientId, p_kind: kind, p_file_name: r.fileName, p_rows: rows });
  if (error) return { error: `Nothing was sent. ${error.message}`, preview: r.preview };
  revalidatePath("/portal/upload/batch");
  const n = r.preview.rowCount;
  return { ok: `Sent ${n} row${n === 1 ? "" : "s"} to Tallo CPA. We check the totals, your customers' and suppliers' names and TINs, and the account titles, then record them in your books.` };
}
