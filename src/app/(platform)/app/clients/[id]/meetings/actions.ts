"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { LIMITS, MEETING_SOURCES, CONSENTS, minutesFromForm, minutesPayload, type Consent, type MeetingSource } from "@/lib/meetings/minutes";
import { runOcr } from "@/lib/ocr/run";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type MeetingState = { ok?: string; error?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];
const MAX_BYTES = 20 * 1024 * 1024;

const path = (clientId: string, meetingId?: string) => `/app/clients/${clientId}/meetings${meetingId ? `/${meetingId}` : ""}`;
const text = (form: FormData, key: string) => String(form.get(key) ?? "").replace(/\r\n?/g, "\n").trim();

/** The meeting's own fields from the form: date, title, attendees, consent, pasted text and minutes. */
function meetingFields(form: FormData) {
  const heldOn = text(form, "held_on");
  const title = text(form, "title");
  const fieldErrors: Record<string, string> = {};
  if (!ISO.test(heldOn)) fieldErrors.held_on = "Enter the date of the meeting.";
  if (!title) fieldErrors.title = "Give the meeting a title.";
  if (title.length > LIMITS.title) fieldErrors.title = `Keep the title under ${LIMITS.title} characters.`;
  const attendees = text(form, "attendees");
  if (attendees.length > LIMITS.attendees) fieldErrors.attendees = "The attendees list is too long.";
  const sourceText = text(form, "source_text");
  if (sourceText.length > LIMITS.sourceText) fieldErrors.source_text = `Keep the text under ${LIMITS.sourceText.toLocaleString("en-PH")} characters.`;
  const consentRaw = text(form, "recording_consent");
  const consent: Consent = (CONSENTS as readonly string[]).includes(consentRaw) ? (consentRaw as Consent) : "not_recorded";
  const minutes = minutesFromForm(form);
  return { heldOn, title, attendees, sourceText, consent, minutes, fieldErrors };
}

/**
 * Uploaded minutes, step 1: an internal client document; storage returns a one-time link
 * the browser sends the file to. The database checks the person works on the client.
 */
export async function startMeetingUpload(clientId: string, input: { fileName: string; mimeType: string; size: number }): Promise<{ documentId: string; path: string; token: string } | { error: string }> {
  await requireStaff();
  if (!ALLOWED.includes(input.mimeType)) return { error: `${input.fileName}: upload a PDF or a photo (JPEG, PNG, HEIC).` };
  if (input.size > MAX_BYTES) return { error: `${input.fileName} is over 20 MB.` };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("register_meeting_document", { p_client: clientId, p_file_name: input.fileName, p_mime_type: input.mimeType, p_size: input.size });
  if (error) return { error: error.message };
  const doc = data as { id: string; storage_path: string };
  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(doc.storage_path);
  if (signError || !signed) return { error: `Could not start the upload: ${signError?.message ?? "no link"}` };
  return { documentId: doc.id, path: signed.path, token: signed.token };
}

/** Step 2: the file has arrived. */
export async function finishMeetingUpload(documentId: string): Promise<{ ok: true } | { error: string }> {
  await requireStaff();
  if (!UUID.test(documentId)) return { error: "Upload the file again." };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("confirm_document", { p_document: documentId });
  if (error) return { error: error.message };
  return { ok: true };
}

