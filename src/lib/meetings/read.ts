import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { geminiJson, inlineFile } from "@/lib/ocr/gemini";
import { parseTranscript } from "./transcript";

const PROMPT = `You read the minutes of a meeting between an accounting firm in the Philippines and its client: typed minutes, a printout, or a photo of handwritten notes.

Transcribe ALL the text exactly as written, in reading order, keeping the headings and line breaks (one item per line for lists). Do not summarise, translate, correct or add anything; write [illegible] for a word you cannot read. Return it in "text".`;

const SCHEMA = { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] };

/**
 * Reads uploaded meeting minutes (documents.doc_type 'meeting_minutes') with the app's OCR
 * (Gemini, as every reader) and saves the text on the meeting that names the document,
 * through public.meeting_source_read (service role). Runs from lib/ocr/run.ts, at once
 * after the upload. The meeting's scope check runs on the text in the database.
 */
export async function runMeetingRead(admin: SupabaseClient, documentId: string): Promise<{ ok: true } | { skipped: string } | { error: string }> {
  const { data: doc } = await admin.from("documents").select("id, storage_path, mime_type, doc_type").eq("id", documentId).single();
  if (!doc || doc.doc_type !== "meeting_minutes" || !doc.storage_path) return { skipped: "Not meeting minutes." };
  const { data: meeting } = await admin.from("meetings").select("id, status").eq("source_document_id", documentId).maybeSingle();
  if (!meeting) return { skipped: "No meeting names these minutes yet." };
  if (meeting.status !== "draft") return { skipped: "The meeting was already decided." };
  const fail = async (message: string) => {
    await admin.rpc("meeting_source_read", { p_meeting: meeting.id, p_text: null, p_error: message });
    return { error: message };
  };
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return fail("No OCR key is set (GEMINI_API_KEY). Type or paste the text instead.");
  const { data: file, error: dl } = await admin.storage.from("documents").download(doc.storage_path);
  if (dl || !file) return fail(`Could not open the file: ${dl?.message ?? "missing"}`);
  let text: string;
  try {
    const gemini = geminiJson({ apiKey, model: process.env.GEMINI_MODEL, fallbackModel: process.env.GEMINI_FALLBACK_MODEL });
    const out = await gemini.generate([{ text: PROMPT }, inlineFile(doc.mime_type, new Uint8Array(await file.arrayBuffer()))], SCHEMA, parseTranscript, { highRes: true });
    text = out.data;
  } catch (e) {
    return fail(`OCR failed: ${(e as Error).message}`);
  }
  const { error } = await admin.rpc("meeting_source_read", { p_meeting: meeting.id, p_text: text, p_error: null });
  if (error) return { error: `Could not save the text: ${error.message}` };
  return { ok: true };
}
