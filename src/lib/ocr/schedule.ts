import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { manilaToday } from "@/lib/filings/run";
import { ocrTiming } from "./timing";
import { runOcr } from "./run";

/**
 * After an upload: read the document now, or leave it for the night's batch
 * (migration 20270112000002, lib/ocr/timing.ts). Service-role client. Never throws:
 * the nightly safety net reads whatever is left unread.
 */
export async function readOrQueue(admin: SupabaseClient, documentId: string): Promise<"now" | "tonight"> {
  try {
    const [{ data: doc }, { data: settings }] = await Promise.all([
      admin.from("documents").select("id, source, uploaded_by, doc_type, clients(submission_cutoff_day)").eq("id", documentId).single(),
      admin.from("ocr_settings").select("nightly_batch, instant_until_day").maybeSingle(),
    ]);
    // A staff member's own Telegram chat files as 'telegram' too: staff uploads are read at once.
    const { data: staff } = doc?.source === "telegram"
      ? await admin.from("staff_profiles").select("user_id").eq("user_id", doc.uploaded_by).maybeSingle()
      : { data: null };
    const source = staff ? "staff" : doc?.source;
    const cutoffDay = (doc?.clients as unknown as { submission_cutoff_day: number } | null)?.submission_cutoff_day ?? 5;
    const when = doc && process.env.GEMINI_API_KEY
      ? ocrTiming({ nightly: settings?.nightly_batch ?? true, source: source ?? "staff", docType: doc.doc_type, today: manilaToday(), cutoffDay, instantUntilDay: settings?.instant_until_day ?? 10 })
      : "now";
    if (when === "tonight") {
      const { error } = await admin.from("ocr_queue").upsert({ document_id: documentId }, { onConflict: "document_id", ignoreDuplicates: true });
      if (!error) return "tonight";
    }
    await runOcr(admin, documentId);
  } catch {
    // The nightly job retries documents OCR has not read.
  }
  return "now";
}
