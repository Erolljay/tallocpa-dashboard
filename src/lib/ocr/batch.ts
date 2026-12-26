import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOC_TYPES, type DocType } from "@/lib/documents/labels";
import { isSplittable, MAX_BUNDLE_PAGES, pdfPageCount } from "./bundle";
import { booksMonthLabel } from "./dates";
import { ocrBatchFromEnv, ocrRequest, ocrResult, type BatchItem, type BatchRequest, type ReadKind } from "./gemini";
import type { OcrProvider } from "./provider";
import { runOcr, SKIP } from "./run";

/*
 * The night's OCR batch (migration 20270112000002). Each run of /api/cron/ocr-batch
 * first collects batches Google has finished, then sends what is waiting:
 *
 *   collect  a finished batch's replies are saved through runOcr() exactly as an instant
 *            reading would be (fields, parties directory, bundled PDFs split, Under
 *            review). A reply missing or unreadable, or a batch that failed or expired,
 *            sends its documents back to the instant reader.
 *   submit   waiting documents are sent in batches of at most ~15 MB of files; a file
 *            too big for a batch, or a bundled PDF over the page limit, is read at once.
 *
 * With the batch switched off, submit reads what is still waiting at once instead.
 */

/** Inline batches are limited to 20 MB a request; keep well under it. */
const MAX_BATCH_BYTES = 15 * 1024 * 1024;
/** Batches not finished after this long are given up (Google's own limit is 24 hours). */
const GIVE_UP_HOURS = 26;
/** Instant readings in one run (the function has a few minutes); the safety net reads the rest. */
const INSTANT_PER_RUN = 25;
/** Documents sent per run. */
const SEND_PER_RUN = 400;


/**
 * Each request is tagged "<client id>/<document id>". A reply is saved only to the
 * document its tag names, and only when that document still belongs to that client
 * and still waits in that same batch. Order never matters.
 */
export const batchKey = (clientId: string, documentId: string) => `${clientId}/${documentId}`;

export type Waiting = { document_id: string; client_id: string; kind: ReadKind | null };

/** Pairs a finished batch's replies with the documents waiting in it. Pure. */
export function matchReplies(waiting: Waiting[], items: BatchItem[]): { apply: { document_id: string; kind: ReadKind; json: unknown }[]; retry: string[]; rejected: string[] } {
  const byKey = new Map<string, BatchItem>();
  const rejected: string[] = [];
  const expected = new Set(waiting.map((w) => batchKey(w.client_id, w.document_id)));
  for (const it of items) {
    // A reply for no document of this batch, or tagged with another client: never saved.
    if (!expected.has(it.key) || byKey.has(it.key)) rejected.push(it.key);
    else byKey.set(it.key, it);
  }
  const apply: { document_id: string; kind: ReadKind; json: unknown }[] = [];
  const retry: string[] = [];
  for (const w of waiting) {
    const r = byKey.get(batchKey(w.client_id, w.document_id));
    if (!r || "error" in r || !w.kind || rejected.includes(r.key)) retry.push(w.document_id);
    else apply.push({ document_id: w.document_id, kind: w.kind, json: r.json });
  }
  return { apply, retry, rejected };
}

/** A provider that answers with a reply already received from the batch. */
export function replyProvider(kind: ReadKind, json: unknown, model: string): OcrProvider {
  const changed = () => new Error("The document's kind changed after it was sent: it will be read again.");
  return {
    name: "gemini-batch",
    model,
    async extract() {
      if (kind !== "single") throw changed();
      return ocrResult("single", json, model);
    },
    async extractMany() {
      if (kind !== "many") throw changed();
      return ocrResult("many", json, model);
    },
  };
}

/** Splits requests into batches of at most `max` bytes of files. A request over `max` alone is returned apart. */
export function chunkBySize<T extends { bytes: number }>(items: T[], max = MAX_BATCH_BYTES): { chunks: T[][]; tooBig: T[] } {
  const chunks: T[][] = [];
  const tooBig: T[] = [];
  let cur: T[] = [];
  let size = 0;
  for (const it of items) {
    if (it.bytes > max) {
      tooBig.push(it);
      continue;
    }
    if (size + it.bytes > max && cur.length) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(it);
    size += it.bytes;
  }
  if (cur.length) chunks.push(cur);
  return { chunks, tooBig };
}

async function readNow(admin: SupabaseClient, ids: string[], budget: { left: number }) {
  for (const id of ids) {
    if (budget.left <= 0) {
      // Over this run's budget: no longer waiting, so the nightly safety net reads it.
      await admin.from("ocr_queue").delete().eq("document_id", id);
      continue;
    }
    budget.left--;
    await runOcr(admin, id).catch(() => undefined);
  }
}

