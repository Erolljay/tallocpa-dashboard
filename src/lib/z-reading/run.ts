import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { geminiJson, inlineFile } from "@/lib/ocr/gemini";
import { matchMachine, parseZReading, Z_PROMPT, Z_SCHEMA, type ZReading } from "./fields";

/**
 * Read a Z-reading the client uploaded (service-role client) into a draft for staff
 * (public.z_readings, status 'read'). Read at once, never in the nightly batch
 * (lib/ocr/timing.ts). A Z-reading staff already confirmed is not read again.
 */
export async function runZReading(admin: SupabaseClient, documentId: string): Promise<{ ok: true } | { skipped: string } | { error: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { skipped: "No OCR key is set (GEMINI_API_KEY)." };
  const { data: doc } = await admin.from("documents").select("id, client_id, storage_path, mime_type, doc_type, status").eq("id", documentId).single();
  if (!doc || doc.doc_type !== "z_reading" || !doc.storage_path) return { skipped: "Not a Z-reading." };
  const { data: existing } = await admin.from("z_readings").select("status").eq("document_id", documentId).maybeSingle();
  if (existing?.status === "confirmed") return { skipped: "Already confirmed." };
  const { data: file, error: dl } = await admin.storage.from("documents").download(doc.storage_path);
  if (dl || !file) return { error: `Could not open the file: ${dl?.message ?? "missing"}` };
  let reading: ZReading;
  let model: string;
  try {
    const gemini = geminiJson({ apiKey, model: process.env.GEMINI_MODEL, fallbackModel: process.env.GEMINI_FALLBACK_MODEL });
    const out = await gemini.generate([{ text: Z_PROMPT }, inlineFile(doc.mime_type, new Uint8Array(await file.arrayBuffer()))], Z_SCHEMA, parseZReading, { highRes: true });
    reading = out.data;
    model = out.model;
  } catch (e) {
    return { error: `OCR failed: ${(e as Error).message}` };
  }
  const { data: machines } = await admin.from("client_pos_machines").select("id, min").eq("client_id", doc.client_id).eq("active", true);
  const machine = matchMachine(reading.min, (machines ?? []) as { id: string; min: string }[]);
  const amount = (k: keyof ZReading["amounts"]) => reading.amounts[k] ?? null;
  const start = reading.date ? (reading.report_kind === "monthly" ? `${reading.date.slice(0, 7)}-01` : reading.date) : null;
  const { error } = await admin.from("z_readings").upsert(
    {
      document_id: documentId,
      client_id: doc.client_id,
      machine_id: machine?.id ?? null,
      min_read: reading.min,
      report_kind: reading.report_kind,
      period_start: start,
      period_end: null,
      z_counter: reading.z_counter,
      gross_sales: amount("gross_sales"),
      returns: amount("returns"),
      discounts: amount("discounts"),
      sc_pwd_discount: amount("sc_pwd_discount"),
      voids: amount("voids"),
      net_sales: amount("net_sales"),
      vatable_sales: amount("vatable_sales"),
      vat: amount("vat"),
      vat_exempt: amount("vat_exempt"),
      zero_rated: amount("zero_rated"),
      reading,
      model,
      status: "read",
      read_at: new Date().toISOString(),
    },
    { onConflict: "document_id" },
  );
  if (error) return { error: `Could not save the reading: ${error.message}` };
  if (doc.status === "received") await admin.from("documents").update({ status: "under_review" }).eq("id", documentId);
  return { ok: true };
}