/** Adds the meeting as a draft; uploaded minutes are then read by the OCR. */
export async function addMeetingAction(clientId: string, _: MeetingState, form: FormData): Promise<MeetingState> {
  await requireStaff();
  const f = meetingFields(form);
  const sourceRaw = text(form, "source");
  const source: MeetingSource | null = (MEETING_SOURCES as readonly string[]).includes(sourceRaw) ? (sourceRaw as MeetingSource) : null;
  const documentId = text(form, "source_document_id");
  if (!source) f.fieldErrors.source = "Choose where the minutes come from.";
  if (source === "upload" && !UUID.test(documentId)) f.fieldErrors.upload = "Upload the PDF or photo first.";
  if (source && source !== "upload" && !f.sourceText) f.fieldErrors.source_text = "Paste the summary or type the minutes.";
  if ("error" in f.minutes) return { error: f.minutes.error };
  if (Object.keys(f.fieldErrors).length) return { error: "Check the highlighted fields.", fieldErrors: f.fieldErrors };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("add_meeting_minutes", {
    p_client: clientId,
    p_held_on: f.heldOn,
    p_title: f.title,
    p_attendees: f.attendees,
    p_source: source,
    p_source_text: source === "upload" ? "" : f.sourceText,
    p_source_document: source === "upload" ? documentId : null,
    p_minutes: minutesPayload(f.minutes.minutes),
    p_recording_consent: f.consent,
  });
  if (error) return { error: error.message };
  const meeting = data as { id: string };
  // Minutes pre-filled from the kick-off agenda (Q98): link the meeting to it. The minutes are saved either way.
  const scriptId = text(form, "script_id");
  if (UUID.test(scriptId)) await supabase.rpc("link_call_script_meeting", { p_script: scriptId, p_meeting: meeting.id });
  // Read the upload once the person has their answer (the existing OCR, lib/ocr/run.ts).
  if (source === "upload") after(() => runOcr(supabaseAdmin(), documentId));
  revalidatePath(path(clientId));
  redirect(path(clientId, meeting.id));
}

/** Changes a draft. */
export async function updateMeetingAction(clientId: string, meetingId: string, _: MeetingState, form: FormData): Promise<MeetingState> {
  await requireStaff();
  const f = meetingFields(form);
  if ("error" in f.minutes) return { error: f.minutes.error };
  if (Object.keys(f.fieldErrors).length) return { error: "Check the highlighted fields.", fieldErrors: f.fieldErrors };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("update_meeting_draft", {
    p_meeting: meetingId,
    p_held_on: f.heldOn,
    p_title: f.title,
    p_attendees: f.attendees,
    p_source_text: form.has("source_text") ? f.sourceText : null,
    p_minutes: minutesPayload(f.minutes.minutes),
    p_recording_consent: f.consent,
  });
  if (error) return { error: error.message };
  revalidatePath(path(clientId, meetingId));
  revalidatePath(path(clientId));
  return { ok: "Saved." };
}

/** The Owner or staff assigned to the client accept: action items become tasks and requests. */
export async function acceptMeetingAction(clientId: string, meetingId: string): Promise<MeetingState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("accept_meeting", { p_meeting: meetingId });
  if (error) return { error: error.message };
  revalidatePath(path(clientId, meetingId));
  revalidatePath(path(clientId));
  revalidatePath(`/app/clients/${clientId}`);
  return { ok: "Accepted." };
}

/** The Owner or staff assigned to the client reject, with the reason. */
export async function rejectMeetingAction(clientId: string, meetingId: string, _: MeetingState, form: FormData): Promise<MeetingState> {
  await requireStaff();
  const reason = text(form, "reason");
  if (!reason) return { error: "Say why.", fieldErrors: { reason: "Say why." } };
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("reject_meeting", { p_meeting: meetingId, p_reason: reason });
  if (error) return { error: error.message };
  revalidatePath(path(clientId, meetingId));
  revalidatePath(path(clientId));
  return { ok: "Rejected." };
}

/** The Owner clears the scope flag: the meeting is ordinary work. */
export async function clearCourtFlagAction(clientId: string, meetingId: string, _: MeetingState, form: FormData): Promise<MeetingState> {
  await requireStaff();
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("clear_meeting_court_flag", { p_meeting: meetingId, p_note: text(form, "note") || null });
  if (error) return { error: error.message };
  revalidatePath(path(clientId, meetingId));
  revalidatePath(path(clientId));
  return { ok: "Cleared." };
}

/** Reads the uploaded minutes again (after a failed reading). */
export async function rereadMeetingAction(clientId: string, meetingId: string): Promise<MeetingState> {
  await requireStaff();
  const supabase = await supabaseServer();
  // RLS: only staff with access to the client get the row back.
  const { data } = await supabase.from("meetings").select("source_document_id, status").eq("id", meetingId).maybeSingle();
  if (!data?.source_document_id || data.status !== "draft") return { error: "Nothing to read." };
  const r = await runOcr(supabaseAdmin(), data.source_document_id as string);
  revalidatePath(path(clientId, meetingId));
  if ("error" in r) return { error: r.error };
  if ("skipped" in r) return { error: r.skipped };
  return { ok: "Read." };
}