/** Saves the replies of finished batches; hands back those of failed or overdue ones. */
export async function collectBatches(admin: SupabaseClient, budget = { left: INSTANT_PER_RUN }) {
  const client = ocrBatchFromEnv();
  if (!client) return { checked: 0, applied: 0, fellBack: 0 };
  const { data: open } = await admin.from("ocr_batches").select("name, model, submitted_at").in("state", ["pending", "running"]).order("submitted_at");
  let applied = 0;
  let fellBack = 0;
  for (const b of open ?? []) {
    // The documents still waiting in this batch, with the client each belongs to now.
    const { data: rows } = await admin.from("ocr_queue").select("document_id, kind, documents(client_id)").eq("batch_name", b.name);
    const queue: Waiting[] = ((rows ?? []) as unknown as { document_id: string; kind: ReadKind | null; documents: { client_id: string } | null }[])
      .filter((r) => r.documents)
      .map((r) => ({ document_id: r.document_id, kind: r.kind, client_id: r.documents!.client_id }));
    let state: Awaited<ReturnType<typeof client.get>>;
    try {
      state = await client.get(b.name);
    } catch (e) {
      await admin.from("ocr_batches").update({ checked_at: new Date().toISOString(), detail: (e as Error).message.slice(0, 300) }).eq("name", b.name);
      continue;
    }
    const overdue = Date.now() - Date.parse(b.submitted_at) > GIVE_UP_HOURS * 3_600_000;
    if (state.state === "pending" || state.state === "running") {
      if (!overdue) {
        await admin.from("ocr_batches").update({ state: state.state, checked_at: new Date().toISOString() }).eq("name", b.name);
        continue;
      }
      state = { state: "failed", raw: "overdue", items: [] };
    }
    if (state.state === "failed") {
      await admin.from("ocr_batches").update({ state: "failed", detail: state.raw, checked_at: new Date().toISOString(), finished_at: new Date().toISOString() }).eq("name", b.name);
      await readNow(admin, queue.map((q) => q.document_id), budget);
      fellBack += queue.length;
      continue;
    }
    const { apply, retry, rejected } = matchReplies(queue, state.items);
    for (const a of apply) {
      const out = await runOcr(admin, a.document_id, replyProvider(a.kind, a.json, b.model)).catch((e: Error) => ({ error: e.message }));
      if ("ok" in out) applied++;
    }
    if (rejected.length) {
      await admin.from("ocr_batches").update({ detail: `${rejected.length} repl${rejected.length === 1 ? "y" : "ies"} matched no document of this batch and were not saved` }).eq("name", b.name);
    }
    await readNow(admin, retry, budget);
    fellBack += retry.length;
    await admin.from("ocr_batches").update({ state: "applied", checked_at: new Date().toISOString(), finished_at: new Date().toISOString() }).eq("name", b.name);
  }
  return { checked: (open ?? []).length, applied, fellBack };
}

/** Sends what is waiting (or, with the batch switched off, reads it at once). */
export async function submitQueued(admin: SupabaseClient, budget = { left: INSTANT_PER_RUN }) {
  const client = ocrBatchFromEnv();
  if (!client) return { sent: 0, batches: 0, readNow: 0 };
  const { data: settings } = await admin.from("ocr_settings").select("nightly_batch").maybeSingle();
  const { data: rows } = await admin
    .from("ocr_queue")
    .select("document_id, documents(id, client_id, storage_path, mime_type, doc_type, status, bundle_id, document_month, period)")
    .is("batch_name", null)
    .order("queued_at")
    .limit(SEND_PER_RUN);
  type Doc = { id: string; client_id: string; storage_path: string | null; mime_type: string; doc_type: string; status: string; bundle_id: string | null; document_month: string | null; period: string | null };
  const waiting = ((rows ?? []) as unknown as { document_id: string; documents: Doc | null }[]);

  if (settings && !settings.nightly_batch) {
    await readNow(admin, waiting.map((w) => w.document_id), budget);
    return { sent: 0, batches: 0, readNow: waiting.length };
  }

  const ready: (BatchRequest & { documentId: string; bytes: number; kind: ReadKind })[] = [];
  const instant: string[] = [];
  for (const w of waiting) {
    const d = w.documents;
    // No longer something OCR reads (approved, returned, payroll, part of a bundle): drop it.
    if (!d || !d.storage_path || d.bundle_id || SKIP.includes(d.doc_type as DocType) || !["received", "under_review"].includes(d.status)) {
      await admin.from("ocr_queue").delete().eq("document_id", w.document_id);
      continue;
    }
    const { data: file } = await admin.storage.from("documents").download(d.storage_path);
    if (!file) {
      instant.push(d.id);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind: ReadKind = isSplittable(d.doc_type, d.mime_type) ? "many" : "single";
    const pages = kind === "many" ? pdfPageCount(bytes) : null;
    // Too long a bundle: the instant reader records why it is refused.
    if (pages != null && pages > MAX_BUNDLE_PAGES) {
      instant.push(d.id);
      continue;
    }
    const { parts, schema } = ocrRequest(kind, { bytes, mimeType: d.mime_type, docTypeHint: DOC_TYPES[d.doc_type as DocType] ?? d.doc_type, booksMonth: booksMonthLabel(d.document_month ?? d.period) });
    ready.push({ key: batchKey(d.client_id, d.id), documentId: d.id, parts, schema, kind, bytes: Math.ceil(bytes.length * 4 / 3) });
  }

  const { chunks, tooBig } = chunkBySize(ready);
  instant.push(...tooBig.map((t) => t.documentId));
  let sent = 0;
  for (const chunk of chunks) {
    let name: string;
    try {
      name = await client.submit(`tallo-ocr-${new Date().toISOString().slice(0, 16)}`, chunk);
    } catch {
      // Google refused the batch: the documents stay waiting for the next run.
      continue;
    }
    await admin.from("ocr_batches").insert({ name, model: client.model, documents: chunk.length });
    for (const r of chunk) {
      await admin.from("ocr_queue").update({ batch_name: name, kind: r.kind, submitted_at: new Date().toISOString() }).eq("document_id", r.documentId);
    }
    sent += chunk.length;
  }
  await readNow(admin, instant, budget);
  return { sent, batches: chunks.length, readNow: instant.length };
}

/** One run of the batch job: collect first (frees the budget for fall-backs), then send. */
export async function runOcrBatch(admin: SupabaseClient) {
  const budget = { left: INSTANT_PER_RUN };
  const collected = await collectBatches(admin, budget).catch((e: Error) => ({ error: e.message }));
  const submitted = await submitQueued(admin, budget).catch((e: Error) => ({ error: e.message }));
  return { collected, submitted };
}
